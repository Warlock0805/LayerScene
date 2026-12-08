import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { ProjectError } from './project-service.js';
function crc32(bytes) { let c=0xffffffff; for(const b of bytes){ c^=b; for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0); } return (c^0xffffffff)>>>0; }
import { cropPngRows, pngAlphaBounds } from './png-alpha-bounds.js';

const pngLimit=25*1024*1024;
const pixelMetadata=new Set(['PLTE','tRNS','cHRM','gAMA','iCCP','sBIT','sRGB','cICP','mDCv','cLLi','pHYs','bKGD']);

function pngChunk(type,data){
 const chunk=Buffer.alloc(data.length+12);
 chunk.writeUInt32BE(data.length);chunk.write(type,4,'ascii');data.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
 return chunk;
}

export function pngSize(bytes) { return inspectPng(bytes); }
export function pngCoverage(bytes) { return inspectPng(bytes,'coverage'); }
export function componentPng(bytes,originalSha256) {
 const cropped=inspectPng(bytes,'crop');
 if(!cropped.alphaBounds)throw new ProjectError('组件 PNG 完全透明，请核对原审核素材。');
 const {png,width,height}=cropped;
 return {bytes:png,width,height,sha256:png===bytes&&originalSha256?originalSha256:createHash('sha256').update(png).digest('hex')};
}
function inspectPng(bytes,mode='size') {
  const coverage=mode!=='size',crop=mode==='crop',retained=[];
  const invalid = () => { throw new ProjectError('素材无效：请选择完整、可解码的 PNG 图片'); };
  if (!Buffer.isBuffer(bytes) || bytes.length<45 || bytes.length>pngLimit || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') invalid();
  let offset=8, width, height, depth, color, channels, interlace, transparency, palette=false, ended=false; const compressed=[];
  while(offset+12<=bytes.length) {
    const length=bytes.readUInt32BE(offset), type=bytes.toString('ascii',offset+4,offset+8), end=offset+12+length;
    if(end>bytes.length || crc32(bytes.subarray(offset+4,end-4))!==bytes.readUInt32BE(end-4)) invalid();
    if(offset===8 && (type!=='IHDR'||length!==13)) invalid();
    if(type==='IHDR'){
      if(offset!==8) invalid();
      width=bytes.readUInt32BE(offset+8); height=bytes.readUInt32BE(offset+12);
      depth=bytes[offset+16]; color=bytes[offset+17]; interlace=bytes[offset+20];
      const depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
      channels={0:1,2:3,3:1,4:2,6:4}[color];
      if(!width||!height||width>8192||height>8192||width*height>32e6||!depths[color]?.includes(depth)||bytes[offset+18]!==0||bytes[offset+19]!==0||interlace>1) invalid();
    }
    if(type==='PLTE') { if(!length||length%3||length>768) invalid();palette=true; }
    if(coverage&&type==='tRNS'){
      if(transparency||compressed.length||!(color===0&&length===2||color===2&&length===6||color===3&&palette&&length>0&&length<=768/3))invalid();
      transparency=bytes.subarray(offset+8,end-4);
    }
    if(crop&&pixelMetadata.has(type))retained.push(bytes.subarray(offset,end));
    if(type==='IDAT') compressed.push(bytes.subarray(offset+8,end-4));
    if(type==='IEND'){ if(length!==0||end!==bytes.length) invalid();ended=true;break; }
    offset=end;
  }
  if(!ended||!compressed.length) invalid();
  if(bytes[25]===3&&!palette) invalid();
  try {
    const raw=inflateSync(Buffer.concat(compressed),{maxOutputLength:256*1024*1024});
    const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
    let pos=0;
    for(const [x,y,dx,dy] of passes){
      const w=Math.max(0,Math.ceil((width-x)/dx)),h=Math.max(0,Math.ceil((height-y)/dy));
      if(!w||!h)continue;
      const stride=Math.ceil(w*channels*depth/8)+1;
      for(let row=0;row<h;row++){if(pos>=raw.length||raw[pos]>4)invalid();pos+=stride;}
    }
    if(pos!==raw.length)invalid();
    if(coverage){
      const format={width,height,depth,color,channels,transparency,raw,passes};
      const alphaBounds=pngAlphaBounds(format);
      if(!crop)return {width,height,alphaBounds};
      if(!alphaBounds||alphaBounds[0]===0&&alphaBounds[1]===0&&alphaBounds[2]===width&&alphaBounds[3]===height)
        return {png:bytes,width,height,alphaBounds};
      const [left,top,right,bottom]=alphaBounds,croppedWidth=right-left,croppedHeight=bottom-top;
      const header=Buffer.from(bytes.subarray(16,29));
      header.writeUInt32BE(croppedWidth);header.writeUInt32BE(croppedHeight,4);header[12]=0;
      const png=Buffer.concat([bytes.subarray(0,8),pngChunk('IHDR',header),...retained,
        pngChunk('IDAT',deflateSync(cropPngRows(format,alphaBounds))),pngChunk('IEND',Buffer.alloc(0))]);
      if(png.length>pngLimit)invalid();
      return {png,width:croppedWidth,height:croppedHeight,alphaBounds};
    }
  } catch { invalid(); }
  return {width,height};
}


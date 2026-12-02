import { inflateSync } from 'node:zlib';
import { ProjectError } from './project-service.js';
function crc32(bytes) { let c=0xffffffff; for(const b of bytes){ c^=b; for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0); } return (c^0xffffffff)>>>0; }
import { pngAlphaBounds } from './png-alpha-bounds.js';
export function pngSize(bytes) { return inspectPng(bytes); }
export function pngCoverage(bytes) { return inspectPng(bytes,true); }
function inspectPng(bytes,coverage=false) {
  const invalid = () => { throw new ProjectError('素材无效：请选择完整、可解码的 PNG 图片'); };
  if (!Buffer.isBuffer(bytes) || bytes.length<45 || bytes.length>25*1024*1024 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') invalid();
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
    if(coverage)return {width,height,alphaBounds:pngAlphaBounds({width,height,depth,color,channels,transparency,raw,passes})};
  } catch { invalid(); }
  return {width,height};
}


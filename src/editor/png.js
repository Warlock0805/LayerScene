import {imageDecodeIssue} from './page-state.js';
import { createHash } from 'node:crypto';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { ProjectError } from './project-service.js';
import { cropPngRows, pngAlphaBounds, visitPngRows, trimMode } from './png-alpha-bounds.js';
import { composePngRows, rgbaReader } from './png-region-rows.js';
import {resizePngRows} from './png-resize-rows.js';

const pngLimit=25*1024*1024;
const colorMetadata=new Set(['cHRM','gAMA','iCCP','sBIT','sRGB','cICP','mDCv','cLLi','pHYs']);
const pixelMetadata=new Set(['PLTE','tRNS','cHRM','gAMA','iCCP','sBIT','sRGB','cICP','mDCv','cLLi','pHYs','bKGD']);

function pngChunk(type,data){
 const chunk=Buffer.alloc(data.length+12);
 chunk.writeUInt32BE(data.length);chunk.write(type,4,'ascii');data.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
 return chunk;
}

export function fitsRegionSource(base,image){
 return Math.abs(base.width-image.width)<=2&&Math.abs(base.height-image.height)<=2;
}

export function composePngRegion(source,returned,region) {
 const base=inspectPng(source,'raster'),{width,height}=base;
 let edit=inspectPng(returned,'raster');
 if(!fitsRegionSource(base,edit))throw new ProjectError('返回图片与底图尺寸不同，宽或高相差超过 2 像素。');
 if(width!==edit.width||height!==edit.height){
  // 仅校正返回图。合成仍从冻结底图逐像素复制，写入范围限定在原选区并集内。
  edit={width,height,depth:8,color:6,channels:4,passes:[[0,0,1,1]],raw:resizePngRows(edit,width,height,false)};
 }
 const {depth,pixels}=composePngRows(base,edit,Array.isArray(region)?region:[region]);
 const header=Buffer.from(source.subarray(16,29));
 header[8]=depth;
 header[9]=6;
 header[12]=0;
 const png=Buffer.concat([source.subarray(0,8),pngChunk('IHDR',header),...base.retained,
  pngChunk('IDAT',deflateSync(pixels)),pngChunk('IEND',Buffer.alloc(0))]);
 if(png.length>pngLimit)throw new ProjectError('合成图片超过 25 MB，请核对底图大小。');
 return png;
}

export function samplePng(bytes,width,height){
 const format=inspectPng(bytes,'raster'),read=rgbaReader(format,255),pixel=[0,0,0,0];
 const pixels=Buffer.alloc(width*height*4);
 visitPngRows(format,(row,count,left,y,step)=>{
  const start=Math.ceil(y*height/format.height-0.5),end=Math.ceil((y+1)*height/format.height-0.5);
  for(let j=start;j<end;j++)for(let x=0;x<width;x++){
   const sourceX=Math.floor((x+0.5)*format.width/width);
   if(sourceX<left||(sourceX-left)%step)continue;
   read(row,(sourceX-left)/step,pixel);
   for(let k=0;k<4;k++)pixels[(j*width+x)*4+k]=Math.round(pixel[k]);
  }
 });
 return pixels;
}

export function encodeRgbaPng(width,height,pixels){
 const header=Buffer.alloc(13),stride=width*4;
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 const rows=Buffer.alloc(height*(stride+1));
 for(let y=0;y<height;y++)rows.set(pixels.subarray(y*stride,(y+1)*stride),y*(stride+1)+1);
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),pngChunk('IHDR',header),
  pngChunk('IDAT',deflateSync(rows)),pngChunk('IEND',Buffer.alloc(0))]);
 if(png.length>pngLimit)throw new ProjectError('图片超过 25 MB，请核对尺寸和分区。');
 return png;
}

export function pngSize(bytes) { return inspectPng(bytes); }
export function designComponentPng(bytes,width,height,cover=false){
 const issue=imageDecodeIssue({width,height});
 if(issue)throw new ProjectError(issue);
 if(bytes.readUInt32BE(16)===width&&bytes.readUInt32BE(20)===height)return bytes;
 const format=inspectPng(bytes,'raster');
 const header=Buffer.from(bytes.subarray(16,29));
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);
 header[8]=8;header[9]=6;header[12]=0;
 const pixels=resizePngRows(format,width,height,cover);
 const metadata=format.retained.filter(chunk=>chunk.toString('ascii',4,8)!=='sBIT');
 const png=Buffer.concat([bytes.subarray(0,8),pngChunk('IHDR',header),...metadata,
  pngChunk('IDAT',deflateSync(pixels)),pngChunk('IEND',Buffer.alloc(0))]);
 if(png.length>pngLimit)throw new ProjectError('设计尺寸组件超过 25 MB，请缩小图层后再导出。');
 return png;
}
// 光效本身可能由低透明度像素组成，保留它们的完整范围。
export const trimComponentNoise=row=>!!row&&!/(光|烟雾|雾气|火焰|阴影|投影|残影|暗影|倒影|反射|高亮|辉芒|拖尾|尾迹|星芒|粒子|特效|半透明|渐隐|羽化|glow|shadow|halo|smoke|spark|particle|flare|blur|trail|bloom|shine|aura|effect)/i.test([row.name,row.englishName,row.includes,String(row.description??'').split(/不包含|不含/)[0]].join(' '));
// 保留原分辨率、色彩元数据及像素格式。边距相对于原件，供图层补偿位置。
export function trimLayerPng(bytes,cleanNoise){
 const {png,alphaBounds,width,height,noise}=inspectPng(bytes,'crop',cleanNoise);
 if(!alphaBounds)return {empty:true};
 if(png===bytes)return null;
 const [left,top]=alphaBounds;
 return {png,width,height,edgeCrop:{left,top,sourceWidth:bytes.readUInt32BE(16),sourceHeight:bytes.readUInt32BE(20),noise:!!noise}};
}
export function edgeDefinition(row,observation){
 if(!observation?.includes)return row;
 return {...row,includes:[observation.includes,row?.includes].filter(Boolean).join(' ')};
}
export function edgePolicy(row,mode=trimMode.connected){
 if(mode===trimMode.initial)return row&&!/(光晕|发光|光效|放射光|烟雾|阴影|glow|shadow)/i.test(row.name+' '+row.englishName)&&'legacy';
 if(mode===trimMode.projection)return trimComponentNoise(row);
 const effects=[row?.includes,row?.description].map(text=>String(text??'').split(/不包含|不含|排除/)[0]);
 if(effects.some(text=>/投影|阴影|拖尾|尾迹|星芒|粒子|光晕|光效|烟雾|glow|shadow/i.test(text)))return false;
 if(trimComponentNoise(row))return 'refine';
 // 材质描述中提到反光的底板仅检查成片量化噪声，独立特效保留所有非零像素。
 return row&&trimComponentNoise({name:(row.name??'').replace(/^高亮(?=.{2,})/,''),englishName:row.englishName})?'soft':false;
}
export function pngCoverage(bytes,row) { return inspectPng(bytes,'coverage',edgePolicy(row)); }
export function componentPng(bytes,originalSha256,row,mode=trimMode.connected) {
 const initial=mode===trimMode.initial||mode===true;
 const crop=trimLayerPng(bytes,edgePolicy(row,initial?trimMode.initial:mode));
 if(crop?.empty)throw new ProjectError('组件 PNG 完全透明，请核对原审核素材。');
 if(!crop)return {bytes,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),sha256:originalSha256||createHash('sha256').update(bytes).digest('hex')};
 const {png,...metrics}=crop;
 if(initial)delete metrics.edgeCrop;
 return {bytes:png,...metrics,sha256:createHash('sha256').update(png).digest('hex')};
}
function inspectPng(bytes,mode='size',trimNoise=false) {
  const coverage=mode!=='size',crop=mode==='crop',raster=mode==='raster',retained=[];
  const invalid = () => { throw new ProjectError('素材无效：请选择完整、可解码的 PNG 图片'); };
  if (!Buffer.isBuffer(bytes) || bytes.length<45 || bytes.length>pngLimit || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') invalid();
  let offset=8, width, height, depth, color, channels, interlace, transparency, palette, ended=false; const compressed=[];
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
      const issue=imageDecodeIssue({width,height});if(issue)throw new ProjectError(issue);
      if(!depths[color]?.includes(depth)||bytes[offset+18]!==0||bytes[offset+19]!==0||interlace>1) invalid();
    }
    if(type==='PLTE') { if(!length||length%3||length>768) invalid();palette=bytes.subarray(offset+8,end-4); }
    if(coverage&&type==='tRNS'){
      if(transparency||compressed.length||!(color===0&&length===2||color===2&&length===6||color===3&&palette&&length>0&&length<=768/3))invalid();
      transparency=bytes.subarray(offset+8,end-4);
    }
    if(crop&&pixelMetadata.has(type)||raster&&colorMetadata.has(type)&&
     (type!=='sBIT'||color===6)&&(type!=='iCCP'||color!==0&&color!==4))
      retained.push(bytes.subarray(offset,end));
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
      if(raster)return {...format,palette,retained};
      const {alphaBounds,noise}=pngAlphaBounds(format,trimNoise);
      if(!crop)return {width,height,alphaBounds};
      if(!alphaBounds||alphaBounds[0]===0&&alphaBounds[1]===0&&alphaBounds[2]===width&&alphaBounds[3]===height)
        return {png:bytes,width,height,alphaBounds};
      const [left,top,right,bottom]=alphaBounds,croppedWidth=right-left,croppedHeight=bottom-top;
      const header=Buffer.from(bytes.subarray(16,29));
      header.writeUInt32BE(croppedWidth);header.writeUInt32BE(croppedHeight,4);header[12]=0;
      const png=Buffer.concat([bytes.subarray(0,8),pngChunk('IHDR',header),...retained,
        pngChunk('IDAT',deflateSync(cropPngRows(format,alphaBounds))),pngChunk('IEND',Buffer.alloc(0))]);
      if(png.length>pngLimit)invalid();
      return {png,width:croppedWidth,height:croppedHeight,alphaBounds,noise};
    }
  } catch { invalid(); }
  return {width,height};
}


import {readFile,writeFile,mkdtemp,rm,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {openIsolatedEdge,delay} from '../../../test-support/isolated-edge.js';

const directory=fileURLToPath(new URL('.',import.meta.url));
const projectId='82304035-e1f4-4d1d-9503-f25d275c85c3';
const assets=resolve(directory,'../../../.runtime/editor-projects',projectId,'assets');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const images=[
 {role:'主框',versionId:'ecc29e7a-d658-4925-99b6-98f7ab12c7b8',sha256:'795ca07ec8791079990f274cf27b19b7609b0774aa4d7174597b78fa8bb00656',x:24,y:60,width:220},
 {role:'角色框',versionId:'ee73bb7d-361a-4816-b179-b950204f8807',sha256:'05d3c915675da973c961dafe0025e6f1fbc2b5faf962ed1d35f0cb7d5a090bc9',x:268,y:168,width:348}
];
for(const image of images){
 image.path=join(assets,image.versionId+'.png');const bytes=await readFile(image.path);
 if(hash(bytes)!==image.sha256)throw new Error('原PNG摘要不符：'+image.versionId);
 image.originalWidth=bytes.readUInt32BE(16);image.originalHeight=bytes.readUInt32BE(20);
 image.height=image.width*image.originalHeight/image.originalWidth;image.z=images.indexOf(image);
 image.base64=bytes.toString('base64');
}
const texts=[
 {role:'ordinary',content:'宿主接入核验',x:268,y:88,width:348,height:44,z:2,fontFamily:'Microsoft YaHei',fontSize:28,color:'#1f4b45',textAlign:'center'},
 {role:'ordinary',content:'继续编辑',x:268,y:366,width:348,height:40,z:3,fontFamily:'Microsoft YaHei',fontSize:24,color:'#1f4b45',textAlign:'center'}
];
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">\n${images.map(image=>`  <image x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${image.base64}"/>`).join('\n')}\n${texts.map(text=>`  <foreignObject x="${text.x}" y="${text.y}" width="${text.width}" height="${text.height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:${text.color};font-family:'${text.fontFamily}',sans-serif;font-size:${text.fontSize}px;line-height:1.2;white-space:nowrap">${text.content}</div></foreignObject>`).join('\n')}\n</svg>\n`;
const temp='E:/LayerScene/.scratch/worktrees/wr-task-06/.scratch/test-temp';await mkdir(temp,{recursive:true});
const root=await mkdtemp(join(temp,'ls-zero-reference-'));let browser;
try{
 browser=await openIsolatedEdge({skip(message){throw new Error(message);}},root);
 const result=await browser.evaluate(`(async()=>{await document.fonts.ready;const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(${JSON.stringify(svg)});await image.decode();const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {png:canvas.toDataURL('image/png').split(',')[1],fontAvailable:document.fonts.check('28px "Microsoft YaHei"'),outsidePixel:[...ctx.getImageData(0,0,1,1).data]};})()`);
 const png=Buffer.from(result.png,'base64'),svgPath=join(directory,'zero-layout-reference.svg'),pngPath=join(directory,'zero-layout-reference.png');
 const layout={schema:'layerscene-zero-layout-reference-v1',purpose:'技术零图接入示例',projectId,width:640,height:480,background:'transparent',imageCalls:0,fontAvailable:result.fontAvailable,images:images.map(({base64,...image})=>image),texts,reference:{svgPath,svgSha256:hash(Buffer.from(svg)),pngPath,pngSha256:hash(png)},outsidePixel:result.outsidePixel};
 for(const image of images)if(hash(await readFile(image.path))!==image.sha256)throw new Error('原PNG在渲染期间发生变化');
 await writeFile(svgPath,svg,{flag:'wx'});await writeFile(pngPath,png,{flag:'wx'});await writeFile(join(directory,'zero-reference-layout.json'),JSON.stringify(layout,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({svgPath,pngPath,layoutPath:join(directory,'zero-reference-layout.json'),svgSha256:layout.reference.svgSha256,pngSha256:layout.reference.pngSha256,fontAvailable:layout.fontAvailable,images:layout.images,texts}));
}finally{await browser?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}

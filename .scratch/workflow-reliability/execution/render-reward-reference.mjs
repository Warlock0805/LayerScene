import {readFile,writeFile,mkdtemp,rm,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {openIsolatedEdge,delay} from '../../../test-support/isolated-edge.js';

const temp=resolve(fileURLToPath(new URL('../../test-temp',import.meta.url)));
await mkdir(temp,{recursive:true});
const root=await mkdtemp(join(temp,'ls-reference-render-'));
let browser;
try{
 browser=await openIsolatedEdge({skip(message){throw new Error(message);}},root);
 for(const name of ['background','overlay','reference']){
 const source=fileURLToPath(new URL(`./reward-confirmation-${name}.svg`,import.meta.url));
 const output=fileURLToPath(new URL(`./reward-confirmation-${name}.png`,import.meta.url));
 const svg=await readFile(source,'utf8');
 const png=await browser.evaluate(`(async()=>{const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(${JSON.stringify(svg)});await image.decode();const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;canvas.getContext('2d').drawImage(image,0,0);return canvas.toDataURL('image/png').split(',')[1];})()`);
 const bytes=Buffer.from(png,'base64');await writeFile(output,bytes,{flag:'wx'});
 console.log(JSON.stringify({source,output,width:640,height:480,sha256:createHash('sha256').update(bytes).digest('hex'),imageCalls:0}));
 }
}finally{await browser?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}

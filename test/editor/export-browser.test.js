import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';

const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function coloredPng(r,g,b){
 const crc=bytes=>{let c=0xffffffff;for(const v of bytes){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(4);header.writeUInt32BE(4,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(68);for(let y=0;y<4;y++)for(let x=0;x<4;x++){const i=y*17+1+x*4;pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;pixels[i+3]=x===0&&y===0?0:255;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
async function browser(t,root){
 const profile=join(root,'browser-profile'),child=spawn(edge,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let port;for(let n=0;n<100;n++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await delay(100);}}
 assert.ok(port,'本机浏览器应建立隔离调试连接');
 const tabs=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json(),socket=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl),pending=new Map();let sequence=0;
 socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const p=pending.get(message.id);pending.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result);}};
 socket.onclose=()=>{for(const p of pending.values())p.reject(new Error('浏览器连接已关闭'));pending.clear();};
 await once(socket,'open');const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
 return {call,async close(){try{await Promise.race([call('Browser.close'),delay(1000)]);}catch{}socket.close();child.kill();},async evaluate(expression){const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text+': '+result.exceptionDetails.exception?.description);return result.result.value;}};
}

test('真实浏览器从顶部导出，预览按独立像素预期显示透明、图片变换、层次与普通文字',async t=>{
 try{await access(edge);}catch{t.skip('本机未安装用于真实绘制的 Edge');return;}
 const root=await mkdtemp(join(tmpdir(),'ls-export-browser-')),service=new ProjectService(join(root,'projects'));
 // 浏览器关闭后才删除测试目录。
 let browserPage;
 t.after(async()=>{await browserPage?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 let p=await service.create({name:'真实导出绘制',width:160,height:96});
 const red=coloredPng(255,0,0),blue=coloredPng(0,0,255);
 p=await service.importPng(p.id,{name:'红色原图',bytes:red});const first=p.pages[0].instances[0];await service.transform(p.id,first.id,{x:10,y:10,width:40,height:40});
 p=await service.importPng(p.id,{name:'旋转蓝图',bytes:blue});const second=p.pages[0].instances[1];await service.transform(p.id,second.id,{x:30,y:30,width:40,height:20,rotation:90});
 p=await service.addText(p.id,{name:'独立文字',content:'iiii'});const text=p.pages[0].instances[2];await service.transform(p.id,text.id,{x:80,y:10,width:70,height:40});await service.updateText(p.id,text.id,{style:{fontFamily:'monospace',fontSize:20,color:'#00ff00'}});
 p=await service.importPng(p.id,{name:'隐藏图片',bytes:blue});const hidden=p.pages[0].instances[3];await service.transform(p.id,hidden.id,{width:160,height:96});await service.layers(p.id,{action:'visibility',ids:[hidden.id],visible:false});await service.save(p.id);
 const {server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(){return {};}}}}));t.after(()=>new Promise(r=>server.close(r)));
 const origin=`http://127.0.0.1:${server.address().port}`;browserPage=await browser(t,root);
 await browserPage.call('Page.navigate',{url:origin});
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`!!document.querySelector('#create-form')`))break;await delay(30);}
 await browserPage.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload();`);
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#export-button')?.disabled===false`))break;await delay(30);}
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#project-onboarding').hidden===false`))break;await delay(30);}
 assert.equal(await browserPage.evaluate(`document.querySelector('#project-onboarding').hidden`),false,'新工程引导加载完成后再选择本地编辑');
 await browserPage.evaluate(`document.querySelector('#project-onboarding-later').onclick()`);
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#project-onboarding').hidden`))break;await delay(30);}
 await browserPage.evaluate(`document.querySelector('.instance').click();document.querySelector('#export-button').click();`);
 for(let n=0;n<100;n++){if(await browserPage.evaluate(`document.querySelector('#export-generate')?.disabled===false`))break;await delay(30);}
 assert.match(await browserPage.evaluate(`document.querySelector('#export-scope').textContent`),/页面 1/);
 await browserPage.evaluate(`document.querySelector('#export-generate').click()`);
 let status;for(let n=0;n<200;n++){status=await browserPage.evaluate(`document.querySelector('#export-status').textContent`);if(/导出已完成|导出失败/.test(status))break;await delay(30);}
 assert.match(status,/导出已完成/);
 const pixels=await browserPage.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const c=document.createElement('canvas');c.width=160;c.height=96;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);let green=0,minX=1000,maxX=-1;const data=ctx.getImageData(80,10,70,40).data;for(let i=0;i<data.length;i+=4)if(data[i+1]>150&&data[i]<30&&data[i+2]<30&&data[i+3]>150){green++;const x=(i/4)%70;minX=Math.min(minX,x);maxX=Math.max(maxX,x);}return {empty:pixel(0,0),red:pixel(25,25),blueOverRed:pixel(45,35),rotated:pixel(50,25),outside:pixel(65,45),green,greenWidth:maxX-minX+1,links:Array.from(document.querySelectorAll('#export-files a'),a=>a.href)};})()`);
 assert.deepEqual(pixels.empty,[0,0,0,0]);assert.deepEqual(pixels.red,[255,0,0,255]);assert.deepEqual(pixels.blueOverRed,[0,0,255,255]);assert.deepEqual(pixels.rotated,[0,0,255,255]);assert.deepEqual(pixels.outside,[0,0,0,0]);assert.ok(pixels.green>25,'普通文字应在独立文字框中实际绘制为绿色');assert.ok(pixels.greenWidth>=35&&pixels.greenWidth<=48,'20px等宽字体的iiii应按四个约12px字格排列');
 // 独立预期来自真实编辑器 DOM 的浏览器截图，不从导出布局重算字形。
 await browserPage.evaluate(`document.querySelector('#export-back').click()`);
 const clip=await browserPage.evaluate(`(()=>{const r=document.querySelector('#stage').getBoundingClientRect();return {x:r.x+80,y:r.y+10,width:70,height:40,scale:1};})()`);
 const screenshot=await browserPage.call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:true});
 const liveText=await browserPage.evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${screenshot.data}';await img.decode();const c=document.createElement('canvas');c.width=70;c.height=40;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,70,40).data;let minX=1000,maxX=-1,green=0;for(let i=0;i<data.length;i+=4)if(data[i+1]>150&&data[i]<30&&data[i+2]<30){green++;const x=(i/4)%70;minX=Math.min(minX,x);maxX=Math.max(maxX,x);}return {width:maxX-minX+1,green,imageWidth:img.width,imageHeight:img.height,dpr:devicePixelRatio,stageTransform:getComputedStyle(document.querySelector('#stage')).transform};})()`);
 assert.ok(Math.abs(liveText.width-pixels.greenWidth)<=1,`交付字体字形范围应与真实画布一致：${JSON.stringify({liveText,exportedWidth:pixels.greenWidth})}`);
 const headers={'X-LayerScene-Token':(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]};
 const original=await fetch(pixels.links.find(h=>h.endsWith(first.versionId+'.png')),{headers});assert.deepEqual(Buffer.from(await original.arrayBuffer()),red);
 const archiveLink=pixels.links.find(h=>h.endsWith('/project.layerscene.json'));assert.ok(archiveLink,'真实导出入口提供同快照工程备份');
 const archive=await(await fetch(archiveLink,{headers})).json(),saved=JSON.parse(Buffer.from(archive.files.find(f=>f.path==='project.json').base64,'base64'));
 assert.deepEqual(saved.pages[0].instances.map(n=>[n.type,n.x,n.y,n.width,n.height,n.rotation]),[['image',10,10,40,40,0],['image',30,30,40,20,90],['text',80,10,70,40,0],['image',0,0,160,96,0]]);
 assert.equal(saved.pages[0].instances[2].content,'iiii');assert.equal(saved.pages[0].instances[3].visible,false);
 assert.deepEqual(Buffer.from(archive.files.find(f=>f.path===`assets/${first.versionId}.png`).base64,'base64'),red);
 assert.equal(await browserPage.evaluate(`document.querySelector('#workflow-panel').hidden && document.querySelector('.instance').classList.contains('selected')`),true);
});

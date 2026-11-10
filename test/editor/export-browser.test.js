import {createHash} from 'node:crypto';
import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { ProjectService } from '../../src/editor/project-service.js';
import { createEditorServer } from '../../src/editor/server.js';

const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function coloredPng(r,g,b,a=255){
 const crc=bytes=>{let c=0xffffffff;for(const v of bytes){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(4);header.writeUInt32BE(4,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(68);for(let y=0;y<4;y++)for(let x=0;x<4;x++){const i=y*17+1+x*4;pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;pixels[i+3]=x===0&&y===0?0:a;}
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

test('矩形视觉稿真实组合保留外围像素，采用、分析、风格与画布导出共享组合字节且原返回保持',async t=>{
 try{await access(edge);}catch{t.skip('本机未安装 Edge');return;}
 const root=await mkdtemp(join(tmpdir(),'ls-visual-region-browser-')),envelopes=[];let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 const call=async(path,body,extra={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body)});const value=await r.json();assert.ok(r.ok,JSON.stringify({path,status:r.status,value}));return value;};
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),source=coloredPng(0,0,128),rawCandidate=coloredPng(255,0,0);
 let p=await call('/api/projects',{name:'矩形保留视觉稿',width:4,height:4});const base='/api/projects/'+p.id;
 p=await call(base+'/references',{pageId:p.pages[0].id,name:'带外围压暗的原图.png',role:'structure',png:source.toString('base64')});const ref=p.referencePlanning.references[0];
 p=await call(base+'/visual-input',{pageId:p.pages[0].id,width:4,height:4,functions:'保留原蒙层与文案数值，仅修改中心美术',visualRequirements:'中心改红',structureReferenceId:ref.id,creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'region',description:'仅中心四个像素改红，外围原样保留',region:{x:1,y:1,width:2,height:2}}});
 p=await call(base+'/approve-visual',{inputDigest:p.visualDrafts.input.digest,scope:'仅中心矩形',maxCalls:1,stopCondition:'一份返回即停',actor:'user',purpose:'validation',authorizationEvidence:'确定性素材协议验收'});
 const binding=await call('/api/visual-codex/binding');await call('/api/visual-codex/requests',{requestId:'region-browser',targetThreadId:binding.targetThreadId,text:'受控原始候选',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id}},{'X-LayerScene-Session':binding.sessionToken});
 for(let n=0;n<50&&!envelopes.length;n++)await delay(20);const e=envelopes[0],c=e.context;
 const callback=(status,result)=>call('/api/visual-codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...(status==='completed'?{response:'受控整图故意改坏外围',source:{host:'controlled',interface:'known-png',responseId:e.requestId}}:{})},{Authorization:'Bearer '+e.callback.token});
 await callback('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});const raw=Buffer.from(JSON.stringify({png:rawCandidate.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);await callback('completed',{projectId:p.id,pageId:p.pages[0].id,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:hash(raw),png:{pointer:'/png',encoding:'base64',sha256:hash(rawCandidate)}});
 p=await call(base);const pending=p.visualDrafts.candidates[0],snapshot=await call(base+'/prepare-visual-composition',{candidateId:pending.id});await call(base+'/text',{content:'组合等待期间的新编辑'});
 const stale=await fetch(origin+base+'/finish-visual-composition',{method:'POST',headers,body:JSON.stringify({candidateId:pending.id,inputDigest:pending.inputDigest,snapshotDigest:snapshot.snapshotDigest,png:source.toString('base64')})});assert.equal(stale.status,409);assert.match((await stale.json()).error,/快照|画布版本/);await call(base+'/undo',{});
 b=await browser(t,root);await b.call('Page.navigate',{url:origin});const wait=async exp=>{for(let n=0;n<150;n++){if(await b.evaluate(exp))return;await delay(30);}throw new Error('等待失败：'+exp);};
 await wait(`!!document.querySelector('#create-form')`);await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);await wait(`document.querySelector('#visual-button')?.disabled===false`);await wait(`!document.querySelector('#project-onboarding').hidden`);await b.evaluate(`document.querySelector('#project-onboarding-later').click()`);await wait(`document.querySelector('#project-onboarding').hidden`);
 await b.evaluate(`document.querySelector('#visual-button').click()`);await wait(`document.querySelector('#visual-compose')&&!document.querySelector('#visual-compose').hidden`);await b.evaluate(`document.querySelector('#visual-compose').click()`);await wait(`/实际组合已保存/.test(document.querySelector('#visual-status').textContent)`);
 const pixels=await b.evaluate(`(async()=>{const image=document.querySelector('#visual-candidates img');await image.decode();const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return [...ctx.getImageData(0,0,4,4).data];})()`);
 for(let y=0;y<4;y++)for(let x=0;x<4;x++){const actual=pixels.slice((y*4+x)*4,(y*4+x+1)*4);assert.deepEqual(actual,x>=1&&x<3&&y>=1&&y<3?[255,0,0,255]:x===0&&y===0?[0,0,0,0]:[0,0,128,255]);}
 await b.evaluate(`for(const key of ['layout','text','values','overlay','artwork','changeArea']){document.querySelector('#visual-review-'+key).value='pass';document.querySelector('#visual-review-evidence-'+key).value='独立对照实际组合图与原图，本项符合冻结范围';}document.querySelector('#visual-record-review').click()`);await wait(`/实际保留审核已保存/.test(document.querySelector('#visual-status').textContent)`);await b.evaluate(`document.querySelector('#visual-select').click()`);await wait(`/所选视觉稿已确认/.test(document.querySelector('#visual-status').textContent)`);
 p=await call(base);const candidate=p.visualDrafts.candidates[0],selected=p.referencePlanning.references.find(r=>r.id===p.visualDrafts.selection.referenceId);assert.equal(selected.sha256,candidate.effective.sha256);assert.equal(candidate.sha256,hash(rawCandidate));assert.equal(candidate.rawResultSha256,hash(raw));assert.deepEqual(await readFile(c.storage.candidatePngPath),rawCandidate);assert.deepEqual(await readFile(c.storage.rawResultPath),raw);assert.notEqual(candidate.effective.sha256,candidate.sha256);
 const effective=Buffer.from(await(await fetch(origin+base+'/visual-images/'+candidate.id,{headers})).arrayBuffer()),original=Buffer.from(await(await fetch(origin+base+'/visual-original-images/'+candidate.id,{headers})).arrayBuffer());assert.equal(hash(effective),selected.sha256);assert.deepEqual(original,rawCandidate);
 const style=await call(base+'/save-style',{operationId:'region-style',pageId:p.pages[0].id,candidateId:candidate.id,name:'限区组合风格',rules:{palette:'蓝红',shape:'方形',material:'纯色'}});assert.equal(style.style.references[0].sha256,selected.sha256);
 await call(base+'/continuous-analysis',{pageId:p.pages[0].id,referenceIds:[selected.id],visualBasis:{mode:'uploaded',referenceId:selected.id},instructions:'按实际采用组合图分析'});for(let n=0;n<50&&envelopes.length<2;n++)await delay(20);assert.equal(envelopes[1].context.references[0].sha256,selected.sha256);
 p=(await call(base+'/place-page-source',{pageId:p.pages[0].id,referenceId:selected.id,sourceSha256:selected.sha256})).project;assert.equal(p.versions.at(-1).sha256,selected.sha256);assert.equal(p.visualDrafts.attempts.length,1);assert.equal(p.visualDrafts.approvals[0].maxCalls,1);
 await call(base+'/save',{});await b.evaluate('location.reload()');await wait(`document.querySelector('#export-button')?.disabled===false`);await b.evaluate(`document.querySelector('#export-button').click()`);await wait(`document.querySelector('#export-generate')?.disabled===false`);await b.evaluate(`document.querySelector('#export-generate').click()`);await wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);
 const exported=await b.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return {pixels:[...ctx.getImageData(0,0,4,4).data],links:[...document.querySelectorAll('#export-files a')].map(a=>a.href)};})()`);assert.deepEqual(exported.pixels,pixels);const assetUrl=exported.links.find(url=>url.endsWith(p.versions.at(-1).id+'.png'));assert.ok(assetUrl);assert.deepEqual(Buffer.from(await(await fetch(assetUrl,{headers})).arrayBuffer()),effective);
 p=await call(base+'/visual-input',{pageId:p.pages[0].id,width:4,height:4,functions:'仅修改中心美术，保留外围内容',creationControls:{style:'preserve',layout:'preserve'},detailTarget:{kind:'description',description:'只调整中心红色饱和度',sourceCandidateId:candidate.id}});
 await b.evaluate(`document.querySelector('#export-back').click();document.querySelector('#visual-button').click()`);await wait(`document.querySelector('#visual-detail-review')?.textContent.includes('${candidate.effective.sha256}')`);
 const sourceSummary=await b.evaluate(`document.querySelector('#visual-detail-review').textContent`);assert.ok(sourceSummary.includes(candidate.id));assert.equal(sourceSummary.includes(candidate.sha256),false,'源图摘要应对应已组合的实际图片，而非原始返回');
 assert.equal(p.visualDrafts.input.detailTarget.source.sha256,candidate.effective.sha256);assert.equal(p.visualDrafts.attempts.length,1);
});

test('选中美术层经真实画布聊天采用后，范围外导出像素、独立文字数值和压暗蒙层精确保留',async t=>{
 try{await access(edge);}catch{t.skip('本机未安装用于真实绘制的 Edge');return;}
 const root=await mkdtemp(join(tmpdir(),'ls-preservation-browser-')),service=new ProjectService(join(root,'projects')),envelopes=[];let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token};
 const call=async(path,body,extra={})=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,JSON.stringify({path,status:response.status,value}));return value;};
 let p=await call('/api/projects',{name:'局部改造保留',width:160,height:96});const base='/api/projects/'+p.id;
 const add=async(name,png,placement)=>{p=await call(base+'/import',{name,png:png.toString('base64')});const n=p.pages[0].instances.at(-1);p=await call(base+'/transform',{instanceId:n.id,changes:placement});return p.pages[0].instances.find(v=>v.id===n.id);};
 const background=await add('原蓝色背景',coloredPng(0,0,255),{x:0,y:0,width:160,height:96});
 const overlay=await add('弹窗外压暗蒙层',coloredPng(0,0,0,128),{x:0,y:0,width:160,height:96});
 const artwork=await add('局部红色美术',coloredPng(255,0,0),{x:20,y:36,width:20,height:20});
 p=await call(base+'/text',{name:'固定文案与数值',content:'领取100',role:'value',style:{fontFamily:'sans-serif',fontSize:14,color:'#00ff00'}});const text=p.pages[0].instances.at(-1);p=await call(base+'/transform',{instanceId:text.id,changes:{x:80,y:10,width:78,height:24}});const original=structuredClone(p.pages[0].instances);
 await call(base+'/save',{});b=await browser(t,root);await b.call('Page.navigate',{url:origin});
 const wait=async expression=>{for(let n=0;n<150;n++){if(await b.evaluate(expression))return;await delay(30);}throw new Error('浏览器等待失败：'+expression);};
 await wait(`!!document.querySelector('#create-form')`);await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);
 await wait(`document.querySelector('#export-button')?.disabled===false`);await wait(`!document.querySelector('#project-onboarding').hidden`);await b.evaluate(`document.querySelector('#project-onboarding-later').click()`);await wait(`document.querySelector('#project-onboarding').hidden`);
 const exported=async()=>{await b.evaluate(`document.querySelector('#export-button').click()`);await wait(`document.querySelector('#export-generate')?.disabled===false`);await b.evaluate(`document.querySelector('#export-generate').click()`);await wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);const pixels=await b.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const c=document.createElement('canvas');c.width=160;c.height=96;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(0,0,160,96).data];})()`);await b.evaluate(`document.querySelector('#export-back').click()`);return pixels;};
 const before=await exported();
 await b.evaluate(`document.querySelector('.instance[data-id="${artwork.id}"]').click();document.querySelector('#codex-instruction').value='仅将选中美术层移至 x=40；变化区域 x=20..60,y=36..56；保留其他图层、领取100和压暗蒙层';document.querySelector('#codex-submit').click()`);
 for(let n=0;n<150&&!envelopes.length;n++)await delay(30);assert.equal(envelopes.length,1);const e=envelopes[0];assert.equal(e.context.instanceId,artwork.id);
 const response=await call('/api/codex/callback/'+e.requestId,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'确定性布局候选，零图片调用',source:{host:'controlled',interface:'pixel-preservation-test',responseId:e.requestId},result:{projectId:p.id,pageId:p.pages[0].id,instanceId:artwork.id,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'transform',changes:{x:40}}]}},{Authorization:'Bearer '+e.callback.token});
 const candidateId=response.application.candidateId;await wait(`!!document.querySelector('#adopt-${candidateId}')`);await b.evaluate(`document.querySelector('#adopt-${candidateId}').click()`);await wait(`/已采用/.test(document.querySelector('#codex-status').textContent)`);
 const after=await exported();let outsideDifferences=0,insideDifferences=0;
 for(let y=0;y<96;y++)for(let x=0;x<160;x++){const i=(y*160+x)*4,changed=before.slice(i,i+4).some((v,n)=>v!==after[i+n]);if(changed){if(x>=20&&x<60&&y>=36&&y<56)insideDifferences++;else outsideDifferences++;}}
 assert.equal(outsideDifferences,0);assert.ok(insideDifferences>400,'明确变化区的实际画布像素发生变化');assert.deepEqual(after.slice((80*160+150)*4,(80*160+150)*4+4),[0,0,127,255],'外围蓝底仍被独立黑蒙层压暗');
 p=await call(base+'/open',{});for(const id of [background.id,overlay.id,text.id])assert.deepEqual(p.pages[0].instances.find(n=>n.id===id),original.find(n=>n.id===id));assert.equal(p.pages[0].instances.find(n=>n.id===text.id).content,'领取100');assert.equal(p.visualDrafts?.attempts?.length??0,0);assert.equal(envelopes.length,1);
});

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

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,mkdir,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openIsolatedEdge,delay} from '../../test-support/isolated-edge.js';

const componentThread='00000000-0000-0000-0000-000000000062';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const style={fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2};
const texts=['领取奖励','金币 +100','确认'];
const placements=[{x:160,y:110,width:320,height:40},{x:180,y:190,width:280,height:40},{x:250,y:286,width:140,height:36}];
const imagePlacements=[{x:120,y:80,width:400,height:300},{x:220,y:276,width:200,height:56}];
const boxes=[[120,80,520,380],[220,276,420,332]];

// 代码原生、确定性 PNG 是技术夹具，不调用图片工具或编辑用户素材。
function solidPng(r,g,b,a=255){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(data.length+12);let c=0xffffffff;for(const v of body){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE((c^0xffffffff)>>>0,out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(2);header.writeUInt32BE(2,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,r,g,b,a,r,g,b,a,0,r,g,b,a,r,g,b,a]))),chunk('IEND',Buffer.alloc(0))]);
}

test('完整奖励弹窗由正式制作入口持续装配两件和三条文字，实际整屏审核后保存交付并独立恢复',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-complete-interface-')),projects=join(root,'projects'),envelopes=[],requests=[];
 let service=new ProjectService(projects),live,b;
 t.after(async()=>{await b?.close();if(live){live.server.closeAllConnections();await new Promise(r=>live.server.close(r));}await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 let p=await service.create({name:'完整奖励弹窗 · 受控公开链路',width:640,height:480});const id=p.id,pageId=p.pages[0].id,base='/api/projects/'+id;
 await service.selectCodexProject(id,{actor:'user',host:'local',projectId:'controlled-delivery-project',name:'受控外部身份'});
 for(const role of ['planning','editing'])await service.bindConversation(id,{actor:'user',role,operationId:'controlled-'+role,evidence:'外部身份边界替身，不证明平台真实认可',binding:{host:'local',projectId:'controlled-delivery-project',threadId:role==='editing'?componentThread:'00000000-0000-0000-0000-000000000061',title:role}});
 const panel=solidPng(20,74,120),button=solidPng(230,152,32),background=solidPng(32,96,160),overlay=solidPng(0,0,0,128),art=[panel,button];
 const deliveryFiles=await Promise.all(art.map(async(png,i)=>{const path=join(root,'controlled-art-'+i+'.png');await writeFile(path,png);return {path,sha256:hash(png),info:{controlled:true}};}));
 async function start(){
  live=await startTestServer(()=>createEditorServer({service,componentOptions:{adapter:async input=>{assert.equal(input.operation,'delivery');const task=service.current(id).componentGeneration.tasks.find(t=>t.id===input.task);return deliveryFiles[task.componentId==='C01'?0:1];}},codex:{routing:true,executionScheduling:false,transport:{async submit(e){envelopes.push(e);return {};}},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({...f,readable:true}))}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]))}}));
  live.server.on('request',req=>requests.push({method:req.method,path:req.url}));
 }
 await start();
 const token=()=>fetch(live.origin).then(r=>r.text()).then(html=>html.match(/name="editor-token" content="([^"]+)"/)[1]);
 const request=async(path,body,extra={},expected=200)=>{const response=await fetch(new URL(path,live.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':await token(),...extra},body:body===undefined?undefined:JSON.stringify(body)}),value=await response.json();assert.equal(response.status,expected,JSON.stringify({path,value}));return value;};
 const get=async path=>{const response=await fetch(new URL(path,live.origin),{headers:{'X-LayerScene-Token':await token()}});assert.equal(response.status,200,path);return Buffer.from(await response.arrayBuffer());};
 const addBaseline=async(name,png)=>{p=await request(base+'/import',{name,png:png.toString('base64')});const layer=p.pages[0].instances.at(-1);p=await request(base+'/transform',{instanceId:layer.id,changes:{x:0,y:0,width:640,height:480}});return p.pages[0].instances.find(n=>n.id===layer.id);};
 const preserved=[await addBaseline('范围外游戏底图',background),await addBaseline('独立压暗蒙层',overlay)];
 b=await openIsolatedEdge(t,root);if(!b)return;
 await b.call('Page.navigate',{url:live.origin});await b.wait(`!!document.querySelector('#create-form')`);
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#2060a0"/><rect width="640" height="480" fill="#000" fill-opacity="0.5019607843"/><rect x="120" y="80" width="400" height="300" fill="#144a78"/><rect x="220" y="276" width="200" height="56" fill="#e69820"/><g fill="white" font-family="sans-serif" font-size="24" text-anchor="middle"><text x="320" y="140">领取奖励</text><text x="320" y="220">金币 +100</text><text x="320" y="313">确认</text></g></svg>`;
 const sourcePng=await b.evaluate(`(async()=>{const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(${JSON.stringify(svg)});await img.decode();const c=document.createElement('canvas');c.width=640;c.height=480;c.getContext('2d').drawImage(img,0,0);return c.toDataURL('image/png').split(',')[1];})()`);
 p=await request(base+'/references',{name:'完整奖励弹窗结构参考.png',role:'structure',pageId,png:sourcePng});
 const ref=p.referencePlanning.references.at(-1);
 const referenceBoxes=boxes;
 const waitEnvelope=async(kind,index=0)=>{for(let n=0;n<300;n++){const found=envelopes.filter(e=>e.context.kind===kind)[index];if(found)return found;await delay(20);}assert.fail('未收到受控外部请求：'+kind+' '+index+'；'+await b?.evaluate(`document.body.innerText.slice(-2500)`));};
 const callback=async(e,result,status='completed',extra={})=>request(e.callback.url,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,response:'受控外部协议返回，不代表真实图片质量',source:{host:'local',interface:'controlled-complete-interface',responseId:e.requestId},result,...extra},{Authorization:'Bearer '+e.callback.token});
 await request(base+'/continuous-analysis',{pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}});const analysis=await waitEnvelope('reference-analysis');
 await callback(analysis,{projectId:id,pageId,inputDigest:analysis.context.inputDigest,rows:[{id:'C01',name:'弹窗底板',description:'完整弹窗底板和边框，排除领取奖励、金币 +100、确认、按钮、蒙层与外围',outputType:'透明PNG',englishName:'reward-panel'},{id:'C02',name:'确认按钮底板',description:'独立确认按钮美术底板，排除领取奖励、金币 +100、确认、蒙层与外围',outputType:'透明PNG',englishName:'confirm-button'}],ordinaryTexts:texts.map((content,i)=>({content,classification:i===1?'variable':'fixed',owner:'独立文字层'})),artworkTexts:[],completions:[],ambiguities:[],observations:['C01','C02'].map((componentId,i)=>({componentId,sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:referenceBoxes[i],includes:i?'确认按钮底板':'完整弹窗底板',excludes:'领取奖励、金币 +100、确认、外围背景及独立压暗蒙层',evidence:'受控结构观察；本测试不评价模型观察能力',observationMethod:'actual-image-review',status:'observed'}))});
 await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(id)});location.reload()`);await b.wait(`document.querySelector('#generation-button')?.disabled===false`);
 await b.wait(`!document.querySelector('#project-onboarding').hidden`);await b.evaluate(`document.querySelector('#project-onboarding-later').click()`);await b.wait(`document.querySelector('#project-onboarding').hidden`);
 const exportPixels=async()=>{
  await b.evaluate(`document.querySelector('#export-button').click()`);await b.wait(`document.querySelector('#export-generate')?.disabled===false`);await b.evaluate(`document.querySelector('#export-generate').click()`);await b.wait(`/导出已完成/.test(document.querySelector('#export-status').textContent)`);
  const result=await b.evaluate(`(async()=>{const img=document.querySelector('#export-files img');await img.decode();const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.drawImage(img,0,0);return {pixels:[...x.getImageData(0,0,640,480).data],links:[...document.querySelectorAll('#export-files a')].map(a=>a.href)};})()`);
  await b.evaluate(`document.querySelector('#export-back').click()`);await b.wait(`document.querySelector('#workflow-panel').hidden`);return result;
 };
 const before=await exportPixels();
 await b.evaluate(`document.querySelector('#generation-button').click()`);await b.wait(`!!document.querySelector('#continuous-text-dependency-2')`);
 await b.evaluate(`(()=>{const change=(id,value)=>{const n=document.querySelector(id);n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));};change('#continuous-coverage','full');change('#continuous-text-dependency-0','C01');change('#continuous-text-dependency-1','C01');change('#continuous-text-dependency-2','C02');})()`);
 assert.match(await b.evaluate(`document.querySelector('#continuous-coverage-summary').textContent`),/完整界面/);
 await b.wait(`document.querySelector('#continuous-create').disabled===false`);await b.evaluate(`document.querySelector('#continuous-create').click()`);
 const first=await waitEnvelope('component-generation');assert.equal(first.targetThreadId,componentThread);
 p=await request(base);const batch=p.sceneAssembly.batches[0];assert.equal(batch.confirmation.productionReview.coverage,'full');assert.deepEqual(batch.confirmation.authorization.texts.map(t=>t.content),texts);assert.deepEqual(batch.confirmation.authorization.members.map(m=>m.maxCalls),[1,1]);
 for(let i=0;i<2;i++){
  const e=await waitEnvelope('component-generation',i),executorId='controlled-component-'+i;
  await callback(e,{operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'外部委派工具受控替身'}},'running');
  await callback(e,{operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,evidence:'受控执行者读取冻结输入'},'running');
  if(i===0){
   await request(base+'/advance-assembly',{batchId:batch.id,enabled:false});
   await callback(e,undefined,'unknown',{error:'受控在途结果未知，保留原请求并核对'});
   const beforeCheck=await request(base),sent=envelopes.length;
   await request(base+'/task-recovery');await request(base+'/task-recovery');
   assert.deepEqual((await request(base)).pages,beforeCheck.pages);assert.equal(envelopes.length,sent,'未知原请求核对和暂停不新增派发');
   const result={taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId};
   await callback(e,result);const retained=await request(base),task=retained.componentGeneration.tasks[0];
   assert.equal(task.deferredApplication,true);assert.equal(task.binding??null,null);assert.deepEqual(retained.pages,beforeCheck.pages,'暂停在途交付只保全版本，画布保持');
   assert.equal(retained.versions.length,3);const versionId=task.deliveredVersionId;
   await callback(e,result);assert.equal((await request(base)).versions.length,3,'重传原回写不新增具体版本');
   await request(base+'/advance-assembly',{batchId:batch.id,enabled:true});const resumed=await request(base);
   assert.equal(resumed.componentGeneration.tasks[0].binding.versionId,versionId);assert.equal(resumed.versions.length,3,'恢复继续采用原具体版本');
  }else{
  await callback(e,{taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId});
  }
 }
 const closeout=await waitEnvelope('page-closeout');assert.equal(closeout.targetThreadId,componentThread);assert.deepEqual(closeout.context.texts.map(t=>t.content),texts);assert.equal(closeout.context.assets.length,2);assert.notEqual(closeout.context.assets[0].sha256,closeout.context.assets[1].sha256);
 const plan={observationMethod:'actual-image-review',sourceReferenceId:ref.id,sourceSha256:ref.sha256,pageDigest:closeout.context.pageDigest,evidence:'受控外部布局建议；随后必须实际浏览器绘制整屏核对',plan:{images:closeout.context.members.map((m,i)=>({componentId:m.componentId,instanceId:m.instanceId,versionId:m.versionId,referenceBBox:referenceBoxes[i],placement:imagePlacements[i],z:i+2,placeExisting:true,evidence:'固定奖励弹窗独立预期显示框'})),texts:closeout.context.texts.map((text,i)=>({textRef:text.textRef,placement:placements[i],style,z:i+4,evidence:'固定三条文字的独立显示框'}))}};
 await callback(closeout,{pageCloseout:plan});const review=await waitEnvelope('page-closeout',1);
 const state=await request(base+'/assembly-state/'+batch.id);assert.equal(state.status,'awaiting_layout_review');assert.equal(state.texts.filter(t=>t.status==='placed').length,3);
 // 刷新仍从正式画布读取，渲染和导出发生于浏览器；不向工程注入测试图层或审核状态。
 await b.evaluate('location.reload()');await b.wait(`document.querySelectorAll('#stage .instance').length===7`);
 const rendered=await exportPixels();let outside=0,inside=0;
 for(let y=0;y<480;y++)for(let x=0;x<640;x++){const i=(y*640+x)*4;if(rendered.pixels.slice(i,i+4).some((v,n)=>v!==before.pixels[i+n])){if(x>=120&&x<520&&y>=80&&y<380)inside++;else outside++;}}
 assert.equal(outside,0,'弹窗矩形外 RGBA 必须精确保留');assert.ok(inside>100000,'两件美术与文字应实际绘制');
 assert.deepEqual(rendered.pixels.slice((20*640+20)*4,(20*640+20)*4+4),[16,48,80,255],'外围底图叠加原独立半透明黑蒙层');
 assert.deepEqual(rendered.pixels.slice((300*640+230)*4,(300*640+230)*4+4),[230,152,32,255],'按钮覆盖底板，层级正确');
 p=await request(base);assert.deepEqual(p.pages[0].instances.filter(n=>n.type==='text').map(n=>[n.content,n.x,n.y,n.width,n.height]),texts.map((s,i)=>[s,...Object.values(placements[i])]));
 for(const original of preserved)assert.deepEqual(p.pages[0].instances.find(n=>n.id===original.id),original);
 await callback(review,{pageCloseout:{observationMethod:'actual-image-review',sourceReferenceId:ref.id,sourceSha256:ref.sha256,pageDigest:review.context.pageDigest,evidence:'已实际检查 Edge 整屏输出：两种独立美术、三条文字、前后层级、外围像素和压暗采样满足确定性预期；不评价真实模型质量',review:{status:'pass',reviewer:'受控样本实际浏览器绘制核对'}}});
 assert.equal((await request(base+'/assembly-state/'+batch.id)).status,'complete');
 const counts=[p.componentGeneration.tasks.length,p.versions.length,p.pages[0].instances.length,envelopes.length];await callback(closeout,{pageCloseout:plan});await request(base+'/advance-assembly',{batchId:batch.id});p=await request(base);assert.deepEqual([p.componentGeneration.tasks.length,p.versions.length,p.pages[0].instances.length,envelopes.length],counts);
 assert.equal(requests.filter(r=>r.method==='POST'&&r.path===base+'/continuous-create').length,1,'可见入口仅确认一次本批制作');
 await b.evaluate(`document.querySelector('#save-button').click()`);await b.wait(`/工程已保存/.test(document.querySelector('#notice').textContent)`);
 const saved=await request(base+'/open',{});live.server.closeAllConnections();await new Promise(r=>live.server.close(r));service=new ProjectService(projects);await service.open(id);await start();
 await b.call('Page.navigate',{url:live.origin});await b.wait(`document.querySelector('#projects button')?.textContent==='打开'`);await b.evaluate(`document.querySelector('#projects button').click()`);await b.wait(`document.querySelectorAll('#stage .instance').length===7`);const reopened=await request(base);assert.deepEqual(reopened.pages,saved.pages);assert.equal((await request(base+'/assembly-state/'+batch.id)).status,'complete');
 const delivered=await exportPixels();const link=name=>delivered.links.find(h=>h.endsWith('/'+name));assert.ok(link('preview.png'));assert.ok(link('layout.json'));assert.ok(link('project.layerscene.json'));
 const layout=JSON.parse(await get(link('layout.json'))),archive=JSON.parse(await get(link('project.layerscene.json'))),preview=await get(link('preview.png'));
 assert.equal(preview.readUInt32BE(16),640);assert.equal(preview.readUInt32BE(20),480);assert.deepEqual(layout.layers.map(n=>[n.id,n.versionId,n.content,n.x,n.y,n.width,n.height]),reopened.pages[0].instances.map(n=>[n.id,n.versionId,n.content,n.x,n.y,n.width,n.height]));
 const versions=reopened.componentGeneration.tasks.map(t=>t.binding.versionId);for(let i=0;i<2;i++)assert.deepEqual(await get(link('assets/'+versions[i]+'.png')),art[i]);
 const copy=(await request('/api/project-import',{archive},{},201)).project;assert.notEqual(copy.id,id);assert.deepEqual(copy.pages,reopened.pages);assert.equal(copy.conversationBindings.editing.current,null);assert.equal(copy.conversationBindings.planning.current,null);
 // 把原目录移入同一测试根的隔离位置，证明恢复读取不依赖旧绝对目录。
 await rename(join(projects,id),join(root,'source-offline'));
 const independent=new ProjectService(projects),restored=await independent.open(copy.id);assert.deepEqual(restored.pages,reopened.pages);for(let i=0;i<2;i++)assert.deepEqual(await independent.asset(copy.id,versions[i]),art[i]);
 const target=restored.pages[0].instances.find(n=>n.type==='text'&&n.content==='金币 +100');await request(`/api/projects/${copy.id}/text/${target.id}`,{pageId,content:'金币 +200'});await request(`/api/projects/${copy.id}/save`,{});const cold=new ProjectService(projects);assert.equal((await cold.open(copy.id)).pages[0].instances.find(n=>n.id===target.id).content,'金币 +200');assert.equal(saved.pages[0].instances.find(n=>n.id===target.id).content,'金币 +100');
 await request(`/api/projects/${copy.id}/advance-assembly`,{batchId:batch.id},{},409);assert.equal(envelopes.length,counts[3],'独立恢复副本不接管原请求和许可');
 if(process.env.WR06_EVIDENCE_DIRECTORY){const out=resolve(process.env.WR06_EVIDENCE_DIRECTORY);await mkdir(out,{recursive:true});await writeFile(join(out,'06-controlled-preview.png'),preview);await writeFile(join(out,'06-controlled-summary.json'),JSON.stringify({kind:'controlled-external-host-real-editor-service-and-browser',size:[640,480],imageCalls:0,componentVersions:versions,texts,outsidePixelDifferences:outside,preservedLayers:preserved.map(n=>n.id),originalProjectId:id,restoredProjectId:copy.id,originalPermissionReused:false},null,2));}
});

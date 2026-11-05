import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
const planning='00000000-0000-0000-0000-000000000141';
async function fixture(t,{probe}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-batch-readiness-')),service=new ProjectService(root),envelopes=[],proofs=new Map(),servers=[];
 const p=await service.create({name:'批量工程',width:512,height:512});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'native-project',name:'真实项目'});
 await service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'seed',evidence:'受控宿主身份',binding:{host:'local',projectId:'native-project',threadId:planning,title:'规划'}});
 const start=async(activeService=service)=>{
  const s=await startTestServer(()=>createEditorServer({root,service:activeService,codex:{routing:true,verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,connectionGeneration,checkedAt:new Date().toISOString(),status:'available'}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),checkCapabilities:probe??(async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]))),transport:{async submit(e){envelopes.push(e);return {receipt:'queued'};}},verifyIdentity:async({proof})=>proofs.get(proof)}}));servers.push(s.server);
  const token=(await(await fetch(s.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const r=await fetch(s.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {httpStatus:r.status,status:r.status,...await r.json()};};return {...s,call};
 };
 t.after(async()=>{for(const s of servers){s.closeAllConnections();await new Promise(r=>s.close(r));}await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:30});});
 return {root,service,p,envelopes,proofs,start,...await start(),base:`/api/projects/${p.id}/batch-readiness`};
}
test('批量总览只覆盖所选持续界面，去重页面版本且确认前零管理与业务',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),first=p.pages[0];
 await f.service.createPage(p.id,{name:'另一界面',width:512,height:512,operationId:'page-other',mode:'blank'});
 const same={...structuredClone(first),id:'same-interface-version'};p.pages.push(same);p.sceneRedesign={versions:[{sourcePage:{id:first.id},pageId:same.id}]};await f.service.save(p.id);
 const r=await f.call(f.base,{pageIds:[first.id,same.id,first.id]});assert.equal(r.status,200);assert.equal(r.batch.items.length,1);assert.deepEqual(r.batch.pageIds,[first.id,same.id]);assert.equal(r.batch.counts.create,1);assert.equal(r.batch.counts.associate,0);assert.equal(f.envelopes.length,0);
 assert.equal((await f.call(`${f.base}/${r.batch.id}/confirm`,{digest:r.batch.digest})).status,409);assert.equal(f.envelopes.length,0);
 const confirmed=await f.call(`${f.base}/${r.batch.id}/confirm`,{digest:r.batch.digest,confirmed:true});assert.equal(confirmed.status,200);assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].context.kind,'host-operation');
 assert.equal((await f.call(`${f.base}/${r.batch.id}/confirm`,{digest:r.batch.digest,confirmed:true})).status,200);assert.equal(f.envelopes.length,1);
});

async function complete(f,e,index,{status='completed'}={}){
 const auth={authorization:'Bearer '+e.management.token},claim=await f.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth),body={claimId:claim.claimId,inputDigest:e.management.inputDigest};
 if(status==='unknown'&&claim.request.kind==='threads.create')await f.call(e.management.url+'/begin-create',body,auth);
 if(status!=='completed')return f.call(e.management.url+'/result',{...body,status,error:'受控外部失败'},auth);
 if(claim.request.kind==='threads.create')await f.call(e.management.url+'/begin-create',body,auth);
 const threadId=claim.request.threadId??`00000000-0000-0000-0000-${String(index).padStart(12,'0')}`,proof='proof-'+index;
 f.proofs.set(proof,{operationId:claim.request.operationId,digest:claim.inputDigest,host:'local',projectId:'native-project',threadId});
 return f.call(e.management.url+'/result',{...body,status,result:{thread:{threadId,hostId:'local',projectId:'native-project',title:'界面编辑'+index,role:'editing',workspaceId:f.p.id,interfaceId:claim.request.interfaceId},evidence:{tool:claim.request.kind==='threads.create'?'create_thread':'list_threads',environment:'local'},toolResult:{threadId,hostId:'local'},proof}},auth);
}
async function pages(f,n){for(let i=1;i<n;i++)await f.service.createPage(f.p.id,{name:'界面'+i,width:512,height:512,operationId:'page-'+i});return f.service.current(f.p.id).pages.map(p=>p.id);}
test('十项中八项完成保留，失败和未知不进入显式范围，晚到不扩大且重开不重建',async t=>{
 const f=await fixture(t),ids=await pages(f,10),preview=await f.call(f.base,{pageIds:ids}),path=f.base+'/'+preview.batch.id;
 await Promise.all([f.call(path+'/confirm',{confirmed:true,digest:preview.batch.digest}),f.call(path+'/confirm',{confirmed:true,digest:preview.batch.digest})]);assert.equal(f.envelopes.length,10);
 for(let i=0;i<8;i++)assert.equal((await complete(f,f.envelopes[i],i+150)).state,'bound');
 await complete(f,f.envelopes[8],158,{status:'failed'});await complete(f,f.envelopes[9],159,{status:'unknown'});
 const r=await f.call(path);assert.equal(r.batch.counts.ready,8);assert.equal(r.batch.items[8].state,'failed');assert.equal(r.batch.items[9].state,'unknown');
 assert.equal((await f.call(path+'/scope',{confirmed:true,readyPageIds:ids})).status,409);
 const scope=await f.call(path+'/scope',{confirmed:true,readyPageIds:ids.slice(0,8)});assert.deepEqual(scope.batch.businessScope.readyPageIds,ids.slice(0,8));
 await complete(f,f.envelopes[9],159);const late=await f.call(path);assert.equal(late.batch.counts.ready,9);assert.deepEqual(late.batch.businessScope.readyPageIds,ids.slice(0,8));
 const cold=new ProjectService(f.root);await cold.open(f.p.id);const reopened=await f.start(cold);const restored=await reopened.call(path);assert.deepEqual(restored.batch.businessScope.readyPageIds,ids.slice(0,8));await reopened.call(path+'/confirm',{confirmed:true,digest:preview.batch.digest});assert.equal(f.envelopes.length,10);
 assert.equal(cold.current(f.p.id).componentGeneration?.tasks?.length??0,0);assert.equal(cold.current(f.p.id).referencePlanning?.approvals?.length??0,0);
});
test('范围版本变化后确认和就绪范围都要求重新核对，不能跨工程读取',async t=>{
 const f=await fixture(t),preview=await f.call(f.base,{pageIds:[f.p.pages[0].id]}),path=f.base+'/'+preview.batch.id;
 await f.service.addText(f.p.id,{content:'新成员'});assert.equal((await f.call(path+'/confirm',{confirmed:true,digest:preview.batch.digest})).status,409);assert.equal(f.envelopes.length,0);
 assert.equal((await f.call(path+'/scope',{confirmed:true,readyPageIds:preview.batch.pageIds})).status,409);
 const other=await f.service.create({name:'独立工程',width:512,height:512});assert.equal((await f.call(`/api/projects/${other.id}/batch-readiness/${preview.batch.id}`)).status,404);
});
async function directory(f,threads){
 const r=await f.call(`/api/projects/${f.p.id}/conversations/candidates`,{role:'editing',pageId:f.p.pages[0].id,operationId:'candidate-directory'}),e=f.envelopes.at(-1),auth={authorization:'Bearer '+e.management.token},c=await f.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},auth);
 await f.call(e.management.url+'/result',{claimId:c.claimId,inputDigest:e.management.inputDigest,status:'completed',result:{threads}},auth);return r;
}
test('混合复用、关联与创建数量准确，候选排他且已有创建仅核对原操作',async t=>{
 const f=await fixture(t),ids=await pages(f,3);await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',pageId:ids[0],operationId:'reuse-existing',evidence:'受控身份',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000142',title:'已有编辑'}});
 const threadId='00000000-0000-0000-0000-000000000143';await directory(f,[{threadId,hostId:'local',projectId:'native-project',title:'候选编辑'}]);
 const interfaceId=f.service.conversationState(f.p.id,{pageId:ids[1]}).interfaceId,r=await f.call(f.base,{pageIds:ids,choices:[{interfaceId,action:'associate',threadId}]}),path=f.base+'/'+r.batch.id;
 assert.deepEqual(r.batch.counts,{create:1,associate:1,reuse:1,ready:1});const before=f.envelopes.length;await f.call(path+'/confirm',{confirmed:true,digest:r.batch.digest});assert.equal(f.envelopes.length,before+2);
 assert.equal((await complete(f,f.envelopes[before],143)).state,'bound');assert.equal((await complete(f,f.envelopes[before+1],144)).state,'bound');assert.equal((await f.call(path)).batch.counts.ready,3);
});
test('结果待保存不算就绪，冷重开仅保存原结果且未知核对不领取新创建许可',async t=>{
 const f=await fixture(t),ids=await pages(f,2),r=await f.call(f.base,{pageIds:ids}),path=f.base+'/'+r.batch.id;
 await f.call(path+'/confirm',{confirmed:true,digest:r.batch.digest});const [first,second]=f.envelopes;
 const {rename,mkdir}=await import('node:fs/promises'),file=join(f.service.directory(f.p.id),'project.json'),held=file+'.held';await rename(file,held);await mkdir(file);
 assert.equal((await complete(f,first,145)).state,'pending-save');const pending=await f.call(path);assert.equal(pending.batch.items[0].state,'pending-save');assert.equal(pending.batch.items[0].ready,false);
 await rm(file,{recursive:true});await rename(held,file);const cold=new ProjectService(f.root);await cold.open(f.p.id);const reopened=await f.start(cold);assert.equal((await reopened.call(path)).batch.counts.ready,1);assert.equal(f.envelopes.length,2);
 await complete(f,second,146,{status:'unknown'});const query=await f.call(path+'/reconcile',{reconcile:true});assert.equal(query.batch.items[1].state,'processing');const originalCount=f.envelopes.length;await f.call(path+'/reconcile',{reconcile:true});assert.equal(f.envelopes.length,originalCount);assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,0);
});
test('明确重新核对确定失败项才可形成新准备，成功绑定复用且未知不能重建',async t=>{
 const f=await fixture(t),r=await f.call(f.base,{pageIds:[f.p.pages[0].id]}),path=f.base+'/'+r.batch.id;await f.call(path+'/confirm',{confirmed:true,digest:r.batch.digest});await complete(f,f.envelopes[0],147,{status:'failed'});await f.call(path);
 const next=await f.call(f.base,{pageIds:r.batch.pageIds,retryFailed:true});assert.notEqual(next.batch.id,r.batch.id);assert.equal(f.envelopes.length,1);await f.call(f.base+'/'+next.batch.id+'/confirm',{confirmed:true,digest:next.batch.digest});assert.equal(f.envelopes.length,2);await complete(f,f.envelopes[1],148,{status:'unknown'});await f.call(f.base+'/'+next.batch.id);
 assert.equal((await f.call(f.base,{pageIds:r.batch.pageIds,retryFailed:true})).status,409);assert.equal(f.envelopes.length,2);
});
test('真实界面批量草稿进入统一总览，手动选择就绪范围后返回并单独开始',async t=>{
 const f=await fixture(t),ids=await pages(f,2);await f.service.addText(f.p.id,{pageId:ids[0],content:'原目标'});const p=f.service.current(f.p.id),instance=p.pages[0].instances[0];
 const saved=await f.call(`/api/projects/${p.id}/pending-drafts`,{id:'batch-ui',role:'editing',operation:{path:'/api/codex/requests',input:{requestId:'batch-ui-original',text:'保留批量输入',context:{projectId:p.id,pageId:ids[0],instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}},scope:{pageIds:ids,selectedPageIds:ids,readyPageIds:[]}});assert.equal(saved.status,200);
 const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#conversation-button');await page.click('#pending-draft-continue-batch-ui');assert.ok(page.$('#pending-draft-batch-batch-ui'),'批量草稿可到达总览');await page.click('#pending-draft-batch-batch-ui');assert.equal(page.$('#batch-readiness-workbench').hidden,false);assert.match(page.$('#batch-readiness-counts').textContent,/创建 2 个/);assert.equal(page.document.activeElement.id,'batch-readiness-back');assert.equal(f.envelopes.length,0);
 await page.click('#batch-readiness-confirm');assert.equal(f.envelopes.length,2);await page.advanceTimers(30000);assert.match(page.$('#batch-readiness-status').textContent,/前台等待已到期.*原操作待核对/);await complete(f,f.envelopes[0],170);await complete(f,f.envelopes[1],171,{status:'unknown'});await page.click('#batch-readiness-refresh');
 assert.equal(page.$('#batch-readiness-page-'+ids[0]).disabled,false);page.$('#batch-readiness-scope').focus();page.$('#batch-readiness-workbench').onkeydown({key:'Tab',shiftKey:false,preventDefault(){}});assert.equal(page.document.activeElement.id,'batch-readiness-back');assert.equal(page.$('#batch-readiness-page-'+ids[1]).disabled,true);page.$('#batch-readiness-page-'+ids[0]).checked=true;await page.click('#batch-readiness-scope');assert.equal(page.$('#batch-readiness-workbench').hidden,true);assert.equal(page.document.activeElement.id,'pending-draft-review-batch-ui');assert.equal(f.envelopes.length,2);
 const ready=await f.call(`/api/projects/${p.id}/pending-drafts/batch-ui`);assert.deepEqual(ready.draft.scope.readyPageIds,[ids[0]]);assert.ok(ready.draft.batchReadinessId);await page.click('#pending-draft-review-batch-ui');assert.equal(f.envelopes.length,2);await page.click('#pending-draft-start-batch-ui');assert.equal(f.envelopes.length,3);assert.equal(f.envelopes[2].targetThreadId,'00000000-0000-0000-0000-000000000170');assert.equal(f.envelopes[2].text,'保留批量输入');
});
test('总览停止和到期结束前台等待，重开核对同一总览并保留输入与焦点',async t=>{
 const f=await fixture(t),ids=await pages(f,2),p=f.service.current(f.p.id);await f.call(`/api/projects/${p.id}/pending-drafts`,{id:'wait-ui',role:'editing',operation:{path:`/api/projects/${p.id}/batch-components/advance`,input:{batchId:'current-pages',reviewId:'original-review'}},scope:{pageIds:ids}});
 const page=await openEditorPage({origin:f.origin,projectId:p.id});t.after(()=>page.dispose());page.$('#codex-instruction').value='总览等待的原输入';await page.click('#conversation-button');await page.click('#pending-draft-continue-wait-ui');await page.click('#pending-draft-batch-wait-ui');const batches=await f.call(f.base),batch=batches.batches[0],path=f.base+'/'+batch.id;
 const gate=page.delayNextResponse({path:path+'/confirm'});let settled=false;const pending=page.click('#batch-readiness-confirm').then(()=>settled=true);await gate.arrived;await page.click('#batch-readiness-stop');await new Promise(r=>setTimeout(r,20));assert.equal(settled,true);assert.match(page.$('#batch-readiness-status').textContent,/停止.*原操作/);gate.release();await pending;await page.idle();assert.equal(f.envelopes.length,2);
 await page.click('#batch-readiness-back');assert.equal(page.$('#codex-instruction').value,'总览等待的原输入');await page.click('#pending-draft-batch-wait-ui');assert.equal((await f.call(f.base)).batches.length,1);await page.click('#batch-readiness-refresh');assert.equal(f.envelopes.length,2);
});
test('总览查询不会把变化后的聊天变成原确认目标，业务范围必须重新核对',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id;await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',pageId,operationId:'fixed-edit',evidence:'受控身份',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000180',title:'原编辑'}});
 const r=await f.call(f.base,{pageIds:[pageId]}),path=f.base+'/'+r.batch.id,old=f.service.conversationState(f.p.id,{pageId}).editing.current;await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',pageId,operationId:'changed-edit',previousBindingId:old.id,evidence:'受控接续',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000181',title:'新编辑'}});await f.call(path);
 assert.equal((await f.call(path+'/confirm',{confirmed:true,digest:r.batch.digest})).status,409);assert.equal(f.envelopes.length,0);
});

test('核对就绪范围期间来源变化时拒绝发布该范围',async t=>{
 let active=false,arrive,release;const arrived=new Promise(r=>arrive=r),gate=new Promise(r=>release=r),f=await fixture(t,{probe:async()=>{if(active){arrive();await gate;}return Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]));}}),pageId=f.p.pages[0].id;
 await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',pageId,operationId:'race-reuse',evidence:'受控身份',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000182',title:'编辑'}});const preview=await f.call(f.base,{pageIds:[pageId]}),path=f.base+'/'+preview.batch.id;active=true;
 const pending=f.call(path+'/scope',{confirmed:true,readyPageIds:[pageId]});await arrived;await f.service.addText(f.p.id,{pageId,content:'核对期间的新成员'});release();assert.equal((await pending).status,409);assert.equal((await f.call(path)).batch.businessScope,null);
});
test('停止旧总览等待后重新核对，迟到页面响应不能替换新总览',async t=>{
 const f=await fixture(t),ids=await pages(f,2);await f.call(`/api/projects/${f.p.id}/pending-drafts`,{id:'late-ui',role:'editing',operation:{path:`/api/projects/${f.p.id}/batch-components/advance`,input:{batchId:'current-pages',reviewId:'original-review'}},scope:{pageIds:ids}});const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#conversation-button');await page.click('#pending-draft-continue-late-ui');await page.click('#pending-draft-batch-late-ui');const batch=(await f.call(f.base)).batches[0];
 const gate=page.delayNextResponse({path:f.base+'/'+batch.id+'/confirm'}),pending=page.click('#batch-readiness-confirm');await gate.arrived;await page.click('#batch-readiness-stop');await page.click('#batch-readiness-retry');assert.match(page.$('#batch-readiness-counts').textContent,/创建 0 个/);gate.release();await pending;await page.idle();assert.match(page.$('#batch-readiness-counts').textContent,/创建 0 个/);assert.equal(f.envelopes.length,2);
});
async function productionReview(f){
 const {readFile}=await import('node:fs/promises'),ids=await pages(f,2),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),base=`/api/projects/${f.p.id}`;
 for(const pageId of ids)assert.equal((await f.call(base+'/references',{pageId,name:'当前原图.png',role:'structure',png:png.toString('base64')})).status,200);
 assert.equal((await f.call(base+'/batch-components/analyze',{batchId:'current-pages',mode:'original',itemIds:ids})).status,200);
 for(let n=0;n<100&&f.envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2);
 for(const e of f.envelopes){for(const operation of ['execution-claim','execution-start']){const claimed=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'running',result:{operation,executorId:'worker-'+e.requestId,capacity:1,coordinatorThreadId:e.targetThreadId,evidence:'受控外部执行者已就绪，仅验证协议'}},{authorization:'Bearer '+e.callback.token});assert.equal(claimed.httpStatus,200,claimed.error);}const ref=e.context.references.find(r=>r.id===e.context.visualBasis.referenceId),result={projectId:f.p.id,pageId:e.context.pageId,inputDigest:e.context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[],observations:[{componentId:'C01',sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,Math.min(80,ref.width),Math.min(48,ref.height)],includes:'底板',excludes:'领取',evidence:'受控观察边界',observationMethod:'actual-image-review',status:'observed'}]};const returned=await f.call(`/api/planning-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'completed',response:'受控观察',source:{host:'local',interface:'test',responseId:e.requestId},result},{authorization:'Bearer '+e.callback.token});assert.equal(returned.httpStatus,200,returned.error);}
 assert.equal((await f.call(base+'/batch-components/settings',{batchId:'current-pages',settings:{maxCallsPerComponent:1,stopCondition:'合格即停，未知核对原请求'},overrides:{}})).status,200);
 const review=await f.call(base+'/batch-components/review',{batchId:'current-pages',itemIds:ids});assert.equal(review.status,200,review.error);return {ids,review:review.review,base};
}
test('正式批量制作HTTP必须经过独立总览与显式就绪范围，界面入口先准备不业务',async t=>{
 const f=await fixture(t),{ids,review,base}=await productionReview(f);assert.equal((await f.call(base+'/batch-components/approve',{batchId:'current-pages',reviewId:review.id,reviewDigest:review.digest,confirmed:true})).status,200);
 const direct=await f.call(base+'/batch-components/advance',{batchId:'current-pages',reviewId:review.id});assert.equal(direct.status,409);assert.match(direct.error,/总览/);assert.equal(f.envelopes.length,2);
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#generation-button');page.$('#production-scope').value='batch';await page.$('#production-scope').onchange();await page.click('#batch-component-advance');assert.equal(page.$('#batch-readiness-workbench').hidden,false);assert.match(page.$('#batch-readiness-counts').textContent,/创建 2 个/);assert.equal(f.envelopes.length,2);
 const drafts=await f.call(base+'/pending-drafts');assert.deepEqual(drafts.drafts[0].scope.selectedPageIds,ids);assert.equal(drafts.drafts[0].requestId,undefined);
 const draft=drafts.drafts[0],approvals=f.service.current(f.p.id).referencePlanning.approvals.map(a=>({id:a.id,maxCalls:a.maxCalls}));await page.click('#batch-readiness-confirm');assert.equal(f.envelopes.length,4);await complete(f,f.envelopes[2],190);await complete(f,f.envelopes[3],191,{status:'unknown'});await page.click('#batch-readiness-refresh');page.$('#batch-readiness-page-'+ids[0]).checked=true;await page.click('#batch-readiness-scope');await page.click('#pending-draft-review-'+draft.id);assert.equal(f.envelopes.length,4);await page.click('#pending-draft-start-'+draft.id);
 for(let n=0;n<100&&f.envelopes.length<5;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,5);assert.equal(f.envelopes[4].context.pageId,ids[0]);assert.equal(f.envelopes[4].targetThreadId,'00000000-0000-0000-0000-000000000190');assert.equal(f.envelopes[4].context.kind,'component-generation');assert.deepEqual(f.service.current(f.p.id).referencePlanning.approvals.map(a=>({id:a.id,maxCalls:a.maxCalls})),approvals);
 const submitted=await f.call(base+'/pending-drafts/'+draft.id);assert.deepEqual(submitted.draft.operation.input,draft.operation.input);assert.deepEqual(submitted.draft.scope.readyPageIds,[ids[0]]);

});

test('批量分析仅使用规划聊天，不要求准备编辑聊天且不建立批量准备总览',async t=>{
 const f=await fixture(t),ids=await pages(f,2),{readFile}=await import('node:fs/promises'),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),base=`/api/projects/${f.p.id}`;
 for(const pageId of ids)await f.call(base+'/references',{pageId,name:'分析原图.png',role:'structure',png:png.toString('base64')});const result=await f.call(base+'/batch-components/analyze',{batchId:'current-pages',mode:'original',itemIds:ids});assert.equal(result.httpStatus,200);
 for(let n=0;n<100&&f.envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2);assert.ok(f.envelopes.every(e=>e.targetThreadId===planning&&e.context.kind==='reference-analysis'));assert.equal((await f.call(f.base)).batches.length,0);assert.ok(f.service.conversationState(f.p.id).interfaces.every(i=>!i.editing.current&&!i.editing.creations.length));
});
test('确认前单项准备改变同一界面目标时要求重审，不把新创建许可转给既有原操作',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id,r=await f.call(f.base,{pageIds:[pageId]}),path=f.base+'/'+r.batch.id;await f.call(`/api/projects/${f.p.id}/conversations/ensure`,{operationId:'separate-preparation',role:'editing',pageId,confirmed:true});assert.equal(f.envelopes.length,1);
 const confirmed=await f.call(path+'/confirm',{confirmed:true,digest:r.batch.digest});assert.equal(confirmed.status,409);assert.match(confirmed.error,/重新核对/);assert.equal(f.envelopes.length,1);
});

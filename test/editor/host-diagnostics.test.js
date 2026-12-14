import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {comparisonReview} from '../../test-support/visual-review.js';

async function fixture(t,{delivery,ioTimeoutMs,submit}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-host-diagnostic-')),service=new ProjectService(root),envelopes=[],proofs=new Map(),p=await service.create({name:'宿主准备工程',width:256,height:256});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'native-project',name:'宿主工程'});
 for(const [role,threadId] of [['planning','00000000-0000-0000-0000-000000000151'],['editing','00000000-0000-0000-0000-000000000152']])await service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'bind-'+role,evidence:'受控原生身份',binding:{host:'local',projectId:'native-project',threadId,title:role}});
 await service.addText(p.id,{content:'领取'});
 const running=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:join(root,'.private')},codex:{routing:true,hostDiagnosticTimeoutMs:ioTimeoutMs,transport:{async submit(e){envelopes.push(e);if(delivery)throw Object.assign(new Error('受控宿主投递失败'),{delivery});return submit?submit(e):{}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',checkedAt:new Date().toISOString(),connectionGeneration}),verifyHostProbe:async({challenge})=>proofs.get(challenge.operationId)}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:30});});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(new URL(path,running.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json(),httpStatus:r.status};};
 return {...running,root,p,service,envelopes,proofs,call,base:`/api/projects/${p.id}`};
}
function callback(envelope){return envelope.callback;}
async function confirmProbe(f,envelope){const {url,token}=callback(envelope);return f.call(url,{operationId:envelope.diagnostic.operationId,digest:envelope.diagnostic.digest,capabilities:{imageGeneration:{status:'verified'}}},{Authorization:'Bearer '+token});}
async function finishImageProbe(f,envelope){
 f.proofs.set(envelope.diagnostic.operationId,{status:'verified',files:envelope.diagnostic.files.map(file=>({...file,readable:true})),viewedImages:envelope.diagnostic.images,catalog:{tools:[{name:'image_gen__imagegen'},{name:'view_image'}]}});
 assert.equal((await confirmProbe(f,envelope)).operation.state,'verified');
}
async function waitForEnvelope(f,index){
 const deadline=Date.now()+30000;
 while(!f.envelopes[index]&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
 assert.ok(f.envelopes[index],`等待第 ${index+1} 条受控投递超时`);
 return f.envelopes[index];
}

test('一次准备自动投递只读宿主诊断，真实命令证据通过后续交原任务，回写自报能力不生效',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),page=p.pages[0],instance=page.instances[0],base=f.base+'/pending-drafts/original-edit';
 await f.call(f.base+'/pending-drafts',{id:'original-edit',role:'editing',operation:{path:'/api/codex/requests',input:{text:'将领取改为立即领取',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}}});
 const review=await f.call(base+'/review',{confirmed:true});assert.equal((await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision})).draft.stage,'preparing');assert.equal(f.envelopes.length,1);const e=f.envelopes[0];assert.equal(e.context.kind,'host-diagnostic');assert.equal(e.targetThreadId,'00000000-0000-0000-0000-000000000152');
 assert.equal((await confirmProbe(f,e)).operation.state,'pending-native');let checked=await f.call(f.base+'/conversations/preflight',{role:'editing',pageId:page.id});assert.equal(checked.ready,false);assert.equal(checked.checks.find(c=>c.capability==='fileAccess').status,'unverified');
 f.proofs.set(e.diagnostic.operationId,{status:'verified',files:await Promise.all(e.diagnostic.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true}))),nativeEvidence:{itemId:'controlled-native-command'}});
 await f.call(f.base+'/conversations/diagnostics/'+e.diagnostic.operationId);const sent=await f.call(base);assert.equal(sent.draft.stage,'submitted');for(let n=0;n<100&&f.envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].text,'将领取改为立即领取');assert.equal(f.envelopes[1].targetThreadId,e.targetThreadId);
 checked=await f.call(f.base+'/conversations/preflight',{role:'editing',pageId:page.id,imageGeneration:true});assert.equal(checked.ready,false);assert.equal(checked.checks.find(c=>c.capability==='imageGeneration').status,'unverified');await f.call(base);assert.equal(f.envelopes.length,2);
});

test('固定本机诊断只输出公开文件证据，凭据留在进程内且不执行信封代码',async t=>{
 const {createQueueTransport}=await import('../../src/bridge/queue-transport.js'),{writeFile,mkdir}=await import('node:fs/promises'),{createServer}=await import('node:http'),root=await mkdtemp(join(tmpdir(),'ls-diagnostic-queue-'));t.after(()=>rm(root,{recursive:true,force:true}));
 let callbacks=0;const server=createServer((req,res)=>{assert.equal(req.headers.authorization,'Bearer private-diagnostic-token');callbacks++;res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const script=join(root,'queue.mjs'),messages=join(root,'messages'),sample=join(root,'read-only.txt');await mkdir(messages);await writeFile(sample,'abc');await writeFile(script,"process.stdout.write('accepted-file');");
 const files=[{path:sample,sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'}],transport=createQueueTransport({executable:process.execPath,prefixArgs:[script],messageDirectory:messages}),envelope={requestId:'original-probe',targetThreadId:'00000000-0000-0000-0000-000000000152',text:'限定只读诊断',context:{kind:'host-diagnostic'},diagnostic:{executionProtocol:'local-runner-v1',operationId:'original-probe',digest:'original-digest',files,images:[],expiresAt:Date.now()+60000,code:'throw Error("信封代码不得执行")'},callback:{url:`http://127.0.0.1:${server.address().port}/api/host/diagnostics/original-probe/result`,token:'private-diagnostic-token'}};
 const receipt=await transport.submit(envelope),execution=receipt.diagnosticMessage;assert.ok(execution.runner?.sha256,'冻结固定runner身份');assert.equal(execution.executionProtocol,'local-runner-v1');assert.equal(JSON.stringify(receipt).includes('private-diagnostic-token'),false);assert.equal(execution.code.includes('AsyncFunction'),false);assert.equal(execution.code.includes('base64'),false);
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util'),execute=promisify(execFile),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor,output=[],run=()=>new AsyncFunction('tools','text','image','ALL_TOOLS',execution.code)({exec_command:async({cmd})=>{const {stdout}=await execute(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});return {output:stdout};}},value=>output.push(value),()=>{},[]);
 await run();assert.equal(callbacks,1);assert.deepEqual(JSON.parse(output.at(-1)),{operationId:'original-probe',digest:'original-digest',files:files.map(f=>({...f,readable:true}))});assert.equal(JSON.stringify(output).includes('private-diagnostic-token'),false);
 const bytes=await readFile(execution.path);await writeFile(execution.path,Buffer.concat([bytes,Buffer.from('\n')]));await assert.rejects(run(),/诊断信封摘要不符/);assert.equal(callbacks,1,'改动信封无法回写');
});

test('准备确认后关闭画布仍由服务在宿主诊断成功后续交原任务',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),page=p.pages[0],instance=page.instances[0],base=f.base+'/pending-drafts/background-edit';
 await f.call(f.base+'/pending-drafts',{id:'background-edit',role:'editing',operation:{path:'/api/codex/requests',input:{text:'后台完成原修改',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}}});
 const review=await f.call(base+'/review',{confirmed:true});await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const e=f.envelopes[0];f.proofs.set(e.diagnostic.operationId,{status:'verified',files:e.diagnostic.files.map(file=>({...file,readable:true})),nativeEvidence:{itemId:'controlled-completed-native-command'}});assert.equal((await confirmProbe(f,e)).operation.state,'verified');
 for(let n=0;n<200&&f.envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2,'已确认任务在宿主准备成功后自动续交，不依赖画布继续轮询');assert.equal(f.envelopes[1].text,'后台完成原修改');
});

test('视觉准备从原任务嵌套context冻结真实原图，包含图片指纹和实际查看代码',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=await f.call(f.base+'/references',{pageId,name:'代表页原图.png',role:'structure',png:png.toString('base64')});const ref=p.referencePlanning.references[0];p=await f.call(f.base+'/visual-input',{pageId,width:256,height:256,functions:'保留当前按钮',visualRequirements:'温暖木质',structureReferenceId:ref.id});assert.equal(p.status,200,p.error);p=await f.call(f.base+'/approve-visual',{scope:'当前代表页一份视觉稿',maxCalls:1,stopCondition:'取得一稿即停',actor:'user',purpose:'validation',authorizationEvidence:'受控边界，不调用图片',inputDigest:p.visualDrafts.input.digest});
 const base=f.base+'/pending-drafts/image-context';await f.call(f.base+'/pending-drafts',{id:'image-context',role:'planning',operation:{path:'/api/visual-codex/requests',input:{text:'保留原图布局并换风格',context:{projectId:f.p.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals[0].id}}}});const review=await f.call(base+'/review',{confirmed:true});await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});
 const e=f.envelopes[0];assert.equal(e.context.kind,'host-diagnostic');assert.ok(e.diagnostic.files.some(file=>file.path===ref.path&&file.sha256===ref.sha256),'原任务的原图必须进入实际宿主读取范围');assert.ok(e.diagnostic.images.includes(ref.path),'冻结当前原图供公开代码实际查看');
 const proof={status:'verified',files:e.diagnostic.files.map(file=>({...file,readable:true})),catalog:{operationId:e.diagnostic.operationId,digest:e.diagnostic.digest,tools:[{name:'image_gen__imagegen',description:'实际工具目录契约'},{name:'view_image',description:'实际图片读取契约'}]},viewedImages:[],nativeEvidence:{itemId:'controlled-native-image-probe'}};f.proofs.set(e.diagnostic.operationId,proof);
 assert.equal((await confirmProbe(f,e)).operation.state,'pending-native','只有文件与目录证据时，仍须等待实际原图读取');assert.equal((await f.call(f.base+'/conversations/preflight',{role:'planning',pageId,kind:'visual-draft'})).ready,false);
 f.proofs.set(e.diagnostic.operationId,{...proof,viewedImages:[ref.path]});assert.equal((await confirmProbe(f,e)).operation.state,'verified');const checked=await f.call(f.base+'/conversations/preflight',{role:'planning',pageId,kind:'visual-draft'});assert.equal(checked.ready,true);assert.equal(checked.checks.find(check=>check.capability==='imageRead').status,'verified');
});

test('单实例修订先核对本次批准的原图，读图成功后同一原请求可以提交',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id,png=solidPng();
 let p=await f.call(f.base+'/import',{pageId,name:'选中的底板',png:png.toString('base64')});
 const selected=p.pages[0].instances.find(n=>n.type==='image');
 p=await f.call(f.base+'/import',{pageId,name:'另一个底板',png:png.toString('base64')});
 const other=p.pages[0].instances.find(n=>n.type==='image'&&n.id!==selected.id);
 const requirements='只加厚选中底板的边框';
 const proposal=await f.call(f.base+'/revision-proposal',{pageId,instanceId:selected.id,requirements,maxCalls:1,stopCondition:'收到首份返回即停止'});
 assert.equal(proposal.status,200,proposal.error);
 const approval=await f.call(f.base+'/approve-revision',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'明确批准该实例一次'});
 assert.equal(approval.status,200,approval.error);
 const context={projectId:p.id,pageId,instanceId:selected.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1};
 const kind='component-generation',role='editing',diagnostics=f.base+'/conversations/diagnostics';
 const otherPath=join(f.root,p.id,'assets',other.versionId+'.png'),sha256=createHash('sha256').update(png).digest('hex');
 await f.call(diagnostics,{confirmed:true,role,context:{kind,pageId,source:{path:otherPath,sha256}}});
 await finishImageProbe(f,f.envelopes[0]);
 const binding=await f.call('/api/component-codex/binding'),input={requestId:'original-component-revision',text:requirements,context};
 const submit=()=>f.call('/api/component-codex/requests',input,{'X-LayerScene-Session':binding.sessionToken});
 assert.equal((await submit()).status,409);
 assert.equal((await f.call(f.base)).componentGeneration.tasks.length,0,'缺少原图宿主读取证据时不占用批准');
 const check=extra=>f.call(f.base+'/conversations/preflight',{role,kind,...context,...extra});
 const projectFiles=manifest=>manifest.files.filter(file=>file.source==='project').map(({path,sha256})=>({path,sha256}));
 const source=join(f.root,p.id,'assets',selected.versionId+'.png');
 const waiting=await check();
 assert.equal(waiting.ready,false);
 assert.deepEqual(projectFiles(waiting.artifacts),[{path:source,sha256}]);
 assert.deepEqual(projectFiles((await check({source:{path:otherPath,sha256}})).artifacts),[{path:source,sha256}]);
 assert.equal((await check({listDigest:'另一个清单摘要'})).checks.find(c=>c.id==='artifacts').status,'blocked');
 const wrong={...context,instanceId:other.id};
 const invalid=await check(wrong);
 assert.equal(invalid.checks.find(c=>c.id==='artifacts').status,'blocked');
 assert.deepEqual(projectFiles(invalid.artifacts),[]);
 const wrongProbe=await f.call(diagnostics,{confirmed:true,role,context:{kind,...wrong}});
 assert.equal(wrongProbe.httpStatus,409);
 assert.match(wrongProbe.error,/局部批准的对象已变化/);
 assert.equal(f.envelopes.length,1);
 const draft=f.base+'/pending-drafts/component-revision';
 await f.call(f.base+'/pending-drafts',{id:'component-revision',role,operation:{path:'/api/component-codex/requests',input}});
 const review=await f.call(draft+'/review',{confirmed:true});
 assert.equal((await f.call(draft+'/prepare-start',{confirmed:true,revision:review.draft.revision})).draft.stage,'preparing');
 assert.deepEqual(f.envelopes[1].diagnostic.images,[source]);
 await finishImageProbe(f,f.envelopes[1]);
 assert.equal((await check()).ready,true);
 const envelope=await waitForEnvelope(f,2);
 assert.equal(f.envelopes.length,3);
 assert.equal(envelope.requestId,input.requestId);
 assert.deepEqual(projectFiles(envelope.context.artifactManifest),[{path:source,sha256}]);
 assert.equal((await f.call(f.base)).componentGeneration.tasks.length,1);
});

test('备份恢复后单实例范围预检、只读诊断与确认提交使用副本内选中版本',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id,png=solidPng(),sha256=createHash('sha256').update(png).digest('hex');
 let original=await f.call(f.base+'/import',{pageId,name:'选中的底板',png:png.toString('base64')});
 const selected=original.pages[0].instances.find(n=>n.type==='image');
 original=await f.call(f.base+'/import',{pageId,name:'同摘要的另一底板',png:png.toString('base64')});
 const other=original.pages[0].instances.find(n=>n.type==='image'&&n.id!==selected.id);
 const request={pageId,instanceId:selected.id,requirements:'只加厚选中底板的边框',maxCalls:1,stopCondition:'收到首份返回即停止'};
 const {status:historicalStatus,httpStatus:historicalHttpStatus,...historical}=await f.call(f.base+'/revision-proposal',request);assert.equal(historicalHttpStatus,200,historical.error);
 const {status:backupStatus,httpStatus:backupHttpStatus,...archive}=await f.call(f.base+'/backup',{});assert.equal(backupHttpStatus,200,archive.error);
 const restored=await f.call('/api/project-import',{archive});assert.equal(restored.httpStatus,201,restored.error);
 const id=restored.project.id,base='/api/projects/'+id;
 assert.notEqual(id,f.p.id);
 await f.service.selectCodexProject(id,{actor:'user',host:'local',projectId:'native-project',name:'副本宿主工程'});
 await f.service.bindConversation(id,{actor:'user',role:'editing',pageId,operationId:'bind-restored-editing',evidence:'受控副本身份',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000153',title:'副本编辑'}});
 const proposal=await f.call(base+'/revision-proposal',request);assert.equal(proposal.httpStatus,200,proposal.error);
 assert.equal((await f.call(base+'/open',{})).httpStatus,200);
 const source=join(f.root,id,'assets',selected.versionId+'.png'),otherPath=join(f.root,id,'assets',other.versionId+'.png');
 const role='editing',kind='component-generation',diagnostics=base+'/conversations/diagnostics';
 const scope={projectId:id,pageId,instanceId:selected.id,kind,proposalId:proposal.id,proposalDigest:proposal.digest};
 const check=context=>f.call(base+'/conversations/preflight',{role,...context});
 const probe=context=>f.call(diagnostics,{confirmed:true,role,context});
 const projectFiles=manifest=>manifest.files.filter(file=>file.source==='project').map(({path,sha256})=>({path,sha256}));
 const pending=await check({...scope,instanceId:undefined,source:proposal.source});
 assert.equal(pending.checks.find(c=>c.id==='artifacts').status,'ready',JSON.stringify(pending.checks.find(c=>c.id==='artifacts')));
 assert.deepEqual(projectFiles(pending.artifacts),[{path:source,sha256}]);
 assert.deepEqual(projectFiles((await check({...scope,source:{path:otherPath,sha256}})).artifacts),[{path:source,sha256}]);
 const wrong=await check({...scope,instanceId:other.id});
 assert.equal(wrong.checks.find(c=>c.id==='artifacts').status,'blocked');
 assert.deepEqual(projectFiles(wrong.artifacts),[]);
 assert.equal((await probe({...scope,proposalId:historical.id,proposalDigest:historical.digest})).httpStatus,409);
 assert.equal((await probe({...scope,proposalDigest:'另一个范围摘要'})).httpStatus,409);
 const verifyProposal=p=>f.call(base+'/approve-revision',{proposalId:p.id,digest:p.digest,actor:'user',evidence:'受控测试批准副本选中版本一次'});
 assert.equal((await verifyProposal(historical)).httpStatus,409);
 await writeFile(source,Buffer.from('当前文件已变化'));
 assert.equal((await verifyProposal(proposal)).httpStatus,409);
 assert.equal((await probe(scope)).httpStatus,409);
 await writeFile(source,png);
 assert.equal(f.envelopes.length,0);
 assert.equal((await probe(scope)).httpStatus,200);
 assert.deepEqual(f.envelopes[0].diagnostic.images,[source]);
 await finishImageProbe(f,f.envelopes[0]);
 const unapproved=await f.call(base);
 assert.deepEqual(unapproved.componentGeneration.revisionApprovals??[],[]);
 assert.deepEqual(unapproved.componentGeneration.tasks,[]);
 const approval=await verifyProposal(proposal);assert.equal(approval.httpStatus,200,approval.error);
 const approvedContext={projectId:id,pageId,instanceId:selected.id,componentId:proposal.row.id,approvalId:approval.id,maxCalls:1};
 assert.equal((await check({kind,...approvedContext})).ready,true);
 const binding=await f.call('/api/component-codex/binding'),input={requestId:'restored-component-revision',text:request.requirements,context:approvedContext};
 const submit=()=>f.call('/api/component-codex/requests',input,{'X-LayerScene-Session':binding.sessionToken});
 await writeFile(source,Buffer.from('当前文件已变化'));
 assert.equal((await submit()).httpStatus,409);
 assert.equal((await f.call(base)).componentGeneration.tasks.length,0);
 assert.equal(f.envelopes.length,1);
 await writeFile(source,png);
 const submitted=await submit();assert.equal(submitted.httpStatus,202,submitted.error);
 const envelope=await waitForEnvelope(f,1);
 assert.equal(envelope.requestId,input.requestId);
 assert.deepEqual(projectFiles(envelope.context.artifactManifest),[{path:source,sha256}]);
 assert.equal(envelope.context.source.path,source);
 const saved=(await f.call(base)).componentGeneration;
 assert.equal(saved.tasks.length,1);
 assert.deepEqual(saved.revisionProposals[0],historical);
});

test('候选圈选的宿主预检、只读准备和原业务提交使用同一原图与显式风格资料',async t=>{
 const f=await fixture(t),pageId=f.p.pages[0].id,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const role='planning',kind='visual-draft',requirements={pageId,width:256,height:256,functions:'保留当前按钮与文字',visualRequirements:'温暖木质'};
 const budget={scope:'本页一份',maxCalls:1,stopCondition:'取得一稿即停',actor:'user',purpose:'validation',authorizationEvidence:'受控边界'};
 await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role,context:{kind,pageId}});
 await finishImageProbe(f,f.envelopes[0]);
 let p=await f.call(f.base+'/visual-input',requirements);
 p=await f.call(f.base+'/approve-visual',{...budget,inputDigest:p.visualDrafts.input.digest});
 const binding=await f.call('/api/visual-codex/binding');
 const result=await f.call('/api/visual-codex/requests',{requestId:'create-style-source',text:'生成一份已有视觉版本',context:{projectId:p.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:p.visualDrafts.approvals.at(-1).id}},{'X-LayerScene-Session':binding.sessionToken});
 assert.equal(result.httpStatus,202,result.error);
 const first=await waitForEnvelope(f,1),c=first.context,callbackPath='/api/visual-codex/callback/'+first.requestId;
 const sendResult=(status,result,extra)=>f.call(callbackPath,{requestId:first.requestId,targetThreadId:first.targetThreadId,status,result,...extra},{Authorization:'Bearer '+first.callback.token});
 const executor={coordinatorThreadId:first.targetThreadId,executorId:'controlled-style-source',capacity:1,evidence:'受控执行边界'};
 assert.equal((await sendResult('running',{...executor,operation:'execution-claim'})).application.executionGranted,true);
 assert.equal((await sendResult('running',{...executor,operation:'execution-start'})).status,'running');
 const claimed=await sendResult('running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
 assert.equal(claimed.application?.dispatchGranted,true,claimed.error);
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),raw=Buffer.from(JSON.stringify({png:png.toString('base64')}));
 await writeFile(c.storage.rawResultPath,raw);
 const completed=await sendResult('completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/png',encoding:'base64',sha256:sha(png)}},{response:'受控返回',source:{host:first.conversation.hostId,interface:'image boundary',responseId:first.requestId}});
 assert.equal(completed.httpStatus,200,completed.error);
 const candidate=(await f.call(f.base)).visualDrafts.candidates[0];
 assert.equal((await f.call(f.base+'/select-visual',{pageId,candidateId:candidate.id,review:comparisonReview(candidate),inputDigest:c.inputDigest,actor:'user',confirmationEvidence:'明确采用受控原稿'})).httpStatus,200);
 const {style}=await f.call(f.base+'/save-style',{operationId:'preserve-wood-style',pageId,candidateId:candidate.id,name:'木质奖励',rules:{palette:'暖金与木棕',shape:'圆角厚边框',material:'木材磨砂'}});
 p=await f.call(f.base+'/references',{pageId,name:'当前界面旧截图.png',role:'structure',png:solidPng().toString('base64')});
 const old=p.referencePlanning.references.find(ref=>ref.name==='当前界面旧截图.png');
 p=await f.call(f.base+'/references',{name:'局部组件参考.png',role:'style',png:png.toString('base64')});
 const explicit=p.referencePlanning.references.find(ref=>ref.name==='局部组件参考.png');
 p=await f.call(f.base+'/visual-input',{...requirements,structureReferenceId:old.id,savedStyleId:style.id,detailTarget:{kind:'region',sourceCandidateId:candidate.id,description:'只改变中心按钮底板',region:{x:20,y:30,width:70,height:40}},referenceBindings:[{referenceId:explicit.id,purpose:'component',scope:'矩形内的按钮底板'}]});
 assert.equal(p.status,200,p.error);
 const frozen=p.visualDrafts.input.savedStyle;
 assert.equal(frozen.libraryDigest,style.digest);
 assert.equal(frozen.references[0].sha256,style.references[0].sha256);
 const stylePath=join(f.root,p.id,frozen.references[0].file);
 assert.deepEqual(await readFile(stylePath),png);
 assert.equal(p.visualDrafts.input.structureReference,undefined);
 assert.equal(p.visualDrafts.input.detailTarget.source.sha256,candidate.sha256);
 assert.notEqual(candidate.sha256,old.sha256);
 const inputDigest=p.visualDrafts.input.digest;
 p=await f.call(f.base+'/approve-visual',{...budget,scope:'仅中心按钮底板',inputDigest});
 assert.equal(p.status,200,p.error);
 const context={projectId:p.id,pageId,inputDigest,approvalId:p.visualDrafts.approvals.at(-1).id};
 const check=async input=>f.call(f.base+'/conversations/preflight',{role,kind,...input});
 const projectFiles=manifest=>manifest.files.filter(f=>f.source==='project').map(f=>f.path).sort();
 const expected=[candidate.path,explicit.path,stylePath].sort();
 assert.deepEqual(projectFiles((await check(context)).artifacts),expected);
 assert.deepEqual(projectFiles((await check({...context,inputDigest:'另一个输入摘要'})).artifacts),[]);
 const foreign={...context,projectId:'另一个工程'},foreignCheck=await check(foreign);
 assert.deepEqual(projectFiles(foreignCheck.artifacts),[]);
 assert.equal(foreignCheck.checks.find(c=>c.id==='artifacts').status,'blocked');
 const foreignProbe=await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role,context:{kind,...foreign}});
 assert.equal(foreignProbe.httpStatus,409);
 assert.match(foreignProbe.error,/来源工程与当前任务不符/);
 await writeFile(stylePath,solidPng());
 const changed=await check(context);
 assert.equal(changed.checks.find(c=>c.id==='artifacts').status,'blocked');
 const changedProbe=await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role,context:{kind,...context}});
 assert.equal(changedProbe.httpStatus,409);
 assert.match(changedProbe.error,/风格图片摘要或尺寸不符/);
 assert.equal(f.envelopes.length,2);
 await writeFile(stylePath,png);
 const base=f.base+'/pending-drafts/candidate-detail';
 await f.call(f.base+'/pending-drafts',{id:'candidate-detail',role:'planning',operation:{path:'/api/visual-codex/requests',input:{text:'已审阅的按钮底板圈选',context}}});
 const review=await f.call(base+'/review',{confirmed:true});await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});
 const diagnostic=f.envelopes[2];assert.equal(diagnostic.context.kind,'host-diagnostic');
 assert.deepEqual([...diagnostic.diagnostic.images].sort(),expected);
 await finishImageProbe(f,diagnostic);
 const envelope=await waitForEnvelope(f,3);
 assert.equal(envelope.context.parentVersionId,candidate.id);
 assert.deepEqual(projectFiles(envelope.context.artifactManifest),expected);
 assert.deepEqual([...envelope.context.parameters.referenced_image_paths].sort(),expected);
 assert.doesNotMatch(envelope.context.parameters.prompt,/创作入口：文字生成|当前界面旧截图/);
});

 test('宿主诊断到期明确保留expired状态且拒绝迟到回写，不重复投递',async t=>{
 const f=await fixture(t),result=await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role:'editing'}),e=f.envelopes[0],originalNow=Date.now;t.after(()=>{Date.now=originalNow;});Date.now=()=>originalNow()+31*60*1000;
 assert.equal((await f.call(f.base+'/conversations/diagnostics/'+result.operation.operationId)).operation.state,'expired');assert.equal((await confirmProbe(f,e)).status,409);assert.equal((await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role:'editing'})).operation.state,'expired');assert.equal(f.envelopes.length,1);
 });

test('停止原草稿同时停止其宿主诊断，迟到回写不能恢复或派发',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),page=p.pages[0],instance=page.instances[0],base=f.base+'/pending-drafts/stop-probe';
 await f.call(f.base+'/pending-drafts',{id:'stop-probe',role:'editing',operation:{path:'/api/codex/requests',input:{text:'停止前的原任务',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}}});const review=await f.call(base+'/review',{confirmed:true});await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const e=f.envelopes[0];assert.equal((await f.call(base+'/cancel',{})).draft.stage,'cancelled');
 assert.equal((await f.call(f.base+'/conversations/diagnostics/'+e.diagnostic.operationId)).operation.state,'cancelled');assert.equal((await confirmProbe(f,e)).status,409);assert.equal(f.envelopes.length,1);assert.equal((await f.call(base)).draft.stage,'cancelled');
});

test('明确停止独立只读诊断保留原操作并拒绝迟到回写',async t=>{
 const f=await fixture(t),result=await f.call(f.base+'/conversations/diagnostics',{confirmed:true,role:'editing'}),base=f.base+'/conversations/diagnostics/'+result.operation.operationId,e=f.envelopes[0];assert.equal((await f.call(base+'/cancel',{})).status,409);assert.equal((await f.call(base+'/cancel',{confirmed:true})).operation.state,'cancelled');assert.equal((await confirmProbe(f,e)).status,409);assert.equal((await f.call(base)).operation.operationId,result.operation.operationId);assert.equal(f.envelopes.length,1);
});

test('宿主投递没有响应时有界返回未知，迟到的投递回执不会重启原诊断',async t=>{
 const late=Promise.withResolvers(),f=await fixture(t,{ioTimeoutMs:25,submit:()=>late.promise}),path=f.base+'/conversations/diagnostics';
 const input={confirmed:true,role:'editing',operationId:'transport-hangs'};
 const first=await f.call(path,input);
 assert.equal(first.operation.state,'unknown');
 late.resolve({accepted:true});await new Promise(resolve=>setImmediate(resolve));
 assert.equal((await f.call(path+'/'+first.operation.operationId)).operation.state,'unknown');
 assert.equal((await f.call(path,input)).operation.operationId,first.operation.operationId);
 assert.equal(f.envelopes.length,1);
});

test('原生证据核对没有响应时可结束检查，迟到证据不能恢复已停止的操作',async t=>{
 const f=await fixture(t,{ioTimeoutMs:25}),path=f.base+'/conversations/diagnostics';
 const first=await f.call(path,{confirmed:true,role:'editing'});
 assert.equal(first.httpStatus,200,first.error);
 const envelope=await waitForEnvelope(f,0),probe=envelope.diagnostic,late=Promise.withResolvers();
 assert.equal(probe.operationId,first.operation.operationId);
 f.proofs.set(probe.operationId,late.promise);
 assert.equal((await confirmProbe(f,envelope)).operation.state,'pending-native');
 assert.equal((await f.call(path+'/'+first.operation.operationId+'/cancel',{confirmed:true})).operation.state,'cancelled');
 late.resolve({status:'verified',files:probe.files.map(file=>({...file,readable:true}))});
 assert.equal((await f.call(path+'/'+first.operation.operationId)).operation.state,'cancelled');
 assert.equal((await confirmProbe(f,envelope)).httpStatus,409);
 assert.equal(f.envelopes.length,1);
});

test('停止诊断后新任务可以明确准备相同资料，原操作与在途诊断均不重投',async t=>{
 const f=await fixture(t),path=f.base+'/conversations/diagnostics';
 const first=await f.call(path,{confirmed:true,role:'editing',operationId:'first-task'}),original=f.envelopes[0];
 await f.call(path+'/'+first.operation.operationId+'/cancel',{confirmed:true});
 const next=await f.call(path,{confirmed:true,role:'editing',operationId:'next-task'});
 assert.equal(next.operation.state,'waiting');assert.notEqual(next.operation.operationId,first.operation.operationId);assert.equal(f.envelopes.length,2);
 assert.equal((await f.call(path,{confirmed:true,role:'editing',operationId:'first-task'})).operation.state,'cancelled');
 assert.equal((await f.call(path,{confirmed:true,role:'editing',operationId:'next-task'})).operation.operationId,next.operation.operationId);
 assert.equal((await f.call(path,{confirmed:true,role:'editing',operationId:'third-task'})).operation.operationId,next.operation.operationId,'相同资料的在途读取先核对原诊断');
 assert.equal((await confirmProbe(f,original)).status,409);assert.equal(f.envelopes.length,2);
});

test('投递结果未知时新任务只核对原诊断；明确未接收后新准备有独立操作',async t=>{
 for(const delivery of ['unknown','rejected']){
  const f=await fixture(t,{delivery}),path=f.base+'/conversations/diagnostics',first=await f.call(path,{confirmed:true,role:'editing',operationId:'original'});
  const next=await f.call(path,{confirmed:true,role:'editing',operationId:'new-task'});
  assert.equal(first.operation.state,delivery==='unknown'?'unknown':'failed');
  if(delivery==='unknown'){assert.equal(next.operation.operationId,first.operation.operationId);assert.equal(f.envelopes.length,1);}
  else{assert.notEqual(next.operation.operationId,first.operation.operationId);assert.equal(f.envelopes.length,2);assert.equal((await f.call(path,{confirmed:true,role:'editing',operationId:'original'})).operation.operationId,first.operation.operationId);assert.equal(f.envelopes.length,2);}
 }
});

test('过期诊断保留原终态，新任务准备成功后的已核验资料可以复用',async t=>{
 const f=await fixture(t),path=f.base+'/conversations/diagnostics',first=await f.call(path,{confirmed:true,role:'editing',operationId:'expired-task'}),originalNow=Date.now;t.after(()=>{Date.now=originalNow;});Date.now=()=>originalNow()+31*60*1000;
 assert.equal((await f.call(path+'/'+first.operation.operationId)).operation.state,'expired');
 const next=await f.call(path,{confirmed:true,role:'editing',operationId:'fresh-task'}),envelope=f.envelopes[1];assert.equal(next.operation.state,'waiting');assert.notEqual(next.operation.operationId,first.operation.operationId);
 f.proofs.set(envelope.diagnostic.operationId,{status:'verified',files:envelope.diagnostic.files.map(file=>({...file,readable:true})),nativeEvidence:{itemId:'controlled-current-probe'}});assert.equal((await confirmProbe(f,envelope)).operation.state,'verified');
 assert.equal((await f.call(path,{confirmed:true,role:'editing',operationId:'reuse-task'})).operation.state,'verified');assert.equal(f.envelopes.length,2);assert.equal((await f.call(path+'/'+first.operation.operationId)).operation.state,'expired');
});

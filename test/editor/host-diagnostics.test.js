import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-host-diagnostic-')),service=new ProjectService(root),envelopes=[],proofs=new Map(),p=await service.create({name:'宿主准备工程',width:256,height:256});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'native-project',name:'宿主工程'});
 for(const [role,threadId] of [['planning','00000000-0000-0000-0000-000000000151'],['editing','00000000-0000-0000-0000-000000000152']])await service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'bind-'+role,evidence:'受控原生身份',binding:{host:'local',projectId:'native-project',threadId,title:role}});
 await service.addText(p.id,{content:'领取'});
 const running=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:join(root,'.private')},codex:{routing:true,transport:{async submit(e){envelopes.push(e);return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',checkedAt:new Date().toISOString(),connectionGeneration}),verifyHostProbe:async({challenge})=>proofs.get(challenge.operationId)}}));
 t.after(async()=>{running.server.closeAllConnections();await new Promise(r=>running.server.close(r));await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:30});});
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(new URL(path,running.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {...running,root,p,service,envelopes,proofs,call,base:`/api/projects/${p.id}`};
}
function callback(envelope){const options=JSON.parse(envelope.diagnostic.code.split('const result=await tools.exec_command(')[1].split(');text(result.output);')[0]),command=options.cmd;return {url:command.match(/-Uri '([^']+)'/)[1],token:command.match(/Authorization='Bearer ([a-f0-9]+)'/)[1]};}
async function confirmProbe(f,envelope){const {url,token}=callback(envelope);return f.call(url,{operationId:envelope.diagnostic.operationId,digest:envelope.diagnostic.digest,capabilities:{imageGeneration:{status:'verified'}}},{Authorization:'Bearer '+token});}

test('一次准备自动投递只读宿主诊断，真实命令证据通过后续交原任务，回写自报能力不生效',async t=>{
 const f=await fixture(t),p=f.service.current(f.p.id),page=p.pages[0],instance=page.instances[0],base=f.base+'/pending-drafts/original-edit';
 await f.call(f.base+'/pending-drafts',{id:'original-edit',role:'editing',operation:{path:'/api/codex/requests',input:{text:'将领取改为立即领取',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}}}});
 const review=await f.call(base+'/review',{confirmed:true});assert.equal((await f.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision})).draft.stage,'preparing');assert.equal(f.envelopes.length,1);const e=f.envelopes[0];assert.equal(e.context.kind,'host-diagnostic');assert.equal(e.targetThreadId,'00000000-0000-0000-0000-000000000152');
 assert.equal((await confirmProbe(f,e)).operation.state,'pending-native');let checked=await f.call(f.base+'/conversations/preflight',{role:'editing',pageId:page.id});assert.equal(checked.ready,false);assert.equal(checked.checks.find(c=>c.capability==='fileAccess').status,'unverified');
 f.proofs.set(e.diagnostic.operationId,{status:'verified',files:await Promise.all(e.diagnostic.files.map(async file=>({path:file.path,sha256:createHash('sha256').update(await readFile(file.path)).digest('hex'),readable:true}))),nativeEvidence:{itemId:'controlled-native-command'}});
 await f.call(f.base+'/conversations/diagnostics/'+e.diagnostic.operationId);const sent=await f.call(base);assert.equal(sent.draft.stage,'submitted');for(let n=0;n<100&&f.envelopes.length<2;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,2);assert.equal(f.envelopes[1].text,'将领取改为立即领取');assert.equal(f.envelopes[1].targetThreadId,e.targetThreadId);
 checked=await f.call(f.base+'/conversations/preflight',{role:'editing',pageId:page.id,imageGeneration:true});assert.equal(checked.ready,false);assert.equal(checked.checks.find(c=>c.capability==='imageGeneration').status,'unverified');await f.call(base);assert.equal(f.envelopes.length,2);
});

test('只读诊断通过真实队列适配保存完整信封并返回受限投递文件指纹，凭据不进入回执',async t=>{
 const {createQueueTransport}=await import('../../src/bridge/queue-transport.js'),{writeFile,mkdir}=await import('node:fs/promises'),root=await mkdtemp(join(tmpdir(),'ls-diagnostic-queue-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const script=join(root,'queue.mjs'),messages=join(root,'messages');await mkdir(messages);await writeFile(script,"const message=process.argv.at(-1); process.stdout.write(message.includes('LAYERSCENE_REQUEST_FILE_JSON')?'accepted-file':'accepted-inline');");
 const transport=createQueueTransport({executable:process.execPath,prefixArgs:[script],messageDirectory:messages}),envelope={requestId:'probe-controlled-queue',targetThreadId:'00000000-0000-0000-0000-000000000152',text:'限定只读诊断',context:{kind:'host-diagnostic'},diagnostic:{operationId:'original-probe',digest:'original-digest',code:'text(\"只读测试\")'},callback:{url:'http://127.0.0.1:12345/api/host/diagnostics/original-probe/result',token:'private-diagnostic-token'}};
 const receipt=await transport.submit(envelope);assert.ok(receipt.diagnosticMessage,'诊断须保全完整投递文件以核对原生接收事件');assert.equal(receipt.receipt,'accepted-file');const bytes=await readFile(receipt.diagnosticMessage.path);assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.diagnosticMessage.sha256);assert.match(bytes.toString(),/只读宿主准备/);assert.match(bytes.toString(),/original-digest/);assert.equal(JSON.stringify(receipt).includes('private-diagnostic-token'),false);assert.equal(typeof receipt.diagnosticMessage.loaderCode,'string','队列回执冻结可逐字核验的加载代码');assert.ok(receipt.diagnosticMessage.loaderCode.includes(receipt.diagnosticMessage.sha256));assert.equal(receipt.diagnosticMessage.loaderCode.includes('private-diagnostic-token'),false);
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util'),execute=promisify(execFile),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor,output=[],run=()=>new AsyncFunction('tools','text','image','ALL_TOOLS',receipt.diagnosticMessage.loaderCode)({exec_command:async({cmd})=>{const {stdout}=await execute(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});return {output:stdout};}},value=>output.push(value),()=>{},[]);
 await run();assert.deepEqual(output,['只读测试']);await writeFile(receipt.diagnosticMessage.path,Buffer.concat([bytes,Buffer.from('\n')]));await assert.rejects(run(),/诊断信封摘要不符/);assert.deepEqual(output,['只读测试'],'被修改信封不会再次执行诊断');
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
 const e=f.envelopes[0];assert.equal(e.context.kind,'host-diagnostic');assert.ok(e.diagnostic.files.some(file=>file.path===ref.path&&file.sha256===ref.sha256),'原任务的原图必须进入实际宿主读取范围');assert.ok(e.diagnostic.code.includes('tools.view_image({path:'+JSON.stringify(ref.path)+'})'),'必须实际查看当前原图');
 const proof={status:'verified',files:e.diagnostic.files.map(file=>({...file,readable:true})),catalog:{operationId:e.diagnostic.operationId,digest:e.diagnostic.digest,tools:[{name:'image_gen__imagegen',description:'实际工具目录契约'},{name:'view_image',description:'实际图片读取契约'}]},viewedImages:[],nativeEvidence:{itemId:'controlled-native-image-probe'}};f.proofs.set(e.diagnostic.operationId,proof);
 assert.equal((await confirmProbe(f,e)).operation.state,'pending-native','只有文件与目录证据时，仍须等待实际原图读取');assert.equal((await f.call(f.base+'/conversations/preflight',{role:'planning',pageId,kind:'visual-draft'})).ready,false);
 f.proofs.set(e.diagnostic.operationId,{...proof,viewedImages:[ref.path]});assert.equal((await confirmProbe(f,e)).operation.state,'verified');const checked=await f.call(f.base+'/conversations/preflight',{role:'planning',pageId,kind:'visual-draft'});assert.equal(checked.ready,true);assert.equal(checked.checks.find(check=>check.capability==='imageRead').status,'verified');
});

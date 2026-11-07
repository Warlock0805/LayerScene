import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openComponentPanel} from '../../test-support/component-page.js';

async function reopenPanel(t,tasks,deliveryState={}){
  const root=await mkdtemp(join(tmpdir(),'ls-panel-state-')),original=new ProjectService(root);
  const p=await original.create({name:'已保存的奖励制作',width:512,height:512});
  const project=original.current(p.id);
  project.referencePlanning={draft:{digest:'approved',rows:tasks.map((task,index)=>({id:`C0${index+1}`,name:task.row.name,outputType:'透明PNG'}))},approvals:[{id:'approved',digest:'approved',actor:'user',purpose:'production',route:'transparent-first-v3',productionAuthorized:true,componentIds:tasks.map((_,index)=>`C0${index+1}`)}]};
  project.componentGeneration={tasks:tasks.map((task,index)=>({requestId:`original-${index}`,componentId:`C0${index+1}`,approval:{id:'approved'},maxCalls:1,...task}))};
  project.versions=deliveryState.versions??project.versions;project.pages[0].instances=deliveryState.instances?.map(instance=>({type:'image',...instance}))??project.pages[0].instances;
  project.referencePlanning.draft.basis={pageId:p.pages[0].id};
  await original.save(p.id);
  const service=new ProjectService(root);await service.open(p.id);
  const server=createEditorServer({root,service});server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
  const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  return {panel:await openComponentPanel({origin,token,project:structuredClone(service.current(p.id))}),service,id:p.id};
}

async function feedbackPanel(tasks,deliveryState={}){
  const elements=new Map(),node=tag=>({tag,dataset:{},querySelectorAll(selector){return this.children.flatMap(child=>[...(child.tag===selector?[child]:[]),...child.querySelectorAll(selector)]);},children:[],textContent:'',value:'',append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(){}});
  const document={createElement(tag){const n=node(tag);Object.defineProperty(n,'id',{set(id){elements.set(id,n);}});return n;}};
  const project={id:'feedback-project',pages:[{id:'page'}],componentGeneration:{tasks},referencePlanning:{draft:{digest:'approved',basis:{pageId:'page'},rows:tasks.map(t=>({...t.row,id:t.componentId}))},approvals:[{id:'approved',actor:'user',purpose:'production',route:'transparent-first-v3',productionAuthorized:true,digest:'approved',componentIds:tasks.map(t=>t.componentId)}]}};
  Object.assign(project,deliveryState);
  const context=vm.createContext({document});
  vm.runInContext((await readFile(new URL('../../public/editor/disclosure-state.js',import.meta.url),'utf8')).replace(/export function /g,'function '),context);
  vm.runInContext((await readFile(new URL('../../src/editor/page-state.js',import.meta.url),'utf8')).replace(/export function /g,'function ').replace(/export const /g,'const '),context);
  vm.runInContext((await readFile(new URL('../../public/editor/component-generation.js',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'').replace('export function initComponentGeneration','function initComponentGeneration')+'\nglobalThis.init=initComponentGeneration;',context);
  const panel=context.init({root:node('main'),getProject:()=>project,acceptProject(){},api:async path=>path.endsWith('/binding')?{targetThreadId:'existing-thread'}:path.endsWith('/generation-recovery')?{tasks:tasks.map(task=>({task,...task.recovery}))}:project,onBack(){}});
  await panel.open();return {elements,panel};
}

test('原返回保存阻塞优先显示补存与审核，和未知调用及质量失败分别表达',async()=>{
 const tasks=[{id:'save-blocked',componentId:'C01',approval:{id:'approved'},row:{name:'按钮底板'},maxCalls:1,status:'blocked_save_failed',requestStatus:'unknown',inFlight:true,scheduling:{state:'running'},returnBlock:{code:'blocked_save_failed',evidence:'受控同一原返回保存通道失败'},events:[]}];
 const {elements}=await feedbackPanel(tasks);assert.match(elements.get('generation-status').textContent,/原调用结果待核实.*原返回保存受阻.*同一次结果/);assert.doesNotMatch(elements.get('generation-status').textContent,/内容未通过|图片工具已实际开始/);
});

test('合格历史任务按当前素材绑定与候选采用记录显示使用状态，旧执行锁归折叠详情',async()=>{
  const tasks=[
    {id:'applied-current',status:'applied',binding:{versionId:'plate-v1',instanceId:'plate'}},
    {id:'adopted-current',status:'candidate',candidateId:'adopted-sign'},
    {id:'adopted-restored',status:'candidate',candidateId:'adopted-plate'},
    {id:'pending',status:'candidate',candidateId:'pending-sign'},
    {id:'applied-old',status:'applied',binding:{versionId:'sign-v1',instanceId:'sign'}},
    {id:'record-only',status:'candidate',candidateId:'missing-candidate-record'}
  ].map((task,index)=>({componentId:`C0${index+1}`,approval:{id:'approved'},row:{name:task.id},maxCalls:1,requestStatus:'completed',events:[],recovery:{remainingCalls:0,issues:['原锁expired，需核对旧执行者后恢复'],nextAction:'reconcile_evidence'},...task}));
  const {elements}=await feedbackPanel(tasks,{versions:[{id:'plate-v1'},{id:'plate-v2'},{id:'sign-v1'},{id:'sign-v2'},{id:'sign-v3'}],pages:[{id:'page',instances:[{id:'plate',versionId:'plate-v1'},{id:'sign',versionId:'sign-v2'}]}],instanceEditing:{candidates:[
    {id:'adopted-sign',pageId:'page',instanceId:'sign',versionId:'sign-v2',status:'adopted',adoptedAt:'2026-11-01T00:00:00Z'},
    {id:'adopted-plate',pageId:'page',instanceId:'plate',versionId:'plate-v2',status:'adopted',adoptedAt:'2026-11-01T00:00:00Z'},
    {id:'pending-sign',pageId:'page',instanceId:'sign',versionId:'sign-v3',status:'candidate'}
  ]}}),history=elements.get('generation-history'),lines=history.children.filter(n=>n.tag==='p').map(n=>n.textContent);
  assert.match(lines[0],/合格版本已在画布使用/);assert.match(lines[1],/合格版本已在画布使用/);
  assert.match(lines[2],/已有采用记录，当前已切回其他版本/);assert.match(lines[3],/合格候选待比较采用/);
  assert.match(lines[4],/合格版本已保留，当前画布使用其他版本/);assert.match(lines[5],/合格结果已保留.*待核对/);
  for(let i=0;i<lines.length;i++){
    assert.doesNotMatch(lines[i],/执行状态待核对|原锁|expired|下一安全动作/);assert.match(lines[i],/实际剩余额度 0 次/);
    const choice=elements.get('generation-component');choice.value=String(i);choice.onchange();assert.equal(elements.get('generation-status').textContent,lines[i]);
    const details=history.children.filter(n=>n.tag==='details')[i];assert.ok(!details.open);assert.deepEqual(JSON.parse(details.children[1].textContent).ledger.issues,tasks[i].recovery.issues);
  }
});

test('历史未交付只描述该次结果，素材缺失、实际冲突和未知调用继续提示处理',async()=>{
  const tasks=[
    {id:'old-failure',status:'rejected_content',requestStatus:'failed',events:[{application:{authority:{result:{summary:{budget_exhausted:true,next_action:'stop_at_approved_limit'}}}}}]},
    {id:'missing-version',status:'applied',binding:{instanceId:'plate',versionId:'lost-version'}},
    {id:'conflicted',status:'conflict',candidateId:'conflicted-candidate'},
    {id:'unknown-call',status:'applied',binding:{instanceId:'plate',versionId:'plate-v1'},requestStatus:'unknown',inFlight:true}
  ].map((task,index)=>({componentId:`C0${index+1}`,approval:{id:'approved'},row:{name:task.id},maxCalls:1,requestStatus:'completed',events:[],recovery:{remainingCalls:0,issues:['原锁expired，需核对旧执行者后恢复'],nextAction:'reconcile_evidence'},...task}));
  const {elements}=await feedbackPanel(tasks,{versions:[{id:'plate-v1'},{id:'conflict-version'}],pages:[{id:'page',instances:[{id:'plate',versionId:'plate-v1'}]}],instanceEditing:{candidates:[{id:'conflicted-candidate',pageId:'page',instanceId:'plate',versionId:'conflict-version',status:'conflict'}]}}),lines=elements.get('generation-history').children.filter(n=>n.tag==='p').map(n=>n.textContent);
  assert.match(lines[0],/该次未交付，原记录保留/);assert.doesNotMatch(lines[0],/当前缺件/);
  assert.match(lines[1],/素材版本缺失，请核对/);assert.match(lines[2],/与当前编辑冲突/);
  assert.match(lines[3],/另有调用待核实，请核对原请求/);assert.match(lines[3],/执行状态待核对/);
});

test('合格记录的实际文件缺失仍在主行提示，原路径与错误保留详情',async()=>{
  const issue="ENOENT: no such file or directory, open 'E:\\work\\assets\\qualified.png'",task={id:'lost-file',componentId:'C01',row:{name:'木牌'},approval:{id:'approved'},maxCalls:1,status:'applied',requestStatus:'completed',binding:{versionId:'version',instanceId:'instance'},events:[],recovery:{remainingCalls:0,issues:[issue,'原锁expired'],nextAction:'reconcile_evidence'}};
  const {elements}=await feedbackPanel([task],{versions:[{id:'version'}],pages:[{id:'page',instances:[{id:'instance',versionId:'version'}]}]}),history=elements.get('generation-history');
  assert.match(history.children[0].textContent,/文件缺失.*详情核对/);assert.doesNotMatch(history.children[0].textContent,/expired|E:\\|ENOENT/);
  assert.deepEqual(JSON.parse(history.children[1].children[1].textContent).ledger.issues,task.recovery.issues);
});

test('补充合格交付按关联修订展示当前结果，历史失败与旧锁保留在折叠摘要',async()=>{
  const task={id:'background',componentId:'C01',approval:{id:'approved'},row:{name:'庭院背景',outputType:'单图'},maxCalls:1,status:'rejected_content',requestStatus:'failed',binding:{versionId:'background-version',instanceId:'background-instance'},error:'没有合格背景绑定画布；内部路径 E:\\work\\background.png；request_id=original',events:[{input:{operation:'reject-reviewed',arguments:{reason:'背景混入按钮，未按旧范围补全遮挡区'}},application:{authority:{result:{summary:{budget_exhausted:true,next_action:'stop_at_approved_limit'}}}}}],supplementalDeliveries:[{revisionId:'qualified-background',method:'raw_reuse',newCalls:0}],reuseRevisions:[{id:'qualified-background',status:'applied'},{id:'later-draft',status:'awaiting_review'}],recovery:{remainingCalls:0,issues:['原锁expired，需核对旧执行者后恢复'],nextAction:'reconcile_evidence'}};
  const {elements}=await feedbackPanel([task],{versions:[{id:'background-version'}],pages:[{id:'page',instances:[{id:'background-instance',versionId:'background-version'}]}]}),history=elements.get('generation-history'),line=history.children[0].textContent,status=elements.get('generation-status').textContent;
  for(const summary of [line,status]){
    assert.match(summary,/合格版本已在画布使用/);assert.match(summary,/原请求失败记录保留/);
    assert.match(summary,/分配上限 1 次/);assert.match(summary,/实际剩余额度 0 次/);
    assert.doesNotMatch(summary,/没有合格背景|混入按钮|expired|待核对|缺件|E:\\|request_id/);
  }
  const details=history.children[1];assert.equal(details.tag,'details');assert.ok(!details.open);
  assert.equal(details.children[0].textContent,'查看制作身份、冻结规格与审核摘要');
  const evidence=JSON.parse(details.children[1].textContent);assert.equal(evidence.error,task.error);assert.equal(evidence.review.recent[0].reason,'背景混入按钮，未按旧范围补全遮挡区');assert.equal(evidence.review.eventCount,1);
  assert.deepEqual(evidence.ledger.issues,task.recovery.issues);assert.equal(evidence.ledger.remainingCalls,0);assert.equal(evidence.request,undefined);assert.equal(evidence.liveRecovery,undefined);
});

test('未解决失败、未知返回与待审核候选保留简短原因和恢复动作，技术长记录收进详情',async()=>{
  const tasks=[
    {id:'failed',componentId:'C01',row:{name:'失败背景'},status:'rejected_content',requestStatus:'failed',error:'没有合格背景绑定画布；完整诊断 '+ '内部说明'.repeat(100)+'；E:\\work\\background.png',events:[{input:{operation:'reject-reviewed',arguments:{reason:'背景混入完整按钮，超出背景组件范围；'+ '审核观察'.repeat(100)}}}],recovery:{remainingCalls:0,issues:['原锁expired，需核对旧执行者后恢复'],nextAction:'reconcile_evidence'}},
    {id:'unknown',componentId:'C02',row:{name:'未知木牌'},status:'permission_consumed',requestStatus:'unknown',error:'原调用结果尚未返回；request_id=unknown',events:[],recovery:{remainingCalls:null,issues:[],nextAction:'verify_original_call'}},
    {id:'review',componentId:'C03',row:{name:'待审核底板'},status:'saved_pending_review',requestStatus:'running',error:'候选边缘仍需检查；candidate_path=E:\\work\\candidate.png',events:[],recovery:{remainingCalls:1,issues:[],nextAction:'review_candidate'}}
  ].map(task=>({maxCalls:1,approval:{id:'approved'},...task}));
  const {elements}=await feedbackPanel(tasks),history=elements.get('generation-history'),lines=history.children.filter(n=>n.tag==='p').map(n=>n.textContent);
  assert.match(lines[0],/背景混入完整按钮/);assert.match(lines[0],/核对受影响项的原记录与证据/);
  assert.match(lines[1],/原调用结果尚未返回/);assert.match(lines[1],/核对原调用与同一返回/);
  assert.match(lines[2],/候选边缘仍需检查/);assert.match(lines[2],/查看并实际审核原候选/);
  for(let i=0;i<lines.length;i++){
    assert.ok(lines[i].length<260);assert.doesNotMatch(lines[i],/expired|E:\\|request_id|candidate_path|内部说明|审核观察/);
    const choice=elements.get('generation-component');choice.value=String(i);choice.onchange();assert.equal(elements.get('generation-status').textContent,lines[i]);
    const evidence=history.children.find(n=>n.tag==='details'&&n.children[1]?.tag==='pre'&&JSON.parse(n.children[1].textContent).taskId===tasks[i].id);
    assert.ok(!evidence.open);assert.equal(JSON.parse(evidence.children[1].textContent).error,tasks[i].error);
  }
});

test('补充交付的待采用与编辑冲突保持可见，当前素材绑定问题仍提示核对',async()=>{
  const tasks=['candidate','conflict','applied'].map((state,index)=>({id:`delivery-${index}`,candidateId:state==='applied'?undefined:`candidate-${index}`,componentId:`C0${index+1}`,approval:{id:'approved'},row:{name:`补充组件${index+1}`},maxCalls:1,status:'rejected_content',requestStatus:'failed',error:'旧请求未交付，当前缺件',events:[],supplementalDeliveries:[{revisionId:`revision-${index}`,newCalls:0}],reuseRevisions:[{id:`revision-${index}`,status:state}],recovery:{remainingCalls:0,issues:state==='applied'?['原绑定与素材归属不符','原锁expired，需核对旧执行者后恢复']:[],nextAction:'reconcile_evidence'}}));
  const {elements}=await feedbackPanel(tasks,{versions:[{id:'candidate-version'}],pages:[{id:'page',instances:[{id:'target',versionId:'current-version'}]}],instanceEditing:{candidates:[{id:'candidate-0',pageId:'page',instanceId:'target',versionId:'candidate-version',status:'candidate'},{id:'candidate-1',pageId:'page',instanceId:'target',versionId:'candidate-version',status:'conflict'}]}}),lines=elements.get('generation-history').children.filter(n=>n.tag==='p').map(n=>n.textContent);
  assert.match(lines[0],/合格候选待比较采用/);assert.match(lines[1],/合格候选与当前编辑冲突/);
  assert.match(lines[2],/原绑定与素材归属不符/);assert.match(lines[2],/核对受影响项的原记录与证据/);
  for(const line of lines)assert.doesNotMatch(line,/当前缺件|expired/);
});

test('持久化失败记录识别原skill嵌套停止摘要及后续事件，保留具体内容失败原因',async t=>{
  const {panel}=await reopenPanel(t,[{row:{name:'奖励背景'},status:'rejected_content',requestStatus:'failed',error:'当前制作结束',events:[
    {input:{operation:'reject-reviewed',arguments:{reason:'背景混入完整按钮，超出背景组件范围'}},application:{status:'rejected_content',authority:{result:{summary:{call_limit:1,budget_exhausted:true,next_action:'stop_at_approved_limit'}}}}},
    {input:{operation:'reference'},application:{status:'rejected_content',authority:{source_sha256:'controlled-reference'}}}
  ]}]);
  const history=panel.elements.get('generation-history').children[0].textContent;
  assert.match(history,/已停止.*批准额度已用完/);
  assert.match(history,/背景混入完整按钮/);
  assert.doesNotMatch(history,/请核对剩余额度/);
});

test('服务重启后已入画布任务从持久化终态恢复，状态核对不被旧内存队列缺失覆盖',async t=>{
  const {panel}=await reopenPanel(t,[{row:{name:'木质奖励牌'},status:'applied',requestStatus:'completed',binding:{versionId:'saved-version',instanceId:'saved-instance'},events:[
    {application:{authority:{result:{summary:{budget_exhausted:true,next_action:'stop_at_approved_limit'}}}}}
  ]}],{versions:[{id:'saved-version'}],instances:[{id:'saved-instance',versionId:'saved-version'}]});
  assert.match(panel.elements.get('generation-history').children[0].textContent,/合格版本已在画布使用/);
  assert.match(panel.elements.get('generation-status').textContent,/合格版本已在画布使用/);
  assert.doesNotMatch(panel.elements.get('generation-status').textContent,/不存在|重新启动|额度已用完/);
  await panel.refresh();
  assert.match(panel.elements.get('generation-status').textContent,/合格版本已在画布使用/);
});

test('切换既有失败与成功组件展示各自记录，只读查看不增加任务或调用',async t=>{
  const {panel,service,id}=await reopenPanel(t,[
    {row:{name:'奖励背景'},status:'rejected_content',requestStatus:'failed',events:[{input:{operation:'reject-reviewed',arguments:{reason:'背景混入按钮'}},application:{authority:{result:{summary:{budget_exhausted:true,next_action:'stop_at_approved_limit'}}}}}]},
    {row:{name:'木质奖励牌'},status:'applied',requestStatus:'completed',binding:{versionId:'saved-version',instanceId:'saved-instance'},events:[]},
    {row:{name:'金色按钮底板'},status:'applied',requestStatus:'completed',binding:{versionId:'button-version',instanceId:'button-instance'},events:[]}
  ],{versions:[{id:'saved-version'},{id:'button-version'}],instances:[{id:'saved-instance',versionId:'saved-version'},{id:'button-instance',versionId:'button-version'}]});
  const before=structuredClone(service.current(id));
  assert.match(panel.elements.get('generation-status').textContent,/奖励背景.*已停止/);
  assert.equal(panel.elements.get('generation-submit'),undefined);
  await panel.refresh();assert.match(panel.elements.get('generation-status').textContent,/已停止/);
  const choice=panel.elements.get('generation-component');choice.value='1';choice.onchange();
  assert.match(panel.elements.get('generation-status').textContent,/木质奖励牌.*合格版本已在画布使用/);
  await panel.refresh();assert.match(panel.elements.get('generation-status').textContent,/合格版本已在画布使用/);
  assert.equal(panel.elements.get('generation-submit'),undefined);
  assert.deepEqual(service.current(id),before);
});

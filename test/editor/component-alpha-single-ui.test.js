import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

// 隔离软件验收：通过真实面板公开 DOM 动作及 HTTP 边界，不代表真实图片执行。
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const taskId='ended-intermediate',solidSha='5291973960f52cbef41b7e4f19ebdb925f0a345cb1c53fd042c3ac86585a15f7';
const proposal={id:'single-proposal',digest:'single-frozen',predecessorTaskId:taskId,projectId:'project-a',pageId:'page-a',componentId:'C01',listDigest:'list-one',row:{name:'按钮底板'},originalBudget:{used:6,maxCalls:6},historicalBudgets:[{used:1,maxCalls:1},{used:3,maxCalls:3},{used:2,maxCalls:2}],phaseCallLimits:{direct:0,solid:0,alpha:1},lineageCallLimit:7,solid:{taskId:'solid-successor',attemptId:'solid-attempt',candidateSha256:solidSha},stopCondition:'合格即停；一次质量失败即结束；未知、保存失败、归属不明、材料变化、暂停、方向替换、熔断或额度耗尽停止新增调用；核对同次原返回，不重生、不换工具、不算法修补'};
const approval={id:'single-approved',proposalId:proposal.id,predecessorTaskId:taskId,requestId:'single-request'};
function project(){return {id:'project-a',pages:[{id:'page-a',name:'teal',instances:[]},{id:'page-b',name:'另一界面',instances:[]}],versions:[],componentGeneration:{tasks:[{id:taskId,pageId:'page-a',componentId:'C01',listDigest:'list-one',interfaceVersionId:'interface-one',row:{name:'按钮底板'},approval:{id:'previous-approval'},events:[],continuationKind:'alpha-intermediate',predecessor:{taskId:'solid-successor',originalBudget:{used:4,maxCalls:4},lineageCallLimit:6},status:'budget_exhausted',requestStatus:'failed',attempt:{phase:'alpha'},maxCalls:2}]}};}
function singleChild(){return {id:'single-child',pageId:'page-a',componentId:'C01',listDigest:'list-one',interfaceVersionId:'interface-one',row:{name:'按钮底板'},approval:structuredClone(approval),requestId:approval.requestId,events:[],continuationKind:'alpha-single',predecessor:{taskId,originalBudget:{used:6,maxCalls:6},lineageCallLimit:7},preparation:{state:'registered'},status:'queued',requestStatus:'queued',maxCalls:1};}
const text=node=>[node.textContent,...node.children.map(text)].join(' ');
async function panel(handler=()=>undefined,initial=project()){
 let current=initial,pageId='page-a',back=false;const calls=[],document={activeElement:null};
 class Node{
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.scrollTop=0;this.scrollLeft=0;}
  append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
  replaceChildren(...children){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...children);}
  querySelectorAll(selector){return this.children.flatMap(child=>[...(selector.startsWith('#')?child.id===selector.slice(1):child.tagName===selector.toUpperCase())?[child]:[],...child.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  setAttribute(){}
 }
 document.createElement=tag=>new Node(tag);const root=new Node('main'),context=vm.createContext({document});
 for(const file of ['public/editor/disclosure-state.js','src/editor/page-state.js','public/editor/task-recovery.js','public/editor/component-generation.js']){
  const source=await readFile(new URL('../../'+file,import.meta.url),'utf8');
  vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace(/export (function|const) /g,'$1 '),context);
 }
 const api=async(path,body)=>{calls.push({path,body});const value=handler(path,body);if(value!==undefined)return value;if(path==='/api/component-workflow')return {ready:true};if(path.endsWith('/proposal'))return structuredClone(proposal);if(path.endsWith('/approve'))return structuredClone(approval);if(path.endsWith('/start')){const next=structuredClone(current);next.componentGeneration.singleApprovals=[structuredClone(approval)];next.componentGeneration.tasks.push(singleChild());return {request:{id:approval.requestId,status:'queued'},project:next};}return structuredClone(current);};
 const view=context.initComponentGeneration({root,getProject:()=>current,getPage:()=>current.pages.find(p=>p.id===pageId),acceptProject:p=>{current=p;},api,onBack:()=>{back=true;}});
 await view.open();
 return {root,view,calls,$:id=>root.querySelector('#'+id),async click(id){const node=this.$(id);assert.ok(node,`${id} 在当前 DOM 可达`);if(!node.disabled)return node.onclick();},snapshot(change=()=>{}){const next=structuredClone(current);change(next);current=next;view.observe();},switchPage(id){pageId=id;view.observe();},switchProject(){current={...project(),id:'project-b'};view.observe();},get project(){return current;},get back(){return back;}};
}

test('从上期结束记录审阅单次透明范围，展示三段预算、唯一实心图及完整停止条件',async()=>{
 const p=await panel();
 assert.equal(p.calls.some(c=>c.path.endsWith('/proposal')),false,'打开记录不提交新范围');
 await p.click('single-propose-'+taskId);
 const review=p.$('single-review-'+taskId);assert.ok(review);
 assert.match(text(review),/历史direct已用1\/1次、首个后继已用3\/3次、上期透明续作已用2\/2次/);
 assert.match(text(review),/历史合计 6\/6 次.*独立新增最多1次.*direct0.*solid0.*透明化1.*谱系总上限 7 次/);
 assert.match(text(review),/C01/);assert.match(text(review),new RegExp(solidSha));
 assert.match(text(review),/实心内面、边框及高光/);assert.match(text(review),/一次质量失败即结束/);assert.match(text(review),/未知、保存失败、归属不明、材料变化、暂停、方向替换、熔断或额度耗尽/);
 assert.equal(p.calls.filter(c=>/\/(approve|start)$/.test(c.path)).length,0);
 assert.equal(p.calls.find(c=>c.path.endsWith('/proposal')).path,'/api/projects/project-a/alpha-single/proposal');
});

test('保存审阅草稿，明确批准后再单独开始，接收反馈并返回原画布',async()=>{
 const p=await panel();await p.click('single-propose-'+taskId);
 p.$('single-evidence-'+taskId).value='明确批准此实心按钮新增一次透明调用';
 await p.click('single-return-'+taskId);
 assert.equal(p.$('single-review-'+taskId),null);
 await p.click('single-propose-'+taskId);
 assert.equal(p.$('single-evidence-'+taskId).value,'明确批准此实心按钮新增一次透明调用');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
 await p.click('single-approve-'+taskId);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,0,'批准与开始分别由明确动作触发');
 assert.equal(p.calls.find(c=>c.path.endsWith('/approve')).body.evidence,'明确批准此实心按钮新增一次透明调用');
 assert.match(p.$('generation-status').textContent,/单次透明续作已批准/);
 await p.click('single-start-'+taskId);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
 assert.equal(p.calls.find(c=>c.path.endsWith('/start')).body.approvalId,approval.id);
 assert.equal(p.project.componentGeneration.tasks.at(-1).requestId,approval.requestId);
 assert.match(p.$('generation-status').textContent,/单次透明续作已提交工程主聊天/);
 assert.match(text(p.root),/本次独立新增上限1次（透明化1）.*谱系总上限 7 次/);
 assert.equal(p.$('single-start-'+taskId),null);
 await p.click('generation-back');assert.equal(p.root.hidden,true);assert.equal(p.back,true);
});

test('开始返回未知原请求时显示核对反馈，刷新和结束记录均不增加调用入口',async()=>{
 const p=await panel(path=>{
  if(!path.endsWith('/start'))return;
  const next=structuredClone(p.project),child=singleChild();child.requestStatus='unknown';child.status='reconcile';next.componentGeneration.singleApprovals=[structuredClone(approval)];next.componentGeneration.tasks.push(child);
  return {request:{id:approval.requestId,status:'unknown'},project:next};
 });
 await p.click('single-propose-'+taskId);await p.click('single-approve-'+taskId);await p.click('single-start-'+taskId);
 assert.match(p.$('generation-status').textContent,/待核实.*原请求.*不重复/);
 assert.equal(p.$('single-start-'+taskId),null);
 await p.view.refresh();
 p.snapshot(next=>{const child=next.componentGeneration.tasks.at(-1);child.requestStatus='failed';child.status='budget_exhausted';child.attempt={phase:'alpha'};});
 assert.equal(p.$('single-propose-single-child'),null,'本次自身结束后没有下一次续作入口');
 assert.equal(p.$('single-start-'+taskId),null);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
 assert.match(text(p.root),/本次独立新增上限1次（透明化1）/);
});

test('暂停或原返回待保存的上期记录只显示原状态，保留材料并停止新增范围',async()=>{
 for(const change of [task=>{task.paused=true;},task=>{task.returnBlock={code:'blocked_save_path_unavailable'};}]){
  const initial=project();change(initial.componentGeneration.tasks[0]);const p=await panel(()=>undefined,initial);
  assert.equal(p.$('single-propose-'+taskId),null,'阻塞中的上期任务不能开始新批准');
  assert.equal(p.calls.filter(c=>/\/(proposal|approve|start)$/.test(c.path)).length,0);
 }
});

test('开始响应的组件归属漂移时保留原工程并显示核对入口，不重复提交',async()=>{
 const p=await panel(path=>{
  if(!path.endsWith('/start'))return;
  const next=structuredClone(p.project),child=singleChild();child.componentId='C99';next.componentGeneration.tasks.push(child);return {project:next};
 });
 await p.click('single-propose-'+taskId);await p.click('single-approve-'+taskId);const before=JSON.stringify(p.project);
 await p.click('single-start-'+taskId);
 assert.equal(JSON.stringify(p.project),before);
 assert.match(p.$('generation-status').textContent,/归属待核对.*不重复/);
 assert.equal(p.$('single-start-'+taskId),null,'结构漂移后只允许核对原请求');
 assert.ok(p.$('single-check-'+taskId));
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
});

test('开始通信失败保留单次批准并只读核对，重复点击不重新派发',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/start')?response.promise:undefined);
 await p.click('single-propose-'+taskId);await p.click('single-approve-'+taskId);
 const pending=p.click('single-start-'+taskId);p.snapshot();
 assert.equal(p.$('single-start-'+taskId).disabled,true);await p.click('single-start-'+taskId);
 response.reject(new Error('连接中断，提交结果待核对'));await pending;
 assert.match(p.$('generation-status').textContent,/连接中断/);
 assert.equal(!!p.$('single-start-'+taskId),false,'未确定是否派发时只允许读取原记录');
 await p.click('single-check-'+taskId);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/approve')).length,1);
 assert.match(text(p.root),/不重复/);
});

test('同工程快照重绘保留批准草稿；批准失败不开始，重审不重复创建方案',async()=>{
 const approved=deferred();let approvals=0;
 const p=await panel(path=>path.endsWith('/approve')?(++approvals===1?approved.promise:structuredClone(approval)):undefined);
 await p.click('single-propose-'+taskId);
 p.$('single-evidence-'+taskId).value='用户确认此单件新增一次';p.snapshot();
 assert.equal(p.$('single-evidence-'+taskId).value,'用户确认此单件新增一次');
 const pending=p.click('single-approve-'+taskId);assert.equal(p.$('single-approve-'+taskId).disabled,true);
 p.snapshot();await p.click('single-approve-'+taskId);approved.reject(new Error('批准保存失败'));await pending;
 assert.match(p.$('generation-status').textContent,/批准保存失败/);
 assert.equal(p.$('single-evidence-'+taskId).value,'用户确认此单件新增一次');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,0);
 await p.click('single-approve-'+taskId);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,0);
});

for(const destination of ['page','project','canvas','reopen'])test(`审阅延迟后离开 ${destination}，旧响应不复活视图或提交批准`,async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/proposal')?response.promise:undefined);
 const pending=p.click('single-propose-'+taskId);
 if(destination==='page')p.switchPage('page-b');
 if(destination==='project')p.switchProject();
 if(destination==='canvas'||destination==='reopen')await p.click('generation-back');
 if(destination==='reopen')await p.view.open();
 const status=p.$('generation-status').textContent;
 response.resolve(structuredClone(proposal));await pending;
 assert.equal(p.$('generation-status').textContent,status);
 assert.equal(p.$('single-review-'+taskId),null);
 assert.equal(p.calls.filter(c=>/\/(approve|start)$/.test(c.path)).length,0);
});

test('冷打开沿持久方案明确批准，已登记未知任务仅展示原结果',async()=>{
 const saved=project();saved.componentGeneration.singleProposals=[structuredClone(proposal)];
 const p=await panel(()=>undefined,saved);
 assert.ok(p.$('single-review-'+taskId));
 assert.equal(p.calls.filter(c=>/\/(proposal|approve|start)$/.test(c.path)).length,0);
 await p.click('single-approve-'+taskId);assert.ok(p.$('single-start-'+taskId));
 const unknown=project(),child=singleChild();child.requestStatus='unknown';child.status='reconcile';
 unknown.componentGeneration.singleApprovals=[structuredClone(approval)];unknown.componentGeneration.tasks.push(child);
 const q=await panel(()=>undefined,unknown);
 assert.equal(q.$('single-start-'+taskId),null);assert.equal(q.$('single-propose-'+taskId),null);
 assert.match(text(q.root),/待核实|待核对/);
 assert.equal(q.calls.filter(c=>/\/(proposal|approve|start)$/.test(c.path)).length,0);
});

test('开始等待时收到同事务未知快照，迟到成功不覆盖原未知请求',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/start')?response.promise:undefined);
 await p.click('single-propose-'+taskId);await p.click('single-approve-'+taskId);
 const pending=p.click('single-start-'+taskId);
 p.snapshot(next=>{next.componentGeneration.singleApprovals=[structuredClone(approval)];const child=singleChild();child.requestStatus='unknown';child.status='reconcile';next.componentGeneration.tasks.push(child);});
 response.resolve({project:project()});await pending;
 assert.equal(p.project.componentGeneration.tasks.at(-1).requestStatus,'unknown');
 assert.equal(p.$('single-start-'+taskId),null);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
});

test('原准备保存中断沿同一批准补存，保留唯一任务身份',async()=>{
 const saved=project(),child=singleChild();child.preparation.state='preparing';delete child.requestStatus;
 saved.componentGeneration.singleApprovals=[structuredClone(approval)];saved.componentGeneration.tasks.push(child);
 const p=await panel(path=>{if(path.endsWith('/start')){const next=structuredClone(saved);next.componentGeneration.tasks.at(-1).preparation.state='registered';next.componentGeneration.tasks.at(-1).requestStatus='queued';return {project:next};}},saved);
 await p.click('single-start-'+taskId);
 assert.equal(p.project.componentGeneration.tasks.at(-1).id,'single-child');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
 assert.equal(p.calls.filter(c=>/\/(proposal|approve)$/.test(c.path)).length,0);
 assert.equal(p.$('single-start-'+taskId),null);
});

test('历史任务只读入口保持原记录，单次任务结束后无新次数入口',async()=>{
 const p=await panel();await p.view.open({taskId});
 assert.equal(p.$('single-propose-'+taskId),null);
 const completed=project(),child=singleChild();child.status='budget_exhausted';child.requestStatus='failed';child.attempt={phase:'alpha'};
 completed.componentGeneration.singleApprovals=[structuredClone(approval)];completed.componentGeneration.tasks.push(child);
 const q=await panel(()=>undefined,completed);
 assert.equal(q.$('single-start-'+taskId),null);assert.equal(q.$('single-propose-single-child'),null);
 assert.match(text(q.root),/历史合计 6\/6 次.*本次独立新增上限1次（透明化1）.*谱系总上限 7 次/);
});

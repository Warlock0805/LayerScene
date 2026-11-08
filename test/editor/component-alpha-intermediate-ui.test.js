import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

// 真实组件面板 DOM 操作与公开 API 边界；不启动产品服务或图片工具。
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const taskId='ended-alpha';
const proposal={id:'proposal-one',digest:'frozen-digest',predecessorTaskId:taskId,projectId:'project-a',pageId:'page-a',componentId:'C01',row:{name:'按钮底板'},originalBudget:{used:4,maxCalls:4},lineageCallLimit:6,stopCondition:'合格即停；未知及保存失败停止新增调用'};
const approval={id:'approved-one',proposalId:proposal.id,predecessorTaskId:taskId,requestId:'request-one'};
function project(){return {id:'project-a',pages:[{id:'page-a',name:'界面甲',instances:[]},{id:'page-b',name:'界面乙',instances:[]}],versions:[],componentGeneration:{tasks:[{id:taskId,pageId:'page-a',componentId:'C01',row:{name:'按钮底板'},approval:{id:'historical'},events:[],predecessor:{taskId:'direct',originalBudget:{used:1,maxCalls:1},lineageCallLimit:4},status:'budget_exhausted',requestStatus:'failed',attempt:{phase:'alpha'},maxCalls:3}]}};}
async function panel(handler=()=>undefined,initial=project()){
 let current=initial,pageId='page-a',back=false;const calls=[];
 const document={activeElement:null};
 class Node{
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.scrollTop=0;this.scrollLeft=0;}
  append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
  replaceChildren(...children){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...children);}
  querySelectorAll(selector){return this.children.flatMap(child=>[...(selector.startsWith('#')?child.id===selector.slice(1):child.tagName===selector.toUpperCase())?[child]:[],...child.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  setAttribute(){}
 }
 document.createElement=tag=>new Node(tag);const root=new Node('main');
 const context=vm.createContext({document});
 for(const file of ['public/editor/disclosure-state.js','src/editor/page-state.js','public/editor/component-generation.js']){
  const source=await readFile(new URL('../../'+file,import.meta.url),'utf8');
  vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace(/export (function|const) /g,'$1 '),context);
 }
 const api=async(path,body)=>{calls.push({path,body});const value=handler(path,body);if(value!==undefined)return value;if(path==='/api/component-workflow')return {ready:true};if(path.endsWith('/proposal'))return structuredClone(proposal);if(path.endsWith('/approve'))return structuredClone(approval);if(path.endsWith('/start'))return {project:structuredClone(current)};return structuredClone(current);};
 const view=context.initComponentGeneration({root,getProject:()=>current,getPage:()=>current.pages.find(p=>p.id===pageId),acceptProject:p=>{current=p;},api,onBack:()=>{back=true;}});
 await view.open();
 return {root,view,calls,$:id=>root.querySelector('#'+id),async click(id){const node=this.$(id);assert.ok(node,`${id} 在当前 DOM 可达`);if(!node.disabled)return node.onclick();},snapshot(change=()=>{}){const next=structuredClone(current);change(next);current=next;view.observe();},switchPage(id){pageId=id;view.observe();},switchProject(){current={...project(),id:'project-b'};view.observe();},get project(){return current;},get back(){return back;}};
}

test('延迟审阅遇到同工程 snapshot 重绘后，当前 DOM 仍显示同一方案并保留输入',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/proposal')?response.promise:undefined);
 const pending=p.click('intermediate-propose-'+taskId);
 p.snapshot(next=>{next.versions.push({id:'unrelated-version'});});
 response.resolve(structuredClone(proposal));await pending;
 assert.ok(p.$('intermediate-review-'+taskId),'方案摘要必须挂在当前 DOM');
 const text=node=>[node.textContent,...node.children.map(text)].join(' ');
 assert.match(text(p.$('intermediate-review-'+taskId)),/历史合计 4\/4 次.*谱系总上限 6 次/);
 assert.match(text(p.$('intermediate-review-'+taskId)),/未知及保存失败停止/);
 p.$('intermediate-evidence-'+taskId).value='实际用户确认此方案新增两次';
 p.$('intermediate-evidence-'+taskId).oninput?.();
 p.snapshot();await p.view.refresh();
 assert.equal(p.$('intermediate-evidence-'+taskId).value,'实际用户确认此方案新增两次');
 await p.click('intermediate-approve-'+taskId);
 assert.equal(p.calls.find(c=>c.path.endsWith('/approve')).body.proposalId,proposal.id);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
 assert.match(p.$('generation-status').textContent,/独立透明续作已提交工程主聊天/);
});

test('冷打开沿已保存方案审阅，用户批准后显示同一已登记续作',async()=>{
 const saved=project();saved.componentGeneration.intermediateProposals=[structuredClone(proposal)];
 const started=structuredClone(saved);started.componentGeneration.intermediateApprovals=[structuredClone(approval)];
 started.componentGeneration.tasks.push({...structuredClone(saved.componentGeneration.tasks[0]),id:'new-alpha',approval:structuredClone(approval),predecessor:{taskId,originalBudget:{used:4,maxCalls:4},lineageCallLimit:6},continuationKind:'alpha-intermediate',status:'queued',requestStatus:'queued'});
 const p=await panel(path=>path.endsWith('/start')?{project:started}:undefined,saved);
 assert.ok(p.$('intermediate-review-'+taskId));
 assert.equal(p.calls.filter(c=>/\/(proposal|approve|start)$/.test(c.path)).length,0,'读取保存的方案不提交批准或制作');
 p.$('intermediate-evidence-'+taskId).value='明确批准保存方案的新增范围';
 await p.click('intermediate-approve-'+taskId);
 assert.equal(p.calls.find(c=>c.path.endsWith('/approve')).body.proposalId,proposal.id);
 assert.equal(p.$('intermediate-review-'+taskId),null,'已登记后不保留待批准操作');
 assert.match(p.$('generation-status').textContent,/独立透明续作已提交工程主聊天/);
 assert.equal(p.project.componentGeneration.tasks.at(-1).id,'new-alpha');
});

test('界面版本已替换再切回时，旧审阅响应不能复活原视图',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/proposal')?response.promise:undefined);
 p.snapshot();
 const pending=p.click('intermediate-propose-'+taskId);
 p.snapshot(next=>{next.referencePlanning={pageVersionSelections:{'page-a':'new-interface'}};});
 p.snapshot(next=>{delete next.referencePlanning;});
 response.resolve(structuredClone(proposal));await pending;
 assert.equal(!!p.$('intermediate-review-'+taskId),false);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/approve')||c.path.endsWith('/start')).length,0);
});

test('审阅与批准等待期间按钮互斥，同一方案失败后保留依据并可重试',async()=>{
 const response=deferred(),approve=deferred();let approvals=0;
 const p=await panel(path=>path.endsWith('/proposal')?response.promise:path.endsWith('/approve')?(++approvals===1?approve.promise:structuredClone(approval)):undefined);
 const pending=p.click('intermediate-propose-'+taskId);
 assert.equal(p.$('intermediate-propose-'+taskId).disabled,true);
 p.snapshot();await p.click('intermediate-propose-'+taskId);
 response.resolve(structuredClone(proposal));await pending;
 p.$('intermediate-evidence-'+taskId).value='实际用户批准依据';
 const approving=p.click('intermediate-approve-'+taskId);
 assert.equal(p.$('intermediate-approve-'+taskId).disabled,true);
 p.snapshot();await p.click('intermediate-approve-'+taskId);
 approve.reject(new Error('批准依据待核验'));await approving;
 assert.match(p.$('generation-status').textContent,/批准依据待核验/);
 assert.equal(p.$('intermediate-evidence-'+taskId).value,'实际用户批准依据');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,0);
 await p.click('intermediate-approve-'+taskId);
 assert.equal(approvals,2);assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
});

test('返回制作记录后再次审阅使用同一方案和依据，返回画布可达',async()=>{
 const p=await panel();await p.click('intermediate-propose-'+taskId);
 p.$('intermediate-evidence-'+taskId).value='已输入且尚待提交的批准依据';
 await p.click('intermediate-return-'+taskId);
 assert.equal(!!p.$('intermediate-review-'+taskId),false);
 await p.click('intermediate-propose-'+taskId);
 assert.equal(p.$('intermediate-evidence-'+taskId).value,'已输入且尚待提交的批准依据');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/approve')||c.path.endsWith('/start')).length,0);
 await p.click('generation-back');assert.equal(p.root.hidden,true);assert.equal(p.back,true);
});

for(const destination of ['page','project','canvas','reopen'])for(const outcome of ['成功','失败'])test(`审阅等待后离开到 ${destination}，迟到${outcome}不写入当前视图`,async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/proposal')?response.promise:undefined);
 const pending=p.click('intermediate-propose-'+taskId);
 if(destination==='page')p.switchPage('page-b');
 if(destination==='project')p.switchProject();
 if(destination==='canvas'||destination==='reopen')await p.click('generation-back');
 if(destination==='reopen')await p.view.open();
 const status=p.$('generation-status').textContent;
 if(outcome==='成功')response.resolve(structuredClone(proposal));else response.reject(new Error('原视图的迟到错误'));await pending;
 assert.equal(p.$('generation-status').textContent,status);
 assert.equal(!!p.$('intermediate-review-'+taskId),false);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/approve')||c.path.endsWith('/start')).length,0);
});

test('开始失败后沿同一批准继续，等待中的重复按钮不重复提交',async()=>{
 const response=deferred();let starts=0;
 const p=await panel(path=>path.endsWith('/start')?(++starts===1?response.promise:{project:structuredClone(p.project)}):undefined);
 await p.click('intermediate-propose-'+taskId);const pending=p.click('intermediate-approve-'+taskId);
 for(let i=0;i<10&&!starts;i++)await Promise.resolve();
 assert.equal(starts,1);p.snapshot();
 assert.equal(p.$('intermediate-start-'+taskId).disabled,true);
 await p.click('intermediate-start-'+taskId);assert.equal(starts,1);
 response.reject(new Error('准备保存受阻'));await pending;
 assert.match(p.$('generation-status').textContent,/准备保存受阻/);
 await p.click('intermediate-start-'+taskId);
 assert.equal(starts,2);
 assert.deepEqual(p.calls.filter(c=>c.path.endsWith('/start')).map(c=>c.body.approvalId),[approval.id,approval.id]);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/approve')).length,1);
 assert.equal(p.calls.filter(c=>c.path.endsWith('/proposal')).length,1);
});

test('另一批准已保存时，旧批准响应不能继续提交制作',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/approve')?response.promise:undefined);
 await p.click('intermediate-propose-'+taskId);const pending=p.click('intermediate-approve-'+taskId);
 p.snapshot(next=>{next.componentGeneration.intermediateApprovals=[{...approval,id:'approved-elsewhere'}];});
 response.resolve(structuredClone(approval));await pending;
 assert.equal(p.project.componentGeneration.intermediateApprovals[0].id,'approved-elsewhere');
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,0);
 assert.equal(!!p.$('intermediate-review-'+taskId),false);
 assert.equal(p.$('intermediate-start-'+taskId).disabled,false);
});

test('开始等待后切工程，迟到成功不覆盖新工程',async()=>{
 const response=deferred(),p=await panel(path=>path.endsWith('/start')?response.promise:undefined);
 await p.click('intermediate-propose-'+taskId);const pending=p.click('intermediate-approve-'+taskId);
 // approve 与随后 GET 完成后，等待真实 start 边界进入。
 for(let i=0;i<10&&!p.calls.some(c=>c.path.endsWith('/start'));i++)await Promise.resolve();
 assert.equal(p.calls.filter(c=>c.path.endsWith('/start')).length,1);
 p.switchProject();const status=p.$('generation-status').textContent;
 response.resolve({project:project()});await pending;
 assert.equal(p.project.id,'project-b');assert.equal(p.$('generation-status').textContent,status);
});

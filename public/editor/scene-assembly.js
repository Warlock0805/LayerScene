import { pageDraft } from './page-state.js';
export function initSceneAssembly({root,getProject,getPage,acceptProject,api}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
 const button=(label,id,action)=>{const n=el('button',label,id);n.type='button';n.onclick=()=>guard(action);return n;};
 const section=el('section',null,'scene-assembly'),summary=el('p','尚未建立装配批次','assembly-summary'),budget=el('p',null,'assembly-budget'),members=el('div',null,'assembly-members'),scope=el('div',null,'assembly-scope'),notice=el('p',null,'assembly-notice');notice.setAttribute('role','status');
 const choices=el('select',null,'assembly-batch'),details=el('details'),planView=el('div',null,'assembly-plan-view'),audit=el('textarea',null,'assembly-review-evidence');audit.maxLength=10000;
 const create=button('按批准范围连续制作','assembly-create',start),advance=button('继续本批明确工作','assembly-advance',()=>setEnabled(true)),pause=button('暂停本批后续提交','assembly-pause',()=>setEnabled(false)),apply=button('采用已记录布局','assembly-apply',applyPlan),pass=button('记录布局合格','assembly-pass',()=>review('pass')),revise=button('记录需要微调','assembly-revise',()=>review('revise'));
 details.append(el('summary','查看布局来源、明确关联与显示框'),planView);
 section.append(el('h2','生成可编辑界面'),el('p','沿用已有批准、原请求与合格结果。图片合格、缺件和整页布局分别记录。'),field('本页装配批次',choices),summary,budget,members,scope,create,advance,pause,details,apply,field('全屏对照与微调观察',audit),pass,revise,notice);root.append(section);
 let projectId,batchId,session=0,timer,busy=false,scopeRows=[],currentState=null,readOnly=false,focusTask=null,createInput=null,applyOperations=new Map();
 const base=()=>`/api/projects/${projectId}`;
 const own=key=>key===session&&getProject()?.id===projectId&&!root.hidden;
 async function guard(action){if(busy)return;if(readOnly){notice.textContent='正在只读查看原任务装配状态，请从正常制作入口继续明确操作。';return;}busy=true;for(const n of [create,advance,pause,apply,pass,revise])n.disabled=true;try{await action();}catch(e){notice.textContent=e.message+'；记录和当前画布保留。';}finally{busy=false;if(projectId&&!root.hidden)await refresh();}}
 const taskFor=(p,m)=>(p.componentGeneration?.tasks??[]).find(t=>t.approval.id===m.approvalId&&t.componentId===m.componentId&&!t.instance);
 const labels={asset_missing:'原素材缺失或摘要不符',not_dispatched:'待提交',queued:'等待执行',prepared:'规格已冻结',permission_consumed:'调用结果待核对',saved_pending_review:'候选待实际审核',rejected_content:'内容未通过',applied:'合格版本可用',delivered:'已审核待入库',budget_exhausted:'额度已用完',reconcile:'结果待核实',infrastructure_timeout:'超时待核对',ended_with_missing:'制作结束仍缺件',blocked_undispatched:'已核实未派发',paused:'已暂停',candidate:'候选待采用',conflict:'候选与当前编辑冲突'};
 function renderScope(){
  const p=getProject(),d=pageDraft(p,getPage().id),page=getPage();scopeRows=[];scope.replaceChildren();createInput=null;
  if(!d||d.basis?.pageId!==page?.id){create.disabled=true;return;}
  scope.append(el('h3','批准范围与复用选择'));
  for(const row of d.rows){
   const approvals=(p.referencePlanning?.approvals??[]).filter(a=>a.productionAuthorized&&a.pageId===page.id&&a.componentIds.includes(row.id)&&(p.referencePlanning.versions??[]).some(v=>v.digest===a.digest&&v.basis.visualBasis.referenceId===d.basis.visualBasis.referenceId&&JSON.stringify(v.rows.find(r=>r.id===row.id))===JSON.stringify(row))).reverse();
   if(!approvals.length)continue;
   const select=el('select'),calls=el('input'),include=el('input');include.type='checkbox';include.checked=true;calls.type='number';calls.min='1';calls.max='6';
   for(const a of approvals){const t=taskFor(p,{approvalId:a.id,componentId:row.id}),opt=el('option',`批准 ${a.createdAt?.replace('T',' ').slice(0,19)??a.id.slice(0,8)} · 原总上限 ${a.maxCalls} 次 · ${t?(t.binding?'复用合格结果':labels[t.status]??'已有制作记录'):'尚未提交'}`);opt.value=a.id;select.append(opt);}
   const reusable=approvals.find(a=>taskFor(p,{approvalId:a.id,componentId:row.id})?.binding);select.value=(reusable??approvals[0]).id;
   const update=()=>{const task=taskFor(getProject(),{approvalId:select.value,componentId:row.id});calls.value=String(task?.maxCalls??1);calls.disabled=!!task;createInput=null;};select.onchange=update;calls.oninput=()=>createInput=null;include.onchange=()=>createInput=null;update();
   const line=el('div');line.append(field(`${row.id} · ${row.name}`,include),field('使用的批准与已有成果',select),field('该件分配上限',calls));scope.append(line);scopeRows.push({row,include,select,calls});
  }
  create.disabled=!scopeRows.length;
 }
 function render(state){
  const p=getProject(),b=p.sceneAssembly?.batches.find(b=>b.id===batchId);currentState=state;
  if(!b){summary.textContent='尚未建立装配批次';budget.textContent='从已批准范围建立批次，沿用已有请求与成果。';members.replaceChildren();apply.disabled=advance.disabled=pause.disabled=pass.disabled=revise.disabled=true;return;}
  const textPending=state.texts.filter(v=>v.status!=='placed').length;
  summary.textContent=`合格 ${state.qualified}/${state.total} · 缺件 ${state.missing.join('、')||'已齐备'} · 待关联文字 ${textPending} · ${state.status==='complete'?'页面布局合格':state.status==='awaiting_layout_review'?'待布局审核':'部分成果'} · ${state.layout.status==='pass'?'布局合格':'布局待审核'}`;
  const tasks=b.members.map(m=>taskFor(p,m)),reused=tasks.filter(t=>t?.binding).length+b.members.filter(m=>m.kind==='qualified-version').length,allocated=b.members.reduce((n,m)=>n+(m.maxCalls??0),0),actual=tasks.flatMap(t=>t?.events??[]).filter(e=>e.application?.work).length,pending=b.members.filter((m,i)=>m.kind!=='qualified-version'&&!tasks[i]).length;
  budget.textContent=`本批复用 ${reused} 件 · 尚未提交 ${pending} 件 · 沿用分配上限 ${allocated} 次 · 原账本已领取调用 ${actual} 次。排队不计实际调用；每件达到原上限停止。`;
  members.replaceChildren();for(const m of state.members)members.append(el('p',`${m.componentId} · ${m.name}：${m.production==='qualified'?'合格结果可复用':m.requestStatus==='unknown'?'原请求结果待核实':m.requestStatus==='failed'?'原请求失败':labels[m.production]??'制作记录待核对'}；${m.status==='placed'?'已关联画布':'待装配'}${m.dispatchError?'；'+m.dispatchError:''}`));
  const plan=b.plans.at(-1);planView.replaceChildren();
  if(plan){planView.append(el('p',plan.evidence),el('p',`来源 ${b.source.name} · 原图 ${b.source.width}×${b.source.height} · 页面 ${b.pageWidth}×${b.pageHeight}`));for(const m of [...plan.images,...plan.texts])planView.append(el('p',`${m.componentId??b.texts.find(t=>t.textRef===m.textRef)?.content} · 显示框 ${m.placement.x}, ${m.placement.y}, ${m.placement.width}×${m.placement.height} · ${m.instanceId?'关联已有图层':'独立图层'} · ${m.evidence}`));}
  else planView.append(el('p','在绑定聊天中观察参考与实际合格图片后，记录布局及现有图层的明确关联。也可先在画布手动微调，再记录当前布局。'));
  apply.disabled=busy||!plan;advance.disabled=busy||!!b.enabled;pause.disabled=busy||!b.enabled;pass.disabled=busy||state.status==='partial';revise.disabled=busy;create.disabled=busy||!scopeRows.length;if(readOnly)for(const node of [create,advance,pause,apply,pass,revise])node.disabled=true;
 }
 async function refresh(schedule=true){
  clearTimeout(timer);const key=session;if(!projectId||root.hidden)return;
  try{const p=await api(base());if(!own(key))return;acceptProject(p);
   const batches=(p.sceneAssembly?.batches??[]).filter(b=>b.pageId===getPage()?.id&&(!focusTask||b.members.some(m=>focusTask.requestId&&m.requestId===focusTask.requestId||focusTask.taskId&&m.taskId===focusTask.taskId)));choices.replaceChildren();for(const b of batches){const o=el('option',`批次 ${b.createdAt.replace('T',' ').slice(0,19)} · ${b.members.length} 件图片`);o.value=b.id;choices.append(o);}
   if(!batches.some(b=>b.id===batchId))batchId=batches.at(-1)?.id;choices.value=batchId??'';
   if(batchId){const observed=await api(`${base()}/assembly-state/${batchId}`);if(own(key))render(observed);}else render(null);
  }catch(e){if(own(key))notice.textContent=e.message;}
  if(schedule&&own(key))timer=setTimeout(()=>refresh(),1500);
 }
 async function start(){
  const key=session,ownBase=base(),p=getProject(),d=pageDraft(p,getPage().id),members=scopeRows.filter(v=>v.include.checked).map(v=>({componentId:v.row.id,approvalId:v.select.value,maxCalls:Number(v.calls.value)}));if(!members.length)throw new Error('请选择已批准成员');
  createInput??={operationId:crypto.randomUUID(),pageId:getPage().id,listDigest:d.digest,members};
  const b=await api(`${ownBase}/assembly-batches`,createInput);if(!own(key))return;batchId=b.id;await setEnabled(true);notice.textContent='批次已保存，按原批准继续明确工作。合格件沿用原结果。';
 }
 async function setEnabled(enabled){const key=session;await api(`${base()}/advance-assembly`,{batchId,enabled});if(!own(key))return;notice.textContent=enabled?'已继续本批明确工作；原请求与调用记录保持可核对。':'后续提交已暂停；在途请求继续保全结果。';}
 async function applyPlan(){const key=session,b=getProject().sceneAssembly.batches.find(v=>v.id===batchId),plan=b.plans.at(-1);let operationId=applyOperations.get(plan.digest);if(!operationId){operationId=crypto.randomUUID();applyOperations.set(plan.digest,operationId);}const result=await api(`${base()}/apply-assembly`,{batchId,planDigest:plan.digest,operationId});if(!own(key))return;acceptProject(result.project);notice.textContent='布局已应用，可返回画布选择和微调。';}
 async function review(status){const key=session;if(!audit.value.trim())throw new Error('请填写实际全屏对照与微调观察');await api(`${base()}/review-assembly`,{batchId,pageDigest:currentState.pageDigest,status,reviewer:'编辑器人工对照',evidence:audit.value});if(!own(key))return;notice.textContent='本次布局审核已记录。';}
 choices.onchange=()=>{batchId=choices.value;void refresh(false);};
 return {async open(options={}){session++;projectId=getProject().id;focusTask=options.taskId||options.requestId?options:null;readOnly=options.readOnly===true;if(options.requestId||options.taskId)batchId=getProject().sceneAssembly?.batches.find(b=>b.pageId===getPage().id&&b.members.some(m=>options.requestId&&m.requestId===options.requestId||options.taskId&&m.taskId===options.taskId))?.id;renderScope();scope.hidden=readOnly;audit.disabled=readOnly;await refresh();if(readOnly)for(const node of [create,advance,pause,apply,pass,revise])node.disabled=true;},close(){session++;clearTimeout(timer);}};
}

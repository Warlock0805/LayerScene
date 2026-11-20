import { pageDraft } from './page-state.js';
export function initSceneAssembly({root,getProject,getPage,acceptProject,api,onState=()=>{}}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
 const button=(label,id,action)=>{const n=el('button',label,id);n.type='button';n.disabled=true;n.onclick=()=>guard(action);return n;};
 const section=el('section',null,'scene-assembly'),summary=el('p','尚未建立装配批次','assembly-summary'),budget=el('p',null,'assembly-budget'),members=el('div',null,'assembly-members'),notice=el('p',null,'assembly-notice');notice.setAttribute('role','status');
 const choices=el('select',null,'assembly-batch'),details=el('details'),planView=el('div',null,'assembly-plan-view'),audit=el('textarea',null,'assembly-review-evidence');audit.maxLength=10000;
 const pause=button('暂停本批后续提交','assembly-pause',()=>setEnabled(false)),apply=button('采用已记录布局','assembly-apply',applyPlan),pass=button('记录布局合格','assembly-pass',()=>review('pass')),revise=button('记录需要微调','assembly-revise',()=>review('revise'));
 const closeoutSummary=el('p',null,'assembly-closeout-summary'),closeoutGaps=el('div',null,'assembly-closeout-gaps'),resume=button('继续本页文字与装配','assembly-closeout-continue',()=>setEnabled(true)),check=button('核对原装配与收尾状态','assembly-original-check',()=>refresh());
 const retirement=el('details',null,'assembly-retirement'),stopEvidence=el('textarea',null,'assembly-retire-evidence'),retire=button('永久停止此未开始批次','assembly-retire',retireBatch);stopEvidence.maxLength=2000;
 retirement.append(el('summary','停止暂停且未开始的批次'),el('p','仅双份持久记录证明尚未领取执行权、初始化或取得调用许可时可停止。原批准与记录保留，停止不会增加调用额度。'),field('原执行权与调用记录核对依据',stopEvidence),retire);
 details.append(el('summary','查看布局来源、明确关联与显示框'),planView);
 section.append(el('h2','装配与布局审核'),el('p','沿用已有批准、原请求与合格结果。图片合格、缺件和整页布局分别记录。'),field('本页装配批次',choices),summary,budget,members,closeoutSummary,closeoutGaps,check,resume,pause,retirement,details,apply,field('全屏对照与微调观察',audit),pass,revise,notice);root.append(section);
 let projectId,batchId,session=0,timer,busy=false,currentState=null,readOnly=false,focusTask=null,applyOperations=new Map(),auditKey=null,retirementSnapshot=null;const auditDrafts=new Map(),stopOperations=new Map(),stopEvidenceDrafts=new Map();
 const base=()=>`/api/projects/${projectId}`;
 const own=key=>key===session&&getProject()?.id===projectId&&!root.hidden;
 async function guard(action){if(busy)return;if(readOnly){notice.textContent='正在只读查看原任务装配状态，请从正常制作入口继续明确操作。';return;}busy=true;for(const n of [pause,apply,pass,revise,resume,retire])n.disabled=true;try{await action();}catch(e){notice.textContent=e.message+'；记录和当前画布保留。';}finally{busy=false;if(projectId&&!root.hidden)await refresh();}}
 const taskFor=(p,m)=>(p.componentGeneration?.tasks??[]).find(t=>t.approval.id===m.approvalId&&t.componentId===m.componentId&&!t.instance);
 const labels={asset_missing:'原素材缺失或摘要不符',not_dispatched:'待提交',queued:'等待执行',prepared:'规格已冻结',permission_consumed:'调用结果待核对',saved_pending_review:'候选待实际审核',rejected_content:'内容未通过',applied:'合格版本可用',delivered:'已审核待入库',budget_exhausted:'额度已用完',reconcile:'结果待核实',infrastructure_timeout:'超时待核对',ended_with_missing:'制作结束仍缺件',blocked_undispatched:'已核实未派发',paused:'已暂停',candidate:'候选待采用',conflict:'候选与当前编辑冲突'};
 function render(state){
  const p=getProject(),b=p.sceneAssembly?.batches.find(b=>b.id===batchId);currentState=state;onState(state);
  const stopped=p.executionStops?.some(s=>s.kind==='unstarted-batch'&&s.batchId===b?.id),historical=b?.members.some(m=>p.portableRecovery?.requestIds?.includes(m.requestId));
  retirement.hidden=!b||b.enabled!==false||readOnly||historical;retire.disabled=busy||!b||b.enabled!==false||stopped||historical||readOnly;stopEvidence.disabled=retire.disabled;
  if(stopped)notice.textContent='本批已永久停止；原批准、请求与预算记录保留供核对。';
  const key=projectId+':'+getPage().id+':'+(b?.id??'');if(key!==auditKey){if(auditKey){auditDrafts.set(auditKey,audit.value);stopEvidenceDrafts.set(auditKey,stopEvidence.value);}auditKey=key;audit.value=auditDrafts.get(key)??b?.review?.evidence??'';stopEvidence.value=stopEvidenceDrafts.get(key)??'';}audit.disabled=readOnly||!b;
  check.disabled=!b;check.hidden=!b;
  if(!b){summary.textContent='尚未建立装配批次';budget.textContent='请在上方清单成员与预算中明确执行，随后在此核对同一批次与布局。';members.replaceChildren();planView.replaceChildren();closeoutSummary.textContent='';closeoutGaps.replaceChildren();apply.disabled=pause.disabled=pass.disabled=revise.disabled=resume.disabled=true;return;}
  const textPending=state.texts.filter(v=>v.status!=='placed').length;
  const layoutLabel={pass:'整屏布局合格',revise:'整屏需要调整',pending:'整屏待实际对照审核'}[state.layout.status]??'整屏待实际对照审核';
  summary.textContent=`合格 ${state.qualified}/${state.total} · 缺件 ${state.missing.join('、')||'已齐备'} · 待关联文字 ${textPending} · ${state.status==='partial'?'部分成果 · ':''}${layoutLabel}`;
  const tasks=b.members.map(m=>taskFor(p,m)),reused=tasks.filter(t=>t?.binding).length+b.members.filter(m=>m.kind==='qualified-version').length,allocated=b.members.reduce((n,m)=>n+(m.maxCalls??0),0),actual=tasks.flatMap(t=>t?.events??[]).filter(e=>e.application?.work).length,pending=b.members.filter((m,i)=>m.kind!=='qualified-version'&&!tasks[i]).length;
  budget.textContent=`本批复用 ${reused} 件 · 尚未提交 ${pending} 件 · 沿用分配上限 ${allocated} 次 · 原账本已领取调用 ${actual} 次。排队不计实际调用；每件达到原上限停止。`;
  members.replaceChildren();for(const m of state.members)members.append(el('p',`${m.componentId} · ${m.name}：${m.production==='qualified'?'合格结果可复用':m.requestStatus==='unknown'?'原请求结果待核实':m.requestStatus==='failed'?'原请求失败':labels[m.production]??'制作记录待核对'}；${m.status==='placed'?'已关联画布':'待装配'}${m.error?'；'+m.error:''}`));
  const closeout=state.closeout,closeoutLabels={not_started:'待开始',queued:'已提交，等待处理',running:'正在核对文字与装配',unknown:'原收尾请求结果待核对',failed:'原收尾请求失败，保留成果待核对',paused:'已暂停',needs_input:'仍有缺口待处理',needs_adjustment:'整屏需要调整',complete:'整页已通过审核'};
  closeoutSummary.textContent=`普通文字与页级收尾负责人：组件制作协调者 · ${closeoutLabels[closeout?.status]??'待核对'}${closeout?.error?'；'+closeout.error:''}${closeout?.message?'；'+closeout.message:''}`;
  closeoutGaps.replaceChildren();for(const gap of closeout?.gaps??[]){const n=el('p',gap.message);n.dataset.kind=gap.kind;closeoutGaps.append(n);}
  resume.disabled=busy||stopped||historical||!closeout||!['not_started','paused','needs_input','needs_adjustment'].includes(closeout.status);
  const plan=b.plans.at(-1);planView.replaceChildren();
  if(plan){planView.append(el('p',plan.evidence),el('p',`来源 ${b.source.name} · 原图 ${b.source.width}×${b.source.height} · 页面 ${b.pageWidth}×${b.pageHeight}`));for(const m of [...plan.images,...plan.texts])planView.append(el('p',`${m.componentId??b.texts.find(t=>t.textRef===m.textRef)?.content} · 显示框 ${m.placement.x}, ${m.placement.y}, ${m.placement.width}×${m.placement.height} · ${m.instanceId?'关联已有图层':'独立图层'} · ${m.evidence}`));}
  else planView.append(el('p','在绑定聊天中观察参考与实际合格图片后，记录布局及现有图层的明确关联。也可先在画布手动微调，再记录当前布局。'));
  apply.disabled=busy||!plan;pause.disabled=busy||!b.enabled;pass.disabled=busy||state.status==='partial';revise.disabled=busy;if(readOnly)for(const node of [pause,apply,pass,revise,resume,retire])node.disabled=true;
 }
 async function refresh(schedule=true){
  clearTimeout(timer);const key=session;if(!projectId||root.hidden)return;
  try{const p=await api(base());if(!own(key))return;acceptProject(p);
   const d=pageDraft(p,getPage().id),batches=(p.sceneAssembly?.batches??[]).filter(b=>b.pageId===getPage()?.id&&(focusTask?focusTask.batchId?b.id===focusTask.batchId:b.members.some(m=>focusTask.requestId&&m.requestId===focusTask.requestId||focusTask.taskId&&m.taskId===focusTask.taskId):b.listDigest===d?.digest));choices.replaceChildren();for(const b of batches){const o=el('option',`批次 ${b.createdAt.replace('T',' ').slice(0,19)} · ${b.members.length} 件图片`);o.value=b.id;choices.append(o);}
   if(!batches.some(b=>b.id===batchId))batchId=batches.at(-1)?.id;choices.value=batchId??'';
   if(batchId){const observed=await api(`${base()}/assembly-state/${batchId}`),snapshot=await api(`${base()}/retire-unstarted-batch?batchId=${batchId}`);if(own(key)){retirementSnapshot=snapshot;render(observed);}}else{retirementSnapshot=null;render(null);}
  }catch(e){if(own(key))notice.textContent=e.message;}
  if(schedule&&own(key))timer=setTimeout(()=>refresh(),1500);
 }
 async function setEnabled(enabled){const key=session;await api(`${base()}/advance-assembly`,{batchId,enabled});if(!own(key))return;notice.textContent=enabled?'已继续本批明确工作；原请求与调用记录保持可核对。':'本批已暂停；在途结果保全，恢复后沿用原合格版本装配。';}
 async function retireBatch(){
  if(!stopEvidence.value.trim())throw new Error('请填写原执行权与调用记录的核对依据');
  if(!retirementSnapshot||retirementSnapshot.batchId!==batchId)throw new Error('请刷新并重新核对原批次');
  if(!confirm('永久停止此批次的原批准与未开始请求？原记录保留，此操作不能通过画布撤销恢复。'))return;
  const key=session,identity=JSON.stringify({...retirementSnapshot,evidence:stopEvidence.value.trim()});let input=stopOperations.get(identity);
  if(!input){input={...retirementSnapshot,evidence:stopEvidence.value.trim(),operationId:crypto.randomUUID()};stopOperations.set(identity,input);}
  const result=await api(`${base()}/retire-unstarted-batch`,input);if(!own(key))return;acceptProject(result.project);notice.textContent='本批已永久停止；原批准、请求与预算记录保留供核对。';
 }
 async function applyPlan(){const key=session,b=getProject().sceneAssembly.batches.find(v=>v.id===batchId),plan=b.plans.at(-1);let operationId=applyOperations.get(plan.digest);if(!operationId){operationId=crypto.randomUUID();applyOperations.set(plan.digest,operationId);}const result=await api(`${base()}/apply-assembly`,{batchId,planDigest:plan.digest,operationId});if(!own(key))return;acceptProject(result.project);notice.textContent='布局已应用，可返回画布选择和微调。';}
 async function review(status){const key=session;if(!audit.value.trim())throw new Error('请填写实际全屏对照与微调观察');await api(`${base()}/review-assembly`,{batchId,pageDigest:currentState.pageDigest,status,reviewer:'编辑器人工对照',evidence:audit.value});if(!own(key))return;notice.textContent='本次布局审核已记录。';}
 choices.onchange=()=>{batchId=choices.value;void refresh(false);};
 return {async open(options={}){session++;for(const node of [pause,apply,pass,revise,resume,retire])node.disabled=true;projectId=getProject().id;focusTask=options.batchId||options.taskId||options.requestId?options:null;readOnly=options.readOnly===true;if(options.batchId)batchId=options.batchId;else if(options.requestId||options.taskId)batchId=getProject().sceneAssembly?.batches.find(b=>b.pageId===getPage().id&&b.members.some(m=>options.requestId&&m.requestId===options.requestId||options.taskId&&m.taskId===options.taskId))?.id;audit.disabled=readOnly;await refresh();if(readOnly)for(const node of [pause,apply,pass,revise,resume,retire])node.disabled=true;},close(){session++;clearTimeout(timer);}};
}

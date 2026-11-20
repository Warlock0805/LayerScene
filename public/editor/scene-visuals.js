import { originalTaskActions } from './task-recovery.js';

export function initSceneVisuals({root,api,getProject,getPage,acceptProject,previewCandidate,onCandidate,onBack,readSettings,loadSettings,onSettingsChange=()=>{}}){
 const requestControls=new Map();
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(text,input)=>{const n=el('label',text);n.append(input);return n;};
 const title=el('h2','修改整体外观'),intro=el('p','保留当前页面的普通文字内容、样式与全部布局，只更新所选图片实例的美术素材。其他实例继续使用原版本。'),pageLabel=el('p'),scope=el('div',null,'scene-visuals-scope'),confirm=el('button','确认范围、路线与新增额度并制作','scene-visuals-confirm'),proposalView=el('div'),summary=el('p',null,'scene-visuals-summary'),results=el('div'),message=el('p',null,'scene-visuals-status'),choices=el('select',null,'scene-visuals-history'),resume=el('button','继续已确认范围'),pause=el('button','暂停后续提交');
 confirm.disabled=true;message.setAttribute('role','status');
 root.append(title,intro,pageLabel,scope,proposalView,confirm,field('已保存的整体外观范围',choices),resume,pause,summary,results,message);
 let rows=[],session=0,refreshSequence=0,projectId,pageId,proposal=null,signature=null,timer,busy=false,selectedId,savedProposals=[];
 const drafts=new Map(),base=()=>`/api/projects/${projectId}`,own=k=>k===session&&!root.hidden&&getProject()?.id===projectId&&getPage()?.id===pageId;
 const input=()=>({pageId,requirements:readSettings().input.visualRequirements,stopCondition:readSettings().approval.stopCondition,creationSettings:readSettings(),members:rows.filter(r=>r.include.checked).map(r=>({instanceId:r.instance.id,maxCalls:Number(r.calls.value)}))});
 const invalidate=()=>{signature=null;confirm.disabled=true;onSettingsChange();};
 const labels={queued:'等待执行',prepared:'规格已冻结',unknown:'结果待核实',failed:'制作失败',candidate:'合格候选待比较',conflict:'合格候选与新编辑冲突',adopted:'已采用',not_dispatched:'尚未提交',saved_pending_review:'候选待实际审核',rejected_content:'内容审核未通过',delivered:'已审核待入库',budget_exhausted:'额度已用完',ended_with_missing:'制作结束仍缺件',paused:'已暂停',permission_consumed:'结果待核实'};
 function preserve(){if(projectId&&pageId)drafts.set(`${projectId}:${pageId}`,{rows:rows.map(r=>({id:r.instance.id,checked:r.include.checked,calls:r.calls.value}))});}
 async function run(fn){if(busy)return;const key=session;busy=true;try{await fn();}catch(error){if(own(key))message.textContent=error.message;}finally{busy=false;}}
 function showProposal(p){
  proposalView.replaceChildren();proposalView.append(el('p',`当前页面：${p.pageName} · ${p.members.length} 件图片 · 本次新增最多 ${p.maxCalls} 次调用 · 透明优先路线。每件额度独立，旧批准与已用额度保持。`));
  for(const m of p.members)proposalView.append(el('p',`${m.name} · 当前素材版本 ${m.revision.versionNumber} · 本件最多 ${m.maxCalls} 次`));
  const details=el('details');details.append(el('summary','冻结版本、路径与范围详情'),el('pre',JSON.stringify({pageId:p.pageId,digest:p.digest,route:p.route,members:p.members.map(m=>({instanceId:m.instanceId,targetVersion:m.revision.targetVersion,source:m.revision.source}))},null,2)));proposalView.append(details);
 }
 async function refresh(){
  clearTimeout(timer);const key=session,sequence=++refreshSequence,active=()=>own(key)&&sequence===refreshSequence;if(!active())return;
  try{
   const p=await api(base());if(!active())return;
   const saved=savedProposals=(p.sceneVisuals?.proposals??[]).filter(p=>p.pageId===pageId);choices.replaceChildren();
   for(const item of saved){const o=el('option',`${item.createdAt.replace('T',' ').slice(0,19)} · ${item.members.length} 件图片${item.approval?' · 已确认':' · 待确认'}`);o.value=item.id;choices.append(o);}
   if(!saved.some(p=>p.id===selectedId))selectedId=saved.at(-1)?.id;choices.value=selectedId??'';
   results.replaceChildren();resume.disabled=pause.disabled=!saved.find(v=>v.id===selectedId)?.approval;
   if(selectedId){
    const current=await api(`${base()}/scene-visuals-state/${selectedId}`);if(!active())return;
    const stage=!current.approved?'范围待确认，尚未制作':current.status==='complete'?'所选素材已全部采用':current.status==='awaiting_adoption'?'合格结果待比较采用':current.members.every(m=>m.status==='not_dispatched')?'范围已确认，尚未制作':current.qualified?'部分成果':'已有制作记录，尚无合格成果';
    summary.textContent=`${current.pageName} · 合格 ${current.qualified}/${current.total} · 新增调用上限 ${current.maxCalls} 次 · 原账本已领取 ${current.actualCalls} 次 · ${stage}`;
    for(const m of current.members){
     const box=el('section');box.append(el('h3',m.name),el('p',`${labels[m.status]??'制作状态待核对'}${m.message?'；'+m.message:''}`));
     if(m.requestId&&m.taskId&&!m.qualified){
      const proposalId=current.proposalId,scope=key+':'+proposalId+':'+m.requestId;
      if(!requestControls.has(scope))requestControls.set(scope,originalTaskActions({api,base:base(),stage:'component',requestId:m.requestId,
       prefix:'scene-visual-original-'+m.instanceId,isCurrent:()=>own(key)&&selectedId===proposalId,refresh}));
      box.append(requestControls.get(scope));
     }
     const candidate=p.instanceEditing?.candidates.find(c=>c.id===m.candidateId);
     if(candidate){
      box.append(el('p',candidate.adoptedAt?'此候选已有采用记录；组件制作中可比较或恢复具体素材版本。':'合格候选已保存；在组件制作中比较后明确采用。'));
      if(onCandidate){const locate=el('button','在组件制作中查看候选',`scene-visuals-candidate-${m.instanceId}`);locate.type='button';locate.onclick=()=>onCandidate({pageId,instanceId:m.instanceId,candidateId:candidate.id});box.append(locate);}
     }
     results.append(box);
    }
   }else summary.textContent='选择当前页面的图片范围后，审阅新增制作要求与额度。';
  }catch(error){if(active())message.textContent=error.message;}
  if(active()){onSettingsChange();clearTimeout(timer);timer=setTimeout(()=>refresh(),1500);}
 }
 async function save(){return run(async()=>{const key=session,scope=input(),result=await api(`${base()}/scene-visuals-proposal`,{...scope,operationId:crypto.randomUUID()});if(!own(key))return;proposal=result;selectedId=result.id;signature=JSON.stringify(scope);confirm.disabled=false;showProposal(result);await refresh();if(!own(key))return;message.textContent='请核对当前页面、所选素材、路线与本次新增额度后明确确认。';});}
 confirm.onclick=()=>run(async()=>{if(!signature||signature!==JSON.stringify(input())){invalidate();throw new Error('范围或要求已变化，请重新审阅。');}const key=session;await api(`${base()}/approve-scene-visuals`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:`用户在修改整体外观入口明确确认页面 ${proposal.pageName}、${proposal.members.length} 件图片、透明优先路线、新增最多 ${proposal.maxCalls} 次及停止条件：${proposal.stopCondition}`});if(!own(key))return;await api(`${base()}/advance-scene-visuals`,{proposalId:proposal.id,enabled:true});if(!own(key))return;confirm.disabled=true;await refresh();if(!own(key))return;message.textContent='已保存本次新增批准并提交明确工作；合格结果先保存为候选。';});
 choices.onchange=()=>{selectedId=choices.value;const saved=savedProposals.find(p=>p.id===selectedId);if(saved?.creationSettings){loadSettings(saved.creationSettings);for(const row of rows){const member=saved.members.find(m=>m.instanceId===row.instance.id);row.include.checked=!!member;row.calls.value=String(member?.maxCalls??1);}proposal=saved;const {operationId,...original}=saved.input;signature=JSON.stringify(original);confirm.disabled=!!saved.approval;showProposal(saved);preserve();}void refresh();};resume.onclick=()=>run(async()=>{const key=session;await api(`${base()}/advance-scene-visuals`,{proposalId:selectedId,enabled:true});if(!own(key))return;await refresh();});pause.onclick=()=>run(async()=>{const key=session;await api(`${base()}/advance-scene-visuals`,{proposalId:selectedId,enabled:false});if(!own(key))return;await refresh();if(!own(key))return;message.textContent='后续提交已暂停，在途结果继续保全。';});
 return {save,describe(){const count=rows.filter(r=>r.include.checked).length,p=[...savedProposals,...(proposal?[proposal]:[])].find(p=>p.id===selectedId&&p.pageId===pageId&&p.projectId===projectId);return {count,input:`来源：当前分层界面 ${getPage().name}；保留普通文字与全部布局，仅更新所选 ${count} 件图片实例。结果为组件版本候选。`,budget:`所选 ${count} 件图片 · 新增总上限 ${readSettings().approval.maxCalls} 次 · ${p?(p.approval?'范围已确认；制作进度见本次图片记录。':'范围待确认，尚未制作。'):'请先保存并审阅图片范围、逐件额度与停止条件。'}`};},async open(options={}){session++;root.hidden=false;projectId=getProject().id;pageId=getPage().id;pageLabel.textContent=`当前页面：${getPage().name} · ${getPage().width} × ${getPage().height}`;const draft=options.proposalId?null:drafts.get(`${projectId}:${pageId}`),available=[...(getProject().sceneVisuals?.proposals??[]),...savedProposals].filter(p=>p.projectId===projectId&&p.pageId===pageId),saved=options.proposalId?available.find(p=>p.id===options.proposalId):available.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).at(-1);if(options.proposalId&&!saved)throw new Error('原整体外观提案不属于当前页面。');if(options.proposalId&&saved.creationSettings)loadSettings(saved.creationSettings);
  rows=[];scope.replaceChildren();for(const [index,instance] of getPage().instances.filter(n=>n.type==='image').entries()){const include=el('input'),calls=el('input',null,`scene-visuals-calls-${index}`),prior=draft?.rows.find(r=>r.id===instance.id)??(saved?{checked:saved.members.some(m=>m.instanceId===instance.id),calls:saved.members.find(m=>m.instanceId===instance.id)?.maxCalls??1}:null);include.type='checkbox';include.checked=prior?.checked??true;calls.type='number';calls.min='1';calls.max='6';calls.value=prior?.calls??'1';include.onchange=calls.oninput=()=>{invalidate();preserve();};const row=el('div');row.append(field(instance.name,include),field('本件新增调用上限',calls));scope.append(row);rows.push({instance,include,calls});}invalidate();if(saved){proposal=saved;selectedId=saved.id;const {operationId,...original}=saved.input;signature=JSON.stringify(original);confirm.disabled=!!saved.approval;showProposal(saved);}await refresh();},close(){preserve();root.hidden=true;session++;clearTimeout(timer);previewCandidate(null);}};
}

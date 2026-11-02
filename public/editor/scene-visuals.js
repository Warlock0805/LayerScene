export function initSceneVisuals({root,api,getProject,getPage,acceptProject,previewCandidate,onBack}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(text,input)=>{const n=el('label',text);n.append(input);return n;};
 const title=el('h2','修改整体外观'),back=el('button','返回画布','scene-visuals-back'),intro=el('p','保留当前页面的普通文字内容、样式与全部布局，只更新所选图片实例的美术素材。其他实例继续使用原版本。'),pageLabel=el('p'),scope=el('div'),requirements=el('textarea',null,'scene-visuals-requirements'),stop=el('textarea',null,'scene-visuals-stop'),review=el('button','审阅新增范围','scene-visuals-review'),confirm=el('button','确认范围、路线与新增额度并制作','scene-visuals-confirm'),proposalView=el('div'),summary=el('p',null,'scene-visuals-summary'),results=el('div'),message=el('p',null,'scene-visuals-status'),choices=el('select',null,'scene-visuals-history'),resume=el('button','继续已确认范围'),pause=el('button','暂停后续提交');
 stop.value='每件合格即停止；达到本件批准上限停止；未知结果先核对原记录。';confirm.disabled=true;message.setAttribute('role','status');
 root.append(title,back,intro,pageLabel,scope,field('新的美术要求',requirements),field('停止条件',stop),review,proposalView,confirm,field('已保存的整体外观范围',choices),resume,pause,summary,results,message);
 let rows=[],session=0,refreshSequence=0,projectId,pageId,proposal=null,signature=null,timer,busy=false,selectedId;
 const drafts=new Map(),base=()=>`/api/projects/${projectId}`,own=k=>k===session&&!root.hidden&&getProject()?.id===projectId&&getPage()?.id===pageId;
 const input=()=>({pageId,requirements:requirements.value,stopCondition:stop.value,members:rows.filter(r=>r.include.checked).map(r=>({instanceId:r.instance.id,maxCalls:Number(r.calls.value)}))});
 const invalidate=()=>{signature=null;confirm.disabled=true;};
 const labels={queued:'等待执行',prepared:'规格已冻结',unknown:'结果待核实',failed:'制作失败',candidate:'合格候选待比较',conflict:'合格候选与新编辑冲突',adopted:'已采用',not_dispatched:'尚未提交',saved_pending_review:'候选待实际审核',rejected_content:'内容审核未通过',delivered:'已审核待入库',budget_exhausted:'额度已用完',ended_with_missing:'制作结束仍缺件',paused:'已暂停',permission_consumed:'结果待核实'};
 function preserve(){if(projectId&&pageId)drafts.set(`${projectId}:${pageId}`,{requirements:requirements.value,stop:stop.value,rows:rows.map(r=>({id:r.instance.id,checked:r.include.checked,calls:r.calls.value}))});}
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
   const saved=(p.sceneVisuals?.proposals??[]).filter(p=>p.pageId===pageId);choices.replaceChildren();
   for(const item of saved){const o=el('option',`${item.createdAt.replace('T',' ').slice(0,19)} · ${item.members.length} 件图片${item.approval?' · 已确认':' · 待确认'}`);o.value=item.id;choices.append(o);}
   if(!saved.some(p=>p.id===selectedId))selectedId=saved.at(-1)?.id;choices.value=selectedId??'';
   results.replaceChildren();resume.disabled=pause.disabled=!saved.find(v=>v.id===selectedId)?.approval;
   if(selectedId){
    const current=await api(`${base()}/scene-visuals-state/${selectedId}`);if(!active())return;
    summary.textContent=`${current.pageName} · 合格 ${current.qualified}/${current.total} · 新增调用上限 ${current.maxCalls} 次 · 原账本已领取 ${current.actualCalls} 次 · ${current.status==='complete'?'所选素材已全部采用':current.status==='awaiting_adoption'?'合格结果待比较采用':'部分成果'}`;
    for(const m of current.members){
     const box=el('section');box.append(el('h3',m.name),el('p',`${labels[m.status]??'制作状态待核对'}${m.message?'；'+m.message:''}`));
     const candidate=p.instanceEditing?.candidates.find(c=>c.id===m.candidateId);
     if(candidate){
      const compare=el('button','在原位置比较',`scene-visuals-compare-${m.instanceId}`),returnButton=el('button','返回当前显示',`scene-visuals-return-${m.instanceId}`),adopt=el('button','采用此候选',`scene-visuals-adopt-${m.instanceId}`);
      compare.onclick=()=>previewCandidate({...candidate,projectId});returnButton.onclick=()=>previewCandidate(null);adopt.disabled=m.conflict||!!candidate.adoptedAt;
      if(candidate.adoptedAt&&m.status!=='adopted')box.append(el('p','此候选已有采用记录；如需再次切换，请恢复对应素材版本。'));
      adopt.onclick=()=>run(async()=>{const key=session,updated=await api(`${base()}/adopt-candidate`,{candidateId:candidate.id});if(!own(key))return;previewCandidate(null);acceptProject(updated);await refresh();if(!own(key))return;message.textContent='已采用合格素材，内容与布局保留；可使用顶部撤销或恢复。';});box.append(compare,returnButton,adopt);
     }
     const instance=p.pages.find(v=>v.id===pageId)?.instances.find(v=>v.id===m.instanceId);
     for(const version of p.versions.filter(v=>v.componentId===instance?.componentId&&v.id!==instance.versionId)){
      const restore=el('button',`恢复素材版本 ${p.versions.filter(v=>v.componentId===version.componentId).findIndex(v=>v.id===version.id)+1}`,`scene-visuals-restore-${m.instanceId}-${version.id}`);
      restore.onclick=()=>run(async()=>{const key=session,listing=await api(`${base()}/instance-candidates?pageId=${pageId}&instanceId=${instance.id}`);if(!own(key))return;const updated=await api(`${base()}/restore-version`,{operationId:crypto.randomUUID(),pageId,instanceId:instance.id,versionId:version.id,targetVersion:listing.targetVersion});if(!own(key))return;previewCandidate(null);acceptProject(updated);await refresh();if(!own(key))return;message.textContent='已恢复既有素材版本，布局保持；可撤销。';});box.append(restore);
     }
     results.append(box);
    }
   }else summary.textContent='选择当前页面的图片范围后，审阅新增制作要求与额度。';
  }catch(error){if(active())message.textContent=error.message;}
  if(active()){clearTimeout(timer);timer=setTimeout(()=>refresh(),1500);}
 }
 back.onclick=()=>{previewCandidate(null);onBack();};requirements.oninput=stop.oninput=()=>{invalidate();preserve();};
 review.onclick=()=>run(async()=>{const key=session,scope=input(),result=await api(`${base()}/scene-visuals-proposal`,{...scope,operationId:crypto.randomUUID()});if(!own(key))return;proposal=result;selectedId=result.id;signature=JSON.stringify(scope);confirm.disabled=false;showProposal(result);await refresh();if(!own(key))return;message.textContent='请核对当前页面、所选素材、路线与本次新增额度后明确确认。';});
 confirm.onclick=()=>run(async()=>{if(!signature||signature!==JSON.stringify(input())){invalidate();throw new Error('范围或要求已变化，请重新审阅。');}const key=session;await api(`${base()}/approve-scene-visuals`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:`用户在修改整体外观入口明确确认页面 ${proposal.pageName}、${proposal.members.length} 件图片、透明优先路线、新增最多 ${proposal.maxCalls} 次及停止条件：${proposal.stopCondition}`});if(!own(key))return;await api(`${base()}/advance-scene-visuals`,{proposalId:proposal.id,enabled:true});if(!own(key))return;confirm.disabled=true;await refresh();if(!own(key))return;message.textContent='已保存本次新增批准并提交明确工作；合格结果先保存为候选。';});
 choices.onchange=()=>{selectedId=choices.value;void refresh();};resume.onclick=()=>run(async()=>{const key=session;await api(`${base()}/advance-scene-visuals`,{proposalId:selectedId,enabled:true});if(!own(key))return;await refresh();});pause.onclick=()=>run(async()=>{const key=session;await api(`${base()}/advance-scene-visuals`,{proposalId:selectedId,enabled:false});if(!own(key))return;await refresh();if(!own(key))return;message.textContent='后续提交已暂停，在途结果继续保全。';});
 return {async open(){session++;projectId=getProject().id;pageId=getPage().id;pageLabel.textContent=`当前页面：${getPage().name} · ${getPage().width} × ${getPage().height}`;const draft=drafts.get(`${projectId}:${pageId}`);if(draft){requirements.value=draft.requirements;stop.value=draft.stop;}
  rows=[];scope.replaceChildren();for(const [index,instance] of getPage().instances.filter(n=>n.type==='image').entries()){const include=el('input'),calls=el('input',null,`scene-visuals-calls-${index}`),prior=draft?.rows.find(r=>r.id===instance.id);include.type='checkbox';include.checked=prior?.checked??true;calls.type='number';calls.min='1';calls.max='6';calls.value=prior?.calls??'1';include.onchange=calls.oninput=()=>{invalidate();preserve();};const row=el('div');row.append(field(instance.name,include),field('本件新增调用上限',calls));scope.append(row);rows.push({instance,include,calls});}invalidate();await refresh();},close(){preserve();session++;clearTimeout(timer);previewCandidate(null);}};
}

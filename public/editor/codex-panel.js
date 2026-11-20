import { preserveDetails } from './disclosure-state.js';
export function initCodexPanel({ root, getSelection, getContext=getSelection, acceptProject, api, conversations, previewCandidate = () => {} }) {
  const el = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  const heading = el('h2', '选中对象修订与候选');
  const bindingLabel = el('p', '正在读取绑定聊天…'); bindingLabel.className = 'muted';
  const targetLabel = el('p', '请先选择文字或图片对象'); targetLabel.className = 'muted';
  const form = el('form'), label = el('label', '修改意见'), input = el('textarea');
  input.id = 'codex-instruction'; input.rows = 3; input.maxLength = 12000; input.placeholder = '例如：把文案改为立即购买，或把图片向右移 30 像素'; label.append(input);
  const submit = el('button', '提交修改建议'); submit.id = 'codex-submit'; submit.className = 'primary'; submit.type = 'submit';
  const fresh = el('button', '新建请求'); fresh.id = 'codex-new'; fresh.type = 'button';
  const recover = el('button', '核对原请求'); recover.id = 'codex-recover'; recover.type = 'button';
  const mode=el('select');mode.id='codex-mode';for(const [value,text] of [['edit','文字或布局修改'],['image','重新制作选中图片']]){const option=el('option',text);option.value=value;mode.append(option);}mode.value='edit';
  const budget=el('input');budget.id='revision-budget';budget.type='number';budget.min=1;budget.max=6;budget.value='1';
  const stop=el('input');stop.id='revision-stop';stop.value='合格即停止，达到本次上限停止';
  const generationFields=el('div');generationFields.hidden=true;const budgetLabel=el('label','本次新增调用上限');budgetLabel.append(budget);const stopLabel=el('label','停止条件');stopLabel.append(stop);generationFields.append(budgetLabel,stopLabel);
  const review=el('div'),approve=el('button','确认新增范围并提交');review.id='revision-review';approve.id='revision-approve';approve.type='button';approve.hidden=true;
  const modeLabel=el('label','修改方式');modeLabel.append(mode);form.append(modeLabel,label,generationFields,submit,fresh,recover,review,approve);
  mode.onchange=()=>{generationFields.hidden=mode.value!=='image';view.proposal=null;view.reviewText='';approve.hidden=true;approve.disabled=false;review.textContent='';captureFields();render();};
  const status = el('p', '输入修改意见并明确提交后才会发送。'); status.id = 'codex-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const selectionSource=el('p');selectionSource.id='revision-source';
  const targetInfo = el('p'); targetInfo.className = 'muted';
  const details = el('details'), summary = el('summary', '查看请求上下文与候选'), output = el('pre'); details.append(summary, bindingLabel, targetInfo, output);
  const records = el('div'); records.id = 'codex-records';
  const candidates=el('div');candidates.id='instance-candidates';root.append(heading,targetLabel,selectionSource,form,status,candidates,details,records);
  const scopes=new Map(),draftKey='layerscene-codex-editor-drafts';let view=null;
  const feedback=(text,owner=view,selectionEpoch=null)=>{owner.actionMessage=text;owner.actionSelectionEpoch=selectionEpoch;if(owner===view)status.textContent=text;};
  let binding, timer, busy = false,lastSelection='',candidateRenderKey='',loadingCandidates=null,candidateSelectionEpoch=0;
  const storageKey = 'layerscene-codex-editor-requests';
  let saved = [];
  try { saved = JSON.parse(sessionStorage.getItem(storageKey) || '[]'); if (!Array.isArray(saved)) saved = []; } catch {}
  let drafts={};try{drafts=JSON.parse(sessionStorage.getItem(draftKey)??'{}');if(!drafts||typeof drafts!=='object'||Array.isArray(drafts))drafts={};}catch{}
  const recordScope=record=>{const c=record.context??record.inputContext;return c?.projectId&&c?.pageId?`${c.projectId}:${c.pageId}`:'';};
  const contextScope=()=>{const c=getContext();return c?`${c.project.id}:${c.page.id}`:'';};
  const persistDrafts=()=>{for(const [key,value]of scopes)if(key)drafts[key]={text:value.text,mode:value.mode,budget:value.budget,stop:value.stop,pendingAdoptions:value.pendingAdoptions,pendingRestores:value.pendingRestores,currentRequestId:value.current?.requestId??null};sessionStorage.setItem(draftKey,JSON.stringify(drafts));};
  function captureFields(){if(!view)return;Object.assign(view,{text:input.value,mode:mode.value,budget:budget.value,stop:stop.value});persistDrafts();}
  function syncScope(){
    const key=contextScope();if(view?.key===key)return;
    captureFields();
    if(!scopes.has(key)){
      const draft=drafts[key],record=draft?saved.find(r=>r.requestId===draft.currentRequestId&&recordScope(r)===key):saved.findLast(r=>key&&recordScope(r)===key);
      scopes.set(key,{key,current:record??null,text:draft?.text??record?.text??'',mode:draft?.mode??'edit',budget:draft?.budget??'1',stop:draft?.stop??'合格即停止，达到本次上限停止',pendingAdoptions:draft?.pendingAdoptions??[],pendingRestores:draft?.pendingRestores??{},adopting:new Set(),restoring:new Set(),submitting:false,proposal:null,actionMessage:'',reviewText:''});
    }
    view=scopes.get(key);input.value=view.text;mode.value=view.mode;budget.value=view.budget;stop.value=view.stop;
    generationFields.hidden=mode.value!=='image';review.textContent=view.reviewText;approve.hidden=!view.proposal;approve.disabled=view.submitting;
  }
  input.oninput=budget.oninput=stop.oninput=captureFields;
  const persist = () => { sessionStorage.setItem(storageKey, JSON.stringify(saved));persistDrafts(); };
  const statusLabels = { submitting: '正在提交', queued: '等待聊天执行', running: '聊天正在处理', completed: '已收到回复', failed: '请求失败', unknown: '结果待核实；原请求仍可接收迟到回复，请勿重新派发' };
  const unsettled=record=>record&&!record.localRejected&&!['completed','failed','closed'].includes(record.status);
  function outstandingEdit(){
    const selection=getSelection();
    return selection&&saved.findLast(record=>unsettled(record)&&recordScope(record)===view.key&&
      (record.context??record.inputContext)?.instanceId===selection.instance.id);
  }
  function renderRecords() {
    records.replaceChildren();
    for (const record of saved.filter(r=>view.key&&recordScope(r)===view.key).reverse()) {
      const button = el('button', `${record.context?.targetSnapshot?.name ?? '选中对象'} · ${statusLabels[record.status] ?? '待查询'}`);
      button.type = 'button'; button.className = 'codex-record';
      button.onclick = () => { view.current = record; input.value = record.text;captureFields();render(); poll(); }; records.append(button);
    }
  }
  function render() {
    syncScope();
    const selection = getSelection();
    targetLabel.textContent = selection ? `当前选中：${selection.project.name} / ${selection.page.name} / ${selection.instance.name}` : '请先选择文字或图片对象';
    const version=selection?.project.versions?.find(v=>v.id===selection.instance.versionId);
    selectionSource.textContent=selection?selection.instance.type==='image'?`仅选中实例；素材版本 ${selection.project.versions.filter(v=>v.componentId===selection.instance.componentId).findIndex(v=>v.id===version?.id)+1} · 原图 ${version?.width??'?'} × ${version?.height??'?'}；位置 ${selection.instance.x}, ${selection.instance.y} · 显示 ${selection.instance.width} × ${selection.instance.height}。局部要求由下方文字明确；布局、普通文字与其他实例保持。`:'普通文字与布局修改形成候选，比较后明确采用；图片制作额度独立。':'在画布选择一个对象后，回到组件制作查看本对象的修订与候选。';
    if(selection&&selection.instance.type!=='image'&&mode.value==='image'){mode.value='edit';generationFields.hidden=true;}
    mode.disabled=selection?.instance.type!=='image';submit.textContent=mode.value==='image'?'审阅局部制作范围':'提交修改建议';
    const pending=outstandingEdit();
    submit.disabled = !binding || !selection || view.submitting || (mode.value!=='image'&&!!(view.current||pending));
    fresh.disabled=!!pending;
    recover.hidden=!!binding&&!view.current&&!pending;
    recover.textContent=binding?'核对原请求':'恢复连接';
    if (view.current) {
      status.textContent = view.current.connectionError || view.current.application?.message || `${statusLabels[view.current.status] ?? '正在查询'}${view.current.reasonCode === 'busy' ? '（聊天忙碌）' : view.current.reasonCode === 'not-loaded' ? '（聊天尚未加载）' : view.current.status === 'queued' ? '（排队原因待核实）' : ''}${view.current.error ? `：${view.current.error}` : ''}`;
      targetInfo.textContent = `请求 ${view.current.requestId}；原目标 ${view.current.context?.project?.name ?? view.current.inputContext?.projectId ?? ''} / ${view.current.context?.page?.name ?? ''} / ${view.current.context?.targetSnapshot?.name ?? ''}`;
      output.textContent = JSON.stringify({ context: view.current.context ?? view.current.inputContext, application: view.current.application, response: view.current.response }, null, 2);
    } else { status.textContent = pending?'此对象有待核对的原请求。':'输入修改意见并明确提交后才会发送。'; targetInfo.textContent = ''; output.textContent = ''; }
    if(view.actionMessage&&(view.actionSelectionEpoch==null||view.actionSelectionEpoch===candidateSelectionEpoch))status.textContent=view.actionMessage;
    renderRecords();
  }
  const keyOf=s=>s?`${s.project.id}:${s.page.id}:${s.instance.id}`:'';
  const restoreKeyOf=(selection,version)=>`${selection.instance.id}:${version.id}`;
  // 同一实例的绑定或编辑状态变化后，旧查询的恢复目标也会失效。
  const candidateTargetOf=s=>s?JSON.stringify([candidateSelectionEpoch,keyOf(s),s.project.targetVersions?.[s.instance.id]??0,s.instance]):'';
  let focusSession=0,focusEpoch=0;
  document.addEventListener?.('focusin',event=>{if(event.target!==document.body)focusEpoch++;},true);
  function captureRestoreFocus(button,previewId){return document.activeElement===button?{session:focusSession,epoch:focusEpoch,key:keyOf(getSelection()),button,previewId}:null;}
  function finishRestoreFocus(savedFocus){
    if(!savedFocus||savedFocus.session!==focusSession||savedFocus.epoch!==focusEpoch||savedFocus.key!==keyOf(getSelection()))return;
    const active=document.activeElement;if(active&&active!==document.body&&active!==savedFocus.button&&active.isConnected)return;
    for(let node=root;node;node=node.parentElement)if(node.hidden)return;
    const buttons=[...candidates.querySelectorAll('button')],next=buttons.find(button=>button.id===savedFocus.previewId&&!button.disabled)??buttons.find(button=>button.id==='candidate-current'&&!button.disabled);next?.focus();
  }
  let previewEpoch=0;
  function showPreview(candidate){previewEpoch++;previewCandidate(candidate);}
  async function loadCandidates(){
    const selection=getSelection(),key=keyOf(selection);if(!selection)return;
    const epoch=candidateSelectionEpoch,target=candidateTargetOf(selection);
    if(loadingCandidates){
      const pending=loadingCandidates;
      await pending.finished;
      const current=getSelection();
      if(epoch===candidateSelectionEpoch&&key===keyOf(current)&&pending.target!==candidateTargetOf(current))return loadCandidates();
      return;
    }
    let release;
    loadingCandidates={target,finished:new Promise(resolve=>{release=resolve;})};
    const isCurrent=()=>target===candidateTargetOf(getSelection());
    try{const value=await api(`/api/projects/${selection.project.id}/instance-candidates?pageId=${selection.page.id}&instanceId=${selection.instance.id}`);if(!isCurrent())return;
      const owner=view,preparation=owner.pendingPreparation,restoreCurrent=!view.current&&!saved.some(r=>recordScope(r)===view.key)&&!input.value.trim();
      for(const record of value.requests??[]){
        if(['completed','failed'].includes(record.status)||!binding)remember(record);
        else{
          try{const receipt=await read(`/requests/${encodeURIComponent(record.requestId)}`);if(isCurrent())remember(receipt);}catch{}
          if(!isCurrent())return;
        }
      }
      if(preparation&&owner.pendingPreparation===preparation&&!owner.current&&owner.actionMessage===preparation.message&&input.value===preparation.text&&selection.instance.id===preparation.instanceId){const original=saved.find(r=>r.requestId===preparation.requestId&&recordScope(r)===owner.key);if(original){owner.current=original;owner.actionMessage='';owner.pendingPreparation=null;persist();render();}}
      if(restoreCurrent&&value.requests?.length){owner.current=saved.find(r=>r.requestId===value.requests.at(-1).requestId);input.value=owner.current?.text??'';captureFields();render();}
      const adoptionStates=value.candidates.map(candidate=>[owner.pendingAdoptions.includes(candidate.id),owner.adopting.has(candidate.id)]);
      const restoreStates=value.versions.map(version=>{
        const key=restoreKeyOf(selection,version);
        return [owner.pendingRestores[key],owner.restoring.has(key)];
      });
      const renderKey=JSON.stringify([target,value,adoptionStates,restoreStates]);
      if(renderKey!==candidateRenderKey){candidateRenderKey=renderKey;renderCandidates(getSelection(),value);}
    }catch(error){
      if(isCurrent()){candidateRenderKey='';candidates.textContent=`候选读取失败：${error.message}。可恢复连接后继续查看。`;}
    }finally{loadingCandidates=null;release();}
  }
  function renderCandidates(selection,value){
    const focused=document.activeElement;let inside=false,visible=true;
    for(let node=focused;node;node=node.parentElement)if(node===candidates){inside=true;break;}
    for(let node=root;node;node=node.parentElement)if(node.hidden)visible=false;
    preserveDetails(candidates,selection.project.id+':'+selection.page.id+':'+selection.instance.id,()=>renderCandidateContent(selection,value));
    if(inside&&visible){const buttons=candidates.querySelectorAll('button'),next=[...buttons].find(button=>button.id===focused.id&&!button.disabled)??[...buttons].find(button=>button.id==='candidate-current');next?.focus();}
  }
  function renderCandidateContent(selection,value){
    const owner=view,epoch=candidateSelectionEpoch,key=keyOf(selection);
    const isCurrent=()=>owner===view&&epoch===candidateSelectionEpoch&&key===keyOf(getSelection());
    const actionFeedback=text=>{if(isCurrent())feedback(text,owner,epoch);};
    const clearSubmittedPreview=submittedPreview=>{if(isCurrent()&&previewEpoch===submittedPreview)showPreview(null);};
    candidates.replaceChildren();
    const heading=el('h3','当前对象的候选与历史');candidates.append(heading);
    if(!value.candidates.length)candidates.append(el('p','当前对象还没有修改候选。'));
    const original=el('button','返回当前显示');original.id='candidate-current';original.type='button';original.onclick=()=>showPreview(null);candidates.append(original);
    for(const candidate of value.candidates.slice().reverse()){
      const row=el('div'),label=el('p',`${candidate.requirements??'对象修改'} · ${candidate.adoptedAt?'已采用':candidate.conflict?'目标已变化，保留候选':'待采用'}`),preview=el('button','在原位置预览'),adopt=el('button','采用此候选');preview.type=adopt.type='button';preview.id=`preview-${candidate.id}`;adopt.id=`adopt-${candidate.id}`;
      preview.onclick=()=>showPreview({...candidate,projectId:selection.project.id});
      const updateAdoptButton=()=>{
        const adopting=owner.adopting.has(candidate.id),pending=owner.pendingAdoptions.includes(candidate.id);
        adopt.disabled=adopting||((candidate.conflict||!!candidate.adoptedAt)&&!(pending&&candidate.adoptedAt));
        adopt.textContent=adopting?'正在保存候选采用…':pending?'重试保存此候选':'采用此候选';
      };
      updateAdoptButton();
      adopt.onclick=async()=>{
        if(adopt.disabled||owner.adopting.has(candidate.id)||!isCurrent())return;
        const submittedPreview=previewEpoch;
        owner.adopting.add(candidate.id);
        updateAdoptButton();
        let savedProject;
        try{
          savedProject=await api(`/api/projects/${selection.project.id}/adopt-candidate`,{candidateId:candidate.id});
          owner.pendingAdoptions=owner.pendingAdoptions.filter(id=>id!==candidate.id);
        }catch(error){
          if(!owner.pendingAdoptions.includes(candidate.id))owner.pendingAdoptions.push(candidate.id);
          actionFeedback(`采用失败：${error.message}。候选与原目标记录保留，可重试保存同一候选。`);
        }finally{
          owner.adopting.delete(candidate.id);
          persistDrafts();
        }
        if(savedProject){
          clearSubmittedPreview(submittedPreview);
          acceptProject(savedProject);
          actionFeedback('候选已采用并保存，可撤销或恢复。');
        }else updateAdoptButton();
        await loadCandidates();
      };
      const info=el('details'),summary=el('summary','来源与审核详情'),body=el('pre');info.dataset.disclosureKey='candidate:'+candidate.id;body.textContent=JSON.stringify({source:candidate.source,original:candidate.targetSnapshot,candidate:candidate.preview,message:candidate.message},null,2);info.append(summary,body);row.append(label,preview,adopt,info);candidates.append(row);
    }
    for(const [index,version] of value.versions.entries()){
      const row=el('div'),label=el('span',`素材版本 ${index+1} · ${version.generation?'已审核生成':'导入原图'}${version.id===selection.instance.versionId?' · 当前绑定':''}`),preview=el('button','比较此版本'),restore=el('button','恢复此版本');preview.type=restore.type='button';preview.id=`version-preview-${version.id}`;restore.id=`version-restore-${version.id}`;
      preview.onclick=()=>showPreview({projectId:selection.project.id,pageId:selection.page.id,instanceId:selection.instance.id,preview:{...selection.instance,versionId:version.id}});
      const restoreKey=restoreKeyOf(selection,version);
      const updateRestoreButton=()=>{
        const restoring=owner.restoring.has(restoreKey),pending=owner.pendingRestores[restoreKey];
        restore.disabled=restoring||version.id===selection.instance.versionId&&!pending;
        restore.textContent=restoring?'正在保存版本恢复…':pending?'重试保存此版本恢复':'恢复此版本';
      };
      updateRestoreButton();
      restore.onclick=async()=>{
        if(restore.disabled||owner.restoring.has(restoreKey)||!isCurrent())return;
        const submittedPreview=previewEpoch;
        const savedFocus=captureRestoreFocus(restore,preview.id);
        const operation=owner.pendingRestores[restoreKey]??{operationId:crypto.randomUUID(),pageId:selection.page.id,instanceId:selection.instance.id,versionId:version.id,targetVersion:value.targetVersion};
        owner.restoring.add(restoreKey);
        owner.pendingRestores[restoreKey]=operation;
        persistDrafts();
        updateRestoreButton();
        let savedProject;
        try{
          savedProject=await api(`/api/projects/${selection.project.id}/restore-version`,operation);
          delete owner.pendingRestores[restoreKey];
        }catch(error){
          const conflict=error.status===409&&/目标已变化/.test(error.message);
          if(conflict)delete owner.pendingRestores[restoreKey];
          actionFeedback(`恢复失败：${error.message}。${conflict?'请重新比较当前对象后明确恢复。':'原恢复操作保留，可重试保存。'}`);
        }finally{
          owner.restoring.delete(restoreKey);
          persistDrafts();
        }
        try{
          if(savedProject){
            clearSubmittedPreview(submittedPreview);
            acceptProject(savedProject);
            actionFeedback('素材版本已恢复并保存，可撤销。');
          }else updateRestoreButton();
          await loadCandidates();
        }finally{finishRestoreFocus(savedFocus);}
      };
      row.append(label,preview,restore);candidates.append(row);
    }
    for(const request of value.requests??[]){if(request.status==='failed'||request.status==='unknown')candidates.append(el('p',`${statusLabels[request.status]}：${request.error??'请核对原请求'}`));}
    for(const task of value.tasks??[]){const line=el('p',`局部制作：${task.error??({queued:'等待处理',permission_consumed:'处理中或结果待核对',saved_pending_review:'待审核',rejected_content:'内容审核未通过',budget_exhausted:'额度已用尽',candidate:'候选已保存',conflict:'目标已变化，候选保留'}[task.status]??task.status)}；本次上限 ${task.maxCalls} 次`);candidates.append(line);}
  }
  async function read(path, body) {
    if(conversations)return conversations.bridge('/api/codex',path,body);
    const response = await fetch(`/api/codex${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-LayerScene-Session': binding.sessionToken }, body: body === undefined ? undefined : JSON.stringify(body) });
    const value = await response.json(); if (!response.ok) throw Object.assign(new Error(value.error), { status: response.status }); return value;
  }
  function remember(value) {
    const old = saved.find(item => item.requestId === value.requestId);
    if (old && (old.revision ?? 0) > (value.revision ?? 0)) return;
    if (old) Object.assign(old, value, { connectionError: null }); else saved.push(value);
    for(const owner of scopes.values())if(owner.current?.requestId===value.requestId)owner.current=old??value;
    persist(); render();
  }
  async function poll() {
    if (!binding || busy) return;
    busy = true;
    try {
      for (const record of saved) {
        if (record.localRejected) continue;
        // 完成记录也只读查询，以获取工程切换后的当前状态。
        try {
          const value = await read(`/requests/${encodeURIComponent(record.requestId)}`); remember(value);
          if (value.application?.status === 'applied') {
            const project = await api(`/api/projects/${value.context.projectId}`); acceptProject(project);
          }
        } catch (error) { if (record.localRejected) continue; record.connectionError = `连接查询失败：${error.message}。原请求记录保留；恢复连接只查询，不重新提交。`; if (view.current === record) render(); }
      }
      await loadCandidates();
    } finally { busy = false; clearTimeout(timer); timer = setTimeout(poll, 1200); }
  }
  form.onsubmit = async event => {
    event.preventDefault();syncScope();view.actionMessage='';view.pendingPreparation=null;if (view.submitting || (mode.value!=='image'&&(view.current||outstandingEdit())) || !binding) return;
    const selection = getSelection(); if (!selection || !input.value.trim()) { feedback('请选择对象并填写修改意见。'); return; }
    const { project, page, instance } = selection,owner=view;captureFields();
    if(mode.value==='image'){
      const ownSession=focusSession,submitted={pageId:page.id,instanceId:instance.id,requirements:input.value.trim(),maxCalls:Number(budget.value),stopCondition:stop.value};
      owner.proposal=null;owner.reviewText='';review.textContent='';approve.hidden=true;
      owner.submitting=true;render();try{
        const proposal=await api(`/api/projects/${project.id}/revision-proposal`,submitted);
        if(owner!==view||ownSession!==focusSession||keyOf(selection)!==keyOf(getSelection())||mode.value!=='image'||input.value.trim()!==submitted.requirements||Number(budget.value)!==submitted.maxCalls||stop.value!==submitted.stopCondition){
          if(owner===view)feedback('当前对象或制作要求已变化，请重新审阅当前范围。',owner);return;
        }
        owner.proposal=proposal;owner.reviewText=`仅修改 ${project.name} / ${proposal.pageName} / ${proposal.targetSnapshot.name}；原版本 ${proposal.versionNumber}，原素材 ${proposal.assetVersion.width} × ${proposal.assetVersion.height}。要求：${proposal.requirements}。透明优先；本次新增最多 ${proposal.maxCalls} 次；${proposal.stopCondition}。保留布局及其他引用；普通文字独立。确认后才会提交。`;
        review.textContent=owner.reviewText;approve.hidden=false;approve.disabled=false;feedback('请审阅本次新增制作范围与调用上限。',owner);
      }catch(error){feedback(`范围准备失败：${error.message}`,owner);}finally{owner.submitting=false;render();}return;
    }
    view.current = { requestId: crypto.randomUUID(), targetThreadId: binding.targetThreadId, text: input.value, status: 'submitting', context: { projectId: project.id, pageId: page.id, instanceId: instance.id, inputRevision: project.revision, targetSnapshot: structuredClone(instance) } };
    const submitted = view.current;
    saved.push(view.current); persist(); view.submitting = true; render();
    try {
      const result=await read('/requests',submitted);
      if(result.requestId!==submitted.requestId)submitted.requestId=result.requestId;
      remember(result);
    }
    catch (error) {
      if(error.preparationRequired){saved=saved.filter(r=>r!==submitted);owner.current=null;owner.pendingPreparation={requestId:submitted.requestId,instanceId:instance.id,text:submitted.text,message:error.message};feedback(error.message,owner);}
      else if (error.notDispatched || error.cancelled || error.status >= 400 && error.status < 500) Object.assign(submitted, { status: 'failed', error: `${error.message}。可点击新建请求恢复。`, localRejected: true, connectionError: null });
      else Object.assign(submitted, { status: 'unknown', connectionError: `提交结果待核实：${error.message}。请恢复连接核对原请求。` });
      persist();
    }
    finally { owner.submitting = false; render(); poll(); }
  };
  approve.onclick=async()=>{
    const selection=getSelection();if(view.submitting||!view.proposal||!selection)return;
    if(input.value.trim()!==view.proposal.requirements||Number(budget.value)!==view.proposal.maxCalls||stop.value.trim()!==view.proposal.stopCondition||keyOf(selection)!==`${view.proposal.projectId}:${view.proposal.pageId}:${view.proposal.instanceId}`){feedback('对象、要求、调用上限或停止条件已变化，请重新审阅本次范围。');view.proposal=null;review.textContent='';approve.hidden=true;return;}
    const owner=view,proposal=structuredClone(view.proposal);owner.submitting=true;approve.disabled=true;let record,canRetry=false;
    try{
      const approval=await api(`/api/projects/${proposal.projectId}/approve-revision`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'用户在编辑器审阅冻结的目标、修订要求、路线、新增调用上限与停止条件后明确确认'});
      const b=await api('/api/component-codex/binding');record={requestId:crypto.randomUUID(),targetThreadId:b.targetThreadId,text:proposal.requirements,context:{projectId:proposal.projectId,pageId:proposal.pageId,instanceId:proposal.instanceId,componentId:proposal.row.id,approvalId:approval.id,maxCalls:proposal.maxCalls}};
      if(conversations)await conversations.bridge('/api/component-codex','/requests',record);
      else{const response=await fetch('/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':b.sessionToken},body:JSON.stringify(record)});const value=await response.json();if(!response.ok)throw new Error(value.error);}feedback('局部制作已提交；原绑定保持，可在候选与历史中核对进度。',owner);owner.proposal=null;owner.reviewText='';if(owner===view)approve.hidden=true;await loadCandidates();
    }catch(error){
      canRetry=error.preparationRequired===true;
      feedback(canRetry?error.message:`局部制作提交${record?'结果待核对':'失败'}：${error.message}。请查看已有记录，不重复派发。`,owner);
    }finally{
      owner.submitting=false;
      if(canRetry&&owner===view&&owner.proposal?.id===proposal.id)approve.disabled=false;
      render();
    }
  };
  fresh.onclick = () => { if(outstandingEdit())return;view.actionMessage='';view.pendingPreparation=null;view.proposal=null;view.reviewText='';approve.hidden=true;review.textContent='';view.current = null; input.value = '';captureFields(); render(); input.focus(); };
  recover.onclick = () => { if (binding){view.current??=outstandingEdit()??null;render();return poll();}return connect(); };
  async function connect() {
    try { binding = await api('/api/codex/binding'); bindingLabel.textContent = binding.routing==='project-conversations'?'使用当前工程的主聊天':`绑定聊天：${binding.targetThreadId}`; render(); poll(); }
    catch (error) { feedback(`连接失败：${error.message}`); }
  }
  render(); connect();
  function selectionChanged(){syncScope();const key=keyOf(getSelection());if(key!==lastSelection){focusSession++;candidateSelectionEpoch++;lastSelection=key;candidateRenderKey='';showPreview(null);if(view.proposal&&key!==`${view.proposal.projectId}:${view.proposal.pageId}:${view.proposal.instanceId}`){view.proposal=null;view.reviewText='';approve.hidden=true;review.textContent='';}candidates.replaceChildren();}render();return loadCandidates();}
  return {
    selectionChanged,
    async open(options={}){
      const selection=getSelection();
      if(options.instanceId&&options.instanceId!==selection?.instance.id||options.pageId&&options.pageId!==getContext()?.page.id)throw new Error('修订目标与当前选中对象不一致');
      focusSession++;syncScope();
      if(options.mode!==undefined||options.requirements!==undefined||options.maxCalls!==undefined||options.stopCondition!==undefined){
        if(options.mode!==undefined&&!['edit','image'].includes(options.mode))throw new Error('不支持的对象修订方式');
        if(options.mode==='image'&&selection?.instance.type!=='image')throw new Error('重新制作需要选中图片实例');
        if(options.mode!==undefined)mode.value=options.mode;
        if(options.requirements!==undefined)input.value=String(options.requirements);
        if(options.maxCalls!==undefined)budget.value=String(options.maxCalls);
        if(options.stopCondition!==undefined)stop.value=String(options.stopCondition);
        view.proposal=null;view.reviewText='';review.textContent='';approve.hidden=true;captureFields();
      }
      root.hidden=false;await selectionChanged();
      if(options.candidateId){const button=candidates.querySelector?.('#preview-'+options.candidateId);if(button){button.focus();button.scrollIntoView?.({block:'nearest'});}}
      if(options.versionId){const button=candidates.querySelector?.('#version-preview-'+options.versionId);if(button){button.focus();button.scrollIntoView?.({block:'nearest'});}}
    },
    close(){focusSession++;captureFields();showPreview(null);},
    readSettings(){syncScope();const selection=getSelection();return {projectId:selection?.project.id??null,pageId:selection?.page.id??null,instanceId:selection?.instance.id??null,mode:mode.value,requirements:input.value,maxCalls:Number(budget.value),stopCondition:stop.value};}
  };

}

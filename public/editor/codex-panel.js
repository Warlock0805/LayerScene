export function initCodexPanel({ root, getSelection, acceptProject, api, conversations, previewCandidate = () => {} }) {
  const el = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  const heading = el('h2', '通过 Codex 修改');
  const bindingLabel = el('p', '正在读取绑定聊天…'); bindingLabel.className = 'muted';
  const targetLabel = el('p', '请先选择文字或图片对象'); targetLabel.className = 'muted';
  const form = el('form'), label = el('label', '修改意见'), input = el('textarea');
  input.id = 'codex-instruction'; input.rows = 3; input.maxLength = 12000; input.placeholder = '例如：把文案改为立即购买，或把图片向右移 30 像素'; label.append(input);
  const submit = el('button', '提交给 Codex'); submit.id = 'codex-submit'; submit.className = 'primary'; submit.type = 'submit';
  const fresh = el('button', '新建请求'); fresh.id = 'codex-new'; fresh.type = 'button';
  const recover = el('button', '恢复连接'); recover.id = 'codex-recover'; recover.type = 'button';
  const mode=el('select');mode.id='codex-mode';for(const [value,text] of [['edit','文字或布局修改'],['image','重新制作选中图片']]){const option=el('option',text);option.value=value;mode.append(option);}mode.value='edit';
  const budget=el('input');budget.id='revision-budget';budget.type='number';budget.min=1;budget.max=6;budget.value='1';
  const stop=el('input');stop.id='revision-stop';stop.value='合格即停止，达到本次上限停止';
  const generationFields=el('div');generationFields.hidden=true;const budgetLabel=el('label','本次新增调用上限');budgetLabel.append(budget);const stopLabel=el('label','停止条件');stopLabel.append(stop);generationFields.append(budgetLabel,stopLabel);
  const review=el('div'),approve=el('button','确认新增范围并提交');review.id='revision-review';approve.id='revision-approve';approve.type='button';approve.hidden=true;
  form.append(mode,label,generationFields,submit,fresh,recover,review,approve);
  mode.onchange=()=>{generationFields.hidden=mode.value!=='image';proposal=null;approve.hidden=true;approve.disabled=false;review.textContent='';render();};
  const status = el('p', '输入修改意见并明确提交后才会发送。'); status.id = 'codex-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const targetInfo = el('p'); targetInfo.className = 'muted';
  const details = el('details'), summary = el('summary', '查看请求上下文与候选'), output = el('pre'); details.append(summary, bindingLabel, targetInfo, output);
  const records = el('div'); records.id = 'codex-records';
  const candidates=el('div');candidates.id='instance-candidates';root.append(heading,targetLabel,form,status,candidates,details,records);
  let actionMessage='';
  const feedback=text=>{actionMessage=text;status.textContent=text;};
  let binding, submitting = false, timer, busy = false,proposal=null,lastSelection='',candidateRenderKey='',loadingCandidates=false;
  const storageKey = 'layerscene-codex-editor-requests';
  let saved = [];
  try { saved = JSON.parse(sessionStorage.getItem(storageKey) || '[]'); if (!Array.isArray(saved)) saved = []; } catch {}
  let current = saved.at(-1) ?? null;
  input.value = current?.text ?? '';
  const persist = () => { sessionStorage.setItem(storageKey, JSON.stringify(saved)); };
  const statusLabels = { submitting: '正在提交', queued: '等待聊天执行', running: '聊天正在处理', completed: '已收到回复', failed: '请求失败', unknown: '结果待核实；原请求仍可接收迟到回复，请勿重新派发' };
  function renderRecords() {
    records.replaceChildren();
    for (const record of saved.slice().reverse()) {
      const button = el('button', `${record.context?.targetSnapshot?.name ?? '选中对象'} · ${statusLabels[record.status] ?? '待查询'}`);
      button.type = 'button'; button.className = 'codex-record';
      button.onclick = () => { current = record; input.value = record.text; render(); poll(); }; records.append(button);
    }
  }
  function render() {
    const selection = getSelection();
    targetLabel.textContent = selection ? `当前选中：${selection.project.name} / ${selection.page.name} / ${selection.instance.name}` : '请先选择文字或图片对象';
    if(selection?.instance.type!=='image'&&mode.value==='image'){mode.value='edit';generationFields.hidden=true;}
    mode.disabled=selection?.instance.type!=='image';submit.textContent=mode.value==='image'?'审阅局部制作范围':'提交给 Codex';
    submit.disabled = !binding || !selection || submitting || (!!current&&mode.value!=='image');
    if (current) {
      status.textContent = current.connectionError || current.application?.message || `${statusLabels[current.status] ?? '正在查询'}${current.reasonCode === 'busy' ? '（聊天忙碌）' : current.reasonCode === 'not-loaded' ? '（聊天尚未加载）' : current.status === 'queued' ? '（排队原因待核实）' : ''}${current.error ? `：${current.error}` : ''}`;
      targetInfo.textContent = `请求 ${current.requestId}；原目标 ${current.context?.project?.name ?? current.inputContext?.projectId ?? ''} / ${current.context?.page?.name ?? ''} / ${current.context?.targetSnapshot?.name ?? ''}`;
      output.textContent = JSON.stringify({ context: current.context ?? current.inputContext, application: current.application, response: current.response }, null, 2);
    } else { status.textContent = '输入修改意见并明确提交后才会发送。'; targetInfo.textContent = ''; output.textContent = ''; }
    if(actionMessage)status.textContent=actionMessage;
    renderRecords();
  }
  const keyOf=s=>s?`${s.project.id}:${s.page.id}:${s.instance.id}`:'';
  function showPreview(candidate){previewCandidate(candidate);}
  async function loadCandidates(){
    const selection=getSelection(),key=keyOf(selection);if(!selection||loadingCandidates)return;loadingCandidates=true;
    try{const value=await api(`/api/projects/${selection.project.id}/instance-candidates?pageId=${selection.page.id}&instanceId=${selection.instance.id}`);if(key!==keyOf(getSelection()))return;
      const restoreCurrent=!current&&saved.length===0&&!input.value.trim();
      for(const record of value.requests??[]){if(['completed','failed'].includes(record.status)||!binding)remember(record);else try{remember(await read(`/requests/${encodeURIComponent(record.requestId)}`));}catch{}}
      if(restoreCurrent&&value.requests?.length){current=saved.find(r=>r.requestId===value.requests.at(-1).requestId);input.value=current?.text??'';render();}
      const renderKey=JSON.stringify([key,value]);if(renderKey!==candidateRenderKey){candidateRenderKey=renderKey;renderCandidates(selection,value);}}catch(error){candidateRenderKey='';if(key===keyOf(getSelection()))candidates.textContent=`候选读取失败：${error.message}。可恢复连接后继续查看。`;}finally{loadingCandidates=false;}
  }
  function renderCandidates(selection,value){
    candidates.replaceChildren();
    const heading=el('h3','当前对象的候选与历史');candidates.append(heading);
    if(!value.candidates.length)candidates.append(el('p','当前对象还没有修改候选。'));
    const original=el('button','返回当前显示');original.id='candidate-current';original.type='button';original.onclick=()=>showPreview(null);candidates.append(original);
    for(const candidate of value.candidates.slice().reverse()){
      const row=el('div'),label=el('p',`${candidate.requirements??'对象修改'} · ${candidate.adoptedAt?'已采用':candidate.conflict?'目标已变化，保留候选':'待采用'}`),preview=el('button','在原位置预览'),adopt=el('button','采用此候选');preview.type=adopt.type='button';preview.id=`preview-${candidate.id}`;adopt.id=`adopt-${candidate.id}`;
      preview.onclick=()=>showPreview({...candidate,projectId:selection.project.id});adopt.disabled=candidate.conflict||!!candidate.adoptedAt;
      adopt.onclick=async()=>{adopt.disabled=true;try{const p=await api(`/api/projects/${selection.project.id}/adopt-candidate`,{candidateId:candidate.id});showPreview(null);acceptProject(p);feedback('候选已采用并保存，可撤销或恢复。');await loadCandidates();}catch(error){feedback(`采用失败：${error.message}。候选仍可查看。`);adopt.disabled=false;}};
      const info=el('details'),summary=el('summary','来源与审核详情'),body=el('pre');body.textContent=JSON.stringify({source:candidate.source,original:candidate.targetSnapshot,candidate:candidate.preview,message:candidate.message},null,2);info.append(summary,body);row.append(label,preview,adopt,info);candidates.append(row);
    }
    for(const [index,version] of value.versions.entries()){
      const row=el('div'),label=el('span',`素材版本 ${index+1} · ${version.generation?'已审核生成':'导入原图'}${version.id===selection.instance.versionId?' · 当前绑定':''}`),preview=el('button','比较此版本'),restore=el('button','恢复此版本');preview.type=restore.type='button';preview.id=`version-preview-${version.id}`;restore.id=`version-restore-${version.id}`;
      preview.onclick=()=>showPreview({projectId:selection.project.id,pageId:selection.page.id,instanceId:selection.instance.id,preview:{...selection.instance,versionId:version.id}});restore.disabled=version.id===selection.instance.versionId;
      const operationId=crypto.randomUUID();restore.onclick=async()=>{restore.disabled=true;try{const p=await api(`/api/projects/${selection.project.id}/restore-version`,{operationId,pageId:selection.page.id,instanceId:selection.instance.id,versionId:version.id,targetVersion:value.targetVersion});showPreview(null);acceptProject(p);feedback('素材版本已恢复并保存，可撤销。');await loadCandidates();}catch(error){feedback(`恢复失败：${error.message}。可返回当前显示后重新比较。`);restore.disabled=false;}};row.append(label,preview,restore);candidates.append(row);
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
    if (current?.requestId === value.requestId) current = old ?? value;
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
        } catch (error) { record.connectionError = `连接查询失败：${error.message}。原请求记录保留；恢复连接只查询，不重新提交。`; if (current === record) render(); }
      }
      await loadCandidates();
    } finally { busy = false; clearTimeout(timer); timer = setTimeout(poll, 1200); }
  }
  form.onsubmit = async event => {
    event.preventDefault(); actionMessage='';if (submitting || (current&&mode.value!=='image') || !binding) return;
    const selection = getSelection(); if (!selection || !input.value.trim()) { feedback('请选择对象并填写修改意见。'); return; }
    const { project, page, instance } = selection;
    if(mode.value==='image'){
      submitting=true;render();try{proposal=await api(`/api/projects/${project.id}/revision-proposal`,{pageId:page.id,instanceId:instance.id,requirements:input.value.trim(),maxCalls:Number(budget.value),stopCondition:stop.value});review.textContent=`仅修改 ${project.name} / ${proposal.pageName} / ${proposal.targetSnapshot.name}；原版本 ${proposal.versionNumber}，原素材 ${proposal.assetVersion.width} × ${proposal.assetVersion.height}。要求：${proposal.requirements}。透明优先；本次新增最多 ${proposal.maxCalls} 次；${proposal.stopCondition}。保留布局及其他引用；普通文字独立。确认后才会提交。`;approve.hidden=false;approve.disabled=false;feedback('请审阅本次新增制作范围与调用上限。');}catch(error){feedback(`范围准备失败：${error.message}`);}finally{submitting=false;render();}return;
    }
    current = { requestId: crypto.randomUUID(), targetThreadId: binding.targetThreadId, text: input.value, status: 'submitting', context: { projectId: project.id, pageId: page.id, instanceId: instance.id, inputRevision: project.revision, targetSnapshot: structuredClone(instance) } };
    const submitted = current;
    saved.push(current); persist(); submitting = true; render();
    try { remember(await read('/requests', submitted)); }
    catch (error) {
      if (error.cancelled || error.status >= 400 && error.status < 500) Object.assign(submitted, { status: 'failed', error: `${error.message}。可点击新建请求恢复。`, localRejected: true });
      else Object.assign(submitted, { status: 'unknown', connectionError: `提交结果待核实：${error.message}。请恢复连接核对原请求。` });
      persist();
    }
    finally { submitting = false; render(); poll(); }
  };
  approve.onclick=async()=>{
    const selection=getSelection();if(submitting||!proposal||!selection)return;
    if(input.value.trim()!==proposal.requirements||Number(budget.value)!==proposal.maxCalls||stop.value.trim()!==proposal.stopCondition||keyOf(selection)!==`${proposal.projectId}:${proposal.pageId}:${proposal.instanceId}`){feedback('对象、要求、调用上限或停止条件已变化，请重新审阅本次范围。');proposal=null;review.textContent='';approve.hidden=true;return;}
    submitting=true;approve.disabled=true;let record;
    try{
      const approval=await api(`/api/projects/${proposal.projectId}/approve-revision`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'用户在编辑器审阅冻结的目标、修订要求、路线、新增调用上限与停止条件后明确确认'});
      const b=await api('/api/component-codex/binding');record={requestId:crypto.randomUUID(),targetThreadId:b.targetThreadId,text:proposal.requirements,context:{projectId:proposal.projectId,pageId:proposal.pageId,instanceId:proposal.instanceId,componentId:proposal.row.id,approvalId:approval.id,maxCalls:proposal.maxCalls}};
      if(conversations)await conversations.bridge('/api/component-codex','/requests',record);
      else{const response=await fetch('/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':b.sessionToken},body:JSON.stringify(record)});const value=await response.json();if(!response.ok)throw new Error(value.error);}feedback('局部制作已提交；原绑定保持，可在候选与历史中核对进度。');approve.hidden=true;await loadCandidates();
    }catch(error){feedback(`局部制作提交${record?'结果待核对':'失败'}：${error.message}。请查看已有记录，不重复派发。`);}finally{submitting=false;render();}
  };
  fresh.onclick = () => { actionMessage='';proposal=null;approve.hidden=true;review.textContent='';current = null; input.value = ''; render(); input.focus(); };
  recover.onclick = () => { if (binding) poll(); else connect(); };
  async function connect() {
    try { binding = await api('/api/codex/binding'); bindingLabel.textContent = binding.routing==='project-conversations'?'按工程和当前界面路由；首次提交后创建聊天':`绑定聊天：${binding.targetThreadId}`; render(); poll(); }
    catch (error) { feedback(`连接失败：${error.message}`); }
  }
  render(); connect();
  return { selectionChanged(){const key=keyOf(getSelection());if(key!==lastSelection){actionMessage='';lastSelection=key;candidateRenderKey='';previewCandidate(null);proposal=null;approve.hidden=true;review.textContent='';candidates.replaceChildren();}render();loadCandidates();} };

}

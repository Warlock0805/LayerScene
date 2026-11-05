// 同一总览保留页面版本与原管理操作；返回仅结束前台等待。
export function createBatchReadinessWorkbench({api,getProject,onScope=async()=>{},onBack=()=>{}}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const root=el('section',null,'batch-readiness-workbench'),dialog=el('section'),heading=el('h2','批量界面聊天准备','batch-readiness-heading'),status=el('p',null,'batch-readiness-status'),summary=el('p',null,'batch-readiness-counts'),items=el('div',null,'batch-readiness-items');
 root.className='resource-purge-overlay';root.hidden=true;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby',heading.id);dialog.className='card';dialog.style.maxHeight='90vh';dialog.style.overflow='auto';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 let batch=null,projectId=null,epoch=0,timer=null,deadline=null,waiting=false,busy=false,returnFocus=null,scopeCallback=null;
 const base=()=>`/api/projects/${encodeURIComponent(projectId)}/batch-readiness`;
 const button=(text,id,fn)=>{const n=el('button',text,'batch-readiness-'+id);n.type='button';n.onclick=async()=>{const turn=epoch;if(busy)return;busy=true;try{await fn();}catch(e){if(turn===epoch)status.textContent=e.message+'；原输入、准备结果与预算保留。';}finally{if(turn===epoch)busy=false;}};return n;};
 const back=button('返回原功能','back',()=>close()),stop=button('停止等待','stop',()=>{stopWait();status.textContent='已停止当前页面等待，原操作仍可核对；外部操作没有因此取消。';}),refresh=button('核对已记录操作','refresh',async()=>{await read();status.textContent='已核对原结果，未重新创建或提交业务。';}),reconcile=button('核对原创建','reconcile',async()=>{await act('reconcile',{reconcile:true});status.textContent='仅核对同一原创建；结果待保存时仅保存原结果。';}),reconnect=button('重新连接','reconnect',async()=>{const r=await api('/api/client-connection');status.textContent=r.message+'；批量原操作保持。';});
 const confirm=button('一次确认准备范围','confirm',async()=>{startWait();await act('confirm',{confirmed:true,digest:batch.digest});status.textContent='准备范围已确认，等待真实结果与绑定保存。完成后请明确选择就绪业务范围。';watch();});
 const select=button('确认所选就绪范围并返回','scope',async()=>{const readyPageIds=[...items.querySelectorAll('input')].filter(n=>n.dataset.pageId&&n.checked&&!n.disabled).map(n=>n.dataset.pageId);await act('scope',{confirmed:true,readyPageIds});const value=batch;await (scopeCallback??onScope)(value.businessScope,value);close();});
 dialog.append(heading,back,el('p','仅准备本次所选持续界面的编辑聊天。关联与创建不会分析、制作、创建业务任务或新增图片预算。'),summary,status,confirm,refresh,reconcile,reconnect,stop,items,select);root.append(dialog);document.body.append(root);
 function stopWait(){waiting=false;clearTimeout(timer);clearTimeout(deadline);}
 function startWait(){stopWait();waiting=true;deadline=setTimeout(()=>{stopWait();status.textContent='前台等待已到期，原操作待核对；可返回原功能，外部操作没有因此取消。';},30000);}
 function paint(){
  const selected=new Set([...items.querySelectorAll('input')].filter(n=>n.checked).map(n=>n.dataset.pageId));
  summary.textContent=`工程：${getProject()?.name??projectId} · Codex项目：${batch.codexProject.name} · 所选 ${batch.pageIds.length} 个页面版本 / ${batch.items.length} 个持续界面 · 创建 ${batch.counts.create} 个 · 关联 ${batch.counts.associate} 个 · 复用 ${batch.counts.reuse} 个 · 已就绪 ${batch.counts.ready} 个`;
  confirm.disabled=!!batch.confirmedAt;items.replaceChildren();const labels={pending:'待处理',processing:'处理中',pending:'待处理',unknown:'结果未知',failed:'失败','pending-save':'结果待保存',reused:'有效复用',bound:'已保存绑定',unverified:'能力待核实'};
  for(const item of batch.items){
   const card=el('article');card.className='card';card.append(el('h3',item.name),el('p',`角色：界面编辑聊天 · 项目：${batch.codexProject.name} · 当前聊天：${item.binding?.title??'尚未绑定'} · ${labels[item.state]??'处理中'}${item.message?' · '+item.message:''}`));
   if(!batch.confirmedAt&&item.action==='create'){
    const choices=el('select',null,'batch-readiness-choice-'+item.interfaceId),create=el('option','明确创建新聊天');create.value='create';choices.append(create);
    const load=button('读取可关联聊天','candidates-'+item.interfaceId,async()=>{const r=await api(`/api/projects/${projectId}/conversations/candidates?role=editing&pageId=${encodeURIComponent(item.pageId)}`);for(const thread of r.threads){const o=el('option','关联：'+thread.title);o.value=thread.threadId;choices.append(o);}status.textContent=r.threads.length?'请选择已有聊天或明确创建，再核对创建与关联数量。':'尚无已核验候选；可在项目与聊天刷新实际目录，或明确创建。';});
    choices.onchange=async()=>{try{const options=batch.items.map(i=>({interfaceId:i.interfaceId,action:i.interfaceId===item.interfaceId?(choices.value==='create'?'create':'associate'):i.action,threadId:i.interfaceId===item.interfaceId?(choices.value==='create'?null:choices.value):i.threadId}));const r=await api(base(),{pageIds:batch.pageIds,choices:options});batch=r.batch;paint();}catch(e){status.textContent=e.message;}};card.append(choices,load);
   }
   if(item.operationId)card.append(el('p','原操作：'+item.operationId));
   for(const pageId of item.pageIds){const input=el('input',null,'batch-readiness-page-'+pageId);input.type='checkbox';input.dataset.pageId=pageId;input.disabled=!item.ready;input.checked=(selected.has(pageId)||batch.businessScope?.readyPageIds.includes(pageId))&&item.ready;const label=el('label');label.append(input,el('span',getProject()?.pages.find(p=>p.id===pageId)?.name??pageId));card.append(label);}
   items.append(card);
  }
  select.disabled=!batch.items.some(i=>i.ready);
 }
 async function read(){const turn=epoch,r=await api(base()+'/'+batch.id);if(turn===epoch){batch=r.batch;paint();}return r;}
 async function act(action,input){const turn=epoch,r=await api(base()+'/'+batch.id+'/'+action,input);if(turn===epoch){batch=r.batch;paint();}return r;}
 function watch(){clearTimeout(timer);if(!waiting||root.hidden)return;const turn=epoch;timer=setTimeout(async()=>{try{await read();}catch(e){if(turn===epoch)status.textContent=e.message;}if(turn===epoch&&waiting)watch();},1200);}
 function close(){epoch++;stopWait();root.hidden=true;busy=false;returnFocus?.focus();onBack();}
 root.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();close();}else if(event.key==='Tab'){const nodes=[...dialog.querySelectorAll('button'),...dialog.querySelectorAll('select'),...dialog.querySelectorAll('input')].filter(n=>!n.disabled&&!n.hidden);if(event.shiftKey&&document.activeElement===nodes[0]){event.preventDefault();nodes.at(-1)?.focus();}else if(!event.shiftKey&&document.activeElement===nodes.at(-1)){event.preventDefault();nodes[0]?.focus();}}};
 return {close,async open(pageIds,options={}){epoch++;projectId=getProject().id;scopeCallback=options.onScope??null;returnFocus=document.activeElement;root.hidden=false;status.textContent='正在读取本次所选界面的准备总览…';const turn=epoch;try{const r=options.batchId?await api(base()+'/'+options.batchId):await api(base(),{pageIds});if(turn!==epoch)return;batch=r.batch;paint();status.textContent='请核对每项归属及创建、关联数量；一次确认后开始准备。就绪范围需另行明确选择。';back.focus();}catch(e){if(turn===epoch)status.textContent=e.message+'；原输入与预算保留。';}}};
}

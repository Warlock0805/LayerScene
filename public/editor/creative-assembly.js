import {initLayerQuality} from './creative-layer-quality.js';
import {renderLayeredImageVersion} from './image-version-layered.js';

export function initCreativeAssembly({batch,node,request,connect,checkSaved,api,path,acceptProject,panel,reviewStatus,current,show,freshTask,copy,select}){
 const plan=batch('assembly-plan'),launch=batch('assemble'),grant=batch('assembly-grant'),confirm=batch('assembly-confirm'),
  status=batch('assembly-status'),review=batch('layer-review'),central=batch('layer-central');
 const quality=initLayerQuality({batch,node,request,checkSaved,api,path,acceptProject,current});
 let proposal,freezing=false;
 const total=(details,key)=>details.reduce((n,row)=>n+row[key],0);
 function updateGrant(){
  confirm.disabled=freezing||!proposal?.pageIds.length||proposal.budget>0&&!grant.checked;
 }
 grant.onchange=updateGrant;
 batch('assembly-close').onclick=()=>{if(!freezing)plan.close();};
 plan.oncancel=e=>{if(freezing)e.preventDefault();};
 connect(launch,reviewStatus,async()=>{
  checkSaved();
  const source=current();
  reviewStatus.textContent='正在检查清单、共用组件和剩余制作量…';
  const preview=await request('assembly-plan',{batchId:source.batchId,hash:source.hash});
  if(current()?.batchId!==source.batchId||!panel.open)return;
  if(preview.existing){
   await freshTask(preview.existing);
   reviewStatus.textContent='已打开关联的制作与还原任务。';
   return;
  }
  proposal=preview;
  const {details,budget,skips}=preview;
  batch('assembly-origin').textContent=source.name+' · 识别批次 '+source.batchId.slice(0,8)+(preview.owner?' · 沿用原识别对话':'');
  batch('assembly-summary').textContent='制作并还原 '+details.length+' 页 · 跳过 '+skips.length+' 页 · 生图上限 '+budget+' 次';
  batch('assembly-counts').textContent='实例 '+total(details,'instances')+' 处 · 程序置灰 '+total(details,'gray')+' 处 · 已有 '+total(details,'available')+' 件 · 待复用 '+total(details,'reuse')+' 件 · 需制作 '+total(details,'fresh')+' 件 · 修正 '+total(details,'fixes')+' 项（待定位 '+total(details,'pending')+' 项）';
  batch('assembly-skips').replaceChildren(...skips.map(x=>node('p','跳过「'+x.name+'」 · '+x.reason)));
  batch('assembly-details').replaceChildren(...details.map(x=>node('p',x.name+' · 复用 '+x.reuse+' 件 · 制作 '+x.fresh+' 件 · 上限 '+x.limit+' 次 · 程序置灰 '+x.gray+' 处'+
   (x.recolor?.length?' · 本机改色 '+x.recolor.map(v=>v.id+' '+v.target+'（母版 '+v.baseId+'）').join('、'):'')+(x.review.length?' · 待核对 '+x.review.join(' '):''))));
  batch('assembly-choice').hidden=!budget;
  batch('assembly-consent').textContent='授权本批 '+details.length+' 页在 '+budget+' 次上限内制作组件并自动返修';
  grant.checked=false;updateGrant();
  status.textContent='确认后冻结范围，发送提示词后开始执行。';
  reviewStatus.textContent='';
  plan.showModal();
 });
 connect(confirm,status,async()=>{
  checkSaved();
  const {batchId,hash,operationId,scopeDigest,pageIds,budget,planHash}=proposal;
  if(current()?.batchId!==batchId||budget&&!grant.checked)throw Error('请核对原识别批次和授权。');
  freezing=true;grant.disabled=true;confirm.disabled=true;status.textContent='正在复核清单并保存本批预算…';
  try{
   const frozen=await request('freeze',{operationId,stage:'assemble',scopeDigest,pageIds,assembleFrom:{batchId,hash},
    batchLimit:budget,authorizeGeneration:grant.checked,planHash});
   if(frozen.assembly?.planHash!==planHash||frozen.budget!==budget||budget&&frozen.generationApproval?.id!==operationId)
    throw Error('本次授权和保存范围不一致，请刷新核对。');
   plan.close();select(frozen);
   try{await copy();}catch(error){reviewStatus.textContent='批次已保存。'+error.message;}
  }finally{freezing=false;grant.disabled=false;updateGrant();}
 });

 const mode=batch('layer-mode'),images=batch('layer-images'),result=batch('layer-result'),whole=batch('layer-whole'),
  opacity=batch('layer-opacity'),feedback=batch('layer-status'),note=batch('layer-note'),prev=batch('layer-prev'),next=batch('layer-next');
 const actions=['adopt','pass','repair','hold'],states={pass:'已通过',repair:'需要返修',hold:'暂不处理'};
 const complete=p=>p.state==='completed'&&p.layeredNodeId&&p.layered;
 const pages=()=>current().items.filter(complete);
 let active,sequence=0,saving=false;
 function compare(){
  images.dataset.mode=mode.value;
  batch('layer-fade').hidden=mode.value!=='overlay';
  result.style.opacity=mode.value==='overlay'?Number(opacity.value)/100:1;
 }
 mode.onchange=opacity.oninput=compare;
 function buttons(disabled){for(const id of actions)batch('layer-'+id).disabled=disabled;}
 function viewport(v){
  const label=v.width+' × '+v.height;
  if(!v.issues.length)return node('span',label+' · 检查通过');
  const detail=node('details');
  detail.append(node('summary',label+' · 待核对 '+v.issues.length+' 项'));
  for(const x of v.issues)detail.append(node('p',(x.name||x.region||'图层')+' · '+(x.message||x.reason||x.kind)));
  return detail;
 }
 async function inspect(p){
  if(!p||saving)return;
  const key=++sequence,rows=pages(),at=rows.findIndex(r=>r.pageId===p.pageId);
  active=p;buttons(true);
  prev.disabled=at<=0;next.disabled=at===rows.length-1;
  prev.onclick=()=>inspect(rows[at-1]);next.onclick=()=>inspect(rows[at+1]);
  batch('layer-title').textContent='分层稿集中审核 '+(at+1)+' / '+rows.length+' · '+p.name+' · '+p.design.width+' × '+p.design.height;
  batch('layer-viewports').replaceChildren(...p.viewports.map(viewport));
  batch('layer-fixes').replaceChildren(...(p.corrections??[]).map(x=>node('p','待验修正 · '+(x.target||x.kind)+' · '+(x.expected??x.note??x.id))));
  feedback.textContent='正在加载整图和分层稿…';note.value=p.layerReview?.note??'';
  if(!review.open)review.showModal();
  review.querySelector('section').scrollTop=0;
  images.style.visibility='hidden';compare();
  try{
   const graph=path()+'/pages/'+p.pageId+'/image-version-canvas';
   const route=graph+'/nodes/'+p.layeredNodeId+'/versions/'+p.layered;
   const [png,{adoptedLayered}]=await Promise.all([renderLayeredImageVersion(api,route+'/layers?design=1',p.design),api(graph)]);
   if(sequence!==key||!review.open)return;
   whole.src=p.source.url;result.src='data:image/png;base64,'+png;
   await Promise.all([whole.decode(),result.decode()]);
   if(sequence!==key||!review.open)return;
   images.style.visibility='visible';buttons(false);
   const adopted=adoptedLayered?.nodeId===p.layeredNodeId&&adoptedLayered.versionId===p.layered;
   batch('layer-adopt').hidden=!!adoptedLayered;
   feedback.textContent=(states[p.layerReview?.decision]||'待审核 · '+p.name)+(adopted?' · 已采用分层稿':adoptedLayered?' · 已采用其他分层稿，请到图版切换':'');
  }catch(e){if(sequence===key)feedback.textContent='预览失败，请刷新重试。'+e.message;}
 }
 const recheck=batch('layer-quality');
 recheck.onclick=()=>{if(!saving)quality.open(active?.pageId);};
 central.onclick=()=>{const list=pages();inspect(list.find(p=>!p.layerReview)??list.find(p=>p.layerReview.decision==='repair')??list[0]);};
 batch('layer-close').onclick=()=>{if(!saving)review.close();};
 review.oncancel=e=>{if(saving)e.preventDefault();};
 for(const id of actions)batch('layer-'+id).onclick=async()=>{
  if(saving)return;
  saving=true;buttons(true);
  const p=active,task=current(),adopt=id==='adopt';
  feedback.textContent='正在保存「'+p.name+'」的审核结果…';
  try{
   checkSaved();
   if(id==='repair'&&!note.value.trim())throw Error('请说明分层稿需要返修的位置。');
   const updated=await request('editor-control',{action:'layerReview',batchId:task.batchId,hash:task.hash,pageId:p.pageId,
    nodeId:p.layeredNodeId,versionId:p.layered,decision:adopt?'pass':id,adopt,note:note.value});
   if(adopt)acceptProject(await api(path()));
   show(updated);
   const rest=pages(),index=rest.findIndex(r=>r.pageId===p.pageId);
   const target=[...rest.slice(index+1),...rest.slice(0,index)].find(r=>!r.layerReview);
   saving=false;
   if(target)await inspect(target);
   else{review.close();reviewStatus.textContent='审核已保存 · 待返修 '+rest.filter(r=>r.layerReview?.decision==='repair').length+' 页 · 暂不处理 '+rest.filter(r=>r.layerReview?.decision==='hold').length+' 页';}
  }catch(e){feedback.textContent=e.message;buttons(false);}
  finally{saving=false;}
 };
 return {
  show(task){
   quality.show(task);
   launch.hidden=task.stage!=='observe'||task.cancelled===true;
   launch.disabled=!!task.paused||task.items.some(r=>['waiting','running'].includes(r.state));
   launch.textContent=launch.disabled?'一键制作并还原 · 等待识别完成':'一键制作并还原';
   const ready=task.items.filter(complete);
   central.hidden=!task.assembly||!ready.length;
   central.textContent='分层稿集中审核 · 待审 '+ready.filter(r=>!r.layerReview).length+' / '+ready.length+' 页';
  },
  row(info,p){
   if(!complete(p))return;
   const button=node('button','审核分层稿');
   button.onclick=()=>inspect(p);
   info.append(button,node('span','　'+(states[p.layerReview?.decision]||'待审核')+' · 三画幅待核对 '+p.viewports.reduce((n,v)=>n+v.issues.length,0)+' 项'));
   if(p.layerQuality)info.append(node('p','组合检查 · 自动修正 '+p.layerQuality.changes.length+' 项 · 待核对 '+p.layerQuality.issues.length+' 项'));
   if(p.layerReview?.note)info.append(node('p',p.layerReview.note));
  }
 };
}

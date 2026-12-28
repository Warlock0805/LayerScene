import {initLayerQuality} from './creative-layer-quality.js';

export function initCreativeAssembly({batch,node,request,connect,checkSaved,api,path,acceptProject,panel,reviewStatus,current,read,freshTask,copy,select}){
 const plan=batch('assembly-plan'),launch=batch('assemble'),grant=batch('assembly-grant'),confirm=batch('assembly-confirm'),
  status=batch('assembly-status');
 const quality=initLayerQuality({batch,node,request,checkSaved,api,path,acceptProject,current,refresh:id=>{if(panel.open&&current()?.batchId===id)read(id).catch(e=>{reviewStatus.textContent=e.message;});}});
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

 const complete=p=>p.state==='completed'&&p.layeredNodeId&&p.layered;
 const states={pass:'已通过',repair:'需要返修',hold:'暂不处理'};
 return {
  open:quality.open,
  show(task){
   launch.hidden=task.stage!=='observe'||task.cancelled===true;
   launch.disabled=!!task.paused||task.items.some(r=>['waiting','running'].includes(r.state));
   launch.textContent=launch.disabled?'一键制作并还原 · 等待识别完成':'一键制作并还原';
  },
  row(info,p){
   if(!complete(p))return;
   const button=node('button','审核分层稿');
   button.onclick=()=>quality.open(p.pageId);
   info.append(button,node('span','　'+(states[p.layerReview?.decision]||'待审核')+' · 三画幅待核对 '+p.viewports.reduce((n,v)=>n+v.issues.length,0)+' 项'));
   if(p.layerQuality)info.append(node('p','组合检查 · 自动修正 '+p.layerQuality.changes.length+' 项 · 待核对 '+p.layerQuality.issues.length+' 项'));
   if(p.layerReview?.note)info.append(node('p',p.layerReview.note));
  }
 };
}

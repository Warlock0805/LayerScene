export function initBatchTaskManagement({root,api,getProject,onBack,onView,onEdit}){
 const labels={
  checking:'正在检查主聊天',planning:'正在逐页规划',running:'处理中',scheduled:'在叠境排队',ready:'已确认，等待提交',unconfirmed:'待确认',
  'needs-attention':'需要处理',completed:'已完成',cancelled:'已取消',continued:'已进入后续阶段'
 };
 const element=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const button=(label,id,action)=>{
  const node=element('button',label);node.type='button';node.id=id;node.onclick=action;return node;
 };
 const heading=element('div'),list=element('div'),status=element('p');
 heading.className='planning-heading';status.setAttribute('role','status');list.id='batch-task-list';
 const refresh=button('刷新','batch-tasks-refresh',()=>load());
 heading.append(element('h2','批量任务'),button('返回画布','batch-tasks-back',onBack),refresh);
 root.append(heading,status,list);
 let session=0,projectId,timer,busy=false,reviews=[],confirmation,rendered;
 const current=(token,id)=>session===token&&getProject()?.id===id&&!root.hidden;
 const url=id=>`/api/projects/${id}/batch-visual`;

 function paint(force=false){
  const signature=JSON.stringify(reviews);
  if(!force&&rendered===signature)return;
  rendered=signature;
  const focusId=document.activeElement?.id;
  list.replaceChildren();
  if(!reviews.length){list.append(element('p','当前工程暂无批量生图任务。'));return;}
  for(const review of reviews){
   const {id,quick,phase,plannedCount,counts,callsUsed,totalMaxCalls}=review;
   const card=element('article');card.className='card';
   const mode=quick?'一键生图':phase==='representative'?'代表界面':phase==='remaining'?'剩余界面':'分步生图';
   card.append(element('h3',`${mode} · ${plannedCount} 个界面`),
    element('p',`${new Date(review.createdAt).toLocaleString()} · ${labels[review.status]}${review.status==='cancelled'&&counts.active?'，已获许可的调用仍在收尾':''}`),
    element('p',`已入画布 ${counts.placed} · 已返回 ${counts.results} · 处理中 ${counts.active} · 待提交 ${counts.waiting} · 失败或受阻 ${counts.failed} · 已用 ${callsUsed} / ${totalMaxCalls} 次`));
   if(review.reason)card.append(element('p',review.reason));
   const actions=element('div');actions.className='batch-task-actions';
   actions.append(button('查看详情','batch-task-view-'+id,()=>onView(review)));
   if(confirmation?.id===id){
    const editing=confirmation.editing;
    actions.append(element('p','取消后停止新派发与自动修订。已入画布的图保留，已获得生图许可的调用返回后保留为候选。'),
     button(editing?'确认取消并修改':'确认取消','batch-task-confirm-'+id,()=>cancel(review,editing)),
     button('返回','batch-task-keep-'+id,()=>{confirmation=null;paint(true);document.getElementById('batch-task-view-'+id)?.focus();}));
   }else{
    if(review.canCancel)actions.append(button('取消批次','batch-task-cancel-'+id,()=>confirm(review,false)));
    actions.append(button(review.canCancel?'取消并修改':'修改后新建','batch-task-edit-'+id,
     ()=>review.canCancel?confirm(review,true):onEdit(review)));
   }
   card.append(actions);list.append(card);
  }
  if(focusId?.startsWith('batch-task-'))document.getElementById(focusId)?.focus();
 }
 function confirm(review,editing){
  if(busy)return;
  confirmation={id:review.id,editing};paint(true);document.getElementById('batch-task-confirm-'+review.id)?.focus();
 }
 async function load(manual=true){
  if(busy)return;
  const token=session,id=projectId;busy=true;
  try{
   const value=await api(url(id)+'/management');
   if(!current(token,id))return;
   reviews=value.reviews;paint();
   if(manual)status.textContent='';
  }catch(error){if(current(token,id))status.textContent='读取批量任务失败。'+error.message;}
  finally{if(current(token,id))busy=false;}
 }
 async function cancel(review,editing){
  if(busy)return;
  const token=session,id=projectId;busy=true;
  try{
   const value=await api(url(id)+'/cancel',{batchId:review.batchId,reviewId:review.id,confirmed:true});
   if(!current(token,id))return;
   confirmation=null;
   if(editing)return await onEdit(review);
   busy=false;
   await load(false);
   if(current(token,id)){
    status.textContent=value.cleanupPending?'批次已取消，本机检查记录待清理。':'批次已取消。';
    document.getElementById('batch-task-view-'+review.id)?.focus();
   }
  }catch(error){if(current(token,id))status.textContent=error.message;}
  finally{if(current(token,id))busy=false;}
 }
 function poll(token,id){
  timer=setTimeout(async()=>{await load(false);if(current(token,id))poll(token,id);},2000);
 }
 return {
  async open(){
   const token=++session,id=projectId=getProject().id;
   status.textContent='正在读取批量任务…';list.replaceChildren();reviews=[];rendered=undefined;
   await load();
   if(current(token,id))poll(token,id);
  },
  close(){session++;clearTimeout(timer);busy=false;confirmation=null;}
 };
}

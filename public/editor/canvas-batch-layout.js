import {isVisible} from './layer-controls.js';
import {renderTextContent} from './text-renderer.js';

const batchLayoutBase='/api/canvas/component-batches/layout';

export function createCanvasBatchLayoutView({api,root,items,feedback,element,button,openPage,withBusy,refresh,applyLayout,onApplied}){
 const states=new Map(),actions=document.createElement('section'),preview=document.createElement('section');
 items.after(actions);items.after(preview);
 const receipts=element(actions,'div');
 receipts.id='canvas-batch-layout-receipts';preview.id='canvas-batch-layout-preview';
 const adopt=button(actions,'canvas-batch-layout-apply','采用勾选布局',()=>apply());
 const retry=button(actions,'canvas-batch-layout-retry','继续核对本次采用',()=>apply(true));
 const title=element(preview,'h3'),summary=element(preview,'p'),viewer=element(preview,'div');
 const issues=element(preview,'div'),back=button(preview,'canvas-batch-layout-back','返回总览',()=>returnToOverview());
 viewer.className='canvas-batch-layout-viewer';viewer.id='canvas-batch-layout-stage';
 viewer.setAttribute('role','group');viewer.setAttribute('aria-label','现有图层与组件初排');
 let active,data,previewMember=null,overviewChanged=false;
 const stateKey=()=>active&&`${active.projectId}/${active.batchId}`;
 const current=()=>states.get(stateKey());
 function closePreview(){
  previewMember=null;overviewChanged=false;viewer.replaceChildren();preview.hidden=true;items.hidden=false;
  sync();
 }
 async function returnToOverview(){
  const owner=previewMember,changed=overviewChanged;closePreview();
  if(changed)await withBusy(refresh);
  sync();if(owner)root.querySelector('#canvas-batch-layout-preview-'+owner)?.focus();
 }
 function setBatch(scope,result){
  active=scope?.batchId?scope:null;data=result;
  if(active){
   if(!current())states.set(stateKey(),{selected:new Set(),previews:new Map()});
   const state=current();
   for(const member of data?.members??[])if(member.status!=='ready'){
    state.previews.delete(member.memberId);state.selected.delete(member.memberId);
   }
   if(state.confirmation&&data?.receipts.some(receipt=>receipt.operationId===state.confirmation.operationId&&!receipt.pending))
    state.confirmation=null;
  }
  closePreview();renderReceipts();
 }
 const pending=()=>data?.receipts.findLast(receipt=>receipt.pending);
 function sync(busy=root.getAttribute('aria-busy')==='true'){
  const state=current(),recovery=state?.confirmation||pending();
  actions.hidden=!active||!data||!!previewMember;
  retry.hidden=!recovery;retry.disabled=busy;
  adopt.hidden=!!recovery;
  adopt.disabled=busy||!state?.selected.size||[...state.selected].some(id=>!state.previews.get(id));
  adopt.textContent=state?.selected.size?`采用勾选的 ${state.selected.size} 页`:'采用勾选布局';
 }
 function renderReceipts(){
  receipts.replaceChildren();
  for(const [index,receipt] of (data?.receipts??[]).entries()){
   const detail=element(receipts,'details');
   detail.open=index===data.receipts.length-1;
   const time=new Date(receipt.createdAt).toLocaleString();
   element(detail,'summary',`采用回执 · ${time}`);
   const list=element(detail,'ul');
   for(const member of receipt.members){
    const {name,status,instanceIds,currentInstanceIds,reason}=member;
    const label=status==='adopted'?`已采用 ${instanceIds.length} 件 · 当前保留 ${currentInstanceIds.length} 件`:
     status==='failed'?`采用失败 · ${reason}`:status==='pending'?'待核对 · 等待处理':`待核对 · ${reason}`;
    element(list,'li',`${name} · ${label}`);
   }
  }
  sync();
 }
 function issueButtons(parent,member,inPreview=false){
  for(const issue of member.issues){
   const line=element(parent,'p',issue.message);
   if(member.pageId&&issue.componentId)
    button(line,'canvas-batch-layout-issue-'+(inPreview?'':member.memberId+'-')+issue.componentId,'打开对应组件',()=>openPage(member,issue.componentId));
  }
 }
 function renderRow(row,itemId){
  const member=data?.members.find(value=>value.memberId===itemId);
  if(!member)return;
  const state=current(),status=element(row,'span',member.status==='ready'?'布局就绪':member.status==='adopted'?'已装配':'布局需处理');
  status.id='canvas-batch-layout-status-'+itemId;
  if(member.status==='ready'){
   const label=element(row,'label'),checkbox=element(label,'input');
   checkbox.type='checkbox';checkbox.id='canvas-batch-layout-select-'+itemId;
   checkbox.setAttribute('aria-label',`勾选采用 ${member.name}`);
   checkbox.checked=state.selected.has(itemId);element(label,'span','勾选采用');
   checkbox.onchange=()=>{
    if(checkbox.checked)state.selected.add(itemId);else state.selected.delete(itemId);
    sync();
   };
  }
  issueButtons(row,member);
  const lastReceipt=data.receipts.findLast(receipt=>receipt.members.some(value=>value.memberId===itemId));
  const lastResult=lastReceipt?.members.find(value=>value.memberId===itemId);
  if(lastResult?.status==='failed')element(row,'p',`采用失败 · ${lastResult.reason}`);
  if(member.pageId){
   button(row,'canvas-batch-layout-preview-'+itemId,
    state.previews.get(itemId)?'重看布局预览':'预览布局',()=>showPreview(member));
   if(member.status==='adopted')button(row,'canvas-batch-layout-page-'+itemId,'编辑已装配界面',()=>openPage(member));
  }
 }
 function paint({projectId},value,isCurrent){
  const {canvas,entries}=value;
  if(!canvas)return;
  const {width,height,instances=[]}=canvas,stage=element(viewer,'div');
  stage.className='canvas-batch-layout-stage';
  const scale=Math.min(1,Math.max(1,viewer.clientWidth-2)/width,440/height);
  Object.assign(viewer.style,{height:`${height*scale}px`});
  Object.assign(stage.style,{width:`${width}px`,height:`${height}px`,transform:`scale(${scale})`});
  for(const layer of [...instances.filter(layer=>isVisible(canvas,layer)),...entries]){
   const frame=element(stage,'div'),auto=!!layer.imageUrl;
   frame.className=auto?'canvas-batch-layout-piece proposed':'canvas-batch-layout-piece';
   if(layer.presentation?.grayscale)frame.style.filter='grayscale('+layer.presentation.grayscale+')';
   Object.assign(frame.style,{left:`${layer.x}px`,top:`${layer.y}px`,width:`${layer.width}px`,height:`${layer.height}px`,
    transform:`rotate(${layer.rotation}deg)`});
   if(layer.clip){
    const {x,y,width,height}=layer.clip;
    frame.style.clipPath=`inset(${y}px ${layer.width-x-width}px ${layer.height-y-height}px ${x}px)`;
   }
   if(layer.type==='text'){renderTextContent(element(frame,'span'),layer);continue;}
   const image=element(frame,'img');image.alt=layer.name;image.draggable=false;
   image.style.objectFit=layer.imageFit==='cover'?'cover':'fill';
   image.src=layer.imageUrl??`/api/projects/${projectId}/assets/${layer.versionId}`;
   image.onerror=()=>{
    if(!isCurrent()||!image.isConnected)return;
    if(auto){current().previews.delete(value.memberId);sync();}
    summary.textContent=`${layer.name} 图片无法显示，请检查原文件并重新预览。`;
   };
  }
 }
 async function showPreview(member){
  const scope=active,id=member.memberId;
  await withBusy(async()=>{
   previewMember=id;preview.hidden=false;items.hidden=true;sync(true);
   title.textContent=member.name;summary.textContent='正在核对合格 PNG 与观察位置…';
   viewer.replaceChildren();issues.replaceChildren();
   current().previews.delete(id);
   const value=await api(batchLayoutBase+'/preview',{...scope,memberId:id});
   if(active!==scope||previewMember!==id)return;
   overviewChanged=value.status!==member.status;
   if(value.digest)current().previews.set(id,value.digest);
   summary.textContent=value.canvas?`${value.canvas.width} × ${value.canvas.height} · ${value.entries.length} 件初排组件`:'原界面当前不可用。';
   paint(scope,value,()=>active===scope&&previewMember===id);
   issueButtons(issues,value,true);
  });
  back.focus();
 }
 async function apply(recover=false){
  const state=current(),scope=active;
  if(!state||!recover&&adopt.disabled)return;
  const confirmation=state.confirmation??(recover?{operationId:pending()?.operationId}:{
   operationId:crypto.randomUUID(),selected:[...state.selected].map(memberId=>({memberId,digest:state.previews.get(memberId)}))
  });
  if(!confirmation.operationId)return;
  state.confirmation=confirmation;
  await withBusy(async()=>{
   feedback.textContent='正在核对并保存勾选界面…';
   let result;
   try{result=await applyLayout(()=>api(batchLayoutBase+'/apply',{...scope,...confirmation}));}
   catch(error){
    if(error.status>=400&&error.status<500){state.confirmation=null;await refresh();}
    throw error;
   }
   const {receipt}=result;
   state.confirmation=null;
   for(const member of receipt.members){
    if(member.status==='adopted')state.selected.delete(member.memberId);
    if(member.status==='adopted'||member.status==='failed')state.previews.delete(member.memberId);
   }
   await refresh();
   await onApplied(scope.projectId);
   feedback.textContent=receipt.pending?'部分界面待核对，可从本次回执继续。':
    receipt.members.some(member=>member.status==='failed')?'部分界面需要重新处理并预览。':'已保存勾选界面。';
  });
  (retry.hidden?adopt:retry).focus();
 }
 async function load(scope){return api(batchLayoutBase+'/state?'+new URLSearchParams(scope));}
 setBatch();
 return {load,setBatch,renderRow,sync,returnToOverview,isPreview:()=>!!previewMember};
}

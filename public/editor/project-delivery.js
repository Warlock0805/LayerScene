import {layoutAdoption} from './page-state.js';
import {adaptedLayoutSnapshot} from './batch-workbench-adaptation.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {observePageFonts} from './project-restoration-review.js';

export async function deliveryProof(page,base,request,token,onPreview){
  const {itemId,versionId,reviewDigest,confirmationId}=page;
  const route=base+'/pages/'+itemId+'/restoration';
  const snapshot=await request(route+'/versions/'+versionId);
  const fonts=await observePageFonts(snapshot.layout);
  const scope={itemId,versionId,reviewDigest,confirmationId,fonts};
  if(confirmationId)return scope;
  const review=await request(route+'/versions/'+versionId+'/adaptation');
  if(review.reviewDigest!==reviewDigest)throw new Error('适配规则已变化，请重新核对版次。');
  const assets=await Promise.all(snapshot.assets.map(asset=>loadBatchLayoutAsset(asset,{headers:{'X-LayerScene-Token':token}})));
  const previews=[];
  for(const viewport of review.viewports){
   const data=viewport.layers.length?adaptedLayoutSnapshot({...snapshot,assets},viewport):
    {...snapshot,assets,layout:{...snapshot.layout,width:viewport.width,height:viewport.height,layers:[]}};
   const png=await renderPagePreview(data);
   onPreview?.(viewport,png);
   previews.push(await request(route+'/adaptation/preview',{versionId,reviewDigest,viewportId:viewport.id,png}));
  }
  return {...scope,previews};
 }

export function initProjectDelivery({dialog,trigger,request,token,getProject,getPage,canOpen,onDelivered,onLocate}){
 const field=name=>dialog.querySelector('#project-delivery-'+name);
 const mode=field('mode'),directory=field('directory'),status=field('status'),submit=field('submit');
 const planPanel=field('plan'),title=field('title');
 const cards=field('pages'),summary=field('summary'),result=field('result'),refresh=field('refresh'),close=field('close');
 let turn=0,busy=false,plan=null,selection=new Set(),context,receiptsOnly=false,receiptId,focusBack;
 const labels={confirmed:'已确认',preview:'程序联调预览',unavailable:'待准备'};
 const element=(tag,text)=>{
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  return node;
 };
 const route=()=>'/api/projects/'+getProject().id+'/delivery';
 const selected=()=>plan?.pages.filter(page=>mode.value==='all'||selection.has(page.itemId))??[];
 const formal=page=>page.status==='confirmed'&&!page.artIssues.length;
 const selectable=page=>mode.value==='preview'?page.status!=='unavailable':formal(page);
 function report(message,failure=false){
  status.textContent=message;status.setAttribute('role',failure?'alert':'status');
 }
 function update(){
  const pages=selected(),unready=pages.filter(page=>!formal(page)).length,preview=mode.value==='preview';
  field('share-option').hidden=preview;
  field('share').disabled=busy||preview;
  summary.textContent=plan?('本次纳入 '+pages.length+' 页 · 未纳入 '+(plan.pages.length-pages.length)+' 页'+
   (unready?' · '+unready+' 页待齐备':'')):'';
  submit.textContent=preview?'生成美术稿和程序联调包':'生成美术包和程序包';
  submit.disabled=busy||!pages.length||!directory.value.trim()||(!preview&&unready>0);
  mode.disabled=directory.disabled=refresh.disabled=field('originals').disabled=busy;
 }
 function draw(){
  cards.replaceChildren();
  for(const page of plan?.pages??[]){
   const label=element('label'),input=element('input');
   input.type='checkbox';input.checked=mode.value==='all'||selection.has(page.itemId);
   input.disabled=busy||mode.value==='all'||!selectable(page);
   input.onchange=()=>{if(input.checked)selection.add(page.itemId);else selection.delete(page.itemId);draw();cards.children[plan.pages.indexOf(page)]?.querySelector('input').focus();};
   const included=input.checked?' · 本次纳入':' · 本次未纳入';
   const versionLabel=page.adoptedName?' · 已采用 '+page.adoptedName+' · ':' · 还原 ';
   const detail=page.versionId?versionLabel+page.versionId+(page.confirmationId?' · 确认 '+page.confirmationId:''):'';
   label.append(input,element('span',page.name+' · '+labels[page.status]+
    (page.artIssues.length&&page.status==='confirmed'?' · 美术待补稿':'')+included+detail));
   const row=element('li');
   row.append(label);
   for(const issue of [...page.issues,...page.artIssues])row.append(element('small',issue));
   if(!formal(page)){
    const locate=element('button','定位界面');
    locate.type='button';locate.disabled=busy;
    locate.setAttribute('aria-label','定位界面「'+page.name+'」');
    locate.onclick=()=>{
     if(!getProject().pages.some(item=>item.id===page.itemId))return report('工程界面已变化，请重开工程后核对。',true);
     focusBack=null;dialog.close();onLocate(page.itemId);
    };
    row.append(locate);
   }
   cards.append(row);
  }
  update();
 }
 function drawReceipt(shipped,url){
  const article=element('article');
  const label=shipped.shared?'正式双包及叠境工程':shipped.formal?'正式双包':'美术稿和程序联调包';
  article.append(element('h3',label+' · '+shipped.deliveryId));
  if(shipped.issue)article.append(element('p',shipped.issue));
  if(shipped.sourceProjectId)article.append(element('p','原工程 '+shipped.sourceProjectId));
  const scope=element('ul');
  for(const page of shipped.pages){
   const name=shipped.pageNames[page.itemId]??page.itemId;
   scope.append(element('li',name+' · 还原 '+page.versionId+(page.confirmationId?' · 适配确认 '+page.confirmationId:' · 适配待确认')));
  }
  article.append(scope);
  if(shipped.excluded.length){
   const excluded=element('details'),list=element('ul');
   excluded.append(element('summary','未纳入 '+shipped.excluded.length+' 页'),list);
   for(const page of shipped.excluded)list.append(element('li',page.name+' · '+page.issues.join('；')));
   article.append(excluded);
  }
  article.append(element('p',shipped.directory));
  if(shipped.deliveryProfile>=2)article.append(element('p','打开程序包中的「交付核验.html」查看三画幅、贴图复用和接入清单。'));
  const actions=element('div');actions.className='delivery-package-actions';
  const packages=[['art','美术包'],['program','程序包']];
  if(shipped.shared)packages.push(['shared','叠境工程']);
  for(const [key,label] of [...packages,['directory','交付目录']]){
   const name='打开'+label+(key==='shared'?'文件夹':'');
   const button=element('button',name);button.type='button';button.disabled=shipped.availability!=='available';
   button.onclick=async()=>{
    try{await request(url+'/open',{deliveryId:shipped.deliveryId,package:key});}
    catch(error){if(dialog.open)report(error.message,true);}
   };
   actions.append(button);
  }
  article.append(actions);
  for(const [key,name] of packages)
   article.append(element('p',name+'清单 '+shipped[key].path+' · SHA-256 '+shipped[key].sha256));
  const inventory=element('details'),files=element('div');
  inventory.append(element('summary','核对交付文件清单'),files);
  inventory.ontoggle=async()=>{
   if(!inventory.open||files.children.length)return;
   try{
    const detail=await request(url+'/receipts/'+shipped.deliveryId);
    if(detail.availability!=='available')throw new Error(detail.issue);
    for(const [key,name] of packages){
     const list=element('ul');
     for(const file of detail[key].files)list.append(element('li',file.path+' · SHA-256 '+file.sha256));
     files.append(element('h4',name+' · '+detail[key].files.length+' 个文件'),list);
    }
   }catch(error){if(dialog.open)report(error.message,true);}
  };
  if(shipped.availability==='available')article.append(inventory);
  result.append(article);
 }

 async function load(){
  const run=++turn,url=route(),pageId=getPage()?.id;
  const requested=new Set(selection);
  busy=true;plan=null;selection.clear();result.replaceChildren();draw();
  report('正在核对工程界面和保存版次…');
  try{
   if(receiptsOnly){
    const {receipts}=await request(url+'/receipts?pageId='+pageId);
    if(turn!==run)return;
    const shown=receiptId?receipts.filter(receipt=>receipt.deliveryId===receiptId):receipts;
    for(const receipt of shown)drawReceipt(receipt,url);
    report(shown.length?'已读取当前界面的交付回执。':receiptId?'当前界面尚未查到指定的交付回执。':'当前界面尚无交付回执。');
   }else{
    const value=await request(url);
    if(turn!==run)return;
    if(directory.dataset.project!==value.projectId){
     directory.value=value.suggestedDirectory??'';directory.dataset.project=value.projectId;
    }
    plan=value;
    for(const page of value.pages)if(requested.has(page.itemId)&&selectable(page))selection.add(page.itemId);
    report(value.pages.length?'请核对纳入范围与交付版次。':'请先在工程中准备可交付界面。');
   }
  }catch(error){if(turn===run)report(error.message,true);}
  finally{if(turn===run){busy=false;draw();}}
 }
 async function open({receipt=false,deliveryId,origin=trigger}={}){
  if(!canOpen()||dialog.open)return;
  receiptsOnly=receipt;receiptId=deliveryId;focusBack=origin;planPanel.hidden=receipt;
  title.textContent=receipt?'当前界面交付回执':'工程交付';
  close.title=receipt?'关闭交付回执':'关闭工程交付';
  close.setAttribute('aria-label',close.title);
  mode.value='all';field('share').checked=true;
  dialog.showModal();
  close.focus();
  await load();
 }
 trigger.onclick=()=>open();
 async function readPage(project,page){
  const versionId=layoutAdoption(page)?.versionId;
  const result=await request('/api/projects/'+project.id+'/delivery?pageId='+page.id);
  return {ready:formal(result),adaptationConfirmed:versionId===result.versionId?!!result.confirmationId:undefined};
 }
 async function refreshPage(project,page,notify,{force=false,poll=false}={}){
  const adoption=layoutAdoption(page),layout=page.canvasLayoutVersions?.current;
  const key=[project.id,page.id,project.revision,adoption?.versionId??layout].join(':');
  const refresh=force||context?.key!==key;
  if(!refresh&&(!poll||context.reading))return;
  const active=refresh?(context={key,ready:false,receipts:false}):context;
  active.reading=true;
  const url='/api/projects/'+project.id+'/delivery',query='?pageId='+page.id;
  const [readiness,history]=await Promise.allSettled([
   refresh&&(adoption?adoption.kind==='layered':layout&&layout!=='manual')?readPage(project,page):null,
   request(url+'/receipts'+query+'&summary=1'),
  ]);
  if(context!==active)return;
  active.reading=false;
  if(refresh&&readiness.status==='fulfilled'&&readiness.value)Object.assign(active,readiness.value);
  const previousIndex=active.receiptIndex,previousReceipts=active.receipts,previousFormal=active.formalPages;
  if(history.status==='fulfilled'){
   const {receipts,receiptIndex}=history.value;
   active.receiptIndex=receiptIndex;
   active.receipts=receipts.length>0;
   active.formalPages=receipts.filter(receipt=>receipt.formal).map(receipt=>({
    ...receipt.pages.find(scope=>scope.itemId===page.id),deliveryId:receipt.deliveryId,createdAt:receipt.createdAt,
    archived:receipt.availability==='archived'
   }));
   active.formalPage=active.formalPages.find(scope=>!scope.archived);
  }
  const formalChanged=active.formalPages?.length!==previousFormal?.length||
   active.formalPages?.some((scope,i)=>scope.deliveryId!==previousFormal[i].deliveryId||scope.archived!==previousFormal[i].archived);
  if(refresh||active.receiptIndex!==previousIndex||active.receipts!==previousReceipts||formalChanged)notify(active);
 }
 refresh.onclick=()=>load();
 mode.onchange=()=>{
  selection.clear();
  const page=plan?.pages.find(page=>page.itemId===getPage()?.id);
  if(page&&selectable(page))selection.add(page.itemId);
  result.replaceChildren();draw();
 };
 field('share').onchange=()=>result.replaceChildren();
 directory.oninput=()=>{result.replaceChildren();update();};
 close.onclick=()=>dialog.close();
 dialog.onclose=()=>{
  if(dialog.open)return;
  turn++;busy=false;focusBack?.focus();
 };

 const pageProof=(page,base)=>deliveryProof(page,base,request,token);
 submit.onclick=async()=>{
  if(submit.disabled||busy)return;
  const run=turn,url=route(),base=url.slice(0,-'/delivery'.length),output=directory.value.trim(),pages=selected();
  const planDigest=plan.planDigest,formalOnly=mode.value!=='preview',deliveryMode=mode.value,includeOriginals=field('originals').checked;
  busy=true;result.replaceChildren();draw();
  try{
   const proofs=[];
   for(const page of pages){
    report('正在核对「'+page.name+'」的合成与字体…');
    proofs.push(await pageProof(page,base));
    if(turn!==run)return;
   }
   const includeProject=formalOnly&&field('share').checked;
   report(includeProject?'正在写入美术包、程序包和叠境工程…':'正在写入美术交付与程序还原包…');
   const shipped=await request(url,{mode:deliveryMode,formalOnly,planDigest,directory:output,selected:proofs,includeOriginals,includeProject});
   onDelivered?.();
   if(turn!==run)return;
   report((shipped.shared?'正式双包已生成，已包含叠境工程':shipped.formal?'正式双包已生成':'美术稿和程序联调包已生成')+' · '+shipped.pages.length+' 页。');
   drawReceipt(shipped,url);
  }catch(error){if(turn===run)report(error.message,true);}
  finally{if(turn===run){busy=false;draw();}}
 };
 return {open,readPage,refreshPage,resetPage(){context=null;}};
}

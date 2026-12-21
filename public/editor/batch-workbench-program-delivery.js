import {adaptedLayoutSnapshot} from './batch-workbench-adaptation.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';

const programStatus={confirmed:'已确认',preview:'预览',unavailable:'未有还原稿'};
const programScope=({itemId,versionId,reviewDigest,confirmationId})=>({itemId,versionId,reviewDigest,confirmationId});
const programVersion=page=>JSON.stringify(programScope(page));

export function createBatchProgramDeliveryPanel({request,element}){
 const el=name=>document.getElementById(`batch-program-${name}`);
 const disclosure=el('delivery'),mode=el('mode'),directory=el('directory'),list=el('pages');
 const submit=el('submit'),refresh=el('refresh'),status=el('status'),output=el('result');
 const checked=new Map(),drafts=new Map();
 let batch,plan,busy=false,loading=false,turn=0;
 const chosen=page=>page.lastConfirmed&&drafts.get(page.itemId)!==page.versionId?page.lastConfirmed:page;
 const pages=()=>plan?.pages.map(chosen)??[];
 const selected=()=>pages().filter(page=>mode.value==='all'?page.status==='confirmed':
  page.versionId&&checked.get(page.itemId)===programVersion(page));
 function feedback(message='',failed=false){
  status.textContent=message;
  status.setAttribute('role',failed?'alert':'status');
 }
 function controls(){
  const all=mode.value==='all';
  submit.disabled=busy||loading||!selected().length||all&&pages().some(page=>page.status!=='confirmed');
  submit.textContent=all?'生成整批程序还原包':'生成部分程序还原包';
  refresh.disabled=busy||loading;
  mode.disabled=directory.disabled=el('originals').disabled=busy;
  for(const input of list.querySelectorAll('input,select'))input.disabled=busy||loading;
 }
 function render(){
  list.replaceChildren();
  for(const current of plan?.pages??[]){
   const page=chosen(current);
   const row=element('article',undefined,'batch-layout-row');
   const label=[page.name,page.businessState,programStatus[page.status]].filter(Boolean).join(' · ');
   if(mode.value==='partial'&&page.versionId){
    const choice=element('label',undefined,'batch-check'),checkbox=element('input');
    checkbox.type='checkbox';
    checkbox.dataset.programSelect=page.itemId;
    checkbox.checked=checked.get(page.itemId)===programVersion(page);
    checkbox.onchange=()=>{
     if(checkbox.checked)checked.set(page.itemId,programVersion(page));
     else checked.delete(page.itemId);
     controls();
    };
    choice.append(checkbox,element('span','纳入 '+label));
    row.append(choice);
   }else row.append(element('p',label));
   if(current.lastConfirmed){
    if(mode.value==='all')row.append(element('p','另有未确认草稿。整批交付使用上次确认版 '+page.versionId+'，部分交付可预览草稿。','muted'));
    else{
     const version=element('select');
     version.setAttribute('aria-label',page.name+'交付版次');
     for(const item of [current.lastConfirmed,current]){
      const option=element('option',(item===current?'草稿联调预览 ':'上次确认版 ')+item.versionId);
      option.value=item.versionId;version.append(option);
     }
     version.value=page.versionId;
     version.onchange=()=>{
      drafts.set(page.itemId,version.value);
      if(checked.has(page.itemId))checked.set(page.itemId,programVersion(chosen(current)));
      render();
     };
     row.append(version);
    }
   }
   if(page.issues.length){
    const issues=element('ul',undefined,'batch-warning');
    for(const issue of page.issues)issues.append(element('li',issue));
    row.append(issues);
   }
   list.append(row);
  }
  for(const item of plan?.pending??[])list.append(element('p',`${item.relativePath??item.name} · 尚未纳入素材批次。`,'muted'));
  controls();
 }
 function showResult({directory,pages,excluded}){
  const label=element('label','程序还原包目录'),path=element('input');
  path.readOnly=true;
  path.value=directory;
  label.append(path);
  const rows=items=>{
   const entries=element('ul');
   for(const item of items){
    const line=element('li',[item.relativePath??item.name,item.businessState,item.directory&&programStatus[item.status]].filter(Boolean).join(' · '));
    if(item.issues.length)line.append(element('p',item.issues.join('；'),'batch-warning'));
    entries.append(line);
   }
   return entries;
  };
  output.replaceChildren(label,element('h3','已纳入'),rows(pages));
  if(excluded.length)output.append(element('h3','未纳入'),rows(excluded));
  output.append(element('p','把整个目录交给程序，打开 manifest.json 和《还原说明》。'));
 }
 async function review(){
  if(!batch||busy||!disclosure.open)return;
  const check=++turn;
  loading=true;
  controls();
  feedback('正在核对还原与适配的确认版本…');
  try{
   const latest=await request(`/${batch.id}/program-delivery`);
   if(check!==turn)return;
   plan=latest;
   for(const [id,version] of checked)if(!pages().some(page=>page.itemId===id&&programVersion(page)===version))checked.delete(id);
   render();
   feedback(plan.pages.every(page=>page.status==='confirmed'||page.lastConfirmed)?'当前批次可以整批交付。':'待确认页可在部分交付中选作联调预览。');
  }catch(error){if(check===turn){plan=null;render();feedback(error.message,true);}}
  finally{if(check===turn){loading=false;controls();}}
 }
 async function stagePreview(batchId,page){
  const {itemId,versionId,reviewDigest}=page,endpoint=`/${batchId}/layout`;
  const route=`${endpoint}/${itemId}/versions/${versionId}`;
  const [snapshot,adaptation]=await Promise.all([request(route),request(route+'/adaptation')]);
  if(adaptation.reviewDigest!==reviewDigest)throw new Error('适配规则已变化，请核对最新确认版本。');
  const assets=await Promise.all(snapshot.assets.map(loadBatchLayoutAsset)),previews=[];
  for(const viewport of adaptation.viewports){
   if(viewport.safeBounds.width<=0||viewport.safeBounds.height<=0)continue;
   const png=await renderPagePreview(adaptedLayoutSnapshot({...snapshot,assets},viewport));
   previews.push(await request(endpoint+'/adaptation/preview',{itemId,versionId,reviewDigest,viewportId:viewport.id,png}));
  }
  return previews;
 }
 disclosure.ontoggle=()=>{if(disclosure.open)void review();};
 refresh.onclick=review;
 mode.onchange=()=>{checked.clear();drafts.clear();render();};
 el('form').onsubmit=async event=>{
  event.preventDefault();
  const parent=directory.value.trim().replace(/^"(.*)"$/,'$1');
  if(submit.disabled||!parent)return;
  const batchId=batch.id,requested=selected(),exportMode=mode.value,includeOriginals=el('originals').checked;
  busy=true;
  output.replaceChildren();
  controls();
  try{
   const chosen=[];
   for(const page of requested){
    const proof=programScope(page);
    if(page.status==='preview'){
     feedback(`正在合成「${page.name}」的联调预览…`);
     proof.previews=await stagePreview(batchId,page);
    }
    chosen.push(proof);
   }
   feedback('正在保存所选页面及确认记录…');
   const result=await request(`/${batchId}/program-delivery`,{mode:exportMode,selected:chosen,directory:parent,includeOriginals});
   if(batch.id!==batchId)return;
   showResult(result);
   feedback('程序还原包已生成。');
  }catch(error){if(batch.id===batchId)feedback(`生成失败。 ${error.message}`,true);}
  finally{busy=false;controls();if(batch.id!==batchId)void review();}
 };
 return {review,show(value){
  if(batch?.id!==value.id){turn++;loading=false;plan=null;checked.clear();drafts.clear();output.replaceChildren();render();}
  batch=value;
  return review();
 }};
}

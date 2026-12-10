import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {isVisible} from './layer-controls.js';

export function initProjectBatchAttachment({api,getProject,getPage,canOpen,onSaved}){
 const byId=id=>document.getElementById(id);
 const dialog=byId('project-batch-attachment'),title=byId('project-batch-attachment-title');
 const search=byId('project-batch-attachment-search'),batchChoice=byId('project-batch-attachment-choice');
 const status=byId('project-batch-attachment-status'),rows=byId('project-batch-attachment-rows');
 const open=byId('project-batch-attachment-open'),results=byId('project-batch-results-open');
 const apply=byId('project-batch-attachment-apply'),close=byId('project-batch-attachment-close');
 let owner,preview,choices,busy=false;
 const route=id=>`/api/projects/${id}/batch-attachments`;
 const records=()=>getProject()?.canvasBatchAttachments?.filter(record=>record.pageId===getPage()?.id)??[];
 const stillHere=scope=>dialog.open&&scope===owner&&scope.projectId===getProject()?.id;

 function add(parent,tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  parent.append(node);
  return node;
 }
 function option(select,value,label){
  const node=add(select,'option',label);node.value=value;return node;
 }
 function button(parent,label,action){
  const node=add(parent,'button',label);node.type='button';node.onclick=action;return node;
 }
 function link(parent,href,label){
  const node=add(parent,'a',label);node.href=href;node.target='_blank';node.rel='noopener';return node;
 }
 function begin(scope,content){
  if(!getProject()||!canOpen())return false;
  owner={projectId:getProject().id,pageId:getPage().id,trigger:scope};
  title.textContent=content;rows.replaceChildren();status.textContent='';apply.hidden=true;
  preview=null;choices=new Map();
  dialog.showModal();
  return true;
 }
 function enableApply(){
  const values=[...choices.values()].map(select=>select.value);
  const targets=values.filter(value=>value&&value!=='skip');
  const duplicate=new Set(targets).size!==targets.length;
  apply.disabled=busy||values.some(value=>!value)||!targets.length||duplicate;
  status.textContent=duplicate?'同一工程界面只能对应此批次中的一个条目。':
   values.some(value=>!value)?'请先选择有冲突的对应界面，或略过该条目。':
   targets.length?`可接回 ${targets.length} 个界面 · 新增生图 0 次`:'请选择至少一个对应界面。';
 }
 function showMapping(data){
  rows.replaceChildren();choices.clear();
  const ordered=data.rows.slice().sort((a,b)=>Number(!!(b.conflict&&!b.mappedPageId))-Number(!!(a.conflict&&!a.mappedPageId)));
  for(const row of ordered){
   const article=add(rows,'article');
   add(article,'h3',row.name+(row.businessState?` · ${row.businessState}`:''));
   const source=add(article,'p','原图 SHA-256 ');add(source,'code',row.sourceSha256);
   if(row.visual)add(article,'p',`定稿版次 ${row.visual.id} · SHA-256 ${row.visual.sha256}`);
   if(row.list)add(article,'p',`组件清单第 ${row.list.version??'—'} 版 · ${row.list.componentCount} 件 · ${row.list.id}`);
   for(const version of row.restorations.filter(version=>version.current||version.status==='confirmed')){
    add(article,'p',`装配版次 ${version.id} · ${version.layerCount} 个图层 · ${version.width} × ${version.height}`);
   }
   if(row.conflict&&!row.mappedPageId)add(article,'p',row.conflict);
   const label=add(article,'label',`${row.name} 对应的工程界面`);
   const select=add(label,'select');
   option(select,'','请选择工程界面');
   option(select,'skip','略过此条目');
   for(const page of row.candidates)option(select,page.pageId,
    page.name+(page.businessState?` · ${page.businessState}`:'')+(page.sourceMatch?' · 原图摘要一致':' · 原图摘要待核对'));
   select.value=row.mappedPageId??row.suggestedPageId??'';
   select.disabled=!!row.mappedPageId;
   select.onchange=enableApply;
   choices.set(row.itemId,select);
  }
  apply.hidden=false;enableApply();
 }

 open.onclick=async()=>{
  search.hidden=false;
  if(!begin(open,'接回旧批次'))return;
  const scope=owner;
  search.querySelector('button').disabled=true;
  batchChoice.replaceChildren();
  status.textContent='正在读取已保存的批次…';
  try{
   const {batches}=await api(route(scope.projectId));
   if(!stillHere(scope))return;
   option(batchChoice,'','选择已保存批次');
   for(const batch of batches)option(batchChoice,batch.id,`${batch.name} · ${batch.workingDirectory}`).disabled=batch.status!=='saved';
   status.textContent=batches.some(batch=>batch.status==='saved')?'':'当前没有可读取的旧批次。';
   search.querySelector('button').disabled=!batches.some(batch=>batch.status==='saved');
   batchChoice.focus();
  }catch(error){if(stillHere(scope))status.textContent=error.message;}
 };
 batchChoice.onchange=()=>{preview=null;rows.replaceChildren();apply.hidden=true;status.textContent='';};
 search.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  const scope=owner,batchId=batchChoice.value;
  if(!batchId)return;
  preview=null;apply.hidden=true;rows.replaceChildren();
  status.textContent='正在核对原图、定稿和装配版次…';
  try{
   const result=await api(route(scope.projectId)+'/preview',{batchId});
   if(stillHere(scope)&&batchId===batchChoice.value){preview=result;showMapping(result);}
  }catch(error){if(stillHere(scope)&&batchId===batchChoice.value)status.textContent=error.message;}
 };
 apply.onclick=async()=>{
  if(!preview||busy)return;
  const scope=owner,{batchId,previewDigest}=preview;
  const selections=[...choices].map(([itemId,select])=>({itemId,pageId:select.value==='skip'?null:select.value}));
  const disabled=Array.from(choices.values()).filter(select=>!select.disabled);
  busy=true;apply.disabled=true;batchChoice.disabled=true;close.disabled=true;
  for(const select of disabled)select.disabled=true;
  try{
   await api(route(scope.projectId)+'/apply',{batchId,previewDigest,selections});
   const saved=await api('/api/projects/'+scope.projectId);
   onSaved(saved);
   if(stillHere(scope)){
    preview=null;rows.replaceChildren();apply.hidden=true;
    status.textContent=`已接回 ${selections.filter(row=>row.pageId).length} 个界面。返回画布，从当前页查看旧批次成果与分层版本。`;
   }
  }catch(error){if(stillHere(scope))status.textContent=error.message;}
  finally{
   busy=false;batchChoice.disabled=false;apply.disabled=false;close.disabled=false;
   for(const select of disabled)select.disabled=false;
  }
 };

 async function selectLayout(input){
  if(busy)return;
  const scope=owner,project=getProject();
  if(scope.pageId!==getPage()?.id)return;
  busy=true;
  const buttons=[...rows.querySelectorAll('button')].filter(node=>!node.disabled);
  for(const node of buttons)node.disabled=true;
  close.disabled=true;status.textContent='正在保存并切换分层版本…';
  try{
   const saved=await api(route(scope.projectId)+'/select-layout',{...input,pageId:scope.pageId,revision:project.revision});
   if(stillHere(scope)){dialog.close();onSaved(saved,{layout:true});}
  }catch(error){if(stillHere(scope))status.textContent=error.message;}
  finally{
   for(const node of buttons)node.disabled=false;
   close.disabled=false;busy=false;
  }
 }

 async function showSavedAssets(version,container){
  const scope=owner;
  container.textContent='正在读取装配与原 PNG…';
  try{
   const snapshot=await api(version.url);
   if(!stillHere(scope))return;
   container.replaceChildren();
   link(container,snapshot.source.url,'查看本版对照图');
   if(snapshot.version.list)link(container,version.url+'/list','查看本版五列组件清单');
   const gallery=add(container,'div');gallery.className='project-batch-asset-list';
   for(const asset of snapshot.assets){
    const layer=snapshot.layout.layers.find(layer=>layer.versionId===asset.versionId);
    const name=layer?.name??asset.englishName??'组件 PNG';
    const entry=link(gallery,asset.url,undefined);
    const image=add(entry,'img');image.src=asset.url;image.alt=name;image.loading='lazy';
    add(entry,'span',name);
   }
   if(snapshot.version.missing?.length){
    const issues=add(container,'ul');
    for(const issue of snapshot.version.missing)add(issues,'li',`${issue.name} · ${issue.reason}`);
   }
   return true;
  }catch(error){if(stillHere(scope))container.textContent=error.message;return false;}
 }

 async function compareLayouts(version,container){
  const scope=owner,page=getPage(),original=page.canvasLayoutVersions?.parked.manual??page;
  const layers=original.instances.map(layer=>({...layer,effectiveVisible:isVisible(original,layer)}));
  const assetIds=new Set(layers.filter(layer=>layer.type==='image'&&layer.effectiveVisible).map(layer=>layer.versionId));
  const assets=[...assetIds].map(versionId=>({versionId,url:`/api/projects/${scope.projectId}/assets/${versionId}`}));
  const manual={layout:{width:original.width,height:original.height,layers},assets};
  const render=async snapshot=>{
   const assets=await Promise.all(snapshot.assets.map(loadBatchLayoutAsset));
   return renderPagePreview({...snapshot,assets});
  };
  container.textContent='正在合成两套分层预览…';
  try{
   const snapshot=await api(version.url);
   const images=await Promise.all([render(manual),render(snapshot)]);
   if(!stillHere(scope))return false;
   container.replaceChildren();
   container.className='project-batch-layout-comparison';
   for(const [index,label] of ['原工程分层','旧批次装配'].entries()){
    const figure=add(container,'figure'),image=add(figure,'img');
    image.src='data:image/png;base64,'+images[index];image.alt=label;
    add(figure,'figcaption',label);
   }
   return true;
  }catch(error){if(stillHere(scope))container.textContent=error.message;return false;}
 }

 function expandable(parent,label,load){
  const panel=add(parent,'div');panel.hidden=true;
  let loaded=false;
  const toggle=button(parent,label,async()=>{
   panel.hidden=!panel.hidden;
   toggle.setAttribute('aria-expanded',String(!panel.hidden));
   if(!panel.hidden&&!loaded)loaded=await load(panel);
  });
  toggle.setAttribute('aria-expanded','false');
  parent.append(panel);
 }

 results.onclick=()=>{
  search.hidden=true;
  if(!begin(results,`${getPage().name} · 旧批次成果与分层版本`))return;
  const current=getPage().canvasLayoutVersions?.current??'manual';
  const manual=add(rows,'article');
  add(manual,'h3','原工程分层版本');
  if(current==='manual')add(manual,'p','当前采用');
  else button(manual,'切回原工程分层',()=>selectLayout({versionId:'manual'}));
  for(const record of records()){
   const article=add(rows,'article');
   add(article,'h3',record.batchName+(record.businessState?` · ${record.businessState}`:''));
   if(record.visual)link(article,record.visual.url,record.visual.status==='pending'?'查看登记效果图':'查看定稿');
   if(record.list){
    const list=record.list,url=list.status==='confirmed'?
     `${route(owner.projectId)}/${record.batchId}/${record.itemId}/lists/${list.id}`:list.url;
    link(article,url,'查看组件清单');
   }
   link(article,record.workbenchHref+'#batch-resume','查看原批次确认、回执和交付');
   for(const version of record.restorations.toReversed()){
    const versionBox=add(article,'section');
    const selected=current===`${record.batchId}:${record.itemId}:${version.id}`;
    add(versionBox,'p',`装配 ${version.id} · ${version.layerCount} 层 · ${version.assetCount} 份 PNG`+
     (selected?' · 当前采用':version.status==='confirmed'?' · 旧批次正式确认':version.status==='partial'?' · 待补稿':''));
    expandable(versionBox,'对照原工程分层',panel=>compareLayouts(version,panel));
    expandable(versionBox,'查看装配与组件',panel=>showSavedAssets(version,panel));
    if(!selected&&version.status!=='partial')button(versionBox,'采用此分层版本',
     ()=>selectLayout({batchId:record.batchId,itemId:record.itemId,versionId:version.id}));
   }
  }
 };
 close.onclick=()=>dialog.close();
 dialog.oncancel=event=>{if(busy)event.preventDefault();};
 dialog.onclose=()=>owner?.trigger.focus();
 return {render(){results.hidden=!records().length;}};
}

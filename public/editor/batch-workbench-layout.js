import {renderPagePreview} from './export-panel.js';
import {createArtRevisionPanel} from './batch-workbench-art-revisions.js';

const pageStates={ready:'待确认还原',confirmed:'还原已确认',partial:'待补件','needs-review':'定稿返修待复核'};

export function createBatchLayoutPanel({request,projects,element,onChange=()=>{}}){
 const el=id=>document.getElementById(`batch-layout-${id}`);
 const root=document.getElementById('batch-layout'),list=el('pages'),preview=el('preview'),message=el('status');
 const group=el('confirm'),attachForm=el('attach-form'),targets=el('attach-target'),projectChoice=el('attach-project');
 const projectPage=el('attach-page'),filePath=el('attach-file');
 let batch,state,pickedItem=new URL(location.href).searchParams.get('restoreItem'),versionId,tone='composite';
 let inspectedProject,attachmentSource,turn=0,previewTurn=0,working=false;
 const selected=new Map();
 const route=()=>`/${batch.id}/layout`;
 const button=(label,action)=>{
  const node=element('button',label);
  node.type='button';
  node.onclick=action;
  return node;
 };
 const option=(label,value)=>{
  const node=element('option',label);
  node.value=value;
  return node;
 };
 function note(text='',failed=false){
  message.textContent=text;
  message.setAttribute('role',failed?'alert':'status');
 }
 async function run(action){
  if(working)return;
  working=true;
  try{await action();}
  catch(error){note(error.message,true);}
  finally{working=false;}
 }
 function editorLink(page){
  const url=new URL('/',location.href);
  for(const [key,value] of Object.entries({canvas:crypto.randomUUID(),projectId:page.projectId,
   pageId:page.pageId,restorationBatch:batch.id,restorationItem:page.itemId}))url.searchParams.set(key,value);
  const link=element('a','编辑当前还原稿','button');
  link.id='batch-layout-edit';
  link.href=url.href;
  return link;
 }
 function renderPages(){
  group.disabled=!selected.size;
  list.replaceChildren(...state.pages.map(page=>{
   const row=element('article',undefined,'batch-layout-row');
   const choice=button(page.name,()=>{
    pickedItem=page.itemId;
    versionId=page.currentVersionId;
    renderPages();
    return showPreview();
   });
   choice.id=`batch-layout-page-${page.itemId}`;
   choice.setAttribute('aria-pressed',String(pickedItem===page.itemId));
   row.append(choice,element('span',pageStates[page.status]??page.status,'muted'));
   if(page.status==='ready'){
    const label=element('label',undefined,'batch-check'),checkbox=element('input'),checked=selected.get(page.itemId);
    checkbox.type='checkbox';
    checkbox.checked=checked===page.currentVersionId;
    checkbox.onchange=()=>{
     if(checkbox.checked)selected.set(page.itemId,page.currentVersionId);
     else selected.delete(page.itemId);
     group.disabled=!selected.size;
    };
    label.append(checkbox,element('span','勾选确认'));
    row.append(label);
   }
   return row;
  }));
 }
 function assetData(asset){
  return fetch(asset.url).then(response=>{
   if(!response.ok)throw new Error('保存版本的组件 PNG 暂不可读。');
   return response.blob();
  }).then(blob=>new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve({...asset,png:reader.result.split(',')[1]});
   reader.onerror=()=>reject(new Error('无法读取保存版本的组件 PNG。'));
   reader.readAsDataURL(blob);
  }));
 }
 async function showPreview(){
  const job=++previewTurn,page=state.pages.find(page=>page.itemId===pickedItem);
  preview.replaceChildren();
  if(!page)return;
  if(tone==='latest-source'&&!page.nextSource)tone='source';
  const versions=element('select'),selectedVersion=page.versions.find(version=>version.id===versionId);
  versionId=selectedVersion?.id??page.currentVersionId;
  versions.id='batch-layout-version';
  versions.append(...[...page.versions].reverse().map((version,index)=>{
   const label=version.id===page.currentVersionId?'当前保存版':version.id===page.confirmedVersionId?'已确认版':`保存版本 ${page.versions.length-index}`;
   return option(`${label} · ${new Date(version.createdAt).toLocaleString('zh-CN')}`,version.id);
  }));
  versions.value=versionId;
  versions.onchange=()=>{versionId=versions.value;return showPreview();};
  const versionLabel=element('label','还原版本');
  versionLabel.append(versions);
  const composite=button('实际图层合成',()=>{tone='composite';return showPreview();});
  const source=button('定稿对照',()=>{tone='source';return showPreview();});
  composite.id='batch-layout-composite';source.id='batch-layout-source';
  composite.setAttribute('aria-pressed',String(tone==='composite'));
  source.setAttribute('aria-pressed',String(tone==='source'));
  const commands=element('div',undefined,'batch-layout-controls');
  commands.append(versionLabel,composite,source);
  if(page.nextSource){
   const latest=button('新版定稿对照',()=>{tone='latest-source';return showPreview();});
   latest.id='batch-layout-latest-source';
   latest.setAttribute('aria-pressed',String(tone==='latest-source'));
   commands.append(latest);
  }
  if(versionId===page.currentVersionId)commands.append(editorLink(page));
  preview.append(element('h3',page.name),commands);
  if(page.missing.length||page.impacts?.length||page.textIssues.length){
   const issues=element('ul',undefined,'batch-layout-issues');
   for(const issue of page.missing)issues.append(element('li',`待补 · ${issue.name} · ${issue.reason}`));
   for(const issue of page.impacts??[])issues.append(element('li',`待复核 · ${issue.name} · ${issue.reason}`));
   for(const issue of page.textIssues)issues.append(element('li',`文字待核对 · ${issue.name}${issue.appearance?' · '+issue.appearance:''}`));
   preview.append(issues);
  }
  const stage=element('figure',undefined,'batch-layout-stage');
  const caption=element('p',undefined,'muted');
  preview.append(caption,stage);
  try{
   const snapshot=await request(`${route()}/${page.itemId}/versions/${versionId}`);
   if(job!==previewTurn)return;
   if(versionId===page.currentVersionId){
    const batchId=batch.id;
    const art=createArtRevisionPanel({page,snapshot,route:`${route()}/art-revisions`,request,element,
     updated:async(result,itemId)=>{
      if(batch.id!==batchId)return;
      state=result;
      if(job===previewTurn){
       if(result.pages.find(value=>value.itemId===pickedItem).currentVersionId===page.currentVersionId)pickedItem=itemId;
       versionId=result.pages.find(value=>value.itemId===pickedItem).currentVersionId;
       tone='composite';
      }
      await render();
      note('已保存选中实例的新还原版本。');
     }});
    if(art)stage.before(art);
   }
   const {layout,version}=snapshot,latest=tone==='latest-source',showSource=tone!=='composite';
   const visual=latest?page.nextSource:snapshot.source;
   const scale=latest?Math.min(layout.width/visual.width,layout.height/visual.height):version.conversion.scale;
   const offsetX=(layout.width-visual.width*scale)/2,offsetY=(layout.height-visual.height*scale)/2;
   const lines=element('ol',undefined,'batch-layout-layers');
   for(const layer of [...layout.layers].reverse()){
    const group=layout.groups.find(group=>group.id===layer.groupId);
    const label=[layer.name,layer.role==='value'?'动态数值':null,group?.name,
     layer.effectiveVisible?null:'已隐藏',`${layer.x}, ${layer.y} · ${layer.width} × ${layer.height}`].filter(Boolean).join(' · ');
    lines.append(element('li',label));
   }
   const layers=element('details');
   layers.append(element('summary',`${layout.layers.length} 个图层（从上到下）`),lines);
   preview.append(layers);
   const image=element('img');
   image.id='batch-layout-image';
   image.alt=showSource?'采用的定稿':'实际图层合成';
   stage.style.setProperty('--page-ratio',`${layout.width} / ${layout.height}`);
   if(showSource){
    image.style.left=`${100*offsetX/layout.width}%`;
    image.style.top=`${100*offsetY/layout.height}%`;
    image.style.width=`${100*scale*visual.width/layout.width}%`;
    image.style.height=`${100*scale*visual.height/layout.height}%`;
    image.src=visual.url;
    image.onerror=()=>note('保存版本的定稿暂不可读。',true);
   }else{
    const assets=await Promise.all(snapshot.assets.map(assetData));
    if(job!==previewTurn)return;
    const png=await renderPagePreview({...snapshot,assets});
    if(job!==previewTurn)return;
    image.src=`data:image/png;base64,${png}`;
   }
   stage.append(image);
   caption.textContent=`设计画幅 ${layout.width} × ${layout.height} · 定稿 ${visual.width} × ${visual.height} 像素 · 比例 ${scale.toFixed(4)}`;
  }catch(error){if(job===previewTurn)note(error.message,true);}
 }
 function render(){
  for(const [id,version] of selected)if(!state.pages.some(page=>page.itemId===id&&page.currentVersionId===version&&page.status==='ready'))selected.delete(id);
  if(!state.pages.some(page=>page.itemId===pickedItem))pickedItem=state.pages.find(page=>page.status==='ready')?.itemId??state.pages[0]?.itemId;
  if(batch.items.length){
   const previous=targets.value;
   targets.replaceChildren(...batch.items.map(item=>option(item.name,item.id)));
   targets.value=batch.items.some(item=>item.id===previous)?previous:pickedItem??batch.items[0].id;
  }
  root.hidden=false;
  el('empty').hidden=state.pages.length>0||!!state.issues?.length;
  renderPages();
  for(const issue of state.issues??[])list.append(element('p',`${issue.name} · ${issue.reason}`,'batch-warning'));
  return showPreview();
 }
 group.onclick=()=>run(async()=>{
  state=await request(`${route()}/confirm`,{selected:[...selected].map(([itemId,versionId])=>({itemId,versionId}))});
  selected.clear();
  await render();
  note('已确认所选页面的保存版本。');
  void onChange();
 });
 el('attach-toggle').onclick=()=>run(async()=>{
  attachForm.hidden=!attachForm.hidden;
  el('attach-toggle').setAttribute('aria-expanded',String(!attachForm.hidden));
  if(attachForm.hidden)return;
  const entries=await projects();
  projectChoice.replaceChildren(option('请选择工程', ''),...entries.map(project=>option(project.name,project.id)));
  projectChoice.value='';
 });
 el('inspect-project').onclick=()=>run(async()=>{
  const path=filePath.value.trim().replace(/^"(.*)"$/,'$1');
  attachmentSource=path?{filePath:path}:{projectId:projectChoice.value};
  inspectedProject=await request(`${route()}/project-pages`,attachmentSource);
  projectPage.replaceChildren(...inspectedProject.pages.map(page=>option(`${page.name} · ${page.layerCount} 个图层`,page.id)));
  projectPage.value=inspectedProject.pages[0]?.id??'';
  el('attach-detail').hidden=!projectPage.value;
  el('attach-proof').textContent=`${inspectedProject.name} · 保存版本 ${inspectedProject.revision}`;
 });
 projectChoice.onchange=filePath.oninput=()=>{inspectedProject=null;el('attach-detail').hidden=true;};
 attachForm.onsubmit=event=>{
  event.preventDefault();
  return run(async()=>{
   if(!inspectedProject||!projectPage.value)throw new Error('请先核对要接入的保存版本。');
   const {filePath,projectId:sourceProjectId}=attachmentSource,itemId=targets.value;
   state=await request(`${route()}/attach`,{itemId,sourcePageId:projectPage.value,sourceProjectId,filePath,sha256:inspectedProject.sha256});
   pickedItem=itemId;
   versionId=state.pages.find(page=>page.itemId===itemId)?.currentVersionId;
   attachForm.hidden=true;
   el('attach-toggle').setAttribute('aria-expanded','false');
   await render();
   note('已从原保存版本创建可编辑副本。');
   void onChange();
  });
 };
 return {async show(current=batch){
  if(!current)return;
  if(batch?.id!==current.id){selected.clear();versionId=null;}
  batch=current;
  const requested=++turn;
  try{
   const result=await request(route());
   if(requested!==turn)return;
   state=result;
   note();
   await render();
  }catch(error){if(requested===turn){root.hidden=false;note(error.message,true);}}
 }};
}

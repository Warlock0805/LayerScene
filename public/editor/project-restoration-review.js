import {createBatchAdaptationPanel} from './batch-workbench-adaptation.js';
import {createArtRevisionPanel} from './batch-workbench-art-revisions.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {fontAvailable} from './text-renderer.js';

export async function observePageFonts(layout){
 await document.fonts?.ready;
 return layout.layers.filter(layer=>layer.type==='text').map(({id,style:{fontFamily}})=>({
  instanceId:id,fontFamily,available:fontAvailable(fontFamily),
 }));
}


export function initProjectRestorationReview({root,request,token,getProject,getPage,onSaved,onLocate,onStatus}){
 const element=(tag,text,className)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  return node;
 };
 const button=(label,action)=>{
  const node=element('button',label);
  node.type='button';node.onclick=action;return node;
 };
 const assetData=asset=>loadBatchLayoutAsset(asset,{headers:{'X-LayerScene-Token':token}});
 const adaptation=createBatchAdaptationPanel({request,element,allowBatchRules:false,assetData,
  renderPagePreview:snapshot=>renderPagePreview(snapshot)});
 let turn=0;
 function close(){turn++;root.replaceChildren();}
 async function open({versionId,confirmationId,announcement}={}){
  const currentTurn=++turn,project=getProject(),page=getPage();
  if(!project||!page)return;
  const current=()=>turn===currentTurn&&getProject()?.id===project.id&&getPage()?.id===page.id;
  const route='/api/projects/'+project.id+'/pages/'+page.id+'/restoration';
  const feedback=element('p',announcement??'正在读取界面保存版次…');
  feedback.setAttribute('role','status');
  const report=(message,error=false)=>{
   if(!current())return;
   feedback.textContent=message;feedback.setAttribute('role',error?'alert':'status');
  };
  const snapshotFor=id=>request(route+'/versions/'+id);
  root.replaceChildren(feedback);
  try{
   const state=await request(route);
   if(!current())return;
   const selectedId=versionId??state.currentVersionId,isCurrent=selectedId===state.currentVersionId;
   const snapshot=await snapshotFor(selectedId);
   if(!current())return;
   if(!announcement)report(state.needsSave?'请先保存当前编辑，再确认还原与适配。':
    isCurrent?state.dependencies[0]??(state.adaptation.status==='confirmed'?'当前保存版的屏幕适配已确认。':'切换尺寸查看布局，核对画面后确认屏幕适配。'):
    '正在查看历史保存稿。');
   if(!snapshot.layout.layers.length){
    report('保存稿中还没有图层。请在画布上完成还原后再核对画幅。');return;
   }
   const toolbar=element('div',undefined,'batch-layout-controls');
   const picker=element('select'),label=element('label','还原保存版次');
   picker.id='project-restoration-version';
   for(const version of state.versions.slice().reverse()){
    const title=version.id===state.currentVersionId?'当前采用':'历史保存';
    const option=element('option',title+' · '+new Date(version.createdAt).toLocaleString('zh-CN')+' · '+version.id.slice(0,8));
    option.value=version.id;picker.append(option);
   }
   picker.value=selectedId;picker.onchange=()=>open({versionId:picker.value});label.append(picker);
   toolbar.append(label);
   const compare=element('div');
   const showVersion=button('打开此版继续编辑',async()=>{
    showVersion.disabled=true;
    try{
     const {project}=await request(route+'/select',{versionId:selectedId,revision:getProject().revision});
     onSaved(project,{layout:current(),pageId:page.id});
    }catch(error){report(error.message,true);}
    finally{showVersion.disabled=false;}
   });
   const showComparison=button('与当前稿对照',async()=>{
    showComparison.disabled=true;
    try{
     const selected=await snapshotFor(state.currentVersionId);
     const images=await Promise.all([selected,snapshot].map(async value=>{
      const assets=await Promise.all(value.assets.map(assetData));
      return renderPagePreview({...value,assets});
     }));
     if(!current())return;
     compare.className='batch-art-revision-comparison';
     compare.replaceChildren(...images.map((png,index)=>{
      const figure=element('figure'),image=element('img');
      image.alt=index?'历史保存稿':'当前保存稿';image.src='data:image/png;base64,'+png;
      figure.append(image,element('figcaption',image.alt));return figure;
     }));
    }catch(error){report(error.message,true);}
    finally{showComparison.disabled=false;}
   });
   if(!isCurrent){
    toolbar.append(showComparison);
    if(!snapshot.version.imageVersion&&!state.versions.find(version=>version.id===state.currentVersionId)?.imageVersion){
     showVersion.disabled=state.needsSave;toolbar.append(showVersion);
    }
   }
   const impactTitles={restoration:'还原稿',adaptation:'三画幅适配',delivery:'正式交付'};
   if(state.impacts.length){
    const affected=element('details');
    affected.append(element('summary','此版待复核的环节'));
    for(const {stage,affectedLayers} of state.impacts){
     affected.append(element('p',impactTitles[stage]));
     for(const {instanceId,name} of affectedLayers){
      if(page.instances.some(layer=>layer.id===instanceId))affected.append(button(name,()=>onLocate(page.id,instanceId)));
      else affected.append(element('p',name));
     }
    }
    root.append(affected);
   }
   root.append(toolbar,compare);
   for(const issue of snapshot.version.missing)root.append(element('p',issue.name+' · '+issue.reason,'batch-layout-issues'));
   const reviewPath=route+'/versions/'+selectedId+'/adaptation';
   const draft=await request(reviewPath);
   if(!current())return;
   if(draft.legacyConfirmation){
    const {id,url,previews}=draft.legacyConfirmation,history=element('details');
    history.append(element('summary','原批次的适配确认与交付记录'));
    const link=element('a','原批次确认 '+id);link.href=url;link.target='_blank';link.rel='noopener';
    history.append(link);
    for(const {url,width,height} of previews){
     const imageLink=element('a',width+' × '+height+' 合成图');
     imageLink.href=url;imageLink.target='_blank';imageLink.rel='noopener';
     history.append(imageLink);
    }
    root.append(history);
   }
   let proof,working=false;
   const blocked=state.needsSave||!isCurrent||snapshot.version.missing.length>0||state.dependencies.length>0;
   const confirm=button('确认这版的屏幕适配',()=>submit());
   confirm.id='project-restoration-confirm';confirm.className='primary';confirm.disabled=true;
   const claim=button('采用已核对的原批次适配',()=>submit(draft.legacyConfirmation.id));
   claim.id='project-restoration-claim';claim.hidden=blocked||!draft.canClaimLegacy||!!draft.confirmationId;
   async function submit(legacyConfirmationId){
    if(working||blocked||!legacyConfirmationId&&!proof)return;
    working=true;confirm.disabled=true;claim.disabled=true;
    report('正在保存此还原版次及三种画幅。');
    try{
     const {versionId,reviewDigest}=proof??draft,previews=[];
     if(!legacyConfirmationId)for(const {viewportId,png} of proof.previews)
      previews.push(await request(route+'/adaptation/preview',{versionId,reviewDigest,viewportId,png}));
     const fonts=await observePageFonts(snapshot.layout);
     const approval=await request(route+'/adaptation/confirm',{versionId,reviewDigest,previews,legacyConfirmationId,fonts});
     if(current()){
      onStatus?.();
      await open({versionId,confirmationId:approval.id,announcement:'已确认还原与适配 · '+approval.id});
     }
    }catch(error){report(error.message,true);}
    finally{working=false;confirm.disabled=!proof||blocked;claim.disabled=false;}
   }
   if(isCurrent&&!state.needsSave&&!snapshot.version.imageVersion){
    const artRequest=(path,input)=>request(path,input?.selected?{...input,selected:input.selected.map(({itemId,instanceId})=>({pageId:itemId,instanceId}))}:input);
    const art=createArtRevisionPanel({page:{itemId:page.id,currentVersionId:selectedId},snapshot,route:route+'/art-revisions',
     request:artRequest,element,updated:async ({project})=>{
      onSaved(project,{layout:false,pageId:page.id});
      if(current())await open({announcement:'选中实例已采用并保存外部 PNG，可复核新版。'});
     }});
    if(art)root.append(art);
   }
   toolbar.append(confirm,claim);
   const stage=element('div');
   root.append(stage);
   await adaptation.render(stage,{route,page:{itemId:page.id,name:page.name,currentVersionId:state.needsSave?null:state.currentVersionId},
    snapshot,versionPath:reviewPath,initialConfirmationId:confirmationId,
    onReviewed(value){proof=value;confirm.disabled=blocked||!value;},
    onSaved(){claim.hidden=true;onStatus?.();report('适配规则已更新，确认前请重新核对三种画幅。');}});
  }catch(error){report(error.message,true);}
 }
 return {open,close};
}

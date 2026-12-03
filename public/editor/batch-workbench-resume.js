import {renderBatchListReview} from './batch-workbench-list-review.js';
import {continueBatchComponentAssets,renderBatchComponentAssets} from './batch-workbench-component-assets.js';

const resumeStage={
 'visual-review':'效果图待核对','component-analysis':'组件分析','component-list-review':'组件清单待核对','component-list':'组件清单'
};
const resumeValue={visual:{pending:'效果图待核对',adopted:'组件分析'},list:{pending:'组件清单待核对',confirmed:'组件清单'}};
const resumeNames={project:'叠境工程',restyle:'change-ui-style','component-production':'black-white-pair-ui-assets'};

export function createBatchResumePanel({request,element,onChange}){
 const el=id=>document.getElementById(`batch-resume-${id}`);
 const status=el('status'),overview=el('overview'),inspector=el('inspector'),title=el('detail-title');
 const form=el('form'),kind=el('kind'),item=el('item'),basis=el('basis'),toggle=el('toggle');
 let batchId=null,state=null,focusEntryId=null,focusedComponent=null,working=false;
 const value=id=>el(id).value.trim().replace(/^"(.*)"$/,'$1');
 const route=()=>`/${batchId}/resume`;
 function note(message='',failed=false){
  status.textContent=message;
  status.hidden=!message;
  status.setAttribute('role',failed?'alert':'status');
 }
 function option(label,id){
  const node=element('option',label);
  node.value=id;
  return node;
 }
 function labelValue(label,content,className){
  const line=element('p',undefined,className);
  line.append(element('strong',label),element('span',` · ${content}`));
  return line;
 }
 function setForm(open){
  form.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
 }
 function setFields(){
  const listed=kind.value==='list',recordType=el('record-type').value;
  el('basis-field').hidden=!listed;
  el('visual-fields').hidden=listed;
  el('record-field').hidden=!recordType;
  el('project-fields').hidden=recordType!=='project';
  el('restyle-fields').hidden=recordType!=='restyle';
  el('list-fields').hidden=!listed;
  el('root-field').hidden=!listed&&recordType!=='restyle';
 }
 function setBasis(preferred=basis.value){
  const options=state.entries.filter(entry=>entry.kind==='visual'&&entry.itemId===item.value);
  basis.replaceChildren(option('批次原图',''),...options.map(entry=>
   option(`${entry.current?'当前采用':'登记效果图'} · ${entry.artifact.path}`,entry.id)));
  basis.value=options.some(entry=>entry.id===preferred)?preferred:'';
 }
 function preview(label,src,id){
  const figure=element('figure'),image=element('img');
  image.alt=label;
  image.id=id;
  image.src=src;
  image.onerror=()=>{
   image.hidden=true;
   figure.append(element('p','原文件暂不可预览，请核对登记版本。','batch-warning'));
  };
  figure.append(element('figcaption',label),image);
  return figure;
 }
 function chooseEntry(id){
  focusEntryId=id;
  const address=new URL(location.href);
  address.hash='batch-resume';
  if(id)address.searchParams.set('resumeEntryId',id);
  else address.searchParams.delete('resumeEntryId');
  history.replaceState(null,'',address.href);
  render();
  if(id)title.focus();
 }
 function evidenceView(entry){
  const proof=entry.provenance??entry.evidence;
  if(!proof)return null;
  const details=element('details');
  details.append(element('summary','原记录'),labelValue('来源',resumeNames[proof.kind]??proof.kind));
  if(proof.recordPath||proof.record?.path)details.append(labelValue('记录位置',proof.recordPath??proof.record.path));
  if(proof.outputDirectory)details.append(labelValue('原制作目录',proof.outputDirectory));
  if(proof.confirmationRecord)details.append(labelValue('确认回执',proof.confirmationRecord.path));
  if(proof.pageName)details.append(labelValue('原界面',proof.pageName));
  if(proof.candidateId)details.append(labelValue('原采用版本',proof.candidateId));
  if(proof.projectRevision!==undefined)details.append(labelValue('原工程修订',proof.projectRevision));
  if(entry.proofStatus==='changed')details.append(labelValue('凭据状态','登记后的原记录有变化','batch-warning'));
  if(proof.requirementVersion)details.append(labelValue('需求版本',proof.requirementVersion));
  if(proof.revision!==undefined)details.append(labelValue('原清单修订',proof.revision));
  if(proof.verification?.path)details.append(labelValue('换风格审查',proof.verification.path));
  if(proof.confirmationEvidence)details.append(labelValue('采用依据',proof.confirmationEvidence));
  return details;
 }
 function inspect(entry){
  const section=el('version');
  section.replaceChildren();
  inspector.hidden=!entry;
  if(!entry)return;
  title.textContent=resumeValue[entry.kind][entry.status];
  const original=entry.original,base=entry.basis??entry.artifact;
  const images=element('div',undefined,'batch-resume-images');
  images.append(preview('原图',`/api/batch-workbench/${batchId}/sources/${original.id}/image`,'batch-resume-original'));
  const visualId=entry.kind==='visual'?entry.id:entry.basisId;
  if(visualId)images.append(preview('效果图',`/api/batch-workbench${route()}/${visualId}/image`,'batch-resume-visual'));
  if(entry.kind==='visual')section.append(images);
  section.append(labelValue('原图位置',original.path),labelValue('依据图',base.path),
   labelValue('依据图 SHA-256',base.sha256),labelValue(entry.kind==='visual'?'效果图尺寸':'依据图尺寸',`${base.width} × ${base.height}`));
  if(entry.designSize)section.append(labelValue('采用画幅',`${entry.designSize.width} × ${entry.designSize.height}`));
  if(entry.kind==='list')section.append(labelValue('清单位置',entry.artifact.path),labelValue('清单 SHA-256',entry.artifact.sha256));
  const proof=evidenceView(entry);
  if(proof)section.append(proof);
  if(entry.confirmation)section.append(labelValue('确认依据',entry.confirmation.evidence));
  if(entry.reason&&entry.status==='pending')section.append(element('p',entry.reason,'batch-warning'));
  if(entry.kind==='list'){
   const updateAvailability=renderBatchListReview({entry,section,element,selectedId:focusedComponent,
   sourceUrl:visualId?`/api/batch-workbench${route()}/${visualId}/image`:`/api/batch-workbench/${batchId}/sources/${original.id}/image`,
   rawUrl:`/api/batch-workbench${route()}/${entry.id}/list`,
   onSelect:id=>{focusedComponent=id;},
   onSave:(input,selected)=>run(async()=>{
    state=await request(route(),{...input,entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:base.sha256,reviewVersion:entry.review.version});
    focusedComponent=selected;
    const next=state.entries.findLast(value=>value.parentListId===entry.id);
    chooseEntry(next?.id??entry.id);
    const messages={'save-observation':'已保存图版观察框。','save-texts':'已保存文字观察。','revise-boundaries':'已保存五列清单的新修订。',
     'confirm-review':input.intent==='production'?'已确认所选组件的制作范围、额度和停止条件。':'已确认并保存组件清单。'};
    if(input.action==='confirm-review'&&['reuse','production'].includes(input.intent)){
     const approved=state.entries.find(value=>value.id===entry.id);
     note(await continueBatchComponentAssets(request,batchId,approved));
    }else note(messages[input.action]);
    await onChange?.();
   })});
   renderBatchComponentAssets({entry,section,batchId,request,element,onChange,onAvailability:updateAvailability});
  }
  if(entry.kind==='visual'&&entry.canConfirm){
   const button=element('button','采用此版效果图','primary');
   button.type='button';
   button.id='batch-resume-approve';
   button.onclick=()=>run(async()=>{
    button.disabled=true;
    try{
     state=await request(route(),{action:'confirm',entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:(entry.basis??entry.original).sha256,
      evidence:'用户在批次续接工作台采用此版效果图'});
     chooseEntry(entry.id);
     note('已保存所选版本及范围。');
     await onChange?.();
    }finally{button.disabled=false;}
   });
   section.append(button);
  }
  if(entry.kind==='visual'&&entry.status==='adopted'){
   const next=element('button','接入此图的组件清单');
   next.id='batch-resume-add-list';
   next.type='button';
   next.onclick=()=>{
    kind.value='list';
    item.value=entry.itemId;
    setBasis(entry.id);
    setFields();
    setForm(true);
    el('file').focus();
   };
   section.append(next);
  }
 }
 function render(){
  overview.replaceChildren();
  for(const item of state.items){
   const entries=state.entries.filter(entry=>entry.itemId===item.id);
   if(!entries.length)continue;
   const row=element('div',undefined,'batch-resume-row');
   row.append(element('strong',item.businessState?`${item.name} · ${item.businessState}`:item.name));
   const primaryId=item.stage.listId??item.stage.basisId??entries.at(-1).id;
   const stage=element('button',resumeStage[item.stage.kind]??'核对已登记成果');
   stage.type='button';
   stage.id=`batch-resume-stage-${item.id}`;
   stage.onclick=()=>chooseEntry(primaryId);
   row.append(stage);
   for(const entry of entries.filter(entry=>entry.id!==primaryId)){
    const other=element('button',`${resumeValue[entry.kind][entry.status]} · ${entry.artifact.path.split(/[\\/]/).at(-1)}`);
    other.type='button';
    other.onclick=()=>chooseEntry(entry.id);
    row.append(other);
   }
   overview.append(row);
  }
  inspect(state.entries.find(entry=>entry.id===focusEntryId));
 }
 async function run(action){
  if(working)return;
  working=true;
  el('register').disabled=true;
  try{await action();}
  catch(error){note(error.message,true);}
  finally{working=false;el('register').disabled=false;}
 }
 toggle.onclick=()=>{
  setForm(form.hidden);
  if(!form.hidden)el('file').focus();
 };
 el('back').onclick=()=>{
  const prior=state.entries.find(entry=>entry.id===focusEntryId);
  chooseEntry(null);
  const returnTo=prior&&document.getElementById(`batch-resume-stage-${prior.itemId}`);
  (returnTo??toggle).focus();
 };
 kind.value='visual';
 el('record-type').value='';
 kind.onchange=el('record-type').onchange=setFields;
 item.onchange=()=>setBasis('');
 setFields();
 form.onsubmit=event=>{
  event.preventDefault();
  return run(async()=>{
   const isVisual=kind.value==='visual',type=el('record-type').value;
   const materialsRoot=value('root'),recordPath=value('record');
   const outputDirectory=value('output'),confirmationPath=value('receipt');
   let evidence;
   if(isVisual&&type==='project')evidence={kind:type,recordPath,pageId:value('page-id'),candidateId:value('candidate-id')};
   if(isVisual&&type==='restyle')evidence={kind:type,recordPath,stem:value('stem'),materialsRoot};
   if(!isVisual&&outputDirectory)evidence={outputDirectory,...(confirmationPath?{confirmationPath}:{}),...(materialsRoot?{materialsRoot}:{})};
   const previous=new Set(state.entries.map(entry=>entry.id));
   const filePath=value('file'),kindValue=kind.value,itemId=item.value,basisId=isVisual?undefined:basis.value||null;
   state=await request(route(),{action:'register',kind:kindValue,itemId,filePath,...(!isVisual?{basisId}:{}),...(evidence?{evidence}:{})});
   const entry=state.entries.find(entry=>!previous.has(entry.id))??state.entries.findLast(entry=>
    entry.kind===kindValue&&entry.itemId===itemId&&(isVisual||entry.basisId===basisId));
   setBasis(basis.value);
   setForm(false);
   chooseEntry(entry?.id??null);
   el('file').value='';
   note('已登记成果。');
  });
 };
 return {
  async show(batch,requestedEntryId){
   batchId=batch.id;
   try{
    state=await request(route());
    if(requestedEntryId)focusEntryId=requestedEntryId;
    const preferred=item.value;
    item.replaceChildren(...state.items.map(entry=>option(entry.businessState?`${entry.name} · ${entry.businessState}`:entry.name,entry.id)));
    item.value=state.items.some(entry=>entry.id===preferred)?preferred:state.items[0]?.id??'';
    setBasis();
    render();
   }catch(error){note(error.message,true);}
  }
 };
}

import {isLocked} from './layer-controls.js';

export function createLayerImagePicker({prefix,trigger,onLocal,onVersion,onClose,allowSync=false}){
 const make=(tag,id,text)=>{
  const item=document.createElement(tag);
  if(id)item.id=prefix+'-replace-'+id;
  if(text)item.textContent=text;
  return item;
 };
 const button=(id,title,action)=>Object.assign(make('button',id,title),{type:'button',onclick:action});
 const dialog=make('dialog','dialog'),title=make('h3','title','更换图片');
 dialog.className='card modal-card layer-image-picker';
 dialog.setAttribute('aria-labelledby',title.id);
 const assetSelect=make('select','asset'),versionSelect=make('select','version');
 const assetLabel=make('label',null,'工程素材'),versionLabel=make('label',null,'素材版本');
 assetLabel.append(assetSelect);versionLabel.append(versionSelect);
 const preview=make('img','preview'),status=make('p','status');
 preview.alt='所选素材版本预览';
 preview.onerror=()=>{
  if(!dialog.open||busy)return;
  preview.hidden=true;
  status.textContent='所选版本的预览暂不可读，可改选其他版本。';
 };
 status.setAttribute('role','status');
 const scope=make('fieldset','scope');
 const apply=button('confirm','使用所选版本',confirmChoice);
 const cancel=button('cancel','取消',close);
 const local=button('local','选择本地 PNG',()=>{
  const chosen=chosenTarget();close();onLocal(chosen);
 });
 const actions=make('div');actions.className='modal-actions';
 actions.append(cancel,local,apply);
 dialog.append(title,assetLabel,versionLabel,preview,scope,status,actions);
 dialog.oncancel=event=>{event.preventDefault();event.stopPropagation();if(!busy)close();};
 dialog.onkeydown=event=>event.stopPropagation();
 assetSelect.onchange=()=>renderVersions();
 versionSelect.onchange=renderPreview;
 let selection,assets,busy=false,targets=[];

 function showScope(project,layer){
  targets=[];
  scope.replaceChildren(make('legend',null,'同步到其他实例（可选）'));
  scope.hidden=true;
  if(!allowSync)return;
  for(const page of project.pages){
   page.instances.forEach((item,index)=>{
    if(item.id===layer.id||item.type!=='image'||item.componentId!==layer.componentId||item.versionId!==layer.versionId)return;
    const input=make('input');input.type='checkbox';input.disabled=isLocked(page,item);
    const label=make('label',null,page.name+' · '+item.name+' · 第 '+(index+1)+' 层'+(input.disabled?'（已锁定）':''));
    label.append(input);scope.append(label);
    targets.push({input,pageId:page.id,instanceId:item.id});
   });
  }
  scope.hidden=!targets.length;
 }

 function chosenTarget(){
  const sync=targets.filter(({input})=>input.checked&&!input.disabled).map(({pageId,instanceId})=>({pageId,instanceId}));
  return {...selection,sync};
 }

 function projectAssets(project,pageId){
  const removed=new Set(project.libraryTrash??[]),names=new Map(project.components.map(item=>[item.id,item.displayName??item.name]));
  const used=new Set(project.pages.find(page=>page.id===pageId)?.instances.map(layer=>layer.versionId));
  const components=new Map();
  for(const version of project.versions){
   if(!names.has(version.componentId))continue;
   let component=components.get(version.componentId);
   if(!component){
    component={id:version.componentId,name:names.get(version.componentId),versions:[]};
    components.set(component.id,component);
   }
   const {id,width,height,sha256}=version;
   component.versions.push({id,width,height,sha256,used:used.has(id),number:component.versions.length+1});
  }
  return [...components.values()].map(component=>({...component,versions:component.versions.filter(version=>!removed.has(version.id)).reverse()}))
   .filter(component=>component.versions.length);
 }

 function open(project,pageId,layer,digest){
  assets=projectAssets(project,pageId);
  showScope(project,layer);
  selection={projectId:project.id,expectedRevision:project.revision,pageId,instanceId:layer.id};
  const matched=assets.find(component=>component.id===layer.componentId)??
   assets.find(component=>component.versions.some(version=>version.sha256&&version.sha256===digest));
  assetSelect.replaceChildren(...assets.map(component=>Object.assign(make('option',null,component.name),{value:component.id})));
  assetSelect.value=matched?.id??assets[0]?.id??'';
  assetLabel.hidden=versionLabel.hidden=!assets.length;
  status.textContent=assets.length?'':'工程里暂无可选素材，可选择本地 PNG。';
  renderVersions(digest,layer.versionId);
  dialog.showModal();
  (assets.length?assetSelect:local).focus();
 }

 function renderVersions(digest,versionId){
  const versions=assets.find(component=>component.id===assetSelect.value)?.versions??[];
  versionSelect.replaceChildren(...versions.map(version=>Object.assign(make('option',null,
   `版本 ${version.number} · ${version.width} × ${version.height}${version.used?' · 本界面使用':''}`),{value:version.id})));
  versionSelect.value=versions.find(version=>version.id===versionId)?.id??
   versions.find(version=>digest&&digest===version.sha256)?.id??versions[0]?.id??'';
  renderPreview();
 }

 function renderPreview(){
  apply.disabled=preview.hidden=!versionSelect.value;
  if(versionSelect.value){
   status.textContent='';
   preview.src='/api/projects/'+selection.projectId+'/assets/'+versionSelect.value;
  }
 }

 function close(){
  dialog.close();selection=assets=undefined;targets=[];trigger.focus();onClose?.();
 }

 async function confirmChoice(){
  if(busy||!selection||!versionSelect.value)return;
  const target=chosenTarget();
  const controls=[assetSelect,versionSelect,apply,cancel,local,...targets.map(item=>item.input).filter(input=>!input.disabled)];
  busy=true;
  for(const control of controls)control.disabled=true;
  status.textContent='正在读取所选素材…';
  try{
   await onVersion(target,versionSelect.value);
   close();
  }catch(error){status.textContent='更换失败：'+error.message;}
  finally{
   busy=false;
   for(const control of controls)control.disabled=false;
  }
 }
 return {dialog,open};
}

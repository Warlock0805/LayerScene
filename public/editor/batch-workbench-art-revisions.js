function readArtPng(file){
 if(!file||!/\.png$/i.test(file.name)||!file.size||file.size>25*1024*1024)
  throw new Error('请选择 25 MB 以内的 PNG 文件。');
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result.split(',')[1]);
  reader.onerror=()=>reject(new Error('无法读取所选 PNG，请重新选择文件。'));
  reader.readAsDataURL(file);
 });
}

export function createArtRevisionPanel({page,snapshot,route,request,element,updated}){
 const layers=snapshot.layout.layers.filter(layer=>layer.type==='image');
 if(!layers.length)return null;
 const button=(id,label)=>{
  const node=element('button',label);
  if(id)node.id=id;
  node.type='button';
  return node;
 };
 const panel=element('details',undefined,'batch-art-revision');
 panel.id='batch-art-revision';
 panel.append(element('summary','导入外部 PNG'));
 const controls=element('div',undefined,'batch-art-revision-controls');
 const choice=element('select'),file=element('input'),componentLabel=element('label','目标组件'),fileLabel=element('label','外部 PNG');
 choice.id='batch-art-revision-component';
 file.id='batch-art-revision-file';
 file.type='file';
 file.accept='.png,image/png';
 const components=new Map();
 for(const layer of layers)if(!components.has(layer.componentId))components.set(layer.componentId,layer);
 const placeholder=element('option','请选择组件');
 placeholder.value='';
 choice.append(placeholder);
 for(const layer of components.values()){
  const option=element('option',layer.name);
  option.value=layer.id;
  choice.append(option);
 }
 choice.value=components.size===1?components.values().next().value.id:'';
 componentLabel.append(choice);
 fileLabel.append(file);
 const inspect=button('batch-art-revision-inspect','对照改件与引用');
 controls.append(componentLabel,fileLabel,inspect);
 const feedback=element('p',undefined,'batch-art-revision-feedback'),results=element('div');
 feedback.setAttribute('role','status');
 panel.append(controls,feedback,results);
 let working=false;
 function note(text='',error=false){
  feedback.textContent=text;
  feedback.setAttribute('role',error?'alert':'status');
 }
 function setBusy(busy){
  working=busy;
  inspect.disabled=busy||!choice.value||!file.files?.length;
  choice.disabled=file.disabled=busy;
 }
 function reset(){
  results.replaceChildren();
  note();
  setBusy(false);
 }
 choice.onchange=file.onchange=reset;
 setBusy(false);

 function render(candidate){
  const title=element('p',candidate.source.name+' · SHA-256 '+candidate.source.sha256,'batch-art-revision-proof');
  const comparison=element('div'),references=element('fieldset');
  references.append(element('legend','按实际引用勾选要采用的实例'));
  const size=png=>png.width+' × '+png.height+' px';
  function figure(label,png,url){
   const node=element('figure'),image=element('img');
   image.alt=label;
   image.src=url;
   node.append(image,element('figcaption',label+' · '+size(png)));
   return node;
  }
  function showComparison(oldSha256){
   const detail=candidate.comparisons.find(item=>item.oldSha256===oldSha256);
   const images=element('div',undefined,'batch-art-revision-comparison');
   images.append(figure('原组件 PNG',detail.before,detail.imageUrl),figure('外部改件 PNG',detail.after,candidate.imageUrl));
   const warnings=element('ul',undefined,'batch-layout-issues');
   for(const warning of detail.warnings)warnings.append(element('li',warning.message));
   comparison.replaceChildren(images,warnings);
  }
  const controls=[];
  const adopt=button('batch-art-revision-adopt','采用所选实例并保存新版');
  adopt.className='primary';
  adopt.disabled=true;
  for(const reference of candidate.references){
   const {itemId,instanceId,instanceName,versionId,pageName,x,y,z,width,height,visible,oldSha256}=reference;
   const row=element('div',undefined,'batch-art-revision-row'),label=element('label',undefined,'batch-check');
   const check=element('input'),compare=button('', '对照此原图');
   const same=oldSha256===candidate.source.sha256;
   check.type='checkbox';
   check.dataset.instanceId=instanceId;
   check.disabled=same;
   check.onchange=()=>{
    if(check.checked)showComparison(oldSha256);
    adopt.disabled=!controls.some(({check})=>check.checked);
   };
   compare.onclick=()=>showComparison(oldSha256);
   const instanceLabel=pageName+' · '+instanceName+' · 第 '+(z+1)+' 层';
   compare.setAttribute('aria-label','对照 '+instanceLabel+' 的原图');
   const name=element('span',instanceLabel+' · '+x+', '+y+' · '+width+' × '+height+' px'+
    (visible?'':' · 已隐藏')+(same?' · 已使用相同 PNG':''));
   label.append(check,name);
   row.append(label,compare,element('div','原组件版本 '+versionId,'batch-art-revision-proof muted'));
   references.append(row);
   controls.push({check,itemId,instanceId,same,oldSha256});
  }
  const reference=controls.find(item=>item.itemId===page.itemId&&item.instanceId===choice.value)??controls[0];
  showComparison(reference.oldSha256);
  adopt.onclick=async()=>{
   if(working)return;
   const selected=controls.filter(({check})=>check.checked).map(({itemId,instanceId})=>({itemId,instanceId}));
   if(!selected.length)return;
   adopt.disabled=true;
   for(const {check} of controls)check.disabled=true;
   setBusy(true);
   note('正在保存所选实例的新版。');
   try{
    const state=await request(route+'/'+candidate.id+'/adopt',{selected});
    await updated(state,selected[0].itemId);
   }catch(error){note(error.message,true);}
   finally{
    setBusy(false);
    adopt.disabled=false;
    for(const {check,same} of controls)check.disabled=same;
   }
  };
  results.replaceChildren(title,comparison,references,adopt);
 }

 inspect.onclick=async()=>{
  if(working)return;
  results.replaceChildren();
  setBusy(true);
  note('正在读取 PNG 并核对引用。');
  try{
   const source=file.files[0],png=await readArtPng(source);
   const candidate=await request(route,{itemId:page.itemId,versionId:page.currentVersionId,instanceId:choice.value,fileName:source.name,png});
   render(candidate);
   note();
  }catch(error){note(error.message,true);}
  finally{setBusy(false);}
 };
 return panel;
}

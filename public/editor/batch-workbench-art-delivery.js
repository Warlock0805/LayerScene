import {renderPagePreview} from './export-panel.js';
import {fontAvailable} from './text-renderer.js';

async function previewAsset(asset){
 const response=await fetch(asset.url);
 if(!response.ok)throw new Error('无法读取所选保存版本的组件原 PNG。');
 const blob=await response.blob();
 const png=await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result.split(',')[1]);
  reader.onerror=()=>reject(new Error('无法读取组件原 PNG，请重试。'));
  reader.readAsDataURL(blob);
 });
 return {...asset,png};
}

export function createBatchArtDeliveryPanel({request,element}){
 const node=name=>document.getElementById(`batch-art-${name}`);
 const disclosure=node('delivery'),mode=node('mode'),directory=node('directory'),list=node('pages');
 const form=node('form'),status=node('status'),output=node('result'),submit=node('submit'),refresh=node('refresh');
 const checked=new Map();
 let batch,plan,busy=false,loading=false,turn=0;
 const route=()=>`/${batch.id}/art-delivery`;
 const eligible=page=>mode.value==='draft'?page.versionId&&!page.ready:page.ready;
 const selected=()=>plan?.pages.filter(page=>eligible(page)&&(mode.value==='all'||checked.get(page.itemId)===page.versionId))??[];
 function feedback(message,failed=false){
  status.textContent=message;
  status.setAttribute('role',failed?'alert':'status');
 }
 function controls(){
  submit.disabled=busy||loading||!selected().length||(mode.value==='all'&&plan.pages.some(page=>!page.ready));
  refresh.disabled=busy||loading;
  mode.disabled=directory.disabled=busy;
  for(const input of list.querySelectorAll('input'))input.disabled=busy;
 }
 function render(){
  list.replaceChildren();
  for(const page of plan?.pages??[]){
   const row=element('article',undefined,'batch-layout-row');
   const title=element('p',page.name);
   if(mode.value!=='all'&&eligible(page)){
    const label=element('label',undefined,'batch-check'),checkbox=element('input');
    checkbox.type='checkbox';
    checkbox.checked=checked.get(page.itemId)===page.versionId;
    checkbox.onchange=()=>{
     if(checkbox.checked)checked.set(page.itemId,page.versionId);
     else checked.delete(page.itemId);
     controls();
    };
    label.append(checkbox,element('span',`纳入 ${page.name}`));
    row.append(label);
   }else row.append(title);
   if(page.ready)row.append(element('span','已确认','muted'));
   if(page.versionId)row.append(element('span',`还原版本 ${page.versionId}`,'muted'));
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
 function resultView(result){
  const label=element('label','交付目录'),path=element('input');
  path.readOnly=true;
  path.value=result.directory;
  label.append(path);
  const included=element('ul'),excluded=element('ul');
  for(const page of result.pages){
   const items=element('li',`${page.name} · ${page.projectPath}`);
   if(page.issues.length)items.append(element('p',page.issues.join('；'),'batch-warning'));
   included.append(items);
  }
  for(const page of result.excluded)excluded.append(element('li',`${page.relativePath??page.name} · ${page.issues.join('；')}`));
  output.replaceChildren(label,element('h3','已纳入'),included);
  if(result.excluded.length)output.append(element('h3','未纳入'),excluded);
  output.append(element('p','在叠境顶部的「备份与恢复」中选择页面目录内的 project.layerscene.json，即可打开独立的可编辑工程。'));
 }
 async function review(){
  if(!batch||busy||!disclosure.open)return;
  const check=++turn;
  loading=true;
  controls();
  feedback('正在核对各页保存版本…');
  try{
   const latest=await request(route());
   if(check!==turn)return;
   plan=latest;
   for(const [id,version] of checked)if(!latest.pages.some(page=>page.itemId===id&&page.versionId===version))checked.delete(id);
   feedback(plan.pages.every(page=>page.ready)?'全部页面已确认，可以交付。':'查看各页的缺件与待确认事项。');
   render();
  }catch(error){if(check===turn){plan=null;render();feedback(error.message,true);}}
  finally{if(check===turn){loading=false;controls();}}
 }
 disclosure.ontoggle=()=>{if(disclosure.open)void review();};
 refresh.onclick=review;
 mode.onchange=()=>{checked.clear();render();};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(submit.disabled||!directory.value.trim())return;
  busy=true;
  output.replaceChildren();
  controls();
  const artRoute=route();
  let operation;
  try{
   feedback('正在冻结本次交付范围…');
   const prepared=await request(artRoute+'/prepare',{mode:mode.value,directory:directory.value.trim().replace(/^"(.*)"$/,'$1'),
    selected:selected().map(({itemId,versionId})=>({itemId,versionId}))});
   operation=`${artRoute}/${prepared.deliveryId}`;
   for(const [index,{itemId,versionId,name}] of prepared.pages.entries()){
    feedback(`正在合成「${name}」 · ${index+1} / ${prepared.pages.length}`);
    const snapshot=await request(`/${batch.id}/layout/${itemId}/versions/${versionId}`);
    const assets=await Promise.all(snapshot.assets.map(previewAsset));
    const png=await renderPagePreview({...snapshot,assets});
    const fonts=snapshot.layout.layers.filter(layer=>layer.type==='text').map(layer=>({
     instanceId:layer.id,fontFamily:layer.style.fontFamily,available:fontAvailable(layer.style.fontFamily),
    }));
    await request(operation+'/page',{itemId,versionId,png,fonts});
   }
   const result=await request(operation+'/finish',{});
   resultView(result);
   feedback(mode.value==='draft'? '待补稿已生成。':'美术交付已生成。');
  }catch(error){
   if(operation)await request(operation+'/cancel',{}).catch(()=>{});
   feedback(`交付失败。 ${error.message}`,true);
  }finally{busy=false;controls();}
 };
 return {review,show(value){
  if(batch?.id!==value.id){plan=null;checked.clear();output.replaceChildren();}
  batch=value;
  return review();
 }};
}

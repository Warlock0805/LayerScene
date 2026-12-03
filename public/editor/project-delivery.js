import {adaptedLayoutSnapshot} from './batch-workbench-adaptation.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {fontAvailable} from './text-renderer.js';

export function initProjectDelivery({dialog,trigger,request,token,getProject,getPage,canOpen}){
 const field=name=>dialog.querySelector('#project-delivery-'+name);
 const mode=field('mode'),directory=field('directory'),status=field('status'),submit=field('submit');
 const cards=field('pages'),summary=field('summary'),result=field('result'),refresh=field('refresh'),close=field('close');
 let turn=0,busy=false,plan=null,selection=new Set();
 const labels={confirmed:'已确认',preview:'程序联调预览',unavailable:'待准备'};
 const element=(tag,text)=>{
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  return node;
 };
 const route=()=>'/api/projects/'+getProject().id+'/delivery';
 const selected=()=>plan?.pages.filter(page=>mode.value==='all'||selection.has(page.itemId))??[];
 const formal=page=>page.status==='confirmed'&&!page.artIssues.length;
 function report(message,failure=false){
  status.textContent=message;status.setAttribute('role',failure?'alert':'status');
 }
 function update(){
  const pages=selected(),unready=pages.filter(page=>!formal(page)).length;
  summary.textContent=plan?('本次纳入 '+pages.length+' 页 · 未纳入 '+(plan.pages.length-pages.length)+' 页'+
   (mode.value==='all'&&unready?' · '+unready+' 页待齐备':unready?' · '+unready+' 页含美术待补稿或程序联调预览':'')):'';
  submit.disabled=busy||!pages.length||!directory.value.trim()||mode.value==='all'&&unready>0;
  mode.disabled=directory.disabled=refresh.disabled=busy;
 }
 function draw(){
  cards.replaceChildren();
  for(const page of plan?.pages??[]){
   const label=element('label'),input=element('input');
   input.type='checkbox';input.checked=mode.value==='all'||selection.has(page.itemId);
   input.disabled=busy||mode.value==='all'||page.status==='unavailable';
   input.onchange=()=>{if(input.checked)selection.add(page.itemId);else selection.delete(page.itemId);update();};
   const detail=page.versionId?' · 还原 '+page.versionId.slice(0,8)+(page.confirmationId?' · 确认 '+page.confirmationId.slice(0,8):''):'';
   label.append(input,element('span',page.name+' · '+labels[page.status]+
    (page.artIssues.length&&page.status==='confirmed'?' · 美术待补稿':'')+detail));
   const row=element('li');
   row.append(label);
   for(const issue of [...page.issues,...page.artIssues])row.append(element('small',issue));
   cards.append(row);
  }
  update();
 }
 async function load(){
  const run=++turn,url=route();
  busy=true;plan=null;selection.clear();result.replaceChildren();draw();
  report('正在核对工程界面和保存版次…');
  try{
   const value=await request(url);
   if(turn!==run)return;
   plan=value;
   const page=value.pages.find(page=>page.itemId===getPage()?.id&&page.status!=='unavailable');
   if(page)selection.add(page.itemId);
   report(value.pages.length?'可检查纳入范围与交付版次。':'请先在工程中准备可交付界面。');
  }catch(error){if(turn===run)report(error.message,true);}
  finally{if(turn===run){busy=false;draw();}}
 }
 trigger.onclick=async()=>{
  if(!canOpen())return;
  mode.value='all';
  dialog.showModal();
  await load();
 };
 refresh.onclick=()=>load();
 mode.onchange=()=>{result.replaceChildren();draw();};
 directory.oninput=()=>{result.replaceChildren();update();};
 close.onclick=()=>dialog.close();
 dialog.onclose=()=>{turn++;busy=false;trigger.focus();};

 async function pageProof(page,base){
  const {itemId,versionId,reviewDigest,confirmationId}=page;
  const route=base+'/pages/'+itemId+'/restoration';
  const snapshot=await request(route+'/versions/'+versionId);
  await document.fonts?.ready;
  const fonts=snapshot.layout.layers.filter(layer=>layer.type==='text').map(({id,style:{fontFamily}})=>({
   instanceId:id,fontFamily,available:fontAvailable(fontFamily)}));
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
   previews.push(await request(route+'/adaptation/preview',{versionId,reviewDigest,viewportId:viewport.id,png}));
  }
  return {...scope,previews};
 }

 submit.onclick=async()=>{
  if(submit.disabled||busy)return;
  const run=turn,url=route(),base=url.slice(0,-'/delivery'.length),output=directory.value.trim(),pages=selected();
  const planDigest=plan.planDigest,deliveryMode=mode.value;
  busy=true;result.replaceChildren();draw();
  try{
   const proofs=[];
   for(const page of pages){
    report('正在核对「'+page.name+'」的合成与字体…');
    proofs.push(await pageProof(page,base));
    if(turn!==run)return;
   }
   report('正在写入美术交付与程序还原包…');
   const shipped=await request(url,{mode:deliveryMode,planDigest,directory:output,selected:proofs});
   if(turn!==run)return;
   report('双交付已生成 · '+shipped.pages.length+' 页。');
   for(const [key,name] of [['art','打开美术包'],['program','打开程序包']]){
    const path=element('input'),button=element('button',name),row=element('div');
    path.readOnly=true;path.value=shipped[key].directory;path.setAttribute('aria-label',name+'目录');
    button.type='button';button.onclick=async()=>{
     try{await request(url+'/open',{directory:output,deliveryId:shipped.deliveryId,package:key});}
     catch(error){if(turn===run)report(error.message,true);}
    };
    row.append(path,button);result.append(row);
   }
  }catch(error){if(turn===run)report(error.message,true);}
  finally{if(turn===run){busy=false;draw();}}
 };
}

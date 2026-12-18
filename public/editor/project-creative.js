import {currentImageAdoption} from './page-state.js';
import {globalStyleImage} from './global-style-library.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {creativeStages,creativeSkip,creativeBudget} from './creative-scope.js';

export function initProjectCreative({api,token,catalog,getProject,getPage,acceptProject,checkSaved}){
 const by=id=>document.querySelector('#'+id),style=id=>by('project-style-'+id),batch=id=>by('creative-'+id);
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;};
 const options=(select,entries,value)=>{
  select.replaceChildren(...entries.map(([key,text])=>{const el=node('option',text);el.value=key;return el;}));
  select.value=value??entries[0]?.[0]??'';
 };
 const label=s=>s?s.name+' v'+s.number:'未关联';
 const path=()=>'/api/projects/'+getProject().id;
 const request=(part,body)=>api(path()+'/creative/'+part,body);
 const short=id=>id?.slice(0,8);
 const sheet=style('dialog'),panel=batch('batch');
 function render(){
  const button=style('current'),s=getProject()?.projectStyles?.default;
  const current=s&&catalog.find(s.id);
  button.textContent='工程风格 · '+label(s)+(current&&s.libraryDigest!==current.digest?' · 可更新':'');
  button.title=button.textContent+'，查看或更换';
  button.hidden=batch('batch-open').hidden=false;
 }
 let busy=false;
 function connect(button,status,fn){
  button.onclick=async()=>{
   if(busy)return;
   busy=true;status.textContent='正在核对…';
   try{await fn();if(status.textContent==='正在核对…')status.textContent='';}
   catch(error){status.textContent=error.message;}
   finally{busy=false;}
  };
 }
 const chosen=()=>catalog.find(style('choice').value);
 function details(container,s){
  container.replaceChildren();
  if(!s)return;
  const src=s.source??{};
  const origin=[src.projectName,src.pageName,src.interfaceVersionId].filter(Boolean).join(' / ');
  const images=node('div');images.className='creative-references';
  for(const ref of s.references){
   const fig=node('figure'),img=node('img');
   img.alt=ref.name;img.src=s.projectDefault?path()+'/creative/image?version='+s.digest+'&referenceId='+ref.id:globalStyleImage(s,ref);
   fig.append(img,node('figcaption',(ref.id===s.previewReferenceId?'主参考':'附加参考')+' · '+ref.name));images.append(fig);
  }
  container.append(images,node('p',[origin,...Object.values(s.rules??{}),s.shared].filter(Boolean).join(' · ')));
 }
 function describeChoice(){
  const s=chosen(),p=getProject(),bound=p.projectStyles?.default;
  const same=s&&bound?.id===s.id;
  details(style('detail'),same&&bound.libraryDigest===s.digest?null:s);
  style('base').value=(same?bound.baselineId:null)??(s?.source?.projectId===p.id?s.source.pageId:'')??'';
  style('shared').value=(same?bound.shared:null)??'复用已确认的同类组件，保持按钮、底座、角标、文字效果和交互状态一致。';
  for(const id of ['apply','append','override'])style(id).disabled=!s?.available;
 }
 function populate(preferred){
  const p=getProject(),page=getPage(),s=p.projectStyles?.default,override=p.projectStyles?.overrides?.[page.id];
  const current=s&&catalog.find(s.id),update=current?.available&&current.digest!==s.libraryDigest;
  style('bound').textContent=p.name+' · '+label(s)+(update?' · 库中有新版 '+label(current):s&&!current?.available?' · 原风格已不可用，请更换后再制作':'');
  style('sync').hidden=!update;style('clear').hidden=!s;
  details(style('frozen'),s);
  const entries=catalog.styles.filter(s=>s.available).map(s=>[s.id,catalog.optionLabel(s)]);
  const id=preferred??s?.id;
  options(style('choice'),entries.length?entries:[['','暂无可用风格']],entries.some(e=>e[0]===id)?id:undefined);
  options(style('base'),[['','未指定'],...p.pages.map(pg=>[pg.id,pg.name])]);
  style('page').textContent=page.name+' · '+(override?label(override):'跟随工程');
  style('follow').hidden=!override;
  const layer=currentImageAdoption(page,true);
  style('layered').hidden=!layer;
  style('source').textContent=page.name+' · '+page.width+' × '+page.height+' · '+short(layer?.versionId);
  style('name').value=page.name+' · 终稿';
  describeChoice();
 }
 async function openStyle(preferred){
  if(!sheet.open)sheet.showModal();
  style('message').textContent='正在读取全局风格…';
  try{await catalog.refresh();populate(preferred);style('message').textContent='';}
  catch(e){style('message').textContent=e.message;}
 }
 style('choice').onchange=describeChoice;
 style('current').onclick=style('open').onclick=()=>openStyle();
 style('close').onclick=()=>sheet.close();
 for(const id of ['apply','clear','override','follow','sync'])connect(style(id),style('message'),async()=>{
  checkSaved();
  const p=getProject(),page=getPage(),bound=p.projectStyles?.default;
  const sync=id==='sync',s=['clear','follow'].includes(id)?null:sync?catalog.find(bound.id):chosen();
  const result=await request('style',{revision:p.revision,styleId:s?.id??null,expectedDigest:s?.digest,
   pageId:['override','follow'].includes(id)?page.id:undefined,baselineId:sync?bound.baselineId:style('base').value||null,
   shared:sync?bound.shared:style('shared').value});
  acceptProject(result);populate();render();style('message').textContent='风格设置已保存。';
 });
 for(const id of ['save','append'])connect(style(id),style('message'),async()=>{
  checkSaved();
  const projectId=getProject().id,page=getPage(),versionId=currentImageAdoption(page,true)?.versionId;
  const snap=await api(path()+'/pages/'+page.id+'/restoration/versions/'+versionId);
  const assets=await Promise.all(snap.assets.map(ref=>loadBatchLayoutAsset(ref,{headers:{'X-LayerScene-Token':token}})));
  await document.fonts?.ready;
  const png=await renderPagePreview({...snap,assets});
  if(projectId!==getProject().id||page.id!==getPage().id)throw Error('已切换工程或界面，请重新核对分层稿。');
  const s=id==='append'?chosen():null;
  const result=await request('layered-style',{operationId:crypto.randomUUID(),pageId:page.id,versionId,
   png,name:style('name').value,styleId:s?.id,expectedDigest:s?.digest});
  await catalog.refresh({afterWrite:true});populate(result.style.id);render();
  style('message').textContent='已保存 '+label(result.style)+'，可应用到当前工程。';
 });
 catalog.onChange(()=>{if(getProject()&&!by('editor').hidden)render();});


 const ranges={
  other:['除基准界面外的全部界面',p=>!p.baseline],all:['全部界面',()=>true],
  restyle:['尚未完成换风格',p=>!p.styled],observe:['尚未识别组件',p=>!p.list],
  produce:['尚未完成组件制作',p=>!p.complete],restore:['尚未生成分层稿',p=>!p.layered],
  failed:['上次中断或失败',p=>p.failed],manual:['手动勾选',()=>false]
 };
 const states={waiting:'等待处理',running:'正在处理',failed:'失败',completed:'已完成'};
 const message=batch('message');
 const size=ref=>ref?.width?ref.width+' × '+ref.height:'未知';
 const stage=()=>batch('stage').value,limit=()=>Number(batch('limit').value);
 let plan,task,selected=new Set(),explicit=new Set(),operationId,timer;
 options(batch('stage'),Object.entries(creativeStages));
 options(batch('range'),Object.entries(ranges).map(([key,[text]])=>[key,text]));
 function describe(p){
  return [p.businessState,'原图 '+size(p.original??p.source),'设计 '+size(p.design),
   p.whole&&'已采用整图 '+short(p.whole.versionId),p.layered&&(p.adoption?.kind==='layered'?'已采用分层稿 ':'分层稿 ')+short(p.layered),
   p.list?'组件 '+p.qualified+'/'+p.list.count+' · 可继承 '+p.list.inherited:'待识别',p.confirmed?'适配已确认':null,
   p.style&&label(p.style),p.history.length?p.history.length+' 条任务':null,p.issue].filter(Boolean).join(' · ');
 }
 function row(p){
  const line=node('div'),img=node('img'),info=node('div'),state=node('span'),title=node('label');
  line.className='creative-row';
  img.alt=p.name;img.loading='lazy';if(p.thumbnail)img.src=p.thumbnail;
  if(!task){
   const check=node('input');check.type='checkbox';check.id='creative-check-'+p.pageId;
   check.checked=selected.has(p.pageId);check.disabled=!!creativeSkip(p,stage(),true);
   check.onchange=()=>{
    if(check.checked){selected.add(p.pageId);explicit.add(p.pageId);}else{selected.delete(p.pageId);explicit.delete(p.pageId);}
    batch('range').value='manual';estimate();
   };
   title.htmlFor=check.id;line.append(check);state.id='creative-state-'+p.pageId;
  }else{
   const link=node('a','查看结果');link.href='/?'+new URLSearchParams({projectId:task.projectId,pageId:p.pageId,view:'versions',...(p.resultVersionId?{nodeId:p.resultVersionId}:{})});
   link.target='_blank';link.rel='noopener';line.append(link);
   state.textContent=states[p.state]+' · '+creativeStages[p.phase]+' · '+p.used+'/'+p.limit+' 次';
  }
  title.textContent=p.name;info.append(title,node('p',describe(p)));
  const more=p.history.map(h=>[creativeStages[h.stage]??'历史',states[h.status]??({accepted:'已审核',paused:'已暂停',interrupted:'已中断',submitted:'等待回执'})[h.status]??h.status,h.id].join(' · '));
  if(p.reused)for(const link of p.reused)more.unshift(link.componentId+' · 复用 '+(task.items.find(i=>i.pageId===link.pageId)?.name??link.pageId)+' '+link.sourceComponentId);
  if(p.viewports)for(const v of p.viewports)more.unshift(size(v)+' · '+(v.issues.map(i=>i.message).join('，')||'检查通过'));
  if(p.reason)info.append(node('p',p.reason));
  if(more.length){const details=node('details');details.append(node('summary','制作记录与检查结果'),...more.map(text=>node('p',text)));info.append(details);}
  line.append(img,info,state);return line;
 }
 function estimate(){
  operationId=crypto.randomUUID();
  const rows=plan.pages.filter(p=>selected.has(p.pageId));
  const budget=rows.reduce((total,p)=>total+creativeBudget(p,stage(),limit()),0);
  const reasons=new Map();
  for(const p of plan.pages){
   const reason=creativeSkip(p,stage()),checked=selected.has(p.pageId);
   const status=batch('state-'+p.pageId);
   status.textContent=checked?(reason?'明确重做':'待处理')+' · '+creativeBudget(p,stage(),limit())+' 次':reason||'未选择';
   status.className=checked?'creative-chosen':'';
   if(!checked&&reason)reasons.set(reason,(reasons.get(reason)??0)+1);
  }
  batch('settings').hidden=!['produce','full'].includes(stage());
  batch('totals').textContent='全部 '+plan.pages.length+'　预计处理 '+rows.length+'　跳过 '+(plan.pages.length-rows.length);
  batch('estimate').textContent=rows.length+' 个界面 · 新增生图上限 '+budget+' 次';
  batch('warnings').textContent=[...reasons].map(([why,n])=>why+' '+n).join(' · ')+(rows.some(p=>creativeSkip(p,stage()))?'　请确认重做范围。':'');
  batch('copy').disabled=!rows.length||!Number.isInteger(limit())||limit()<1||limit()>1200;
 }
 function selectRange(){
  if(!plan||task)return;
  const range=batch('range').value;
  selected=new Set(plan.pages.filter(p=>ranges[range][1](p)&&!creativeSkip(p,stage())).map(p=>p.pageId));
  explicit.clear();batch('pages').replaceChildren(...plan.pages.map(row));estimate();
 }
 function history(id=''){
  options(batch('history'),[['','新建批次'],...plan.batches.map(b=>[b.batchId,
   creativeStages[b.stage]+' · '+b.total+' 页 · '+new Date(b.createdAt).toLocaleString()])],id);
 }
 function setMode(next){
  task=next;
  for(const key of ['range','stage'])batch(key).disabled=!!task;
  batch('task').hidden=!task;batch('plan').hidden=!!task;
 }
 function show(next){
  setMode(next);batch('stage').value=next.stage;
  const count=state=>task.items.filter(p=>p.state===state).length;
  batch('prompt').value=task.prompt;
  batch('current').textContent=(task.paused?'已暂停 · ':task.retryOnly?'仅重试失败 · ':'')+creativeStages[task.stage]+' · '+short(task.batchId);
  const running=task.items.filter(p=>p.state==='running').map(p=>p.name+' · '+creativeStages[p.phase]);
  batch('stats').textContent='已消耗 '+task.used+' 次 · 剩余预算 '+task.remaining+' 次'+(running.length?'　正在处理 '+running.join('、'):'');
  batch('totals').textContent='共 '+task.total+' 页　'+Object.entries(states).map(([k,v])=>v+' '+count(k)).join('　')+'　跳过 '+task.skipped;
  batch('pages').replaceChildren(...task.items.map(row));
  batch('pause').disabled=task.paused||!count('running')&&!count('waiting');
  batch('resume').disabled=!task.paused&&!task.retryOnly;
  batch('retry').disabled=!count('failed');
 }
 async function read(id){
  const value=await request('task?batchId='+id);
  if(panel.open&&batch('history').value===id)show(value);
 }
 async function fresh(latest=false){
  setMode(null);batch('copy').disabled=true;
  plan=null;batch('pages').replaceChildren();batch('totals').textContent='读取工程中…';
  plan=await request('scope');
  batch('identity').textContent=plan.name+'　/　'+label(plan.style);
  const recent=latest&&plan.batches[0]?.batchId;
  history(recent||'');
  if(recent)await read(recent);else selectRange();
 }
 batch('range').onchange=batch('stage').onchange=selectRange;
 batch('limit').oninput=()=>{if(plan&&!task)estimate();};
 batch('history').onchange=async()=>{
  message.textContent='';
  try{if(batch('history').value)await read(batch('history').value);else await fresh();}
  catch(e){message.textContent=e.message;}
 };
 async function copy(){
  try{
   await navigator.clipboard.writeText(task.prompt);
   message.textContent='已复制到剪贴板，可直接发送给 Codex。';
  }catch{
   batch('prompt').focus();batch('prompt').select();
   message.textContent='剪贴板不可用，提示词已选中，请按 Ctrl+C 复制。';
  }
 }
 connect(batch('copy'),message,async()=>{
  checkSaved();
  const frozen=await request('freeze',{operationId,scopeDigest:plan.scopeDigest,stage:stage(),limit:limit(),pageIds:[...selected],explicitIds:[...explicit]});
  plan.batches.unshift({...frozen,items:undefined,total:frozen.items.length});
  history(frozen.batchId);show(frozen);await copy();
 });
 connect(batch('recopy'),message,copy);
 connect(batch('check'),message,()=>read(task.batchId));
 connect(batch('refresh'),message,()=>fresh());
 for(const action of ['pause','resume','retry'])connect(batch(action),message,async()=>{
  show(await request('control',{batchId:task.batchId,hash:task.hash,action}));
  message.textContent=task.paused?'已暂停后续制作，已发出的调用仍需核对回执。':'已更新范围，复制接续提示词后继续。';
 });
 connect(batch('batch-open'),message,async()=>{
  panel.showModal();
  batch('range').value='other';
  await fresh(true);
  const poll=async()=>{
   if(!panel.open)return;
   if(task&&!busy)try{
    const current=task,next=await request('task?batchId='+task.batchId);
    if(panel.open&&!busy&&task===current&&JSON.stringify(current)!==JSON.stringify(next))show(next);
   }catch(e){message.textContent=e.message;}
   if(panel.open)timer=setTimeout(poll,5000);
  };
  if(panel.open)timer=setTimeout(poll,5000);
 });
 batch('close').onclick=()=>panel.close();
 panel.onclose=()=>{clearTimeout(timer);};
 return {render,openStyle};
}

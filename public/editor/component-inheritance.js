import {mappingForReview} from './page-state.js';

export const inheritedStatus={reuse:'已继承',layout:'已继承 · 布局变化',generate:'待重新生成',missing:'缺少素材',review:'待确认'};
export const inheritedMaterial={manual:'手动替换 PNG',saved:'分层稿素材',adopted:'已采用素材',qualified:'已审核素材'};
export function componentInheritance({api,openButton,apply,owner,copyText}){
 const get=k=>document.getElementById('inherit-'+k);
 const modal=get('dialog'),source=get('source'),revision=get('revision'),layout=get('layout-id'),status=get('status');
 const rows=get('rows'),picture=get('picture'),filter=get('filter'),options=['list','manual','assets','layout','auto'];
 const kinds={same:'未变化',move:'仅位置变化',resize:'尺寸变化',appearance:'外观变化',added:'疑似新增',removed:'疑似移除',review:'无法判断'};
 const colors={reuse:'#68dda2',layout:'#70b6ff',generate:'#ffab61',added:'#ce9aff',remove:'#ff8085',review:'#c2cada',missing:'#c2cada'};
 const actions={reuse:'复用已有素材和原布局',layout:'复用素材并更新布局',generate:'继承后单独制作',missing:'只保留清单和观察框',review:'待人工确认',remove:'从新清单移除'};
 const base='/api/canvas/component-inheritance/';
 const make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 let data,plan,input,active,view,epoch=0,working=false;
 const undo=[],redo=[];
 const items=()=>plan?.items??[];
 const eligible=(item,action)=>action==='layout'?item.asset&&item.adjusted:action==='reuse'?item.asset:true;
 const tone=item=>colors[item.kind==='added'&&item.action!=='remove'?'added':item.action];
 const setOptions=(el,entries,selected)=>{
  el.replaceChildren();
  for(const [value,label] of entries){const opt=make('option',label);opt.value=value;el.append(opt);}
  el.value=selected??entries[0]?.[0]??'';
 };
 function selection(){
  return items().filter(i=>filter.value==='all'||filter.value==='changes'&&(i.kind!=='same'||i.action==='review')||filter.value===i.action);
 }
 function synchronize(){
  get('undo').disabled=working||!undo.length;get('redo').disabled=working||!redo.length;
  for(const key of ['apply','copy','reuse','remake'])get(key).disabled=working||!plan;
  if(plan?.emptyReason)get('apply').disabled=true;
  get('cancel').disabled=working;
  for(const el of [source,revision,layout,...options.map(get)])el.disabled=working||!data;
  get('results').inert=rows.inert=working;
  get('reuse').disabled=working||!selection().some(i=>i.asset);
  get('remake').disabled=working||!selection().length;
 }
 function summary(){
  const all=items(),counts={};
  for(const item of all)counts[item.action]=(counts[item.action]??0)+1;
  const kept=all.length-(counts.remove??0),reused=(counts.reuse??0)+(counts.layout??0),later=counts.generate??0;
  const same=all.filter(i=>i.kind==='same').length,unknown=all.filter(i=>i.kind==='review').length;
  const changed=all.length-same-unknown;
  const missing=all.filter(i=>i.action==='missing'&&!i.asset).length;
  get('summary').textContent=!plan?'':[
   plan.diff.changed===null?'未开启自动识别':'检测到 '+changed+' 项变化，'+same+' 项未变化',
   counts.review&&counts.review+' 项待确认',counts.remove&&counts.remove+' 项将移除'
  ].filter(Boolean).join(' · ');
  get('total').textContent=plan?kept+' 项':'—';
  get('reused').textContent=plan?reused+' 张':'—';
  get('later').textContent=plan?later+' 项':'—';
  get('apply').textContent=(plan?'继承 '+kept+' 个组件':'确认继承')+'（不消耗生图额度）';
  get('cost').textContent=!plan?'':later?'继承后回到组件观察，先重新识别，再制作这 '+later+' 项。':'本次只保存清单和所选素材。';
  get('warning').hidden=!missing;
  if(missing){
   get('missing-title').textContent=plan.options.assets?missing+' 项未找到独立 PNG':missing+' 项未启用素材继承';
   get('missing-note').textContent='这些组件只保留清单和观察框，不会自动生图。';
   get('find').textContent=plan.options.assets?'查找已有素材':'开启素材继承';
  }
  synchronize();
 }
 function imageUrl(sourceVersionId){
  return '/api/canvas/component-observation/image?'+new URLSearchParams({...owner(),sourceVersionId});
 }
 function position(el,[l,t,r,b],{width,height}){
  Object.assign(el.style,{left:l*100/width+'%',top:t*100/height+'%',width:(r-l)*100/width+'%',height:(b-t)*100/height+'%'});
 }
 function renderDetail(item){
  const details=get('details');details.replaceChildren();
  if(!item)return;
  for(const [label,url,box,frame] of [
   ['旧图局部',imageUrl(plan.source.id),item.box,mappingForReview(plan.canvas,plan.source)],
   ['新图局部',imageUrl(plan.target.id),item.nextBox??item.box,mappingForReview(plan.canvas,plan.target)],
   [inheritedMaterial[item.asset?.kind]??'独立 PNG',item.asset?.imageUrl,null,null]
  ]){
   const figure=make('figure'),crop=make('div');figure.append(make('figcaption',label),crop);details.append(figure);
   if(!url||!box&&frame){crop.textContent=url?'位置待核对':'暂无素材';continue;}
   const img=make('img');img.alt=label;img.src=url;crop.append(img);
   if(box){
    const [l,t,r,b]=box;
    const scale=Math.min((crop.clientWidth-2)/(r-l),(crop.clientHeight-2)/(b-t));
    Object.assign(img.style,{width:frame.width*scale+'px',height:frame.height*scale+'px',
     left:(crop.clientWidth-(r+l-2*frame.x)*scale)/2+'px',top:(crop.clientHeight-(b+t-2*frame.y)*scale)/2+'px'});
   }else Object.assign(img.style,{width:'100%',height:'100%'});
  }
 }
 function select(item){
  active=item;
  if(item&&!selection().includes(item)){filter.value='all';renderRows();}
  for(const btn of picture.querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.dataset.key===item?.uid));
  for(const row of rows.querySelectorAll('article')){
   row.dataset.active=String(row.dataset.key===item?.uid);
   if(row.dataset.active==='true'){
    const a=rows.getBoundingClientRect(),b=row.getBoundingClientRect();
    if(a.top>b.top||b.bottom>a.bottom)rows.scrollTop+=b.top-a.top;
   }
  }
  renderDetail(item);
 }
 function renderPicture(){
  picture.replaceChildren();
  if(!plan)return;
  const {width,height}=plan.canvas;
  get('view-tip').textContent=view==='diff'?'黑色表示相同，彩色表示变化':view==='new'?'点击彩框，查看变化':'查看继承前的画面';
  picture.style.aspectRatio=width+'/'+height;
  picture.style.width='min(100cqw,'+(100*width/height)+'cqh)';
  for(const k of ['old','new','diff'])get(k).setAttribute('aria-pressed',String(k===view));
  for(const [k,info] of [['old',plan.source],['new',plan.target]]){
   if(view!=='diff'&&view!==k)continue;
   const img=make('img');img.src=imageUrl(info.id);img.alt=k==='old'?'来源整图':'目标整图';
   const {x,y,width:w,height:h}=mappingForReview(plan.canvas,info);
   position(img,[x,y,x+w,y+h],plan.canvas);
   if(view==='diff'&&k==='new')img.style.mixBlendMode='difference';
   picture.append(img);
  }
  const area=box=>box?(box[2]-box[0])*(box[3]-box[1]):0;
  for(const item of items().toSorted((a,b)=>area(b.box)-area(a.box))){
   const box=view==='old'?item.box:item.nextBox??item.box;
   if(!box)continue;
   const button=make('button',item.id??'+');button.type='button';button.dataset.key=item.uid;
   button.dataset.changed=String(item.kind!=='same');
   button.title=item.name+' · '+kinds[item.kind];button.setAttribute('aria-label',button.title);
   button.style.setProperty('--tone',tone(item));position(button,box,plan.canvas);button.onclick=()=>select(item);picture.append(button);
  }
 }
 function renderRows(){
  const y=rows.scrollTop;rows.replaceChildren();
  for(const item of selection()){
   const card=make('article'),title=make('button',(item.id??'+')+' '+item.name),choice=make('select');
   title.type='button';title.onclick=()=>select(item);card.dataset.key=item.uid;card.style.setProperty('--tone',tone(item));
   card.id='inherit-row-'+(item.id??item.uid);
   setOptions(choice,Object.entries(actions).filter(([value])=>eligible(item,value)),item.action);
   choice.setAttribute('aria-label',item.name+'处理方式');
   choice.onchange=()=>{active=item;change([item],choice.value);};
   const info=item.asset?inheritedMaterial[item.asset.kind]:'暂无独立 PNG';
   card.append(title,make('small',kinds[item.kind]+' · '+info+(item.inRegion?' · 位于重绘区':'')));
   if(item.action==='generate')card.append(make('p',item.asset?'原图片会保留作参考，继承后再制作新版。':'继承时保留观察框，下一步重新识别并核对。'));
   if(item.manual)card.append(make('p',item.kind==='same'?'保留人工调整':'已有人工调整，请核对后再决定是否替换。'));
   if(item.nextBox)card.append(make('p','设计坐标 '+item.box.join(', ')+' → '+item.nextBox.join(', ')));
   const label=make('label','处理方式');label.append(choice);card.append(label);rows.append(card);
  }
  if(!rows.children.length)rows.append(make('p','当前筛选没有组件。可切换到“全部组件”查看。'));
  rows.scrollTop=y;summary();
 }
 function render(){
  renderPicture();renderRows();select(selection().includes(active)?active:selection()[0]);
 }
 function snapshot(){return items().map(item=>item.action);}
 function change(chosen,action,batch=false){
  const before=snapshot();
  for(const item of chosen)if(eligible(item,action))item.action=batch&&action==='reuse'&&item.nextBox?'layout':action;
  if(!items().some((item,i)=>item.action!==before[i]))return;
  undo.push(before);redo.length=0;render();
 }
 function travel(from,to){
  if(!from.length||working)return;
  to.push(snapshot());const prior=from.pop();items().forEach((item,i)=>item.action=prior[i]);render();
 }
 get('undo').onclick=()=>travel(undo,redo);get('redo').onclick=()=>travel(redo,undo);
 get('reuse').onclick=()=>change(selection(),'reuse',true);get('remake').onclick=()=>change(selection(),'generate');
 filter.onchange=()=>{rows.scrollTop=0;render();};
 for(const k of ['old','new','diff'])get(k).onclick=()=>{view=k;renderPicture();select(active);};
 get('copy').onclick=()=>{
  const changes=items().filter(item=>item.kind!=='same'||item.action==='review');
  const url=new URL(location.href);url.searchParams.set('componentSource',plan.source.id);url.searchParams.set('componentRevision',plan.fromRevision);
  for(const key of ['componentApproval','componentId','nodeId'])url.searchParams.delete(key);
  const details={...owner(),from:plan.source,to:plan.target,sourceList:url.href,sourceImage:new URL(imageUrl(plan.source.id),url).href,
   targetImage:new URL(imageUrl(plan.target.id),url).href,revision:plan.fromRevision,
   designSize:plan.canvas,regions:plan.diff.areas,areas:plan.diff.clusters,components:changes.map(({id,name,key,box,nextBox,kind})=>({id,name,key,box,nextBox,kind}))};
  return copyText(status,'@叠境 仅对比以下图版的变化区域。请读取原清单与观察框，核对新增、移除、位移、尺寸、外观、文字、状态或特效变化，逐项说明是否需要重新制作。只分析，不生图、不改工程。\n'+JSON.stringify(details),get('copy'),'差异分析指令');
 };
 async function preview(){
  const turn=++epoch;
  get('results').hidden=true;get('results').replaceChildren();get('find').disabled=false;
  undo.length=redo.length=0;plan=active=null;
  picture.replaceChildren();get('details').replaceChildren();rows.replaceChildren();summary();
  if(!source.value){status.textContent='当前界面没有其他带组件清单的图版。';return;}
  input={...owner(),fromId:source.value,fromRevision:revision.value,layoutId:layout.value,
   options:Object.fromEntries(options.map(k=>[k,get(k).checked]))};
  const selected=data.sources.find(n=>n.id===source.value);
  const rev=selected.lists.find(l=>l.id===revision.value);
  get('origin').textContent='从 '+selected.name+' · 修订 '+rev.version+' 继承到 '+data.target.name;
  get('origin').title=get('origin').textContent;
  status.textContent='正在本地核对图片、观察框与素材…';
  try{
   const result=await api(base+'preview',input);if(turn!==epoch)return;
   plan=result;render();
   status.textContent=plan.emptyReason||(data.targetRevision?'将新增清单修订，原清单保留。':'')+
    (plan.diff.changed===null?'未执行差异分析，请逐项核对。':'请核对右侧处理方式，批量操作只影响筛选出的组件。');
  }catch(error){if(turn===epoch)status.textContent=error.message;}
 }
 // 只读查找同一界面的其他修订和分层稿，选择来源后重新核对差异。
 get('find').onclick=async()=>{
  if(!plan||working)return;
  if(!plan.options.assets){get('assets').checked=true;return preview();}
  const turn=epoch,button=get('find'),results=get('results');
  const missing=new Set(items().filter(i=>i.action==='missing'&&!i.asset).map(i=>i.key));
  results.hidden=false;results.replaceChildren();button.disabled=true;
  const message=make('p','正在查找本界面其他清单和已保存分层稿…');results.append(message);
  const candidates=[];
  for(const node of data.sources){
   for(const list of node.lists){
    if(node.id!==input.fromId||list.id!==input.fromRevision)
     candidates.push({node,list,layoutId:'',label:node.name+' · 清单修订 '+list.version});
   }
   for(const saved of data.layouts.filter(l=>l.parents[0]===node.id&&l.versionId!==input.layoutId)){
    const list=node.lists.find(l=>l.id===saved.revisionId)??node.lists[0];
    candidates.push({node,list,layoutId:saved.versionId,label:saved.name+' · '+saved.versionId.slice(0,8)});
   }
  }
  let found=0,unavailable=0;
  for(const {node,list,layoutId,label} of candidates){
   if(turn!==epoch)return;
   try{
    const candidate=await api(base+'preview',{...owner(),fromId:node.id,fromRevision:list.id,layoutId,options:{auto:false}});
    if(turn!==epoch)return;
    const count=candidate.items.filter(i=>i.asset&&missing.has(i.key)).length;
    if(!count)continue;
    found++;
    const use=make('button',label+' · '+count+' 张同名素材 · 切换来源');
    use.type='button';
    use.onclick=()=>{
     if(working)return;
     source.value=node.id;setRevisions(list.id);setLayouts(layoutId);
     for(const key of ['assets','manual','list'])get(key).checked=true;
     return preview();
    };
    results.append(use);
   }catch{unavailable++;}
  }
  if(turn!==epoch)return;
  message.textContent=(found?'切换来源会重新加载清单，请重新核对。':'本界面的其他清单和分层稿中未找到匹配的 PNG。可先继承，稍后再制作。')+
   (unavailable?'有 '+unavailable+' 个来源暂时无法读取。':'');
  button.disabled=false;
 };
 function setLayouts(selectedId){
  const candidates=data.layouts.filter(l=>l.parents.includes(source.value));
  const preferred=candidates.find(l=>l.current&&l.revisionId===revision.value)??candidates.find(l=>l.current&&l.parents[0]===source.value);
  setOptions(layout,[['','不使用分层稿'],...data.layouts.map(l=>[l.versionId,l.name+(l.current?' · 当前版 ':' · 历史版 ')+l.versionId.slice(0,8)])],selectedId??preferred?.versionId??'');
 }
 function setRevisions(selectedId){
  const selected=data.sources.find(n=>n.id===source.value);
  setOptions(revision,(selected?.lists??[]).map(l=>[l.id,'修订 '+l.version+' · '+l.count+' 项']),selectedId);
 }
 function chooseLayout(){setLayouts();return preview();}
 function chooseSource(){
  setRevisions();return chooseLayout();
 }
 source.onchange=chooseSource;revision.onchange=chooseLayout;layout.onchange=preview;
 for(const k of options)get(k).onchange=preview;
 const close=()=>{epoch++;modal.close();openButton.focus({preventScroll:true});};
 modal.oncancel=e=>{e.preventDefault();if(!working)close();};
 modal.onkeydown=e=>{
  e.stopPropagation();
  if(!(e.ctrlKey||e.metaKey)||!['z','y'].includes(e.key.toLowerCase()))return;
  e.preventDefault();(e.key.toLowerCase()==='y'||e.shiftKey?get('redo'):get('undo')).onclick();
 };
 if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(modal.open&&plan)renderDetail(active);}).observe(picture);
 get('cancel').onclick=close;
 get('apply').onclick=async()=>{
  if(working||!plan)return;
  working=true;synchronize();status.textContent='正在校验并保存独立清单…';
  try{
   const payload={...input,digest:plan.digest,decisions:items().map(({uid,action})=>({uid,action}))};
   const problem=await apply(payload);
   if(problem)status.textContent=problem;
   else close();
  }catch(error){status.textContent=error.message;}
  finally{working=false;synchronize();}
 };
 openButton.onclick=async()=>{
  const turn=++epoch;
  get('settings').open=false;get('origin').textContent=get('view-tip').textContent='';
  working=false;data=plan=active=null;view='new';filter.value='changes';undo.length=redo.length=0;
  for(const k of options)get(k).checked=true;
  for(const el of [source,revision,layout,picture,rows,get('details'),get('target')])el.replaceChildren();
  summary();status.textContent='正在读取本界面已有清单…';modal.showModal();
  try{
   const result=await api(base+'choices',owner());if(turn!==epoch)return;
   data=result;get('target').textContent=data.target.name+' · '+data.target.id.slice(0,8);
   const from=data.sources[0];
   setOptions(source,data.sources.map(n=>[n.id,n.name+' · '+n.id.slice(0,8)]),from?.id);
   await chooseSource();
  }catch(error){if(turn===epoch)status.textContent=error.message;}
 };
 return {busy:()=>modal.open,hide:()=>{epoch++;if(modal.open)modal.close();}};
}

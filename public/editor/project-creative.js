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
  profile(p.projectStyles);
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
 const stateLabel=state=>task?.paused&&state==='running'?'已领取':states[state];
 options(batch('stage'),Object.entries(creativeStages));
 options(batch('range'),Object.entries(ranges).map(([key,[text]])=>[key,text]));
 const defects={frame:'画幅',style:'风格',layout:'布局',text:'文字',content:'内容',state:'状态',mask:'遮罩',other:'其他'};
 const labels={unknown:'调用待核对',waiting:'等待制作',running:'制作中',failed:'执行失败',passed:'审核通过',approved:'人工通过',claimed:'已领取',
  waiting_base:'等待底图',candidate:'候选已生成',hold:'暂不处理',repair:'需要返修',review:'待审核'};
 const kinds={same_family_variant:'同族状态',shared_frame_page:'共用框架',modal_panel:'弹窗',floating_reward_overlay:'奖励或结果',guide_overlay:'引导遮罩'};
 const restyling=()=>['restyle','full'].includes(stage());
 let projectRules,planRules,updateRules,links={},edits={},independent={},comparing;
 function ruleForm(container,r={},change=()=>{}){
  if(r.art==='角色、场景、图标、文字、按钮、面板和特效按目标风格完整重设计，保留身份与功能。')r={...r,art:undefined};
  const controls={},group=node('details');
  group.append(node('summary','语言、重设计与停止条件'));
  const field=(key,label,choices,value)=>{
   const el=node(choices?'select':typeof value==='number'?'input':'textarea'),line=node('label',label);
   if(choices)options(el,Object.entries(choices),r[key]??value);
   else{
    if(typeof value==='number'){el.type='number';el.min=1;el.max=20;}
    else{line.className='creative-rule';el.maxLength=1500;el.rows=3;}
    el.value=r[key]??value;
   }
   controls[key]=el;el.id=container.id+'-'+key;
   line.append(el);(key==='layout'?container:group).append(line);
   el.onchange=change;
  };
  container.replaceChildren();
  field('layout','布局',{reflow:'修改布局',in_place:'同画幅保留布局'},'reflow');
  field('language','文字',{'zh-CN':'简体中文',original:'保留原文'},'zh-CN');
  field('glossary','词表（每行原文=译文）',null,'Loading...=加载中…\nVIP=贵宾\nLv.=等级\nEXP=经验');
  field('art','重设计要求',null,'按目标游戏题材重设计角色、场景、道具、图标、文字、按钮、面板和特效。保留业务职责、功能和状态，替换原 IP 造型与标志。');
  field('qualityLimit','连续未通过页数',null,3);
  field('repeatLimit','重复缺陷页数',null,2);
  container.append(group);
  return ()=>Object.fromEntries(Object.entries(controls).map(([key,el])=>[key,el.type==='number'?Number(el.value):el.value]));
 }
 function profile(settings){
  projectRules=ruleForm(style('policy'),settings?.production);
  const root=style('profile'),p=settings?.profile;
  root.replaceChildren();
  if(!p)return;
  root.append(node('p','主参考采样 · '+p.components.length+' 种组件 · '+p.texts.length+' 条文字'));
  for(const color of p.palette){
   const swatch=node('span');swatch.title=color;swatch.style.backgroundColor=color;root.append(swatch);
  }
  if(p.colors)root.append(node('p','采样建议 · 主色 '+(p.colors.primary??'待核对')+' · 辅色 '+(p.colors.secondary??'待核对')+' · 强调色 '+(p.colors.accent??'待核对')));
  const assets=node('div');
  for(const c of p.components){
   if(!c.url)continue;
   const image=node('img');image.src=c.url;image.loading='lazy';image.alt=c.name;image.title=c.name+' · '+size(c)+' · '+c.count+' 处';assets.append(image);
  }
  root.append(assets);
  if(p.warning)root.append(node('p',p.warning));
 }
 connect(style('rules'),style('message'),async()=>{
  checkSaved();
  acceptProject(await request('rules',{revision:getProject().revision,rules:projectRules()}));
  populate();style('message').textContent='工程制作规则已保存，已冻结的任务保持原要求。';
 });
 function relation(info,p){
  if(!restyling()||!p.source||!p.style)return;
  const rows=task?.items??plan.pages,map=task?edits:links;
  const summary=node('p');
  const edge=map[p.pageId],base=rows.find(i=>i.pageId===edge?.baseId);
  if(base)summary.textContent=(edge.score?(edge.masked?'遮罩下匹配 ':'图像相似度 ')+edge.score+'% · 建议核对':'继承')+' · '+base.name+' → '+kinds[edge.kind];
  info.append(summary);
  if(task&&(p.used||p.rework||p.phase!=='restyle'))return;
  const box=node('details'),pick=node('select'),kind=node('select'),delta=node('textarea');
  box.append(node('summary',task?'调整底图依赖（随追加要求保存）':'设置底图依赖'));
  const candidates=rows.filter(i=>i.pageId!==p.pageId&&i.style?.digest===p.style.digest&&i.source&&size(i.design)===size(p.design));
  options(pick,[['','独立页'],...candidates.map(i=>[i.pageId,i.name])],edge?.baseId);
  options(kind,Object.entries(kinds),edge?.kind);
  pick.className=kind.className='creative-relation';pick.title='底图';kind.title='继承类型';
  delta.value=edge?.delta??'沿用底图，仅重绘本页变化的功能、状态与遮罩。';delta.maxLength=1500;delta.rows=2;
  const hint=task?(task.familyHints?.[p.pageId]??p.suggestedBase):plan.suggestions?.[p.pageId];
  const reason=node('textarea');
  reason.maxLength=500;reason.rows=2;reason.value=independent[p.pageId]??'';
  reason.placeholder='若核对后确为独立页，请说明与相似界面的功能或结构区别';
  reason.setAttribute('aria-label',p.name+' 独立页依据');
  reason.hidden=!!base||!hint;
  const update=()=>{
   reason.hidden=!!pick.value||!hint;
   independent[p.pageId]=reason.value;
   kind.hidden=delta.hidden=!pick.value;
   if(pick.value)map[p.pageId]={baseId:pick.value,kind:kind.value,delta:delta.value};
   else delete map[p.pageId];
   summary.textContent=pick.value?'继承 · '+rows.find(i=>i.pageId===pick.value).name+' → '+kinds[kind.value]:'独立页';
   if(task)batch('amendments').open=true;else{info.querySelector('p').textContent=describe(p);estimate();}
  };
  kind.hidden=delta.hidden=!base;
  pick.onchange=kind.onchange=delta.oninput=reason.oninput=update;
  if(task&&!edge&&plan.suggestions?.[p.pageId]){
   const suggested=plan.suggestions[p.pageId],ref=candidates.find(i=>i.pageId===suggested.baseId);
   if(ref&&(!ref.used||ref.state==='failed'&&!ref.resultVersionId)){
    summary.textContent='可选底图 · '+ref.name+(suggested.masked?' · 遮罩下匹配 ':' · 图像相似度 ')+suggested.score+'%';
    const use=node('button','采用建议 · '+ref.name+'（'+suggested.score+'%）');
    use.onclick=()=>{pick.value=ref.pageId;kind.value=suggested.kind;delta.value=suggested.delta;update();};
    box.append(use);
   }
  }
  box.append(pick,kind,delta,reason);info.append(box);
 }
 function rows(){
  const filter=batch('filter').value;
  const shown=task.items.filter(i=>!filter||i.displayState===filter||i.defect===filter||filter==='generated'&&i.candidate||filter==='exhausted'&&i.exhausted);
  batch('pages').replaceChildren(...(shown.length?shown.map(row):[node('p','没有符合条件的页面。')]));
 }
 options(batch('filter'),[['','全部状态'],['generated','已有候选'],['exhausted','额度已用完'],...Object.entries(labels),
  ...Object.entries(defects).map(([id,text])=>[id,'缺陷 · '+text])]);
 batch('filter').onchange=rows;
 options(batch('defect'),Object.entries(defects));
 function inspect(p){
  comparing={pageId:p.pageId,candidateId:p.candidate.id,batchId:task.batchId,hash:task.hash};
  const c=p.candidate;
  batch('compare-title').textContent=p.name+' · 设计 '+size(p.design);
  batch('feedback').textContent='';
  const peers=task.items.filter(i=>i.candidate&&i.pageId!==p.pageId&&p.relatedIds?.includes(i.pageId));
  const primary=peers.find(i=>p.link?.baseId===i.pageId)??peers.find(i=>i.candidate.skillStatus==='accepted')??peers[0];
  const peer=batch('peer');
  options(peer,peers.map(i=>[i.pageId,i.name+' · '+(p.link?.baseId===i.pageId?'绑定底图':'仅对照')]),primary?.pageId);
  batch('peer-field').hidden=!peers.length;
  batch('verified').checked=batch('rework-confirm').checked=false;
  batch('family-actions').open=false;
  batch('family-actions').hidden=!!p.rework||!p.relatedIds?.length||p.phase!=='restyle';
  batch('family-names').textContent=task.items.filter(i=>p.relatedIds?.includes(i.pageId)).map(i=>i.name).join('、');
  batch('rework').disabled=!task.paused;
  for(const action of ['pass','repair','hold'])batch(action).disabled=!!p.rework;
  const cannotApprove=!!p.rework||!!p.dependency||!!c.frame||c.skillStatus!=='accepted'||!!p.link&&!primary;
  batch('pass').disabled=cannotApprove;
  const panes=[],images=[];
  batch('images').replaceChildren();
  const url=(type,pageId=p.pageId)=>path()+'/creative/comparison?'+new URLSearchParams({batchId:task.batchId,pageId,type});
  const reference=p.style.references.find(r=>r.id===p.style.previewReferenceId);
  const views=[['候选 · '+p.name+' · '+size(c),url('candidate')],['原图 · '+size(p.source),p.source.url],['主参考 · '+size(reference),url('style')]];
  if(primary)views.unshift([primary.name,url('candidate',primary.pageId)]);
  for(const [title,src] of views){
   const fig=node('figure'),pane=node('div'),img=node('img');
   img.alt=title;img.onerror=()=>{batch('feedback').textContent='对照图读取失败，请核对原文件与版本。';};img.src=src;
   pane.onscroll=()=>{for(const other of panes)if(other!==pane){other.scrollLeft=pane.scrollLeft;other.scrollTop=pane.scrollTop;}};
   panes.push(pane);images.push(img);pane.append(img);fig.append(node('figcaption',title),pane);batch('images').append(fig);
  }
  const diagnosis=batch('drift');diagnosis.textContent='';
  const selection=comparing;
  peer.onchange=async()=>{
   const id=peer.value,row=peers.find(i=>i.pageId===id);
   if(!row)return;
   const bound=p.link?.baseId===id;
   const title=(bound?'绑定底图 · ':'同族候选 · ')+row.name+' · '+size(row.candidate);
   images[0].alt=title;images[0].src=bound?url('base'):url('candidate',id);
   batch('images').querySelector('figcaption').textContent=title;
   batch('pass').disabled=cannotApprove||!!p.link&&!bound;
   diagnosis.textContent='核对画面差异…';
   try{
    const result=await request('drift?'+new URLSearchParams({batchId:task.batchId,pageId:p.pageId,peerId:id}));
    if(comparing===selection&&peer.value===id)diagnosis.textContent=result.message+'（抽样仅作提示）';
   }catch(e){if(comparing===selection&&peer.value===id)diagnosis.textContent=e.message;}
  };
  if(primary)void peer.onchange();
  const zoom=batch('zoom');zoom.value='100';
  zoom.oninput=()=>{batch('scale').textContent=zoom.value+'%';for(const img of images)img.style.width=img.style.height=zoom.value+'%';};
  zoom.oninput();
  batch('diagnosis').textContent=[c.frame||'画幅校验通过',c.skillStatus==='accepted'?'工作流已通过':'工作流未通过',p.adopted?'已采用整图':'未采用',
   p.dependency,p.theme&&'主题 · '+[p.theme.role,p.theme.scene,p.theme.props].join(' / '),p.theme?.retire.length&&'排除 · '+p.theme.retire.join('、'),p.preserve&&'保护区域 · '+p.preserve,p.delta&&'变化 · '+p.delta,p.assessment?.themeReview,p.assessment?.continuity,
   p.assessment?.note||c.reason||p.reason,p.review?.note,p.dependents.length?'关联页 '+p.dependents.join('、'):''].filter(Boolean).join(' · ');
  batch('note').value=p.review?.note??'';
  batch('defect').value=p.defect??'other';
  batch('compare').showModal();
 }
 batch('return').onclick=()=>batch('compare').close();
 for(const decision of ['pass','repair','hold'])connect(batch(decision),batch('feedback'),async()=>{
  if(!batch('note').value.trim())throw Error('请填写本次审核意见。');
  if(decision==='pass'&&!batch('verified').checked)throw Error('请先核对题材、功能状态和共享区域。');
  await request('control',{action:'review',...comparing,decision,verified:batch('verified').checked,note:batch('note').value,defect:decision==='repair'?batch('defect').value:undefined});
  await read(comparing.batchId);batch('compare').close();message.textContent='已保存审核意见。';
 });
 batch('suggest').onclick=()=>{
  let count=0,waiting=0;
  for(const p of task.items){
   const edge=plan.suggestions?.[p.pageId];
   if(!edge||p.used||p.phase!=='restyle'||edits[p.pageId])continue;
   const base=task.items.find(i=>i.pageId===edge.baseId);
   if(!base||base.used&&(base.state!=='failed'||base.resultVersionId))continue;
   if(base.used)waiting++;
   edits[p.pageId]=edge;count++;
  }
  rows();
  batch('suggest-status').textContent='已填入 '+count+' 条建议，'+waiting+' 页的底图待返修。请核对每页关系后再保存，底图未通过时关联页保持等待。';
 };
 connect(batch('amend'),message,async()=>{
  const {batchId,hash,ruleVersion}=task;
  await request('control',{batchId,hash,action:'amend',rules:updateRules(),links:edits,independent,expectedVersion:ruleVersion});
  await read(batchId);message.textContent='新要求已保存，批次已暂停。';
 });
 connect(batch('rework'),batch('feedback'),async()=>{
  const row=task.items.find(i=>i.pageId===comparing.pageId);
  if(!batch('rework-confirm').checked||!batch('note').value.trim())throw Error('请填写返工原因并确认同族范围。');
  await request('control',{...comparing,action:'rework',expectedVersion:task.ruleVersion,pageIds:row.relatedIds,confirmed:true,note:batch('note').value});
  batch('compare').close();
  await selectRework(row.relatedIds);
 });
 connect(batch('remake'),message,()=>selectRework(task.items.filter(p=>p.rework||p.review?.decision==='repair').map(p=>p.pageId)));
 async function selectRework(ids){
  if(!ids.length)throw Error('请先通过审核对照标记需要返修的候选。');
  const prior=task.links??{};
  await fresh();batch('stage').value='restyle';batch('range').value='manual';
  selected=new Set(plan.pages.filter(p=>ids.includes(p.pageId)&&!creativeSkip(p,'restyle',true)).map(p=>p.pageId));
  for(const id of selected)if(prior[id]&&selected.has(prior[id].baseId))links[id]={...prior[id],delta:'根据原图核对本状态的变化，继承返工后验收的底图。'};
  explicit=new Set(selected);batch('pages').replaceChildren(...plan.pages.map(row));estimate();
  message.textContent='已选择 '+selected.size+' 个返修页。已有执行中任务的页面仍受保护。';
 }
 function describe(p){
  const target=task?p.phase==='restyle'&&!p.used:['restyle','full'].includes(stage());
  const inherited=target&&(task?p.link:links[p.pageId]);
  const caption=inherited?'设计 '+size(p.design)+' · 继承底图布局，仅修改差异':!task&&target&&p.layoutOptional?p.frameCaption.replace(/重新布局|保持布局/,planRules().layout==='reflow'?'重新布局':'保持布局'):p.frameCaption;
  return [p.businessState,'原图 '+size(p.original??p.source),target&&caption||'设计 '+size(p.design),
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
   state.textContent=[labels[p.displayState]??stateLabel(p.state),creativeStages[p.phase],p.used+'/'+p.limit+' 次',p.exhausted&&'额度已用完',p.adopted&&'已采用整图'].filter(Boolean).join(' · ');
   if(p.candidate){
    const compare=node('button','审核对照');compare.className='creative-inspect';compare.onclick=()=>inspect(p);
    const group=node('div');group.className='creative-actions';
    group.append(compare,node('span','候选已生成 · '+size(p.candidate)+(p.defect?' · '+defects[p.defect]:'')));
    info.append(group);
   }
  }
  title.textContent=p.name;info.append(title,node('p',describe(p)));
  relation(info,p);
  if(p.dependency)info.append(node('p',p.dependency));
  if(p.dependents?.length)info.append(node('p','关联页 · '+p.dependents.join('、')));
  if(p.ruleVersion)info.append(node('p','制作要求 v'+p.ruleVersion+(p.needsReview?' · 新要求待复核':'')));
  if(p.review?.note)info.append(node('p','人工审核 · '+p.review.note));
  const more=p.history.map(h=>[creativeStages[h.stage]??'历史',states[h.status]??({accepted:'已审核',paused:'已暂停',interrupted:'已中断',submitted:'等待回执'})[h.status]??h.status,h.id].join(' · '));
  if(p.reason?.length>90)more.unshift(p.reason);
  if(p.reused)for(const link of p.reused)more.unshift(link.componentId+' · 复用 '+(task.items.find(i=>i.pageId===link.pageId)?.name??link.pageId)+' '+link.sourceComponentId);
  if(p.viewports)for(const v of p.viewports)more.unshift(size(v)+' · '+(v.issues.map(i=>i.message).join('，')||'检查通过'));
  if(task?.paused&&p.state==='running'&&p.phase==='restyle'&&!p.used)info.append(node('p','批次已暂停，恢复时重新核对设计画幅。'));
  else if(p.reason)info.append(node('p',p.reason.length>90?p.reason.slice(0,90)+'…':p.reason));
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
  batch('policy').hidden=!restyling();
  const unclassified=restyling()?rows.filter(i=>plan.suggestions[i.pageId]&&!links[i.pageId]&&
   !Object.values(links).some(l=>l.baseId===i.pageId)&&(independent[i.pageId]??'').trim().length<4):[];
  for(const p of unclassified)batch('state-'+p.pageId).textContent='请核对底图或说明独立依据';
  const missing=restyling()?rows.filter(i=>links[i.pageId]&&!selected.has(links[i.pageId].baseId)):[];
  for(const page of missing)batch('state-'+page.pageId).textContent='需选择底图或改为独立页';
  batch('settings').hidden=!['produce','full'].includes(stage());
  batch('totals').textContent='全部 '+plan.pages.length+'　预计处理 '+rows.length+'　跳过 '+(plan.pages.length-rows.length);
  batch('estimate').textContent=rows.length+' 个界面 · 新增生图上限 '+budget+' 次';
  batch('warnings').textContent=[...reasons].map(([why,n])=>why+' '+n).join(' · ')+(rows.some(p=>creativeSkip(p,stage()))?'　请确认重做范围。':'');
  if(missing.length)batch('warnings').textContent+='　'+missing.length+' 页缺少底图，请核对依赖。';
  if(unclassified.length)batch('warnings').textContent+='　'+unclassified.length+' 页需核对同族分类。';
  batch('copy').disabled=!!unclassified.length||!!missing.length||!rows.length||!Number.isInteger(limit())||limit()<1||limit()>1200;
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
  if(task?.batchId!==next?.batchId)batch('filter').value='';
  task=next;batch('filter').hidden=!task;
  for(const key of ['range','stage'])batch(key).disabled=!!task;
  batch('task').hidden=!task;batch('plan').hidden=!!task;
 }
 function show(next){
  setMode(next);batch('stage').value=next.stage;
  const count=state=>task.items.filter(p=>p.state===state).length;
  batch('prompt').value=task.prompt;
  batch('current').textContent=(task.paused?'已暂停 · ':task.retryOnly?'仅重试失败 · ':'')+creativeStages[task.stage]+' · '+short(task.batchId);
  const running=task.items.filter(p=>p.state==='running'&&!p.rework).map(p=>p.name+' · '+creativeStages[p.phase]);
  batch('stats').textContent='已消耗 '+task.used+' 次 · 剩余预算 '+task.remaining+' 次 · 已有候选 '+task.items.filter(p=>p.candidate).length+' 页'+(running.length?'　'+stateLabel('running')+' '+running.join('、'):'');
  const counts=new Map();
  for(const p of task.items)counts.set(p.displayState,(counts.get(p.displayState)??0)+1);
  batch('totals').textContent='共 '+task.total+' 页　'+[...counts].map(([k,n])=>(labels[k]??stateLabel(k))+' '+n).join('　')+'　跳过 '+task.skipped;
  edits=structuredClone(task.links??{});independent=structuredClone(task.independent??{});
  batch('suggest-status').textContent='';
  batch('audit').hidden=!restyling();
  batch('stop').textContent=task.stopReason||(!task.workflows.design&&restyling()?'历史批次 · 继续前请核对最新要求与底图关系。':'');
  batch('amend-title').textContent='追加要求 · 当前 v'+task.ruleVersion;
  batch('revisions').replaceChildren(...(task.amendments??[]).map(a=>node('p','v'+a.version+' · '+new Date(a.at).toLocaleString()+' · '+a.rules.art)));
  updateRules=ruleForm(batch('update'),task.rules);
  rows();
  batch('pause').disabled=task.paused||!count('running')&&!count('waiting');
  batch('resume').disabled=!task.paused&&!task.retryOnly||task.items.some(p=>p.unknown);
  batch('retry').disabled=!task.items.some(i=>i.state==='failed'&&!i.exhausted);
 }
 async function read(id){
  const value=await request('task?batchId='+id);
  if(panel.open&&batch('history').value===id)show(value);
 }
 async function fresh(latest=false){
  setMode(null);batch('copy').disabled=true;
  batch('current').textContent='';batch('amendments').open=false;
  plan=null;batch('pages').replaceChildren();batch('totals').textContent='读取工程中…';
  plan=await request('scope');
  links=structuredClone(plan.suggestions??{});independent={};
  planRules=ruleForm(batch('policy'),plan.rules,()=>{if(!task){batch('pages').replaceChildren(...plan.pages.map(row));estimate();}});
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
  const dependencies=Object.fromEntries(Object.entries(links).filter(([id])=>selected.has(id)));
  const frozen=await request('freeze',{operationId,links:dependencies,independent,rules:planRules(),scopeDigest:plan.scopeDigest,stage:stage(),limit:limit(),pageIds:[...selected],explicitIds:[...explicit]});
  plan.batches.unshift({...frozen,items:undefined,total:frozen.items.length});
  history(frozen.batchId);show(frozen);await copy();
 });
 connect(batch('recopy'),message,copy);
 connect(batch('check'),message,()=>read(task.batchId));
 connect(batch('refresh'),message,()=>fresh());
 for(const action of ['pause','resume','retry'])connect(batch(action),message,async()=>{
  await request('control',{batchId:task.batchId,hash:task.hash,action});await read(task.batchId);
  message.textContent=task.paused?'已暂停后续制作，已发出的调用仍需核对回执。':'已更新范围，复制接续提示词后继续。';
 });
 connect(batch('batch-open'),message,async()=>{
  panel.showModal();
  batch('range').value='other';
  await fresh(true);
  const poll=async()=>{
   if(!panel.open)return;
   if(task&&!busy&&!batch('compare').open&&!batch('amendments').open)try{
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

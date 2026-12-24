import {initCreativeAssembly} from './creative-assembly.js';
import {currentImageAdoption} from './page-state.js';
import {globalStyleImage} from './global-style-library.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {creativeDefectLabels,reviewGuidance,creativeStages,creativeSkip,creativeBudget,reviewedWhole,revisionRangeFor} from './creative-scope.js';

export function initProjectCreative({api,token,catalog,getProject,getPage,acceptProject,checkSaved,onReview}){
 const by=id=>document.querySelector('#'+id),style=id=>by('project-style-'+id),batch=id=>by('creative-'+id);
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;};
 const options=(select,entries,value)=>{
  select.replaceChildren(...entries.map(([key,text])=>{const el=node('option',text);el.value=key;return el;}));
  select.value=value??entries[0]?.[0]??'';
 };
 const label=s=>s?s.name+' v'+s.number:'未关联';
 const path=()=>'/api/projects/'+getProject().id;
 const request=(part,body)=>api(path()+'/creative/'+(part==='control'&&plan?.directionSuggestion?'editor-control':part),body);
 const short=id=>id?.slice(0,8);
 const sheet=style('dialog'),panel=batch('batch');
 function render(){
  const button=style('current'),s=getProject()?.projectStyles?.default;
  const current=s&&catalog.find(s.id);
  button.textContent='工程风格 · '+label(s)+(current&&s.libraryDigest!==current.digest?' · 可更新':'');
  button.title=button.textContent+'，查看或更换';
  button.hidden=batch('batch-open').hidden=batch('continue').hidden=batch('page-redo').hidden=false;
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
 const stage=()=>batch('stage').value,limit=()=>Number(batch(stage()==='restyle'?'attempts':'limit').value);
 let plan,task,selected=new Set(),explicit=new Set(),operationId,timer;
 const stateLabel=state=>task?.paused&&state==='running'?'已领取':states[state];
 options(batch('stage'),Object.entries(creativeStages).filter(([key])=>key!=='assemble'));
 options(batch('range'),Object.entries(ranges).map(([key,[text]])=>[key,text]));
 const defects=creativeDefectLabels;
 const labels={layers:'分层修正',component:'组件修正',check:'集中复核',unknown:'调用待核对',waiting:'等待制作',running:'制作中',failed:'执行失败',passed:'审核通过',approved:'人工通过',claimed:'已领取',
  waiting_list:'等待父页识别',waiting_asset:'等待共用素材',waiting_base:'等待底图制作',waiting_confirmation:'等待底图确认',cancelled:'已取消',transferred:'已转入返工批次',replaced:'返工已验收，原任务跳过',candidate:'候选已生成',hold:'暂不处理',repair:'需要返修',review:'待审核'};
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
  field('firstReview','换风格审核',{batch:'连续生成、集中审核、统一返修',manual:'用户确认首图后继续',auto:'自动审核后继续'},'batch');
  field('language','文字',{'zh-CN':'简体中文',original:'保留原文'},'zh-CN');
  field('glossary','词表（每行原文=译文）',null,'Loading...=加载中…\nVIP=贵宾\nLv.=等级\nEXP=经验');
  field('art','重设计要求',null,'按目标游戏题材重设计角色、场景、道具、图标、文字、按钮、面板和特效。保留业务职责、功能和状态，替换原 IP 造型与标志。');
  field('qualityLimit','连续严重偏差页数',null,3);
  field('repeatLimit','同类严重偏差页数',null,2);
  container.append(group);
  const readRules=()=>({...r,...Object.fromEntries(Object.entries(controls).map(([key,el])=>[key,el.type==='number'?Number(el.value):el.value]))});
  if(container!==style('policy'))return readRules;
  const history=getProject().projectStyles?.directionHistory??[];
  const section=node('details'),inputs={},suggest=node('button','按风格与色板生成建议');
  section.append(node('summary','目标题材与重设计规则 · '+(r.direction?.version?'v'+r.direction.version:'待确认')),suggest);
  const fill=d=>{for(const [key,el] of Object.entries(inputs))el.value=d?.[key]??'';};
  for(const [key,label] of Object.entries({world:'世界观与美术基调',roles:'角色职责与原创造型',scene:'场景',props:'道具与图标',
    source:'原题材处理',protect:'功能与状态保护',forbidden:'禁用元素（顿号分隔）',exceptions:'锁定例外（顿号分隔）'})){
   const line=node('label',label),el=node('textarea');el.id='project-direction-'+key;inputs[key]=el;
   el.rows=2;el.maxLength=600;line.append(el);section.append(line);
  }
  fill(r.direction);
  connect(suggest,style('message'),async()=>{
   fill((await request('scope')).directionSuggestion);
   style('message').textContent='已按工程风格说明和主图色板填写建议。核对后保存制作规则。';
  });
  if(history.length){
   const versions=node('select');options(versions,[['','载入历史版本'],...history.map(h=>[String(h.version),'v'+h.version+' · '+new Date(h.at).toLocaleString()])]);
   versions.onchange=()=>{if(versions.value)fill(history.find(h=>String(h.version)===versions.value).direction);};section.append(versions);
  }
  container.append(section);
  return ()=>{
   const direction=Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.value.trim()]));
   return {...readRules(),direction:Object.values(direction).some(Boolean)?direction:undefined};
  };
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
  if(task&&(task.revisionOf||task.children?.some(c=>!c.cancelled)||p.used||p.rework||p.phase!=='restyle'))return;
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
 const pendingCorrections=p=>task?.assembly?(p.corrections??[]):(p.candidate||p.repair?.priorCorrections)&&!p.transfer&&!p.rework?(p.followUp?.items??[]).filter(x=>x.route!=='whole'&&!x.resolution):[];
 function rows(){
  const filter=batch('filter').value;
  const shown=task.items.filter(i=>!filter||filter==='corrections'&&pendingCorrections(i).length||i.displayState===filter||rowDefects(i).includes(filter)||filter==='generated'&&i.candidate||filter==='exhausted'&&i.exhausted);
  batch('pages').replaceChildren(...(shown.length?shown.map(row):[node('p','没有符合条件的页面。')]));
 }
 options(batch('filter'),[['','全部状态'],['corrections','待修正'],['generated','已有候选'],['exhausted','额度已用完'],...Object.entries(labels),
  ...Object.entries(defects).map(([id,text])=>[id,'缺陷 · '+text])]);
 batch('filter').onchange=rows;
 batch('show-corrections').onclick=()=>{
  batch('filter').value='corrections';rows();
  batch('pages').parentElement.scrollTop=0;
 };
 const defectChecks=Object.entries(defects).map(([id,text])=>{
  const label=node('label'),check=node('input');
  check.type='checkbox';check.value=id;check.id='creative-defect-'+id;
  check.onchange=()=>{batch('feedback').textContent='';refreshGuidance();};
  label.append(check,node('span',text));batch('defect').append(label);
  return check;
 });
 const selectedDefects=()=>defectChecks.filter(input=>input.checked).map(input=>input.value);
 const rowDefects=p=>p.review?.defects??[p.review?.defect||p.defect].filter(Boolean);
 function refreshGuidance(){
  const selection=selectedDefects(),other=selection.length===1&&selection[0]==='other';
  const row=task.items.find(p=>p.pageId===comparing.pageId);
  const guide=reviewGuidance(selection,!!row?.popup,batch('note').value.trim());
  batch('note-label').textContent=other?'审核意见（返修必填）':'审核意见（选填）';
  batch('add-note').textContent=other?'填写意见（必填）':guide.comment?'编辑意见':'补充意见（选填）';
  batch('defect-preview').hidden=!guide.criteria.length;
  batch('defect-summary').textContent='查看返修要求和审核标准 · '+guide.criteria.length+' 项';
  batch('defect-guidance').textContent=guide.note;
 }
 batch('note').oninput=refreshGuidance;
 batch('add-note').onclick=()=>batch('note').focus();
 const reviewable=()=>task.items.filter(p=>p.candidate&&!p.transfer&&!p.rework);
 const continuous=()=>task?.continuous===true;
 const stageNames={layers:'分层修正',component:'组件修正',check:'集中复核',whole:'整图返修',pass:'保留通过',protected:'保护原记录'};
 const findingNames={number:'动态数字',time:'倒计时',config:'配置文字',quality:'品质标签',progress:'显示进度',layer:'层级布局',component:'独立组件',avatar:'头像对应',check:'待核实',whole:'整图问题'};
 const reviewDialog=batch('reassessment'),summary=batch('reassessment-summary'),reviewAlert=batch('review-alert');
 const pastUrl=(row,c)=>path()+'/creative/comparison?'+new URLSearchParams({
  type:'history',batchId:task.batchId,pageId:row.pageId,candidateId:c.candidateId,sha256:c.sha256});
 let previewReview,adjustments;
 function auditEntry(row){
  const details=node('details'),title=node('summary',row.name+'　'+(row.before==='repair'?'原待修 → ':'')+stageNames[row.route]+
   (row.recommended&&row.candidateId!==row.recommended?' · 推荐历史候选':''));
  details.append(title,node('p',row.note));
  if(row.added.length||row.resolved.length)details.append(node('p','记录对比 · 新增 '+(row.added.map(k=>findingNames[k]).join('、')||'无')+' · 本版未再报告 '+(row.resolved.map(k=>findingNames[k]).join('、')||'无')));
  const gallery=node('div');gallery.className='candidate-strip';details.append(gallery);
  details.ontoggle=()=>{
   if(!details.open||gallery.childElementCount)return;
   for(const c of row.candidates){
    const fig=node('figure'),img=node('img'),a=node('a');
    a.href=pastUrl(row,c);a.target='_blank';a.rel='noopener';img.src=a.href;img.alt=row.name+' v'+c.version;
    a.append(img);fig.append(a,node('figcaption','v'+c.version+(c.candidateId===row.candidateId?' · 当前':'')+(c.candidateId===row.recommended?' · 建议优先核对':'')+' · '+stageNames[c.route]),node('small',c.note));gallery.append(fig);
   }
  };
  const editable=row.route!=='protected'&&row.candidates.some(c=>c.candidateId===row.candidateId);
  if(!editable)return details;
  const controls=[];
  const make=(item={kind:'check',target:'',actual:'',expected:'',basis:'inferred'})=>{
   const div=node('div'),kind=node('select'),basis=node('select');
   div.className='finding-fields';
   options(kind,Object.entries(findingNames),item.kind);
   options(basis,[['source','原图示例'],['config','已核实配置'],['inferred','待核实']],item.basis);
   const fields=[['target','对象'],['actual','当前表现'],['expected','目标值或要求']].map(([key,label])=>{
    const input=node('input');input.value=item[key];input.placeholder=label;input.setAttribute('aria-label',label);return input;
   });
   kind.setAttribute('aria-label','差异类型');basis.setAttribute('aria-label','依据');
   div.append(kind,...fields,basis);details.append(div);
   const value=()=>({...item,kind:kind.value,target:fields[0].value,actual:fields[1].value,expected:fields[2].value,basis:basis.value});
   controls.push(value);
  };
  for(const item of row.items)make(item);
  const add=node('button','增加修正项'),note=node('input');
  note.placeholder='修改时填写依据，整图问题请说明影响和重绘原因';note.maxLength=600;
  add.onclick=()=>make();details.append(add,note);
  adjustments.push(()=>{
   const items=controls.map(fn=>fn());
   if(JSON.stringify(items)===JSON.stringify(row.items))return [];
   if(!note.value.trim())throw Error('请补充修改依据 · '+row.name);
   for(const x of items)if(x.kind==='whole'){x.impact=x.actual;x.reason=note.value;}
   return [{pageId:row.pageId,candidateId:row.candidateId,note:note.value,items}];
  });
  return details;
 }
 const reviewStatus=batch('review-status');
 function reviewAction(id,status,label,hint,run){
  const button=batch(id),saving=id==='save-review';
  connect(button,status,async()=>{
   const previous=button.textContent;
   button.disabled=true;button.setAttribute('aria-busy','true');
   button.textContent=label;status.textContent=hint();
   if(saving){batch('review-close').disabled=true;batch('audit-rows').inert=true;}
   else batch('history').disabled=true;
   try{await run();}
   catch(error){
    if(error.name!=='TypeError')throw error;
    status.textContent=saving?'暂未收到保存结果。请保持修正内容不变并重试，系统会核对已有记录。':'复审预览连接中断，请重试。';
   }
   finally{
    button.disabled=false;button.setAttribute('aria-busy','false');button.textContent=previous;
    if(saving){batch('review-close').disabled=false;batch('audit-rows').inert=false;}
    else batch('history').disabled=false;
   }
  });
 }
 const popup=id=>batch('popup-'+id),audit=popup('audit');
 let auditData;
 const popupWritable=p=>!p.disabled&&(!p.stale||p.reselected);
 function updateCount(){
  popup('count').textContent='已选 '+auditData.pages.filter(p=>p.route!=='skip'&&popupWritable(p)).length+' / '+auditData.pages.length+' 页';
 }
 function showPopup(){
  const {pages,batchId}=auditData,select=popup('page'),p=pages.find(x=>x.pageId===select.value);
  const choices=[...pages,...auditData.references];
  const base=choices.find(x=>x.pageId===p.baseId);
  const pending=p.stale&&!p.reselected;
  options(popup('base'),[...pending?[['pending','底图已变化 · 暂保留原记录']]:[],['','本页识别 · 核对底图'],...choices.filter(x=>p.baseIds.includes(x.pageId)).map(x=>[x.pageId,x.name+(x.external?' · 工程采用版':'')])],pending?'pending':p.baseId);
  if(pending)popup('base').options[0].disabled=true;
  for(const key of ['route','opacity','note','base']){
   popup(key).disabled=p.disabled||pending&&key!=='base';
   if(key!=='base')popup(key).value=p[key]??'';
   popup(key).oninput=()=>{
    p[key==='base'?'baseId':key]=key==='opacity'?popup(key).value===''?null:popup(key).valueAsNumber:popup(key).value|| (key==='base'?null:'');
    if(key==='route')showPopup();
    if(key==='base'){if(p.stale)p.reselected=true;p.opacity=null;p.sample=null;p.suggestedOpacity=null;showPopup();}
    updateCount();
   };
  }
  popup('inherited').hidden=!p.reviewNote;
  popup('feedback').textContent=p.reviewNote??'';
  popup('note').placeholder=p.route==='whole'&&!p.reviewNote?'请说明必须整图复核的原因':'可选 · 只需补充新的要求';
  const images=popup('pictures');
  images.replaceChildren();
  const candidate=row=>row.url??path()+'/creative/comparison?'+new URLSearchParams({batchId,pageId:row.pageId,type:'candidate',candidateId:row.candidateId});
  for(const [title,src] of [['候选 · '+p.name,candidate(p)],['原图',p.source],['底图 · '+base?.name,base&&candidate(base)]]){
   if(!src)continue;
   const a=node('a',title),img=node('img');
   a.href=img.src=src;a.target='_blank';a.rel='noopener';img.alt=title;a.append(img);images.append(a);
  }
  popup('hints').textContent=[...p.warnings,p.suggestedOpacity!=null&&'原图估计压暗 '+p.suggestedOpacity+'%',p.sample&&'候选周边估计压暗 '+p.sample.opacity+'% · 亮区 '+p.sample.bright+'%'].filter(Boolean).join(' · ')||'核对底图元素是否穿过遮罩或遮挡前景。';
  updateCount();
 }
 popup('page').onchange=showPopup;
 popup('next').onclick=()=>{const s=popup('page');s.selectedIndex=(s.selectedIndex+1)%auditData.pages.length;showPopup();};
 popup('close').onclick=()=>audit.close();
 audit.oncancel=e=>{if(popup('save').disabled)e.preventDefault();};
 reviewAction('popup-open',reviewStatus,'正在核对层级…',()=> '正在比对原图、候选和同族底图，生图 0 次。',async()=>{
  const expected=task,ref={action:'popupAudit',batchId:task.batchId,hash:task.hash};
  const {pages,stamp,references}=await request('editor-control',ref);
  if(expected!==task||!panel.open)return;
  if(!pages.length)throw Error('没有可复审的候选。');
  auditData={...ref,pages,stamp,references};
  options(popup('page'),pages.map(p=>[p.pageId,(p.disabled?'待核实 · ':p.recommended?'建议 · ':'')+p.name]),pages.find(p=>p.recommended&&!p.disabled)?.pageId);
  popup('only').checked=false;showPopup();popup('status').textContent='';reviewStatus.textContent='预览完成，尚未保存。';audit.showModal();
 });
 reviewAction('popup-save',popup('status'),'正在保存…',()=> '正在核对候选和依赖，生图 0 次。',async()=>{
  const {pages,references,...ref}=auditData;
  const changes=pages.filter(p=>(!popup('only').checked||p.pageId===popup('page').value)&&popupWritable(p)&&(p.route!=='skip'||p.registered)).map(({pageId,baseId,opacity,route,note,reselected})=>({pageId,baseId,opacity,route,note,reselected}));
  if(!changes.length)throw Error('请选择需要处理的页面。');
  const invalid=changes.find(p=>p.route==='whole'&&!p.note.trim()&&!pages.find(row=>row.pageId===p.pageId)?.reviewNote);
  if(invalid){popup('page').value=invalid.pageId;showPopup();throw Error('请说明必须整图复核的原因。');}
  popup('body').inert=popup('close').disabled=popup('only').disabled=true;
  try{
   const {saved}=await request('editor-control',{...ref,changes,confirmed:true});
   await read(ref.batchId);audit.close();
   reviewStatus.textContent='专项清单已保存 · '+saved+' 页 · 生图 0 次。识别组件时逐页核对。';
  }finally{popup('body').inert=popup('close').disabled=popup('only').disabled=false;}
 });
 reviewAction('reassess',reviewStatus,'正在复审…',()=>`正在核对 ${task.items.length} 页的候选和历史审核记录，请稍候。生图 0 次。`,async()=>{
  const expected=task;
  const data=await request('editor-control',{action:'reassess',batchId:task.batchId,hash:task.hash});
  if(expected!==task||!panel.open)return;
  previewReview={batchId:task.batchId,hash:task.hash,digest:data.digest,operationId:crypto.randomUUID()};
  adjustments=[];
  const count=k=>data.pages.filter(x=>x.route===k).length;
  summary.textContent='共 '+data.pages.length+' 页 · '+Object.keys(stageNames).map(k=>stageNames[k]+' '+count(k)).join('　');
  reviewAlert.textContent='';
  const order=Object.keys(stageNames);
  batch('audit-rows').replaceChildren(...data.pages.sort((a,b)=>order.indexOf(a.route)-order.indexOf(b.route)).map(auditEntry));
  reviewStatus.textContent='复审预览已生成，尚未保存。';
  reviewDialog.showModal();reviewDialog.scrollTop=0;
 });
 batch('review-close').onclick=()=>{if(!busy)reviewDialog.close();};
 reviewDialog.oncancel=e=>{if(busy)e.preventDefault();};
 reviewAction('save-review',reviewAlert,'正在保存…',()=> '正在校验候选并保存复审与修正清单，请稍候。生图 0 次。',async()=>{
  const changes=adjustments.flatMap(fn=>fn());
  await request('editor-control',{action:'reassess',...previewReview,confirmed:true,changes});
  reviewAlert.textContent='复审已保存，正在更新批次进度…';
  try{
   await read(previewReview.batchId);
   reviewStatus.textContent='复审已保存 · 生图 0 次，原候选和审核记录已保留。';
  }catch(error){
   reviewStatus.textContent='复审已保存，但进度未刷新。请重新打开批量处理，无需重复保存。'+error.message;
  }
  reviewDialog.close();
 });
 function showCorrections(p){
  const root=batch('corrections');root.replaceChildren();
  const list=p.followUp?.items??[];
  if(list.length)root.append(node('strong','修正清单 · '+stageNames[p.followUp.route]));
  for(const x of list){
   const row=node('div');
   row.append(node('p',(x.kind==='popup'?'专项复审':findingNames[x.kind])+' · '+x.target+'　'+x.actual+' → '+x.expected+' · '+({config:'已核实配置',source:'原图示例',inferred:'待核实'})[x.basis]));
   if(x.resolution)row.append(node('small','已核销 · '+x.resolution.evidence));
   else if(x.kind!=='whole'&&x.kind!=='popup'){
    const evidence=node('input'),close=node('button','核销此项');
    evidence.placeholder='完成后的核对依据';evidence.maxLength=600;
    connect(close,batch('feedback'),async()=>{
     if(!evidence.value.trim())throw Error('请先填写实际完成依据。');
     await request('editor-control',{action:'resolve',...comparing,itemId:x.id,evidence:evidence.value,confirmed:true});
     await read(task.batchId);showCorrections(task.items.find(x=>x.pageId===p.pageId));
     batch('feedback').textContent='已保存核销记录。';
    });
    row.append(evidence,close);
   }
   root.append(row);
  }
  for(const x of p.followUp?.roles??[])root.append(node('small',x.slot+' · '+x.identity+' → '+x.asset+'　'));
 }
 let affected=[],cycleTimer;
 const stopCycle=()=>{if(cycleTimer)clearTimeout(cycleTimer);cycleTimer=null;};
 batch('compare').onclose=stopCycle;
 function showManualReview(open){
  batch('review-more').setAttribute('aria-expanded',String(open));
  batch('manual-review').hidden=!open;
  if(!open)batch('verified').checked=false;
 }
 batch('review-more').onclick=()=>showManualReview(batch('manual-review').hidden);
 function inspect(p,group=false){
  stopCycle();
  comparing={pageId:p.pageId,candidateId:p.candidate.id,batchId:task.batchId,hash:task.hash};
  const c=p.candidate;
  const sequence=reviewable(),at=sequence.indexOf(p),popup=continuous()&&p.popup;
  comparing.group=group;
  showCorrections(p);
  batch('compare-title').textContent=(group?'集中审核 '+(at+1)+' / '+sequence.length+' · ':'')+p.name+' · 设计 '+size(p.design);
  for(const [button,dir] of [['prior-page',-1],['next-page',1]]){
   const b=batch(button);b.hidden=!group;b.disabled=!sequence[at+dir];
   b.onclick=()=>{if(!busy&&sequence[at+dir])inspect(sequence[at+dir],true);};
  }
  batch('review-help').textContent=popup&&p.popupChecks?
   (p.assessment?.defect==='mask'?'层级检查未通过 · '+p.assessment.note:'已检查弹窗层级，遮罩下背景内容差异可接受。'):
   popup?'核对前景主体、文字数字、道具、按钮和可读性。遮罩下背景差异可接受。':'逐区核对人物、状态、文字、共享区域与题材。像素变化只作提示。';
  batch('verify-caption').textContent=popup?'已核对弹窗主体及交互，接受背景差异':'已核对题材、功能、状态和共用区域';
  batch('pass').textContent=popup?'主体通过，忽略背景差异':'人工通过';
  const adopt=batch('adopt'),replace=batch('replace'),conflict=!!p.currentWholeId&&!p.adopted;
  adopt.hidden=task.stage!=='restyle'||!Object.hasOwn(p,'currentWholeId');
  batch('review-target').textContent='当前操作 · '+p.name;
  const linked=!!p.editedFrom;
  for(const id of ['review-more','note-field','defect-field','repair','hold'])batch(id).hidden=linked;
  const verb=reviewedWhole(p)?'已采用':p.review?.decision==='pass'&&!p.needsReview?'采用':'通过并采用';
  adopt.textContent=verb+'「'+p.name+'」整图';
  batch('replace-field').hidden=adopt.hidden||!conflict||!!p.editIssue;
  replace.checked=false;
  batch('replace-text').textContent='确认替换已采用整图';
  batch('replace-field').title=p.name+' · '+short(p.currentWholeId)+' → '+short(c.id)+'，保留历史版与分层稿';
  batch('review-info').textContent=adopt.hidden?'人工通过仅保存审核意见。':'点击采用即确认已核对画面。只切换整图，保留分层稿和修正清单。';
  if(linked){
   batch('review-target').textContent=p.name+' · 已采用修改版 '+short(c.id);
   adopt.hidden=true;
   const history=node('a','查看批次原候选 '+short(p.editedFrom.id));
   history.href=pastUrl(p,{candidateId:p.editedFrom.id,sha256:p.editedFrom.sha256});
   history.target='_blank';history.rel='noopener';
   batch('review-target').append('　',history);
   batch('review-info').textContent='已在图版中采用修改版，批量识别沿用此版。原候选及审核记录已保留。';
   batch('review-help').textContent='此页已计入通过并采用，无需再次确认。';
  }else if(p.editIssue)batch('review-info').textContent=p.editIssue;
  const impact=batch('impact');impact.replaceChildren();affected=[];
  if(!linked&&p.consumers?.length){
   impact.append(node('p','沿用此版底图 · 只勾选主体确实受影响的页面，随本页一起返修。'));
   for(const ref of p.consumers){
    if(ref.popup){impact.append(node('small',ref.name+' · 弹窗背景免联动　'));continue;}
    const label=node('label'),check=node('input');check.type='checkbox';check.checked=!!p.review?.affected?.some(i=>i.candidateId===ref.candidateId);
    label.append(check,node('span',ref.name+(ref.changed?' · 仍使用旧版，核实后可单独返修':'')));impact.append(label);affected.push({check,ref});
   }
  }
  batch('feedback').textContent='';
  const peers=task.items.filter(i=>i.candidate&&i.pageId!==p.pageId&&p.relatedIds?.includes(i.pageId));
  const anchor=task.anchors?.[p.link?.baseId];
  if(anchor)peers.unshift({...anchor,candidate:{...anchor,skillStatus:'accepted'}});
  const primary=p.popupSource?undefined:peers.find(i=>p.link?.baseId===i.pageId)??peers.find(i=>i.candidate.skillStatus==='accepted')??peers[0];
  const peer=batch('peer');
  options(peer,peers.map(i=>[i.pageId,i.name+' · '+(p.link?.baseId===i.pageId?'绑定底图':'仅对照')]),primary?.pageId);
  const toggle=batch('peer-toggle'),gallery=batch('images');
  const boundId=p.popupSource?undefined:p.link?.baseId;
  toggle.hidden=!primary;
  showManualReview(false);
  batch('rework-confirm').checked=false;
  batch('family-actions').open=false;
  batch('family-actions').hidden=!!p.rework||!!task.differences||!p.relatedIds?.length||p.phase!=='restyle';
  batch('family-names').textContent=task.items.filter(i=>p.relatedIds?.includes(i.pageId)).map(i=>i.name).join('、');
  batch('rework').disabled=!!p.transfer||!!task.cancelled;
  for(const action of ['pass','repair','hold'])batch(action).disabled=!!p.rework;
  const canConfirm=!!p.followUp?.candidateSha256&&['layers','component'].includes(p.followUp.route)&&!p.unknown&&!p.needsReview&&!p.assessment?.severe;
  const cannotApprove=linked||!!p.editIssue||!!p.transfer||!!task.cancelled||!!p.rework||!!p.dependency||!!c.frame||c.skillStatus!=='accepted'&&!((canConfirm||popup&&p.assessment)&&c.skillStatus==='needs_repair')||!!p.link&&!p.popupSource&&!primary;
  batch('pass').disabled=batch('verified').disabled=true;
  const panes=[],images=[],synced=new WeakMap();
  // 候选与参考图的可滚动距离不同，按相对位置同步，忽略程序滚动产生的回传。
  function syncScroll(pane){
   const last=synced.get(pane);
   if(last&&last.x===pane.scrollLeft&&last.y===pane.scrollTop)return;
   synced.delete(pane);
   const x=pane.scrollLeft/Math.max(1,pane.scrollWidth-pane.clientWidth);
   const y=pane.scrollTop/Math.max(1,pane.scrollHeight-pane.clientHeight);
   for(const other of panes){
    if(other===pane||other.parentElement.hidden)continue;
    other.scrollLeft=x*(other.scrollWidth-other.clientWidth);
    other.scrollTop=y*(other.scrollHeight-other.clientHeight);
    synced.set(other,{x:other.scrollLeft,y:other.scrollTop});
   }
  }
  gallery.replaceChildren();
  const url=(type,pageId=p.pageId)=>path()+'/creative/comparison?'+new URLSearchParams({batchId:task.batchId,pageId,type,
   ...(type==='candidate'?{candidateId:task.items.find(i=>i.pageId===pageId).candidate.id}:{})});
  const reference=p.style.references.find(r=>r.id===p.style.previewReferenceId);
  const selection=comparing;
  function picture(title,src,kind){
   const fig=node('figure'),pane=node('div'),img=node('img'),caption=node('figcaption',title);
   fig.className=kind;
   img.alt=title;
   img.onerror=()=>{
    if(comparing!==selection||fig.hidden&&!boundId)return;
    batch('feedback').textContent=img.alt+' 读取失败，请核对原文件与版本。';
    updateApproval();
   };
   if(src)img.src=src;
   pane.onscroll=()=>syncScroll(pane);
   panes.push(pane);images.push(img);pane.append(img);fig.append(caption,pane);gallery.append(fig);
   return {fig,caption,img};
  }
  const candidate=picture((linked?'已采用修改版 · ':'当前审核 · ')+p.name+' · '+size(c),url('candidate'),'review-current');
  const comparison=primary&&picture('',null,'review-peer');
  picture('原图 · '+size(p.source),p.source.url,'review-reference');
  picture('风格参考 · '+size(reference),url('style'),'review-reference');
  if(p.correction)picture('原始回执 · '+size(p.correction.original),url('raw'),'review-reference');
  const diagnosis=batch('drift');
  const visual=batch('visual'),canvas=batch('pixels'),blend=batch('blend');
  const designPreview=batch('design-preview');
  designPreview.src=url('candidate');
  let expanded=false;
  function setComparison(open){
   expanded=open;
   toggle.setAttribute('aria-expanded',String(open));
   toggle.textContent=open?'收起同族对照':'展开同族对照';
   gallery.classList.toggle('with-peer',open);
   if(comparison)comparison.fig.hidden=!open;
   batch('peer-field').hidden=diagnosis.hidden=!open;
   diagnosis.textContent='';
   options(visual,[['pair',open?'并排':linked?'已采用修改版':'当前候选'],['design','设计尺寸'],...(open?[['mix','叠加'],['diff','差异高亮'],['only','仅看变化区'],['cycle','同族循环切换']]:[])]);
   if(!open&&primary)peer.value=primary.pageId;
   if(open||boundId&&primary)void peer.onchange();
   else{overlay();updateApproval();}
  }
  toggle.onclick=()=>{if(!busy&&primary)setComparison(!expanded);};
  batch('visual-field').hidden=false;
  const masks=row=>[...(row.followUp?.items??[]),...(row.followUp?.dynamicRegions??[])].filter(x=>x.rect&&x.basis!=='inferred'&&['config','number','time','progress'].includes(x.kind)).map(x=>x.rect);
  function overlay(){
   if(comparing!==selection)return;
   stopCycle();batch('motion').textContent='';
   const design=visual.value==='design',pair=visual.value==='pair'||!expanded;
   batch('design').hidden=!design;
   batch('overlay').hidden=pair||design;batch('images').hidden=!pair||design;
   if(design){
    batch('blend-field').hidden=true;
    batch('motion').textContent='按 '+size(p.design)+' 核对可读性、遮挡和操作区域。100% 为设计原大。';
    return;
   }
   batch('blend-field').hidden=pair||visual.value!=='mix';
   if(pair)return;
   const a=comparison.img,b=candidate.img;
   if(!a.complete||!b.complete||!a.naturalWidth||!b.naturalWidth){canvas.width=1;return;}
   const w=canvas.width=Math.min(2048,b.naturalWidth),h=canvas.height=Math.min(2048,Math.round(w*b.naturalHeight/b.naturalWidth));
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   ctx.drawImage(a,0,0,w,h);
   if(visual.value==='cycle'){
    const frames=[{img:b,name:'当前审核 · '+p.name},{img:a,name:a.alt}];
    for(const row of peers.filter(i=>i.pageId!==peer.value&&task.items.includes(i))){
     const img=node('img');img.src=url('candidate',row.pageId);frames.push({img,name:'仅供对照 · '+row.name});
    }
    let at=0;
    const next=()=>{
     if(comparing!==selection||!batch('compare').open||visual.value!=='cycle')return;
     const {img,name}=frames[at++%frames.length];
     if(img.naturalWidth){ctx.clearRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);batch('motion').textContent=name;}
     else if(img.complete)batch('motion').textContent=name+' · 读取失败';
     cycleTimer=setTimeout(next,850);
    };
    next();return;
   }
   if(visual.value==='mix'){
    ctx.globalAlpha=Number(blend.value)/100;ctx.drawImage(b,0,0,w,h);return;
   }
   const base=ctx.getImageData(0,0,w,h).data;
   ctx.clearRect(0,0,w,h);ctx.drawImage(b,0,0,w,h);
   const out=ctx.getImageData(0,0,w,h),v=out.data;
   const ignored=new Uint8Array(w*h);
   const other=peers.find(i=>i.pageId===peer.value);
   const projectMask=(row,img)=>masks(row).map(([x,y,width,height])=>[x*w/img.naturalWidth,y*h/img.naturalHeight,width*w/img.naturalWidth,height*h/img.naturalHeight]);
   const skip=[...projectMask(p,b),...(p.base&&peer.value===p.link?.baseId&&p.base.versionId!==other?.candidate?.id?[]:projectMask(other??{},a))];
   for(const [x,y,width,height] of skip){
    for(let j=Math.floor(y);j<Math.min(h,y+height);j++)ignored.fill(1,j*w+Math.min(w,Math.floor(x)),j*w+Math.min(w,Math.ceil(x+width)));
   }
   let count=0;
   for(let i=0;i<v.length;i+=4){
    const changed=!ignored[i/4]&&Math.abs(v[i]-base[i])+Math.abs(v[i+1]-base[i+1])+Math.abs(v[i+2]-base[i+2])>120;
    if(changed)count++;
    if(visual.value==='only'){if(!changed)v[i+3]=0;}
    else if(changed){v[i]=(v[i]+255)/2;v[i+1]*=0.42;v[i+2]*=0.55;}
    else v[i+3]=85;
   }
   ctx.putImageData(out,0,0);
   batch('motion').textContent='已排除 '+skip.length+' 个已定位动态区 · 其余变化占全图 '+(100*count/(w*h)).toFixed(1)+'%，高亮处请核对固定区域跳动。';
  }
  visual.onchange=blend.oninput=overlay;
  replace.onchange=updateApproval;
  function updateApproval(){
   if(comparing!==selection)return;
   const complete=images.every(img=>(img===comparison?.img&&!expanded&&!boundId)||(img.complete&&img.naturalWidth>0));
   batch('verified').disabled=linked||!complete;
   batch('pass').disabled=!complete||cannotApprove||!!boundId&&boundId!==peer.value;
   adopt.disabled=batch('pass').disabled||reviewedWhole(p)||!!p.unknown||p.state==='running'||conflict&&!replace.checked;
  }
  for(const image of images)image.onload=()=>{updateApproval();overlay();};
  updateApproval();
  peer.onchange=async()=>{
   const id=peer.value,row=peers.find(i=>i.pageId===id);
   if(!row)return;
   const bound=boundId===id;
   const title='仅供对照 · '+row.name+(bound?' · 绑定底图':'')+' · '+size(row.candidate);
   comparison.caption.textContent=comparison.img.alt=title;
   if(comparison.img.dataset.page!==id){
    comparison.img.dataset.page=id;
    comparison.img.src=bound?url('base'):url('candidate',id);
    batch('verified').checked=false;
   }
   overlay();updateApproval();
   if(!expanded)return;
   const hint=boundId&&!bound?'切回绑定底图或收起对照后可审核。':'';
   diagnosis.textContent=hint+'核对画面差异…';
   try{
    const result=await request('drift?'+new URLSearchParams({batchId:task.batchId,pageId:p.pageId,peerId:id}));
    if(comparing===selection&&expanded&&peer.value===id)diagnosis.textContent=hint+result.message+'（抽样仅作提示）';
   }catch(e){if(comparing===selection&&expanded&&peer.value===id)diagnosis.textContent=e.message;}
  };
  setComparison(false);
  const zoom=batch('zoom');zoom.value='100';
  zoom.oninput=()=>{
   batch('scale').textContent=zoom.value+'%';
   designPreview.style.width=Math.round(p.design.width*zoom.value/100)+'px';
   designPreview.style.height=Math.round(p.design.height*zoom.value/100)+'px';
   for(const img of [...images,canvas])img.style.width=img.style.height=zoom.value+'%';
  };
  zoom.oninput();
  batch('proof').open=false;
  batch('review-result').textContent=[c.frame||'画幅通过',linked?'已采用修改版':p.review?.stageAccepted?'整图已确认，保留修正项':p.review?.foregroundOnly?'主体已确认':c.skillStatus==='accepted'?'工作流已通过':'工作流待核对',p.base?.temporary&&'使用临时底图',p.assessment?.decision==='repair'&&p.assessment.note?.slice(0,60),'查看审核依据'].filter(Boolean).join(' · ');
  batch('diagnosis').textContent=[c.frame||'画幅校验通过',linked?'批次原候选 '+short(p.editedFrom.id):c.skillStatus==='accepted'?'工作流已通过':'工作流未通过',p.adopted?'已采用整图':'未采用',
   p.dependency,p.theme&&'主题 · '+[p.theme.role,p.theme.scene,p.theme.props].join(' / '),p.theme?.retire.length&&'排除 · '+p.theme.retire.join('、'),p.preserve&&'保护区域 · '+p.preserve,p.delta&&'变化 · '+p.delta,p.assessment?.themeReview,p.assessment?.continuity,
   ...(task.supplements??[]).filter(g=>g.pageIds.includes(p.pageId)).map(g=>'补充制作要求 · '+g.text),
   p.supplementPlan&&'本页补充设计 · '+p.supplementPlan,
   ...Object.entries(p.assessment?.revisionEvidence??{}).map(([key,text])=>key+' · '+text),
   p.assessment?.note||c.reason||p.reason,p.review?.note,p.dependents.length?'关联页 '+p.dependents.join('、'):''].filter(Boolean).join(' · ');
  const prior=p.review?.decision==='repair'?p.review:null;
  batch('note').value=prior?.comment??prior?.note??'';
  const selected=prior?rowDefects(p):!p.review&&p.defect!=='other'?[p.defect]:[];
  for(const check of defectChecks)check.checked=selected.includes(check.value);
  batch('defect-preview').open=false;
  refreshGuidance();
  if(!batch('compare').open)batch('compare').showModal();
  batch('compare').scrollTop=batch('review-body').scrollTop=0;
 }
 batch('central').onclick=()=>{const pages=reviewable(),start=pages.find(i=>!i.editedFrom&&(!i.review||i.needsReview||i.review.decision==='pass'&&!i.adopted))??pages[0];if(start)inspect(start,true);};
 batch('collect').onclick=()=>openQuick('latest',getPage().id,task.batchId,'',true);
 batch('return').onclick=()=>{if(!busy)batch('compare').close();};
 batch('compare').oncancel=e=>{if(busy)e.preventDefault();};
 for(const action of ['pass','adopt','repair','hold'])connect(batch(action),batch('feedback'),async()=>{
  const adopt=action==='adopt',decision=adopt?'pass':action;
  const previous=comparing,row=task.items.find(i=>i.pageId===previous.pageId),popup=continuous()&&row?.popup;
  if(adopt)checkSaved();
  const selected=selectedDefects(),comment=batch('note').value.trim();
  if(decision==='repair'&&!comment){
   if(!selected.length)throw Error('请选择缺陷类型或填写审核意见。');
   if(selected.every(id=>id==='other')){
    batch('note').focus();
    throw Error('仅选择「其他」时，请填写审核意见。');
   }
  }
  const note=comment||(decision==='pass'?(popup?'弹窗主体已核对，接受背景差异':'已逐项核对通过'):'');
  if(!adopt&&decision==='pass'&&!batch('verified').checked)throw Error('请先核对题材、功能状态和共享区域。');
  const button=batch(action),caption=button.textContent;
  button.textContent=adopt?'正在采用…':'正在保存…';
  batch('feedback').textContent=adopt?'正在核对候选并保存整图…':'正在保存审核意见…';
  try{
   await request('control',{action:'review',...previous,decision,
    ...(adopt?{adopt,candidateSha256:row.candidate.sha256,expectedWholeId:row.currentWholeId,replaceWholeId:batch('replace').checked?row.currentWholeId:undefined}:{}),
    foregroundOnly:!!popup&&decision==='pass',affected:affected.filter(x=>x.check.checked&&(decision==='repair'||decision==='pass'&&x.ref.changed)).map(x=>x.ref),verified:adopt||batch('verified').checked,note,defects:decision==='repair'?selected:undefined});
   if(adopt)acceptProject(await api(path()));
   onReview?.();
   await read(previous.batchId);
  }finally{button.textContent=caption;}
  if(adopt&&!task.items.some(i=>i.pageId===row.pageId&&i.candidate?.id===row.candidate.id&&reviewedWhole(i)))
   throw Error('采用或审核状态已变化，请更新进度后重新核对。');
  const saved=adopt?row.name+' 已通过并采用整图。':decision==='repair'?row.name+' 已标记返修 · '+(selected.map(id=>defects[id]).join('、')||'其他')+'。':'已保存审核意见。';
  message.textContent=saved;
  const pages=reviewable(),at=pages.findIndex(p=>p.pageId===previous.pageId);
  const next=pages.slice(at+1).find(i=>!i.editedFrom);
  if(previous.group&&at>=0&&next){
   inspect(next,true);batch('feedback').textContent='上一页 · '+saved;
  }else{
   batch('compare').close();
   reviewStatus.textContent=saved+(pages.some(reviewedWhole)?'可一键批量识别组件。':'');
  }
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
 function showDifferences(value){
  const parent=batch('versions'),d=value.differences;
  parent.replaceChildren();
  if(!d)return;
  const head=node('p','批次要求 v'+d.requirement+' · '+(d.compatibility?'历史未记录版本，兼容 v1':d.skill.original.version));
  const note=node('p',d.changed.length?'规则已更新 · '+d.changed.join('、')+'。继续原任务沿用冻结依据。':'原任务规则与当前工程一致。');
  const detail=node('details');detail.append(node('summary','查看差异 · 冻结依据 → 当前工程'));
  const desc=x=>x?x.version+' · '+x.sha256:'不可用';
  const fmt=x=>({manual:'用户确认首图',auto:'自动审核',reflow:'修改布局',in_place:'同画幅保留布局'}[x]??x);
  for(const [title,key,render] of [['内置 Skill','skill',desc],['工作流','workflow',desc],['布局策略','layout',fmt],
   ['题材替换','direction',x=>[x[0],...Object.values(x[1]??{})].join(' · ')],['语言与词表','language',x=>x.join(' · ')],
   ['审核与连续失败、同类缺陷上限','audit',x=>x.map(fmt).join(' · ')]]){
   detail.append(node('p',title+'　'+render(d[key].original)+' → '+render(d[key].current)));
  }
  detail.append(node('p','依赖待确认 '+d.missing.length+' 页'));
  const name=id=>d.pages.find(p=>p.pageId===id)?.name??'无底图';
  for(const p of d.pages)detail.append(node('p',p.name+' · '+p.originalName+' '+p.original+' / '+name(p.oldBase)+' → '+p.currentName+' '+p.current+' / '+name(p.newBase)));
  parent.append(head,note,detail);
 }
 function executionPanel(value){
  const own=batch('ownership'),e=value.execution,p=value.pauseInfo,links=batch('linked');
  const management=batch('owner-actions');
  management.replaceChildren();own.replaceChildren();links.replaceChildren();
  const button=(root,title,run)=>{const b=node('button',title);connect(b,message,run);root.append(b);};
  own.append(node('p','批次 '+value.batchId));
  if(value.assembly){
   button(own,'查看识别批次 '+short(value.assembly.batchId),()=>freshTask(value.assembly.batchId));
   for(const x of value.assembly.skips)own.append(node('p','跳过「'+x.name+'」 · '+x.reason));
   if(value.stopReason)own.append(node('p',value.stopReason));
  }
  if(value.approvalState==='pending'&&!value.cancelled)button(own,'补充生图授权',()=>openQuick('latest',getPage().id,value.batchId));
  own.append(node('p',e?.pending?'待新对话接管 · 复制提示词到新对话':e?.owner?'执行对话 '+e.owner+' · '+(creativeStages[e.phase]??'已接管')+' · '+(value.items.find(i=>i.pageId===e.pageId)?.name??'')+' · '+new Date(e.lastActivity).toLocaleString():'尚未绑定执行对话'));
  if(e?.interrupted&&!e.pending)own.append(node('p','执行者可能中断 · 超过 30 分钟未活动。核实原对话后暂停并移交。'));
  if(value.paused)own.append(node('p',(p?.source??'历史暂停，来源未记录')+(p?.at?' · '+new Date(p.at).toLocaleString():'')+' · '+(p?.reason??value.stopReason??'已暂停')+' · '+(p?.condition??'先核对在途调用')));
  const confirmAction=(title,action)=>{
   const label=node('label'),check=node('input');check.type='checkbox';label.append(check,node('span','确认'+title));management.append(label);
   button(management,title,async()=>{
    if(!check.checked)throw Error('请勾选确认'+title+'。');
    await request('control',{action,confirmed:true,expectedOwner:e?.owner??null,batchId:value.batchId,hash:value.hash});await freshTask(value.batchId);
   });
  };
  if(value.paused&&!e?.pending&&!value.cancelled)confirmAction('移交给新对话','handover');
  if(value.revisionOf){
   const origin=value.revisionOf;
   links.append(node('p','返工 · '+(origin.mode==='latest'?'按最新规则':'原冻结规则')+' · '+origin.reasons.join('、')+' '+origin.note+
    ' · 原任务已用 '+origin.used+' 次，本次独立预算 '+value.budget+' 次'));
   button(links,'打开原任务',()=>freshTask(origin.batchId));
   if(!value.cancelled)confirmAction('取消返工并保留记录','cancelRevision');
  }
  for(const child of value.children??[])button(links,(child.cancelled?'已取消 · ':'')+'查看返工 '+short(child.batchId)+' · '+child.used+'/'+child.budget,()=>freshTask(child.batchId));
 }
 async function freshTask(id){
  plan=await request('scope');history(id);await read(id);
 }
 let preview,edges,corrections,reasonChecks,focusId,revisionId,revisionRange,serial=0;
 const revision=batch('revision'),notice=batch('revision-status');
 const pick=()=>batch('focus').value;
 const findRow=id=>preview.pages.find(p=>p.pageId===id);
 options(batch('version'),[['latest','最新规则（推荐）'],['original','原冻结规则']]);
 options(batch('extent'),[['family','整个同族'],['single','仅当前页'],['downstream','当前页及受影响下游']]);
 function drawTree(){
  const extent=batch('extent').value,ids=revisionRangeFor(pick(),extent,edges,task.anchors);
  const tree=batch('tree'),branch=batch('branch');
  tree.replaceChildren();branch.replaceChildren();
  revisionRange=[...ids];batch('authorize-scope').checked=false;
  batch('revision-size').textContent='原批次要求 v'+preview.requirement+' · '+preview.workflows.design.version+' · 历史已用 '+preview.used+
   ' 次 · 重新制作 '+ids.size+' 页 · 新增上限 '+ids.size+' 次 · '+(preview.rules.firstReview==='manual'?'用户先确认首图':preview.rules.firstReview==='batch'?'连续生成、集中审核':'首图自动审核')+'。只冻结和复制，不会生图。';
  const visited=new Set();
  function add(p,depth){
   const key=p.pageId;
   if(visited.has(key))return;
   visited.add(key);
   const old=preview.originalLinks[key],link=edges[key];
   const button=node('button',(depth?'└ ':'')+p.name+' · '+(link?kinds[link.kind]:'根底图')+' · '+(ids.has(key)?'重做':'仅参考')+
    (old?.baseId!==link?.baseId||old?.kind!==link?.kind?' · 已变化':''));
   button.style.paddingLeft=10+depth*15+'px';
   button.setAttribute('aria-pressed',String(key===focusId));
   button.onclick=()=>{focusId=key;drawTree();};tree.append(button);
   for(const child of preview.pages)if(edges[child.pageId]?.baseId===key)add(child,depth+1);
  }
  for(const p of preview.pages)if(!edges[p.pageId])add(p,0);
  const cycle=visited.size<preview.pages.length;
  for(const p of preview.pages)if(!visited.has(p.pageId))add(p,0);
  const p=findRow(focusId),edge=edges[focusId],old=preview.originalLinks[focusId],base=findRow(edge?.baseId),names=id=>findRow(id)?.name??'独立底图';
  const select=node('select'),kind=node('select'),images=node('div');images.className='creative-actions';
  options(select,[['','根底图'],...preview.pages.filter(i=>i!==p).map(i=>[i.pageId,i.name])],edge?.baseId);
  options(kind,Object.entries(kinds),edge?.kind);
  kind.hidden=!edge;
  const field=(text,el)=>{const l=node('label',text);l.append(el);branch.append(l);};
  branch.append(node('strong',p.name+' · 设计 '+size(p.design)),node('p','原依赖 '+names(old?.baseId)+' → 本次 '+names(edge?.baseId)),images);
  for(const [title,row,src] of [['本页原图',p,p.source.url],['底图原图',base,base?.source.url],
   [base?.eligible&&!ids.has(base.pageId)?'已验收底图':'旧候选 · 仅对照',base,base?.candidate&&path()+'/creative/comparison?'+new URLSearchParams({batchId:base.basisBatch??task.batchId,pageId:base.pageId,type:'candidate'})]]){
   if(!src)continue;
   const fig=node('figure'),image=node('img');image.src=src;image.alt=row.name;fig.append(node('figcaption',title),image);images.append(fig);
  }
  field('底图',select);field('类型',kind);
  const delta=node('textarea');delta.value=edge?.delta??'';delta.rows=2;
  if(edge)field('预计变化区域和状态',delta);
  const why=node('textarea');why.value=corrections[focusId]??'';why.rows=2;
  if((preview.links[focusId]??preview.originalLinks[focusId])?.baseId!==edge?.baseId)field('核对原图后的纠正依据',why);
  why.oninput=()=>{corrections[focusId]=why.value;batch('authorize-scope').checked=false;};
  delta.oninput=()=>{edge.delta=delta.value;batch('authorize-scope').checked=false;};
  select.onchange=kind.onchange=()=>{
   if(select.value)edges[focusId]={baseId:select.value,kind:kind.value,delta:select.value===edge?.baseId?delta.value:'仅修改与所选底图不同的业务状态，保留其余区域。'};
   else delete edges[focusId];
   drawTree();
  };
  const unavailable=preview.pages.some(row=>{
   const key=row.pageId,parent=edges[key]?.baseId;
   return ids.has(key)&&parent&&!ids.has(parent)&&!findRow(parent)?.eligible;
  });
  notice.textContent=cycle?'依赖形成循环，请调整底图。':unavailable?'当前范围缺少合格底图，请选择整个同族或先确认底图。':!task.paused?'请先暂停原任务，再冻结返工。':'核对原图及遮罩下的状态，再确认底图关系。';
  batch('create-revision').disabled=cycle||unavailable||!task.paused;
 }
 async function reloadRevision(){
  const seq=++serial;preview=null;batch('authorize-scope').checked=false;
  for(const key of ['revision-size','tree','branch','reasons'])batch(key).replaceChildren();
  batch('create-revision').disabled=true;
  notice.textContent='读取同族原图和规则…';
  try{
   const data=await request('revision?'+new URLSearchParams({batchId:task.batchId,pageId:pick(),mode:batch('version').value}));
   if(seq!==serial)return;
   preview=data;edges=structuredClone(data.links);corrections={};focusId=pick();revisionId=crypto.randomUUID();
   reasonChecks=data.reasons.map(title=>{
    const check=node('input'),label=node('label');check.type='checkbox';label.append(check,node('span',title));return {title,check,label};
   });
   batch('reasons').replaceChildren(...reasonChecks.map(i=>i.label));drawTree();
  }catch(error){notice.textContent=error.message;}
 }
 async function openRevision(id,note=''){
  const pages=task.items.filter(i=>i.phase==='restyle'&&!i.transfer&&!i.rework);
  if(!pages.length)throw Error('当前没有可重新制作的页面，请打开关联任务。');
  options(batch('focus'),pages.map(i=>[i.pageId,i.name]),id??pages.find(p=>p.pageId===getPage()?.id)?.pageId??pages[0].pageId);
  batch('version').value='latest';batch('extent').value='family';batch('extra').value=note;
  revision.showModal();await reloadRevision();
 }
 batch('version').onchange=batch('focus').onchange=reloadRevision;
 batch('extent').onchange=()=>{if(preview)drawTree();};
 batch('revision-close').onclick=()=>revision.close();
 batch('authorize-scope').onchange=()=>{
  if(batch('authorize-scope').checked)notice.textContent='已确认本次范围和预算。冻结后可复制执行提示词。';
  else notice.textContent='请核对并确认范围与独立预算。';
 };
 connect(batch('redo'),message,()=>openRevision());
 connect(batch('create-revision'),notice,async()=>{
  checkSaved();
  if(!batch('authorize-scope').checked)throw Error('请核对并确认范围与独立预算。');
  const child=await request('revision',{batchId:task.batchId,hash:task.hash,operationId:revisionId,pageId:pick(),mode:preview.mode,
   range:batch('extent').value,pageIds:revisionRange,confirmed:true,reasons:reasonChecks.filter(i=>i.check.checked).map(i=>i.title),
   note:batch('extra').value,links:edges,corrections,digest:preview.digest});
  revision.close();await freshTask(child.batchId);await copy();
 });
 connect(batch('rework'),batch('feedback'),async()=>{
  batch('compare').close();await openQuick('redo',comparing.pageId,task.batchId,batch('note').value);
 });
 connect(batch('remake'),message,()=>openRevision(task.items.find(p=>p.review?.decision==='repair')?.pageId));
 function progressLabel(state){
  if(state==='passed'&&task?.stage==='observe')return '已识别';
  if(state==='passed'&&task?.stage==='produce')return '已制作';
  if(state==='passed'&&task?.stage==='assemble')return '还原完成';
  if(state==='passed'&&task?.stage==='restore')return '已生成';
  return labels[state]??stateLabel(state);
 }
 function describe(p){
  const target=task?p.phase==='restyle'&&!p.used:['restyle','full'].includes(stage());
  const inherited=target&&(task?p.link:links[p.pageId]);
  const caption=inherited?'设计 '+size(p.design)+' · 继承底图布局，仅修改差异':!task&&target&&p.layoutOptional?p.frameCaption.replace(/重新布局|保持布局/,planRules().layout==='reflow'?'重新布局':'保持布局'):p.frameCaption;
  return [p.businessState,'原图 '+size(p.original??p.source),target&&caption||'设计 '+size(p.design),
   p.whole&&'已采用整图 '+short(p.whole.versionId),p.layered&&(p.adoption?.kind==='layered'?'已采用分层稿 ':'分层稿 ')+short(p.layered),
   p.componentStats?'已识别 '+(p.componentStats.reused+p.componentStats.newCount)+' 件':
    p.list?(Number.isInteger(p.list.count)?'组件 '+p.qualified+'/'+p.list.count+' · 可继承 '+(p.list.inherited??0):'已有组件清单'):'待识别',p.confirmed?'适配已确认':null,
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
   const link=node('a','查看结果');link.href='/?'+new URLSearchParams({projectId:task.projectId,pageId:p.pageId,view:'versions',...(task.assembly&&p.layeredNodeId?{nodeId:p.layeredNodeId}:p.candidate?.id||p.resultVersionId?{nodeId:p.candidate?.id??p.resultVersionId}:{})});
   link.target='_blank';link.rel='noopener';line.append(link);
   state.textContent=[progressLabel(p.displayState??p.state),creativeStages[p.phase],p.repairRound?'本轮 '+(p.used+p.previousUsed-p.repairRound.previousUsed)+'/'+p.repairRound.limit+' 次 · 累计 '+(p.used+p.previousUsed)+' 次':(continuous()?p.used+p.previousUsed:p.used)+'/'+p.limit+' 次',!continuous()&&p.previousUsed&&'历史已用 '+p.previousUsed+' 次',p.queuedRepair?'首轮后返修':p.repair&&'历史返修 · '+p.repair.category,p.exhausted&&(p.review?.decision==='repair'&&continuous()?'已标记返修 · 待确认新一轮':'本页次数已用完'),p.adopted&&'已采用整图'].filter(Boolean).join(' · ');
   if(p.phase==='restyle'&&task.differences&&!task.cancelled&&!p.transfer&&!p.rework){
    const redo=node('button','重新制作');redo.onclick=()=>openQuick('redo',p.pageId,task.batchId);info.append(redo);
   }
   if(p.candidate){
    const compare=node('button','审核对照');compare.className='creative-inspect';compare.onclick=()=>inspect(p);
    const group=node('div');group.className='creative-actions';
    group.append(compare,node('span','候选已生成 · '+size(p.candidate)+(rowDefects(p).length?' · '+rowDefects(p).map(id=>defects[id]).join('、'):'')));
    info.append(group);
   }
  }
  title.textContent=p.name;info.append(title,node('p',describe(p)));
  relation(info,p);
  if(task?.assembly)assembly.row(info,p);
  if(p.repair?.preservedWholeId&&!p.adopted)info.append(node('p','原整图仍在采用 · '+(p.candidate?'返修候选需确认后替换':'返修将另存候选')));
  if(!p.candidate&&p.repair?.priorCorrections)info.append(node('p','保留待核对修正项 · '+p.repair.priorCorrections.items.map(c=>c.target).join('、')));
  if(p.editedFrom)info.append(node('p','已采用修改版 '+short(p.candidate.id)+' · 批量识别沿用此版'));
  if(p.editIssue)info.append(node('p',p.editIssue));
  if(p.componentBase)info.append(node('p','增量识别 · '+p.componentBase.name+(p.componentBase.changed?' · 底图版次已更新，逐件比对':'')+(p.componentBase.delta?' · '+p.componentBase.delta:'')));
  if(p.componentNotice)info.append(node('p',p.componentNotice));
  if(p.componentStats)info.append(node('p','复用关联 '+p.componentStats.reused+' 件 · 独立观察 '+p.componentStats.newCount+' 件 · 待定位修正 '+p.componentStats.pending+' 项'));
  if(p.reused?.length)info.append(node('p','已复用合格素材 '+p.reused.length+' 件'));
  for(const fix of p.corrections??[])info.append(node('p','修正 · '+fix.target+' → '+fix.expected));
  if(p.adoptedBase)info.append(node('p',(p.adoptedBase.versionId===p.resultVersionId?'已采用底图':'已采用新版底图')+' · '+short(p.adoptedBase.versionId)+' · 后续页按此版继承'));
  if(p.baseIssue)info.append(node('p',p.baseIssue));
  if(p.recoverFrame)info.append(node('p','接续时可校正到 '+size(p.recoverFrame)+'，保留原件，不重复调用。'));
  if(p.correction)info.append(node('p','原回执 '+size(p.correction.original)+' → 校正版 '+size(p.correction)+' · '+(p.resultVersionId?'已审核':'请对照边缘及文字')));
  if(p.deferred&&!p.transfer&&!p.rework&&!task.cancelled){
   const resume=node('button','重新核对底图');
   connect(resume,message,async()=>{
    await request('control',{action:'recheck',pageId:p.pageId,batchId:task.batchId,hash:task.hash});
    await read(task.batchId);message.textContent='已回到待核对队列，原底图要求和预算不变。';
   });
   info.append(node('p','本页暂挂，其他独立页继续。'),resume);
  }
  if(p.dependency)info.append(node('p',p.dependency));
  if(task){
   const hint=p.transfer?'请打开关联返工批次，原页不重复制作。':p.unknown?'调用结果未知 · 核对原始回执后再继续。':
    p.displayState==='waiting_confirmation'?'等待底图确认 · 打开底图审核对照并确认。':
    p.dependencyCode==='relation'?'同族关系待修复 · 先核对依赖或重新制作。':
    p.dependency&&p.phase==='observe'?'父清单核实后自动放行。':p.dependency&&p.phase==='produce'?'同步来源素材后继续。':
    p.dependency?'等待底图制作 · 检查底图及审核结果。':
    p.state==='running'&&p.used&&!p.returned?'等待原始回执 · 从原对话接续，勿重复调用。':
    p.followUp?.noImprovement&&!p.review?'同一问题仍存在，已停止本页自动返修。请对照历史候选。':
    ['layers','component','check'].includes(p.displayState)?'保留整图 · 打开审核对照核对修正清单。':
    p.editedFrom?'':p.review?.decision==='pass'?'已人工确认。':p.defect||p.review?.decision==='repair'?'质量未通过 · 查看对照并选择返工原因。':
    p.waitingReview?'等待审核 · 先核对已登记回执。':
    p.exhausted&&p.state!=='completed'?'本页次数已用完 · 集中审核标记需要返修后，可使用批次余额。':'';
   if(hint)info.append(node('p',hint));
   const base=task.items.find(r=>r.pageId===p.link?.baseId);
   if(p.dependency&&base?.candidate){
    const b=node('button','查看底图审核');b.onclick=()=>inspect(base);info.append(b);
   }
   if(p.transfer){
    const b=node('button','打开关联返工');connect(b,message,()=>freshTask(p.transfer.batchId));info.append(b);
   }
  }
  for(const group of task?.supplements??[])if(group.pageIds.includes(p.pageId))info.append(node('p','补充要求 · '+group.text));
  if(p.dependents?.length)info.append(node('p','关联页 · '+p.dependents.join('、')));
  if(p.ruleVersion)info.append(node('p','制作要求 v'+p.ruleVersion+(p.needsReview?' · 新要求待复核':'')));
  const opinion=p.review?.comment??p.review?.note;
  if(opinion)info.append(node('p','人工审核 · '+opinion));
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
  const max=rows.reduce((total,p)=>total+creativeBudget(p,stage(),limit()),0);
  const budget=stage()==='restyle'&&batch('ceiling').value?Number(batch('ceiling').value):max;
  const invalid=stage()==='restyle'&&(!Number.isInteger(budget)||budget<1||budget>max);
  batch('ceiling-label').hidden=stage()!=='restyle';batch('ceiling').max=String(Math.max(1,max));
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
  batch('settings').hidden=!['restyle','produce','full'].includes(stage());
  batch('attempts-label').hidden=stage()!=='restyle';batch('components-label').hidden=stage()==='restyle';
  batch('totals').textContent='全部 '+plan.pages.length+'　预计处理 '+rows.length+'　跳过 '+(plan.pages.length-rows.length);
  batch('estimate').textContent=rows.length+' 个界面 · 新增生图上限 '+(rows.length?budget:0)+' 次'+(stage()==='restyle'?' · 每页最多 '+limit()+' 次，含首轮和返修。确认范围不消耗额度。':'');
  if(stage()==='produce'){
   const total=fn=>rows.reduce((n,p)=>n+(fn(p.list)??0),0);
   batch('estimate').textContent+=' · 待复用 '+total(l=>l?.reuseSources?.length)+' 件 · 预计需制作 '+total(l=>l?.newCount)+' 件（准备时再核对相同素材）';
  }
  batch('warnings').textContent=[...reasons].map(([why,n])=>why+' '+n).join(' · ')+(rows.some(p=>creativeSkip(p,stage()))?'　请确认重做范围。':'');
  if(missing.length)batch('warnings').textContent+='　'+missing.length+' 页缺少底图，请核对依赖。';
  if(unclassified.length)batch('warnings').textContent+='　'+unclassified.length+' 页需核对同族分类。';
  if(invalid&&rows.length)batch('warnings').textContent+='　整批预算请填写 1 到 '+max+' 次。';
  batch('copy').disabled=invalid||!!unclassified.length||!!missing.length||!rows.length||!Number.isInteger(limit())||limit()<1||limit()>(stage()==='restyle'?5:1200);
 }
 function selectRange(){
  if(!plan||task)return;
  const range=batch('range').value;
  selected=new Set(plan.pages.filter(p=>ranges[range][1](p)&&!creativeSkip(p,stage())).map(p=>p.pageId));
  explicit.clear();batch('pages').replaceChildren(...plan.pages.map(row));estimate();
 }
 function history(id=''){
  options(batch('history'),[['','新建批次'],...plan.batches.map(b=>[b.batchId,
   (b.parentId?'返工 · ':'')+creativeStages[b.stage]+' · '+b.total+' 页 · '+new Date(b.createdAt).toLocaleString()])],id);
 }
 function showSupplements(container,groups,items){
  container.replaceChildren();
  if(!groups?.length)return;
  const names=new Map(items.map(p=>[p.pageId,p.name]));
  container.append(node('strong','补充要求 · 关联 '+new Set(groups.flatMap(g=>g.pageIds)).size+' 页'));
  for(const g of groups){
   const pages=g.pageIds.map(id=>names.get(id)).filter(Boolean);
   const summary=pages.length>6?pages.slice(0,4).join('、')+' 等 '+pages.length+' 页':pages.join('、');
   container.append(node('p',(summary||'未匹配')+' · '+g.text));
   if(pages.length>6){
    const detail=node('details');detail.append(node('summary','查看关联页'),node('p',pages.join('、')));container.append(detail);
   }
   container.append(node('p','制作与审核 · '+g.reasons.join('、')));
  }
 }
 function setMode(next){
  if(task?.batchId!==next?.batchId)batch('fallback').open=batch('manage').open=false;
  for(const id of ['range-label','stage-label','refresh'])batch(id).hidden=!!next;
  batch('manage').hidden=!next;batch('pause').hidden=!next;
  if(task?.batchId!==next?.batchId){batch('filter').value='';reviewStatus.textContent='';}
  task=next;batch('redo').hidden=!next?.differences||!!next.cancelled||next.items.every(p=>p.transfer||p.rework||p.phase!=='restyle');batch('filter').hidden=!task;
  for(const key of ['range','stage'])batch(key).disabled=!!task;
  batch('task').hidden=!task;batch('plan').hidden=!!task;
 }
 function show(next){
  setMode(next);batch('stage').value=next.assembly?'produce':next.stage;
  const count=state=>task.items.filter(p=>p.state===state).length;
  batch('prompt').value=task.approvalState==='none'?task.prompt:'';
  if(!batch('prompt').value)batch('fallback').open=false;
  showSupplements(batch('saved-requirements'),task.supplements,task.items);
  batch('current').textContent=(task.paused?'已暂停 · ':task.retryOnly?'仅重试失败 · ':'')+creativeStages[task.stage]+' · '+short(task.batchId);
  const running=task.items.filter(p=>p.state==='running'&&!p.rework&&!p.reclaim&&!p.waitingReview).map(p=>p.name+' · '+creativeStages[p.phase]);
  batch('stats').textContent='已消耗 '+task.used+' 次 · 剩余预算 '+task.remaining+' 次'+(['restyle','full'].includes(task.stage)?' · 已有候选 '+task.items.filter(p=>p.candidate||p.repair?.candidateId).length+' 页':'')+(task.budgetNotice?' · '+task.budgetNotice:'')+(running.length?'　'+stateLabel('running')+' '+running.join('、'):'');
  const summary=batch('component-summary');
  assembly.show(task);
  summary.hidden=!['observe','produce','restore','assemble'].includes(task.stage);
  const componentTotal=fn=>task.items.reduce((n,p)=>n+(fn(p)??0),0);
  summary.textContent=task.stage==='observe'?'同族增量 '+componentTotal(p=>p.componentBase?1:0)+' 页 · 复用关联 '+componentTotal(p=>p.componentStats?.reused)+
   ' 件 · 独立观察 '+componentTotal(p=>p.componentStats?.newCount)+' 件 · 修正 '+componentTotal(p=>p.corrections?.length)+' 项（待定位 '+componentTotal(p=>p.componentStats?.pending??p.corrections?.length)+' 项）':
   '复用关联 '+componentTotal(p=>p.list?.reuseCount)+' 件 · 本批已复用 '+componentTotal(p=>p.reused?.length)+' 件 · 待验修正 '+componentTotal(p=>p.corrections?.length)+' 项';
  if(task.assembly)summary.textContent+=' · 还原完成 '+count('completed')+' 页 · 需返修 '+task.items.filter(p=>p.layerReview?.decision==='repair').length+' 页';
  if(task.stage==='restyle'||task.assembly&&task.budget>0)batch('stats').append(node('strong','　'+approvalLabel(task)));
  const candidates=reviewable(),pending=candidates.filter(p=>!p.editedFrom&&!p.review),repairs=candidates.filter(p=>!p.editedFrom&&(p.review?.decision==='repair'||!p.review&&p.assessment?.decision==='repair'&&!['layers','component','check'].includes(p.followUp?.route)));
  batch('central').hidden=!restyling()||!candidates.length;
  const reviewed=candidates.filter(reviewedWhole),observe=batch('observe-reviewed');
  observe.hidden=task.stage!=='restyle'||!candidates.length||!!task.cancelled;
  observe.disabled=!reviewed.length;
  observe.textContent='一键批量识别组件 · 已通过并采用 '+reviewed.length+' 页';
  observe.title='核对本批次已采用整图，跳过已有清单、受保护或正在处理的页面。自动复制提示词，0 次生图。';
  batch('popup-open').hidden=batch('reassess').hidden=batch('central').hidden||!!task.cancelled||!Object.hasOwn(task,'roles');
  const fixes=(task.assembly?candidates:task.items).filter(p=>pendingCorrections(p).length),outstanding=fixes.flatMap(pendingCorrections).length;
  const saved=task.reviewHistory?.length>0;
  const focus=batch('show-corrections'),guide=batch('review-next');
  focus.hidden=!outstanding;focus.textContent='查看待修正的 '+fixes.length+' 页';
  guide.hidden=!outstanding;
  guide.textContent='集中审核时点「通过并采用整图」，再一键批量识别组件。对应修正清单自动带入，保留原分层稿。';
  if(saved&&!reviewStatus.textContent)reviewStatus.textContent='已保存复审 · 生图 0 次';
  batch('collect').hidden=!continuous()||!repairs.length&&!candidates.some(p=>p.review?.affected?.length)||!!task.cancelled;
  batch('review-summary').hidden=!continuous()&&!saved&&!outstanding;
  batch('review-summary').textContent='待人工审核 '+pending.length+' 页 · 待返修 '+repairs.length+' 页 · 待修正 '+outstanding+' 项。'+(count('waiting')||running.length?'先完成首轮，保留历史版本。':'');
  const counts=new Map();
  for(const p of task.items)counts.set(p.displayState,(counts.get(p.displayState)??0)+1);
  batch('totals').textContent='共 '+task.total+' 页　'+[...counts].map(([k,n])=>progressLabel(k)+' '+n).join('　')+'　跳过 '+task.skipped;
  edits=structuredClone(task.links??{});independent=structuredClone(task.independent??{});
  batch('suggest-status').textContent='';
  executionPanel(task);showDifferences(task);
  batch('audit').hidden=!restyling();
  batch('amendments').hidden=!!task.revisionOf||!!task.children?.some(c=>!c.cancelled);
  batch('remake').hidden=continuous()||!task.items.some(p=>!p.transfer&&p.review?.decision==='repair');
  batch('recopy').disabled=!!task.cancelled||!!task.assembly&&task.items.every(p=>p.state==='completed');
  batch('stop').textContent=task.stopReason||(!task.workflows.design&&restyling()?'历史批次 · 继续前请核对最新要求与底图关系。':'');
  batch('amend-title').textContent='追加要求 · 当前 v'+task.ruleVersion;
  batch('revisions').replaceChildren(...(task.amendments??[]).map(a=>node('p','v'+a.version+' · '+new Date(a.at).toLocaleString()+' · '+a.rules.art)));
  updateRules=ruleForm(batch('update'),task.rules);
  rows();
  batch('pause').disabled=task.paused||!count('running')&&!count('waiting')&&!task.automaticRepair;
  batch('resume').textContent=task.continuity?'按分级策略继续':'继续未完成任务';
  batch('resume').disabled=!!task.cancelled||!task.paused&&!task.retryOnly||task.items.some(p=>p.unknown);
  batch('retry').disabled=!!task.cancelled||!task.items.some(i=>i.state==='failed'&&!(i.phase==='restyle'&&i.used));
  for(const id of ['pause','resume','retry'])batch(id).hidden=batch(id).disabled;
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
 batch('ceiling').oninput=batch('attempts').oninput=batch('limit').oninput=()=>{if(plan&&!task)estimate();};
 batch('history').onchange=async()=>{
  message.textContent='';
  try{if(batch('history').value)await read(batch('history').value);else await fresh();}
  catch(e){message.textContent=e.message;}
 };
 const outdatedApproval=value=>!value.approvalState&&value.amendments?.some(a=>a.upgrade?.extra||a.upgrade?.generationApproval);
 function approvalLabel(value){
  const grant=value.generationApproval;
  if(outdatedApproval(value))return '当前服务尚未加载授权校验';
  if(value.approvalState==='pending')return '预算已保存 · 未授权生图，请先补充授权';
  if(value.assembly&&value.items.every(p=>p.state==='completed'))return '已完成 · 新增派发已结束';
  if(value.assembly&&!value.budget)return '全部复用 · 0 次生图';
  if(!grant)return value.execution?.pending?'移交后需新对话核对授权':'未记录本批次生图授权';
  const detail=grant.pageIds.length+' 页 · 授权编号 '+short(grant.id);
  if(value.paused)return '已暂停 · 授权暂不可用 · '+detail;
  if(value.assembly&&grant.continuationOnly)return '仅接续零调用步骤 · '+detail;
  if(!grant.usable)return '授权暂不可用 · 请检查回执、余额和进度 · '+detail;
  return '已授权生图和自动返修 · '+detail;
 }
 // 所有剪贴板和手动复制入口共用磁盘回读。不能用弹窗缓存代替当前授权。
 async function verifiedHandoff(expected,d){
  const projectId=getProject().id;
  const saved=await request('task?batchId='+expected.batchId);
  if(projectId!==getProject().id||projectId!==saved.projectId||saved.batchId!==expected.batchId||
     saved.hash!==expected.hash||saved.cancelled||saved.execution?.owner!==expected.execution?.owner||
     !!saved.execution?.pending!==!!expected.execution?.pending||saved.ruleVersion!==expected.ruleVersion||saved.budget!==expected.budget)
   throw Error('工程、批次或执行对话已变化，请刷新任务后重新核对授权。');
  const grant=saved.generationApproval;
  const id=d?.request.authorizeGeneration?d.operationId:expected.generationApproval?.id;
  if(outdatedApproval(saved))
   throw Error('当前服务尚未加载授权校验，未复制。请在制作结束并更新服务后重试。');
  const continuing=saved.assembly&&saved.approvalState==='continuation'&&grant?.continuationOnly&&!grant.usable;
  if(saved.approvalState==='pending'||grant&&!grant.usable&&!continuing)throw Error(approvalLabel(saved)+'。未复制提示词。');
  if(grant?.id!==id||d?.existingApprovalId&&d.reuse&&!d.transfer&&!d.request.authorizeGeneration&&id!==d.existingApprovalId)
   throw Error('原授权已变化，请重新核对授权和批次范围。');
  if(grant){
   const pages=d?.request.authorizeGeneration?d.targets.filter(x=>x.category!=='待审核').map(x=>x.pageId):expected.generationApproval.pageIds;
   if(!continuing&&(saved.approvalState!=='authorized'||saved.remaining<=0)||saved.paused||grant.hash!==saved.hash||
      grant.budget!==saved.budget||grant.owner!==saved.execution?.owner||!pages.length||
      JSON.stringify(grant.pageIds)!==JSON.stringify(pages)||!saved.prompt.includes('授权编号 '+id)||
      d?.request.authorizeGeneration&&(saved.batchId!==d.batchId||grant.version!==d.requirement+1||
       grant.used!==d.used||grant.owner!==d.owner||grant.maximum!==d.prepay.maximum||
       JSON.stringify(grant.rounds)!==JSON.stringify(d.prepay.rounds)||grant.budget!==d.used+d.remaining+d.budget))
    throw Error('保存的授权与本次确认不一致，请刷新并核对执行对话、范围和预算。');
  }
  if(!saved.prompt)throw Error('没有可复制的提示词，请刷新任务。');
  return saved;
 }
 async function checkedPrompt(){
  const expected=task;
  batch('prompt').value='';
  const saved=await verifiedHandoff(expected);
  if(task!==expected||!panel.open)throw Error('任务已切换，请重新查看。');
  batch('prompt').value=saved.prompt;
  return saved;
 }
 batch('fallback').ontoggle=async()=>{
  if(!batch('fallback').open){batch('prompt').value='';return;}
  if(!batch('prompt').value)try{await checkedPrompt();}catch(e){message.textContent=e.message;}
 };
 async function copy(){
  const saved=await checkedPrompt();
  const status=saved.stage==='observe'?'组件识别 '+saved.items.length+' 页 · 0 次生图。':approvalLabel(saved)+'。';
  try{
   await navigator.clipboard.writeText(saved.prompt);
   message.textContent=status+'已复制到剪贴板，可直接发送给 Codex。';
  }catch{
   batch('fallback').open=true;batch('prompt').focus();batch('prompt').select();
   message.textContent=status+'剪贴板不可用，提示词已选中，请按 Ctrl+C 复制。';
  }
 }
 connect(batch('copy'),message,async()=>{
  checkSaved();
  const dependencies=Object.fromEntries(Object.entries(links).filter(([id])=>selected.has(id)));
  const frozen=await request('freeze',{operationId,links:dependencies,independent,rules:planRules(),scopeDigest:plan.scopeDigest,stage:stage(),limit:limit(),batchLimit:stage()==='restyle'&&batch('ceiling').value?Number(batch('ceiling').value):undefined,pageIds:[...selected],explicitIds:[...explicit]});
  plan.batches.unshift({...frozen,items:undefined,total:frozen.items.length});
  history(frozen.batchId);show(frozen);await copy();
 });
 const assembly=initCreativeAssembly({batch,node,request,connect,checkSaved,api,path,acceptProject,panel,reviewStatus,
  current:()=>task,show,freshTask,copy,select:frozen=>{
   plan.batches.unshift({...frozen,items:undefined,total:frozen.items.length});history(frozen.batchId);show(frozen);
  }});
 connect(batch('observe-reviewed'),reviewStatus,async()=>{
  checkSaved();
  const source=task,button=batch('observe-reviewed'),caption=button.textContent;
  const reviewed=source.items.filter(reviewedWhole),pageIds=[],skips=new Map();
  button.disabled=batch('history').disabled=true;button.textContent='正在准备识别…';
  reviewStatus.textContent='正在核对采用版本、已有组件清单及进行中的任务…';
  try{
   const current=await request('scope');
   if(!panel.open||task!==source||current.projectId!==source.projectId)throw Error('任务已切换，请重新核对。');
   for(const row of reviewed){
    const page=current.pages.find(p=>p.pageId===row.pageId);
    if(!page||page.source?.versionId!==row.candidate.id||page.source.sha256!==row.candidate.sha256)
     throw Error(row.name+' 的整图已变化，请更新进度再试。');
    const reason=creativeSkip(page,'observe');
    if(reason)skips.set(reason,(skips.get(reason)??0)+1);
    else pageIds.push(row.pageId);
   }
   const skipped=[...skips].map(([reason,n])=>reason+' '+n+' 页').join(' · ');
   if(!pageIds.length)throw Error('暂无需要识别的已采用整图。'+skipped);
   reviewStatus.textContent='正在创建 '+pageIds.length+' 页识别任务并复制提示词…';
   const frozen=await request('freeze',{operationId:crypto.randomUUID(),stage:'observe',pageIds,scopeDigest:current.scopeDigest,
    observeFrom:{batchId:source.batchId,hash:source.hash}});
   plan=current;
   plan.batches.unshift({...frozen,items:undefined,total:frozen.items.length});
   history(frozen.batchId);show(frozen);
   await copy();
   reviewStatus.textContent=message.textContent+(skipped?' 跳过 · '+skipped:'');
  }finally{
   button.disabled=batch('history').disabled=false;
   if(task===source)button.textContent=caption;
  }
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
  batch('history').disabled=true;
  try{await fresh(true);}finally{batch('history').disabled=false;}
  const poll=async()=>{
   if(!panel.open)return;
   if(task&&!busy&&!batch('layer-review').open&&!batch('assembly-plan').open&&!batch('manage').open&&!quick.open&&!revision.open&&!batch('compare').open&&!batch('amendments').open)try{
    const current=task,next=await request('task?batchId='+task.batchId);
    if(panel.open&&!busy&&task===current&&JSON.stringify(current)!==JSON.stringify(next))show(next);
   }catch(e){message.textContent=e.message;}
   if(panel.open)timer=setTimeout(poll,5000);
  };
  if(panel.open)timer=setTimeout(poll,5000);
 });
 batch('close').onclick=()=>panel.close();
 panel.onclose=()=>{clearTimeout(timer);batch('manage').open=false;};
 panel.onclick=event=>{
  const menu=batch('manage');
  if(menu.open&&(!menu.contains(event.target)||event.target.tagName==='BUTTON'))menu.open=false;
 };
 const quick=batch('quick'),problem=batch('problem'),brief=batch('brief'),feedback=batch('quick-feedback'),confirmQuick=batch('confirm-quick');
 const intents={continue:'继续制作',redo:'重新制作',latest:'全部按最新规则继续'};
 const rangesQuick={auto:'自动判断',family:'整个同族',single:'仅当前页',downstream:'当前页及受影响下游'};
 options(batch('quick-range'),Object.entries(rangesQuick),'auto');
 let quickContext,quickPlan,quickTimer,analysisId=0,receipt,sending=false;
 const chatChoice=batch('chat-choice'),transferChat=batch('transfer-chat');
 function chatTarget(container,owner){
  if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(owner))return;
  const link=node('a','打开原制作对话');
  link.href='codex://threads/'+owner;
  link.title=owner;container.append(link);
 }
 function approvalScope(d){
  return JSON.stringify([d.batchId,d.requirement,d.skill,d.owner,d.remaining,d.budget,d.used,d.prepay?.maximum,d.prepay?.rounds,
   d.targets.map(x=>[x.pageId,x.category])]);
 }
 function resetApproval(){
  quickContext.resetNotice=quickContext.authorizeGeneration||quickContext.budgetOnly;
  quickContext.authorizeGeneration=quickContext.budgetOnly=false;
  delete quickContext.approvalScope;
 }
 function showPrepay(d){
  const {repairCount,minimum,balanced,full,first,maximum}=d.prepay;
  const box=node('fieldset');box.className='quick-card';box.id='creative-budget-options';
  const update=(extra,includeRepairs=d.request.includeRepairs)=>{
   if(sending||receipt)return;
   const scopeChanged=!!includeRepairs!==!!d.request.includeRepairs;
   if(scopeChanged||extra!==d.budget)resetApproval();
   Object.assign(quickContext,{batchId:d.batchId,extra,includeRepairs,fullBudget:scopeChanged&&full>0&&d.budget===full});
   return analyze();
  };
  if(repairCount){
   const label=node('label'),check=node('input');
   check.type='checkbox';check.id='creative-include-repairs';check.checked=!!d.request.includeRepairs;
   check.onchange=()=>update(0,check.checked);
   label.append(check,node('strong','合并 '+repairCount+' 页历史待返修界面'));box.append(label);
  }
  const available=d.remaining+d.budget;
  if(d.prepay.rounds?.length){
   const names=new Map(d.targets.map(x=>[x.pageId,x.name]));
   for(const r of d.prepay.rounds){
    const used=r.used??0;
    box.append(node('strong',names.get(r.pageId)+' · 历史已用 '+r.previousUsed+' 次 · '+(used?'本轮已用 '+used+' 次，剩余 '+(r.limit-used):'新一轮最多 '+r.limit)+' 次'));
   }
   box.append(node('p','与其他页面共用批次余额，按实际调用扣减。'+(maximum<d.prepay.ceiling?'本次仅使用剩余 '+maximum+' 次，余额用完后停止。':'')));
  }
  box.append(node('p',(d.prepay.pageLimit?'每页累计最多 '+d.prepay.pageLimit+' 次，含历史调用。':'')+'本轮 '+first+' 页各做一次需 '+first+' 次，含自动返修最多 '+maximum+' 次。'));
  if(full){
   const label=node('label','预算方案 '),select=node('select');
   select.id='creative-prepay';
   const entries=[['0','仅用余额 · '+d.remaining+' 次']];
   for(const [n,name] of [[minimum,'首轮覆盖'],[balanced,'均衡返修'],[full,'完整自动制作']]){
    if(!n||n===full&&name!=='完整自动制作'||entries.some(([key])=>key===String(n)))continue;
    entries.push([String(n),name+' · 追加 '+n+' 次，共可用 '+(d.remaining+n)+' 次']);
   }
   if(d.budget&&!entries.some(([key])=>key===String(d.budget)))entries.push([String(d.budget),'自定追加 '+d.budget+' 次']);
   options(select,entries,String(d.budget));select.onchange=()=>update(Number(select.value));
   label.append(select);box.append(label);
   const custom=node('details'),amount=node('input'),more=node('button','核对追加预算');
   amount.type='number';amount.min='1';amount.max=String(full);
   amount.value=String(d.budget||minimum||full);amount.setAttribute('aria-label','追加次数');
   amount.oninput=()=>{
    resetApproval();
    for(const key of ['authorize-generation','budget-only']){
     const option=batch(key);
     if(option){option.checked=false;option.disabled=true;}
    }
    quickPlan=null;confirmQuick.disabled=true;
    confirmQuick.textContent='请先核对追加预算';
    feedback.textContent='点击「核对追加预算」更新本次追加次数，或重新选择预算方案。';
   };
   more.type='button';
   more.onclick=()=>{
    const n=Number(amount.value);
    if(!Number.isSafeInteger(n)||n<1||n>full){feedback.textContent='请填写 1 到 '+full+' 之间的整数。';return;}
    return update(n);
   };
   custom.append(node('summary','自定追加次数'),amount,more);box.append(custom);
  }
  box.append(node('strong','确认后可用 '+available+' 次 · 整批总上限 '+(d.used+available)+' 次（已用 '+d.used+' 次）'));
  if(d.canAuthorize){
   if(!full&&(d.approvalState==='pending'||d.prepay.rounds?.length))box.append(node('strong','已有预算，无需再次追加。请核对本次生图授权。'));
   const choice=(id,key,title)=>{
    const label=node('label'),check=node('input');
    check.type='checkbox';check.id='creative-'+id;check.checked=!!d.request[key];
    check.onchange=()=>{
     if(sending||receipt||!quickPlan)return;
     Object.assign(quickContext,{batchId:d.batchId,approvalScope:check.checked?approvalScope(d):undefined,authorizeGeneration:false,budgetOnly:false,[key]:check.checked});
     return analyze();
    };
    label.append(check,node('strong',title));box.append(label);
   };
   choice('authorize-generation','authorizeGeneration','授权'+(d.owner?'原制作对话':'首个领取任务的对话')+'对这 '+first+' 页真实生图和自动返修（最多 '+maximum+' 次）');
   box.append(node('small','含每图独立子代理。确认时保存授权，发送提示词后执行。'));
   if(d.requiresChoice&&d.budget)choice('budget-only','budgetOnly','仅保存范围和预算，不授权、不复制');
  }
  if(available<first)box.append(node('p','每页一次还差 '+(first-available)+' 次。余额用完后停止派发。'));
  brief.append(box);
 }
 function paintQuick(d){
  chatChoice.hidden=!d.canTransfer;
  transferChat.checked=!!d.transfer;
  const destination=batch('chat-target');
  destination.replaceChildren(node('strong',d.transfer?'移交给新对话':d.owner?'在原制作对话继续':'未找到原制作对话'));
  if(d.transfer)destination.append(node('small','确认后原对话无法再发起调用，请把提示词发给新对话。'));
  else chatTarget(destination,d.owner);
  const card=node('div');card.className='quick-card';
  const list=batch('breakdown-list'),target=d.targets;
  const summary=target.length<=6?target.map(x=>x.name).join('、'):target.slice(0,4).map(x=>x.name).join('、')+' 等';
  card.append(node('strong',d.name+' · '+d.stage),node('p',[d.style,d.size,d.skill,d.batchMode?'连续生成':d.manual?'用户先确认首图':'沿用工作流审核'].filter(Boolean).join(' · ')));
  if(d.collect)card.append(node('h3','统一返修 '+target.length+' 页 · 剩余 '+d.remaining+' 次'),node('p','保留未选页，按底图顺序返修明确受影响的页面。'));
  else if(d.reuse&&d.request.intent==='latest')card.append(node('h3',(d.upgrade&&d.changed.length?'原地升级批次 ':'沿用批次 ')+short(d.batchId)+' · '+target.length+' 页 · 剩余 '+d.remaining+' 次'));
  else card.append(node('h3',(d.reuse?'原任务接续':rangesQuick[d.range]??'整批更新')+' '+target.length+' 页 · 新增上限 '+d.budget+' 次'));
  if(d.batchMode)card.append(node('p','连续生成、集中审核、统一返修。优先首轮，局部待修不阻断全批。'+
   (d.automaticPopup?'弹窗出图后自动检查层级，在授权和页内剩余额度内返修。':'')));
  const preserved=target.filter(x=>x.preservedWholeId);
  if(preserved.length)card.append(node('p','保留 '+preserved.length+' 页已采用整图，返修另存候选，审核确认后才会替换。涉及 '+preserved.map(x=>x.name).join('、')+'。'));
  if(d.batchMode&&!d.prepay&&!d.collect&&target.length>d.remaining)card.append(node('p','首轮预计至少还需 '+(target.length-d.remaining)+' 次。先用原余额，用完后再确认追加。'));
  if(summary)card.append(node('p',summary));
  if(d.reasons.length)card.append(node('p','建议核对 · '+d.reasons.join('、')));
  if(d.expanded)card.append(node('p','缺少已验收底图，建议从同族首图开始。'));
  if(d.changed.length)card.append(node('p','检测到更新 · '+d.changed.join('、')+(d.upgrade?'。只更新后续制作依据，保留原版记录。':d.reuse?'。接续沿用冻结规则。':'。本次按最新规则准备。')));
  brief.replaceChildren(card);
  const n=target.filter(x=>x.category==='返工').length;
  const corrections=target.filter(x=>x.category==='待审核').length;
  brief.append(node('p','未完成 '+(target.length-n-corrections)+' 页'+(corrections?' · 校正复核 '+corrections+' 页':'')+' · 返工 '+n+' 页 · 保留 '+d.skipped.length+' 页 · 待核对 '+d.checks.length+' 页'));
  if(d.prepay)showPrepay(d);
  const redoReasons=d.request.intent==='latest'?target.filter(x=>x.category==='返工'):[];
  if(d.upgrade&&redoReasons.length){
   const pages=redoReasons.slice(0,6).map(x=>x.name).join('、');
   brief.append(node('p','返修页面 · '+pages+(redoReasons.length>6?' 等 '+redoReasons.length+' 页':'')));
  }
  for(const rows of d.upgrade?[d.skipped,d.checks]:[redoReasons,d.skipped,d.checks]){
   const counts=new Map();
   for(const x of rows){
    const reason=x.reason.startsWith('画幅不合格')?'画幅不符合设计尺寸':x.reason.includes('同族')?'同族依赖待核对':x.reason.slice(0,28);
    counts.set(reason,(counts.get(reason)??0)+1);
   }
   if(rows.length)brief.append(node('p',(rows===redoReasons?'返工依据 · ':'')+[...counts].slice(0,3).map(([reason,count])=>reason+' × '+count).join(' · ')));
  }
  list.replaceChildren(node('p','批次 '+d.batchId+' · 要求 v'+d.requirement+' · 已用 '+d.used+' 次 · 原预算剩余 '+d.remaining+' 次'));
  const names=new Map([...target,...d.skipped,...d.checks].map(x=>[x.pageId,x.name]));
  for(const [title,rows] of [['计划',target],['保留',d.skipped],['待核对',d.checks]])for(const x of rows){
   const edge=d.links[x.pageId];
   list.append(node('p',(x.category||title)+' · '+x.name+(edge?' ← '+(names.get(edge.baseId)??'已验收底图'):'')+' · '+x.reason));
  }
  const matches=batch('matches');
  if(d.upgrade&&d.supplements?.length&&!d.amend){
   const saved=node('details'),body=node('div');
   saved.append(node('summary','沿用已保存的补充制作要求 · '+d.supplements.length+' 条'),body);
   showSupplements(body,d.supplements,target);matches.replaceChildren(saved);
  }else showSupplements(matches,d.supplements,target);
  if(d.continuity&&!d.batchMode){
   const {idle,frames,bases,waiting}=d.continuity;
   if(waiting)brief.append(node('p','另有 '+waiting+' 页等待前序，底图通过后仍在本批次内自动接续。'));
   brief.append(node('p','分级接续 · 局部待修和缺底图分支单独等待，其他页继续。严重重复异常或结果未知时整批暂停。'));
   if(idle||frames||bases)brief.append(node('p',[idle&&idle+' 页未准备，重新排队',frames&&frames+' 页用原回执校正后复核',bases&&bases+' 张已采用底图供后续页继承'].filter(Boolean).join(' · ')));
  }
  if(d.upgrade&&!d.prepay){
   brief.append(node('p',d.budget?'确认后追加 '+d.budget+' 次，沿用原批次及历史用量。':'先校正可复用的回执。未完成页和返修页共用原余额，用完后再确认追加。'));
   if(d.extraNeeded){
    const more=node('button',d.budget?'取消追加':'核对追加预算'),amount=node('input');
    amount.type='number';amount.min='1';amount.max=String(d.extraNeeded);amount.required=true;
    amount.value=String(d.budget||d.extraNeeded);amount.disabled=!!d.budget;
    amount.setAttribute('aria-label','追加次数');
    more.type='button';
    more.onclick=()=>{
     if(sending||receipt)return;
     if(!d.budget&&(!Number.isSafeInteger(Number(amount.value))||Number(amount.value)<1||Number(amount.value)>d.extraNeeded)){
      feedback.textContent='请填写 1 到 '+d.extraNeeded+' 之间的整数。';return;
     }
     quickContext.extra=d.budget?0:Number(amount.value);
     return analyze();
    };
    brief.append(node('p','预算已用完，剩余 '+d.extraNeeded+' 页最多可追加 '+d.extraNeeded+' 次。'),amount,more);
   }
  }
  if(d.amend&&!d.upgrade&&d.canConfirm)brief.append(node('p','确认后保存为本批次要求 v'+(d.requirement+1)+'，不新建批次，不增加预算。'));
  if(d.duplicate)brief.append(node('p','相同要求已经冻结，本次直接接续。'));
  if(d.allWaiting&&d.reuse)brief.append(node('p','确认后继续所有等待项，结束仅重试失败页的限制。'));
  if(d.owner&&!d.canTransfer)brief.append(node('p','执行对话 '+d.owner));
  if(d.canConfirm){
   if(!d.request.budgetOnly&&(!d.amend||d.resume))brief.append(node('p',d.reuse?(d.resume?'确认后恢复原任务，':'使用原任务，')+(d.budget?'追加预算需明确确认。':'沿用剩余预算。'):
    (d.pause?'确认后暂停原任务，':'原任务保持暂停，')+'独立冻结以上范围和预算，保留历史成果。'));
   brief.append(node('p',d.request.authorizeGeneration?'确认后可在上述范围内连续制作，完成后集中审核。':'自动建议仍需核对原图。复制本身不会授权或启动生图。'));
  }
  const missing=d.requiresChoice&&!d.request.authorizeGeneration&&!d.request.budgetOnly;
  const notice=quickContext.resetNotice?'范围、预算或执行对话已变化，请重新核对授权。':'';
  quickContext.resetNotice=false;
  feedback.textContent=d.blockers.join('\n')||notice||(missing?'待选择 · 请确认生图授权'+(d.budget?'或仅保存预算':'')+'。':
   d.request.authorizeGeneration?'待确认授权 · 保存后将自动核验并复制。':d.request.budgetOnly?'仅保存预算 · 不授权生图。':
   d.existingApprovalId&&!d.transfer?'已有授权 · 复制前重新校验。':'');
  batch('quick-latest').hidden=!d.canUpdate||d.request.intent!=='continue';
  batch('breakdown').hidden=false;
  batch('quick-options').hidden=false;
  batch('recheck').hidden=d.canConfirm;
  confirmQuick.textContent=(d.upgrade&&d.budget?'追加 '+d.budget+' 次 · ':'')+(missing?'请先选择生图授权方式':d.request.budgetOnly?'确认仅保存预算':d.request.authorizeGeneration?'确认授权生图并复制到 Codex':d.transfer?'确认移交并复制到 Codex':d.owner&&d.reuse?(d.upgrade&&d.changed.length?'原对话继续 · 确认升级并复制':'继续原对话并复制提示词'):'确认并复制到 Codex');
  confirmQuick.disabled=!d.canConfirm||missing;
 }
 function analyze(delay=0){
  const seq=++analysisId;
  const transfer=transferChat.checked;
  transferChat.disabled=true;
  clearTimeout(quickTimer);
  quickPlan=null;confirmQuick.disabled=true;batch('recheck').hidden=true;
  batch('breakdown').hidden=batch('quick-latest').hidden=true;
  batch('matches').replaceChildren();brief.replaceChildren();feedback.textContent='';
  if(quickContext.intent==='redo'&&!problem.value.trim()){feedback.textContent='写下问题，自动判断影响范围。';return;}
  feedback.textContent='正在核对原图、已完成结果和任务进度…';
  const run=async()=>{
   try{
    const d=await request('quick',{...quickContext,note:problem.value,range:batch('quick-range').value,transfer});
    if(seq!==analysisId||!quick.open)return;
    if(quickContext.intent==='latest'&&problem.value.trim()&&!Array.isArray(d.supplements))throw Error('当前服务尚未加载补充制作要求，请更新服务后重新分析。');
    if(d.prepay?.first&&d.budget===d.prepay.full&&typeof d.requiresChoice!=='boolean')throw Error('当前服务尚未加载授权校验，请在制作结束并更新服务后重新打开。');
    if(quickContext.approvalScope&&quickContext.approvalScope!==approvalScope(d)){
     resetApproval();return analyze();
    }
    if(quickContext.fullBudget){quickContext.extra=d.budget;quickContext.fullBudget=false;}
    if(!!quickContext.authorizeGeneration!==!!d.request.authorizeGeneration||!!quickContext.budgetOnly!==!!d.request.budgetOnly)throw Error('当前服务未确认生图授权选项，请刷新后重新核对。');
    if(d.transfer&&!transfer)throw Error('当前服务仍要求移交，请先更新服务再继续。');
    quickPlan={...d,operationId:crypto.randomUUID()};paintQuick(d);
    if(d.canAuthorize)batch('budget-options')?.scrollIntoView?.({block:'center'});
   }catch(e){if(seq===analysisId){feedback.textContent=e.message;batch('recheck').hidden=false;}}
   finally{if(seq===analysisId)transferChat.disabled=false;}
  };
  if(delay)quickTimer=setTimeout(run,delay);else return run();
 }
 function openQuick(intent,id=getPage().id,batchId,note='',collect=false){
  if(sending)return;
  quickContext={intent,pageId:id,batchId,collect,projectId:getProject().id};
  receipt=null;chatChoice.hidden=true;transferChat.checked=false;
  batch('quick-title').textContent=collect?'统一返修':intents[intent]+(intent==='redo'?' · '+(getProject().pages.find(p=>p.id===id)?.name??'当前页'):'');
  batch('quick-range').value='auto';batch('adjust-range').hidden=batch('adjust').hidden=intent!=='redo';
  batch('question').hidden=collect||intent==='continue';
  batch('hint').hidden=intent!=='latest';
  batch('question-label').textContent=intent==='latest'?'补充制作要求（选填）':'想改哪里？';
  problem.placeholder=intent==='latest'?'例如：猜拳系列的人物还是诸葛亮，共用区域不一致。请按传奇题材重新设计角色。':'例如：角色还保留原来的造型，几个界面的共用按钮不一致。';
  batch('quick-options').open=batch('breakdown').open=false;
  batch('quick-options').hidden=true;
  batch('quick-prompt').value='';batch('quick-prompt').hidden=true;
  problem.value=note;confirmQuick.textContent='确认并复制到 Codex';
  if(!quick.open)quick.showModal();
  if(intent==='redo')problem.focus();
  return analyze();
 }
 transferChat.onchange=()=>{
  if(sending||receipt)return;
  resetApproval();
  if(quickPlan)quickContext.batchId=quickPlan.batchId;
  return analyze();
 };
 problem.oninput=()=>{resetApproval();delete quickContext.extra;quickContext.fullBudget=false;transferChat.checked=false;chatChoice.hidden=true;analyze(350);};
 batch('quick-range').onchange=batch('recheck').onclick=()=>analyze();
 batch('quick-close').onclick=()=>quick.close();
 quick.oncancel=e=>{if(sending)e.preventDefault();};
 quick.onclose=()=>{++analysisId;clearTimeout(quickTimer);};
 batch('quick-latest').onclick=()=>openQuick('latest',quickContext.pageId,quickPlan.approvalState==='pending'?quickPlan.batchId:quickPlan.rootId);
 for(const [button,intent] of [['page-redo','redo'],['continue','continue'],['batch-continue','continue'],['batch-redo','redo'],['latest','latest']]){
  batch(button).onclick=()=>openQuick(intent,getPage().id,button==='batch-continue'||button==='latest'&&(!task?.revisionOf||task.revisionOf.range==='all')?task?.batchId:undefined);
 }
 async function copyQuick(d){
  const field=batch('quick-prompt');
  field.hidden=true;field.value='';
  const fresh=await verifiedHandoff(receipt,d);
  if(!quick.open||quickPlan!==d)throw Error('窗口已切换，请重新读取任务。');
  receipt=fresh;
  const authorization=receipt.generationApproval?approvalLabel(receipt)+'。':'本次复制未新增生图授权。';
  const destination=receipt.execution?.pending?'新对话':receipt.execution?.owner?'原制作对话':'Codex';
  try{
   await navigator.clipboard.writeText(receipt.prompt);
   feedback.textContent=authorization+'已复制到剪贴板，请粘贴到'+destination+'。';
  }catch{
   field.value=receipt.prompt;field.hidden=false;field.select();feedback.textContent=authorization+'请按 Ctrl+C 复制已选中的提示词，粘贴到'+destination+'。';
  }
 }
 confirmQuick.onclick=async()=>{
  if(sending||confirmQuick.disabled||!quickPlan?.canConfirm)return;
  const d=quickPlan,controls=batch('budget-options');
  if(!receipt&&(
   !!quickContext.authorizeGeneration!==!!d.request.authorizeGeneration||
   !!quickContext.budgetOnly!==!!d.request.budgetOnly||
   !!batch('authorize-generation')?.checked!==!!d.request.authorizeGeneration||
   !!batch('budget-only')?.checked!==!!d.request.budgetOnly||
   !!batch('include-repairs')?.checked!==!!d.request.includeRepairs||
   batch('prepay')&&Number(batch('prepay').value)!==d.budget||
   transferChat.checked!==d.transfer)){
   resetApproval();
   feedback.textContent='授权选择、预算或范围与预览不一致，请重新核对。';
   batch('recheck').hidden=false;return;
  }
  if(controls)controls.disabled=true;
  sending=true;
  for(const el of [confirmQuick,transferChat,problem,batch('quick-range'),batch('quick-close'),batch('quick-latest'),batch('original'),batch('adjust')])el.disabled=true;
  try{
   checkSaved();
   if(getProject().id!==quickContext.projectId)throw Error('工程已切换，请重新打开。');
   feedback.textContent='正在回读并核对批次和授权…';
   if(receipt){await copyQuick(d);return;}
   receipt=await request('quick',{...d.request,operationId:d.operationId,digest:d.digest,transfer:d.transfer,confirmed:true});
   if(d.request.authorizeGeneration&&receipt.generationApproval?.id!==d.operationId){
    receipt=null;throw Error('未核实本次生图授权，请重新查看任务状态。');
   }
   chatChoice.hidden=batch('question').hidden=batch('quick-options').hidden=batch('quick-latest').hidden=batch('recheck').hidden=true;
   brief.replaceChildren(node('h3',d.upgrade?'原批次 '+short(receipt.batchId)+' · '+d.skill+' · 剩余 '+receipt.remaining+' 次':'已准备 '+d.targets.length+' 页的'+(receipt.revisionOf?'关联任务':'原任务')+' · '+short(receipt.batchId)),
    node('p',(d.prepay?'本轮 '+d.targets.length+' 页，含返工 '+d.targets.filter(x=>x.category==='返工').length+' 页。':'只接续未完成项。')+'已有结果、调用记录和原冻结版本保留。'));
   if(receipt.execution?.owner)chatTarget(brief,receipt.execution.owner);
   if(d.request.budgetOnly){
    quickPlan=null;
    confirmQuick.textContent='预算已保存';
    feedback.textContent='预算已保存 · 未授权生图，未复制。需要执行时请在批次中补充生图授权。';
   }else{
    confirmQuick.textContent='再次复制到 Codex';
    await copyQuick(d);
   }
   if(panel.open)await freshTask(receipt.batchId).catch(()=>{message.textContent='任务已保存，请刷新查看进度。';});
  }catch(e){feedback.textContent=e.message;batch('recheck').hidden=!!receipt;}
  finally{
   sending=false;
   if(controls)controls.disabled=false;
   for(const el of [confirmQuick,transferChat,problem,batch('quick-range'),batch('quick-close'),batch('quick-latest'),batch('original'),batch('adjust')])el.disabled=false;
   if(!quickPlan)confirmQuick.disabled=true;
  }
 };
 for(const key of ['original','adjust'])batch(key).onclick=async()=>{
  if(!quickPlan||sending)return;
  const d=quickPlan;
  quick.close();
  if(!panel.open)await batch('batch-open').onclick();
  try{
   await freshTask(d.batchId);
   if(key==='adjust')await openRevision(d.request.pageId,d.request.note);
  }catch(e){message.textContent=e.message;}
 };
 return {render,openStyle};
}

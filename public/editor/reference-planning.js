import { pageDraft, pageSourceImage, belongsToCurrentVersion, analysisRecheckInstructions, stylePageDraft } from '/page-state.js';
import { analysisFeedback, analysisResultIssue } from './analysis-feedback.js';
import { preserveDetails } from './disclosure-state.js';
import { allocateProductionBudgets, selectedProductionScope } from './business-operation.js';
import { originalTaskActions } from './task-recovery.js';
export function initReferencePlanning({root,productionRoot,getProject,getPage=()=>getProject().pages[0],acceptProject,api,conversations,onBack,onState,onDialogue,onCloseAnalysis}) {
  const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
  const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
  const input=(value='',type='text')=>{const n=el('input');n.type=type;n.value=value;return n;};
  const area=(value='',rows=3)=>{const n=el('textarea');n.value=value;n.rows=rows;return n;};
  const select=(options,value)=>{const n=el('select');for(const [v,label] of options){const o=el('option',label);o.value=v;n.append(o);}n.value=value??options[0][0];return n;};
  const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=fn;return n;};
  productionRoot??=el('section',null,'continuous-production-review');productionRoot.hidden=true;
  const heading=el('div');heading.className='planning-heading';heading.append(el('h1','组件分析'),button('返回画布','reference-back',()=>{activeRoot.hidden=true;(returnAction??onBack)();}));
  if(onDialogue)heading.append(button('在工程对话继续分析','reference-project-dialogue',onDialogue));
  const status=el('p','使用当前页面图片，明确开始分析后形成组件清单。','planning-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const currentAnalysis=el('section',null,'current-analysis-feedback');currentAnalysis.className='card';currentAnalysis.hidden=true;currentAnalysis.setAttribute('aria-live','polite');
  const source=el('section',null,'planning-source-step');source.className='card';source.append(el('h2','1 · 当前图片与分析'));
  const instructions=area('',3);instructions.id='planning-instruction';instructions.placeholder='说明目标页面、目标层、希望保留的内容及拆分要求';instructions.maxLength=12000;
  const analysisIntent=select([['current','分析当前图片'],['recheck','对照已保存清单与标注补充核验']]);analysisIntent.id='analysis-intent';
  const adopt=button('开始分析','continuous-adopt',()=>saveAnalysis?saveAnalysisSettings():!pendingAnalysis()&&(analysisIntent.value==='recheck'?recheckSource():adoptSource()));adopt.className='primary';
  const imageDialogue=button('在工程对话分析原图','reference-image-dialogue',()=>{
    const selected=pageSourceImage(getProject(),pageId);
    if(selected?.kind==='reference')return onDialogue?.({imageReferenceId:selected.id});
  });
  const sourceSummary=el('p',null,'analysis-source-summary'),extra=el('details',null,'analysis-extra-options');
  const batchSource=select([['original','导入原图'],['selected','明确选用的视觉结果']]);batchSource.id='analysis-batch-source';const batchSourceField=field('分析来源',batchSource),batchPreview=el('img',null,'analysis-batch-preview');batchSourceField.hidden=batchPreview.hidden=true;batchPreview.style.maxWidth='100%';
  extra.append(el('summary','补充分析要求（可选）'),field('分析方式',analysisIntent),field('补充分析要求（可选）',instructions));
  source.append(sourceSummary,batchSourceField,batchPreview,el('p','当前原图在主工作区选择；其他参考图与用途在“素材管理”维护。'),extra,adopt);
  if(onDialogue)source.append(imageDialogue);
  const result=el('section',null,'planning-result-step');result.className='card';result.append(el('h2','2 · 当前界面的实际组件'));
  const sourceMap=el('div',null,'component-source-map');sourceMap.className='component-source-map';
  const mapHint=el('p','点击标注定位组件卡片；边界坐标以原图像素为准。'),listActions=el('div');listActions.className='component-list-actions';
  listActions.append(button('增加组件','component-add',()=>changeMembers('add')),button('合并勾选组件','component-merge-selected',()=>changeMembers('merge')));
  result.append(mapHint,sourceMap,listActions);
  const progress=el('p',null,'continuous-progress'),cards=el('div',null,'continuous-cards');cards.className='continuous-cards';
  const assemblyDetails=el('details',null,'continuous-assembly-details'),assemblyNotes=el('div');assemblyDetails.append(el('summary','装配待核对事项'),assemblyNotes);assemblyDetails.hidden=true;
  const ordinary=el('div',null,'continuous-texts');
  const visualNotes=el('p'),table=el('table');table.id='component-plan-table';table.className='plan-table';
  const visualDetails=el('details',null,'continuous-visual-details');visualDetails.append(el('summary','视觉说明与分析依据'),visualNotes);
  const head=el('thead'),header=el('tr');for(const name of ['组件编号','组件名称','组件描述','输出类型','组件英文名'])header.append(el('th',name));head.append(header);
  const body=el('tbody');table.append(head,body);const wrap=el('div');wrap.className='plan-table-wrap';wrap.append(table);
  const textLists=el('div');textLists.className='plan-records';
  const save=button('保存清单修订','continuous-save',saveDraft),download=el('a','导出已保存的五列组件清单','continuous-plan-export');save.className='primary';listActions.append(save);
  const draftLabel=el('p');draftLabel.className='muted';
  const advanced=el('details',null,'continuous-plan-details');advanced.append(el('summary','五列组件清单与导出'),download,wrap);
  result.append(assemblyDetails,cards,ordinary,textLists,visualDetails,draftLabel,advanced);
  const production=el('section',null,'planning-production-step');production.className='card';production.hidden=true;production.append(el('h2','清单成员、复用与制作'));
  const productionScope=el('p',null,'continuous-scope'),productionBudget=input('0','number');productionBudget.id='continuous-budget';productionBudget.min=0;productionBudget.max=1200;
  const defaultProductionStop='合格组件入库并按已观察布局装配后停止；失败、未知或额度耗尽时核对原请求';
  const productionStop=area(defaultProductionStop,2);productionStop.id='continuous-stop';
  const create=button('生成可编辑图层','continuous-create',createLayers);create.className='primary';
  const productionRoute=el('p',null,'continuous-route'),routeDetails=el('details',null,'continuous-route-details'),routeEvidence=el('div');routeDetails.append(el('summary','原批准的路线、上限与停止条件'),routeEvidence);
  productionBudget.readOnly=true;
  const newBudgetField=field('逐件额度合计（包含失败及未知调用）',productionBudget),newStopField=field('新增范围停止条件',productionStop),productionConfirmation=el('p','点击下方操作即由用户确认所选新增范围、预算与停止条件；待观察组件单独等待。');
  const productionMembers=el('div',null,'continuous-production-members'),memberBudgetFields=el('div',null,'continuous-member-budgets'),memberBudgets=new Map();
  const coverage=select([['partial','部分成员'],['full','完整界面']]);coverage.id='continuous-coverage';
  const coverageSummary=el('p',null,'continuous-coverage-summary'),preservationStatus=el('p',null,'continuous-preservation-status'),preservationDetails=el('details'),preservationFields={},dependencyFields=new Map();
  preservationDetails.append(el('summary','保留要求与变化区域'));
  for(const [key,label,value]of [['layout','布局','保留原界面布局；新件依据实际观察装配'],['text','普通文字','全部文案使用独立可编辑文字层，核对原文'],['values','数值','保留原数值，使用独立文字层'],['overlay','蒙层','复用画布已有独立蒙层；缺少图层时须单独核对'],['artwork','美术','仅制作已选择的组件，复用明确选择的合格版本'],['changeArea','变化区域','仅限已选组件的已观察内容边界']]){const n=area(value,2);n.defaultValue=value;n.id=key==='changeArea'?'continuous-change-area':'continuous-preserve-'+key;preservationFields[key]=n;preservationDetails.append(field(label,n));n.oninput=()=>{cache();reviewProduction();};}
  const dependencies=el('div',null,'continuous-text-dependencies');coverage.onchange=()=>{cache();reviewProduction();};
  production.append(field('本批制作覆盖',coverage),coverageSummary,dependencies,preservationDetails,preservationStatus,productionScope,productionMembers,productionRoute,routeDetails,memberBudgetFields,newBudgetField,newStopField,productionConfirmation,create);
  const history=el('details');history.dataset.disclosureKey='planning-history';history.className='card';history.append(el('summary','历史清单、请求与确认'));const historyList=el('div');history.append(historyList);
  const steps=el('nav');steps.className='visual-steps';steps.setAttribute('aria-label','组件分析步骤');
  const stepNodes={source,result},stepButtons={};let visibleStep='source';
  for(const [id,label] of [['source','1 · 当前图片与分析'],['result','2 · 组件清单']]){const b=button(label,'planning-step-'+id,()=>chooseStep(id));stepButtons[id]=b;steps.append(b);}
  result.append(el('p','清单修订保存后，请从唯一导航“组件制作”审阅实际成员、复用、路线与预算。','analysis-next-step'));
  function showStep(){for(const [id,node] of Object.entries(stepNodes)){node.hidden=id!==visibleStep||(readingScope&&id!=='source');stepButtons[id].setAttribute('aria-current',String(id===visibleStep));}stepButtons.result.disabled=readingScope||!draft;production.hidden=activeRoot!==productionRoot||readingScope||!draft;}
  function chooseStep(id){if(focusTask)return;if(id!=='source'&&(readingScope||!draft))return;visibleStep=id;showStep();stepButtons[id].focus?.();cache();}
  root.append(heading,currentAnalysis,status,progress,steps,source,result,history);productionRoot.append(production);
  let returnAction=null,saveProduction=null,saveAnalysis=null,analysisSettings=null,activeRoot=root;
  let restoredProduction=null;
  let binding=null,projectId=null,pageId=null,draft=null,loading=false,readingScope=false,timer=null,active=null,formKey=null,session=0,continuousState=null,scopeKey=null,continuousViewKey=null,instructionsTouched=false,feedbackKey=null,focusTask=null,focusLocated=false;
  const legacyDefaultInstructions=new Set(['依据已确认的整体视觉稿，实际查看图片后生成逐页面五列组件清单；普通文字与数值归入独立文字层，底板排除对应文案。','实际观察整体视觉依据，生成逐页面五列组件清单与源图观察边界；普通文字和数值独立为可编辑文字层，图片底板排除对应文案。']);
  const checkboxes=new Map(),componentFields=[],recordGroups={};let workingOrigins=[],workingObservations=[],workingAnnotations=[],regionTarget=null,regionStart=null;
  const labels={submitting:'正在提交',queued:'已排队，等待聊天执行',running:'聊天正在分析',unknown:'结果待核实，请核对原请求',completed:'已收到分析回复',failed:'分析请求失败',closed:'已结束此次分析等待'};
  const message=value=>{status.textContent=value;};
  const base=()=>`/api/projects/${projectId}`;
  const freeze=()=>({session,projectId,pageId,base:base()});
  const current=target=>target.session===session&&target.projectId===getProject()?.id&&target.pageId===getPage()?.id&&!activeRoot.hidden;
  const inputKey=()=>`layerscene-plan-input-${projectId}-${pageId}${saveAnalysis?'-batch-'+analysisSettings.scopeKey:''}`;
  async function guarded(fn){if(loading||readingScope)return;if(focusTask){message('正在只读查看原分析，请返回画布后从正常分析入口修订。');return;}const target=freeze();if(!current(target))return;loading=true;adopt.disabled=true;save.disabled=true;create.disabled=true;try{await fn(target);}catch(error){if(current(target))message(error.message+'。当前输入保留，可修订或返回画布。');}finally{if(target.session===session){loading=false;reviewProduction();}}}
  function selectedIds(){return [...checkboxes].filter(([,c])=>c.checked).map(([id])=>id);}
  const ordered=list=>structuredClone(list??[]).sort((a,b)=>a.componentId.localeCompare(b.componentId));
  function values(){return {componentOrigins:structuredClone(workingOrigins),observations:ordered(workingObservations),annotations:ordered(workingAnnotations),rows:componentFields.map((f,i)=>({id:`C${String(i+1).padStart(2,'0')}`,name:f.name.value,description:f.description.value,outputType:f.outputType.value,englishName:f.englishName.value})),...Object.fromEntries(Object.entries(recordGroups).map(([key,group])=>[key,group.values()])),visualNotes:visualNotes.textContent};}
  const savedValues=d=>({componentOrigins:d.rows.map(r=>({componentId:r.id,from:[r.id]})),rows:d.rows,ordinaryTexts:d.ordinaryTexts,artworkTexts:d.artworkTexts,completions:d.completions,ambiguities:d.ambiguities,visualNotes:d.visualNotes,observations:ordered(d.observations),annotations:ordered(d.annotations)});
  function invalidateObservation(id,force=false){
    const fields=componentFields[Number(id.slice(1))-1];if(fields?.cardTitle){fields.cardChoice.remove();fields.cardTitle.textContent=id+' · '+fields.name.value;fields.cardTitle.append(fields.cardChoice);}
    const current=values().rows.find(row=>row.id===id),saved=draft?.rows.find(row=>row.id===id),original=draft?.observations?.find(o=>o.componentId===id),pending=workingAnnotations.find(o=>o.componentId===id);
    if(!force&&original&&JSON.stringify(current)===JSON.stringify(saved)&&(!pending||JSON.stringify(pending.referenceBBox)===JSON.stringify(original.referenceBBox)&&pending.includes===original.includes&&pending.excludes===original.excludes)){
      workingObservations=workingObservations.filter(o=>o.componentId!==id);workingObservations.push(structuredClone(original));workingAnnotations=workingAnnotations.filter(o=>o.componentId!==id);updateBoundaryStatus(id);renderSourceMap();return;
    }
    const observed=workingObservations.find(o=>o.componentId===id);
    if(observed&&!workingAnnotations.some(o=>o.componentId===id))workingAnnotations.push({componentId:id,referenceBBox:[...observed.referenceBBox],includes:observed.includes,excludes:observed.excludes});
    workingObservations=workingObservations.filter(o=>o.componentId!==id);updateBoundaryStatus(id);renderSourceMap();
  }
  function updateBoundaryStatus(id){const fields=componentFields[Number(id.slice(1))-1],confirmed=workingObservations.some(o=>o.componentId===id);if(fields?.boundaryHint)fields.boundaryHint.textContent=confirmed?'当前边界已实际确认':'清单或边界已修订，待对照源图核验';if(fields?.statusNode)fields.statusNode.textContent=confirmed?fields.originalStatus:'待核验边界 · 可先保存清单修订';}
  function changeMembers(operation,id){
    const value=values(),selected=new Set(selectedIds()),index=value.rows.findIndex(r=>r.id===id);
    const entries=value.rows.map(row=>({row,from:[row.id]}));
    if(operation==='merge'){
      const members=entries.filter(e=>selected.has(e.row.id));if(members.length<2){message('请勾选至少两个组件后合并');return;}
      const first=entries.indexOf(members[0]),row={...members[0].row,name:members.map(e=>e.row.name).join('与'),description:members.map(e=>e.row.description).join('；')};
      for(let i=entries.length-1;i>=0;i--)if(selected.has(entries[i].row.id))entries.splice(i,1);
      entries.splice(first,0,{row,from:members.flatMap(e=>e.from),changed:true});
    }else if(operation==='remove')entries.splice(index,1);
    else if(operation==='split'){
      const row=entries[index].row;
      entries.splice(index,1,{row:{...row,name:row.name+' · 第一件'},from:[id],changed:true},{row:{...row,name:row.name+' · 第二件',englishName:row.englishName+'-part'},from:[id],changed:true});
    }else entries.push({row:{name:'新组件',description:'',outputType:'透明PNG',englishName:'component-'+(entries.length+1)},from:[],changed:true});
    const mapping=new Map();entries.forEach((entry,i)=>{entry.row={...entry.row,id:'C'+String(i+1).padStart(2,'0')};for(const old of entry.from){if(!mapping.has(old))mapping.set(old,[]);mapping.get(old).push(entry.row.id);}});
    value.componentOrigins=entries.map(e=>({componentId:e.row.id,from:[...new Set(e.from.flatMap(id=>value.componentOrigins?.find(o=>o.componentId===id)?.from??[id]))]}));
    value.rows=entries.map(e=>e.row);value.selectedComponentIds=entries.filter(e=>!e.from.length||e.from.some(id=>selected.has(id))).map(e=>e.row.id);
    value.observations=entries.filter(e=>!e.changed).flatMap(e=>value.observations.filter(o=>e.from.includes(o.componentId)).map(o=>{const {row,rowDigest,version,...rest}=o;return {...rest,componentId:e.row.id};}));
    value.annotations=entries.filter(e=>e.changed||value.annotations.some(a=>e.from.includes(a.componentId))).flatMap(e=>{const regions=[...value.annotations,...workingObservations].filter(o=>e.from.includes(o.componentId));if(!regions.length)return [];
      const boxes=regions.map(o=>o.referenceBBox),box=[Math.min(...boxes.map(b=>b[0])),Math.min(...boxes.map(b=>b[1])),Math.max(...boxes.map(b=>b[2])),Math.max(...boxes.map(b=>b[3]))];
      return [{componentId:e.row.id,referenceBBox:box,includes:regions.map(o=>o.includes).join('；'),excludes:regions.map(o=>o.excludes).join('；')}];});
    for(const key of ['artworkTexts','completions'])value[key]=value[key].flatMap(item=>(mapping.get(item.componentId)??[]).slice(0,1).map(componentId=>({...item,componentId})));
    value.ambiguities=value.ambiguities.map(item=>({...item,componentIds:[...new Set(item.componentIds.flatMap(id=>mapping.get(id)??[]))]})).filter(item=>item.componentIds.length);
    edit(value);cache();message('清单已修订，请核对各件边界后保存；重新划分的组件等待对照源图确认。');
  }
  function editBoundary(node,row,item){
    const region=workingAnnotations.find(o=>o.componentId===row.id)??workingObservations.find(o=>o.componentId===row.id),section=el('details');section.dataset.disclosureKey='boundary:'+draft.digest+':'+row.id;
    section.append(el('summary',region?'修改源图边界':'补充源图边界'));
    const box=input(region?.referenceBBox?.join(', ')??''),includes=area(region?.includes??'',2),excludes=area(region?.excludes??'',2),hint=el('p',item.observation?'当前边界已实际确认':'当前边界待对照源图核验');
    if(componentFields[Number(row.id.slice(1))-1])componentFields[Number(row.id.slice(1))-1].boundaryHint=hint;
    box.id='component-box-'+row.id;box.placeholder='左, 上, 右, 下';includes.id='component-includes-'+row.id;excludes.id='component-excludes-'+row.id;
    const changed=()=>{
      invalidateObservation(row.id,true);workingAnnotations=workingAnnotations.filter(o=>o.componentId!==row.id);
      if(box.value.trim())workingAnnotations.push({componentId:row.id,referenceBBox:box.value.split(/[,，]/).map(s=>s.trim()===''?null:Number(s.trim())),includes:includes.value,excludes:excludes.value});
      hint.textContent='边界已修订，等待对照源图确认；可以先保存清单';renderSourceMap();cache();
    };
    for(const control of [box,includes,excludes])control.oninput=changed;
    const confirm=button('已对照源图，确认本件边界','component-confirm-boundary-'+row.id,()=>{
      const source=continuousState?.source,b=box.value.split(/[,，]/).map(s=>s.trim()===''?null:Number(s.trim()));
      if(!source||b.length!==4||!b.every(Number.isInteger)||b[0]<0||b[1]<0||b[0]>=b[2]||b[1]>=b[3]||b[2]>source.width||b[3]>source.height){message('请填写源图范围内的有效观察框');return;}
      if(!includes.value.trim()||!excludes.value.trim()){message('请说明本件包含与排除的内容');return;}
      const currentRow=values().rows.find(r=>r.id===row.id);
      workingObservations=workingObservations.filter(o=>o.componentId!==row.id);
      workingObservations.push({componentId:row.id,sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:b,includes:includes.value,excludes:excludes.value,evidence:'用户对照当前源图，明确确认本件边界及包含、排除内容',observationMethod:'actual-image-review',status:'observed',row:currentRow});
      workingAnnotations=workingAnnotations.filter(o=>o.componentId!==row.id);hint.textContent='已记录本次用户边界确认，请保存清单';const fields=componentFields[Number(row.id.slice(1))-1];if(fields?.statusNode)fields.statusNode.textContent='已确认边界 · 待保存清单';renderSourceMap();cache();
    });
    const draw=button('在源图上调整本件范围','component-draw-boundary-'+row.id,()=>{regionTarget={id:row.id,box,changed};regionStart=null;mapHint.textContent='正在调整 '+row.id+' · '+row.name+'：在源图上拖出范围，随后核对包含与排除内容。';sourceMap.style.cursor='crosshair';sourceMap.style.touchAction='none';sourceMap.scrollIntoView?.({block:'center'});});
    section.append(draw,field('源图像素范围（左、上、右、下）',box),field('包含内容',includes),field('排除内容',excludes),hint,confirm);node.append(section);
  }
  async function recheckSource(){return guarded(async target=>{
    if(!draft)throw new Error('请先取得当前清单');
    if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))))throw new Error('请先保存清单修订，再补充分析');
    const creation=getProject().stylePages?.creations.find(c=>c.pageId===target.pageId);
    if(creation){const response=await api(target.base+'/style-page-analysis',{creationId:creation.id,analysisRevision:crypto.randomUUID(),basePlanDigest:draft.digest,instructions:instructions.value.trim()});if(!current(target))return;active=response.request?.requestId??null;message('已提交当前正式风格清单的补充核验，0次图片调用；原清单与确认记录保留，等待结果核对');await poll();return;}
    const basis=draft.basis;
    if(pageSourceImage(getProject(),target.pageId)?.id!==basis.visualBasis?.referenceId)throw new Error('当前图片与已保存清单来源不同，请选择“分析当前图片”形成适用清单');
    const response=await api(target.base+'/continuous-analysis',{pageId:target.pageId,referenceIds:basis.references.map(r=>r.id),visualBasis:basis.visualBasis,analysisRevision:crypto.randomUUID(),instructions:analysisRecheckInstructions(instructions.value)});
    if(!current(target))return;active=response.requestId??null;message('已提交源图补充分析，0 次图片调用；待原请求返回后核对');await poll();
  });}
  function sourcePoint(event){const rect=sourceMap.getBoundingClientRect(),source=continuousState?.source;if(!source)return null;return [Math.max(0,Math.min(source.width,Math.round((event.clientX-rect.left)/(rect.right-rect.left)*source.width))),Math.max(0,Math.min(source.height,Math.round((event.clientY-rect.top)/(rect.bottom-rect.top)*source.height)))];}
  sourceMap.onpointerdown=event=>{if(!regionTarget)return;event.preventDefault();regionStart=sourcePoint(event);sourceMap.setPointerCapture?.(event.pointerId);};
  sourceMap.onpointerup=event=>{if(!regionTarget||!regionStart)return;event.preventDefault();const end=sourcePoint(event),start=regionStart,target=regionTarget;regionTarget=null;regionStart=null;sourceMap.style.cursor='';sourceMap.style.touchAction='';if(!end||end[0]===start[0]||end[1]===start[1]){message('请拖出有宽高的源图范围');return;}target.box.value=[Math.min(start[0],end[0]),Math.min(start[1],end[1]),Math.max(start[0],end[0]),Math.max(start[1],end[1])].join(', ');target.changed();mapHint.textContent='已记录 '+target.id+' 的源图划分，请核对包含与排除内容后确认；也可先保存待核验标注。';};
  sourceMap.onpointercancel=()=>{regionStart=null;regionTarget=null;sourceMap.style.cursor='';sourceMap.style.touchAction='';};
  function renderSourceMap(){
    sourceMap.replaceChildren();const source=continuousState?.source;if(!source)return;
    const image=el('img');image.src=base()+'/references/'+source.id;image.alt='当前清单对应的整体源图';sourceMap.append(image);
    for(const row of values().rows){const observation=workingObservations.find(o=>o.componentId===row.id),region=workingAnnotations.find(o=>o.componentId===row.id)??observation;if(!region?.referenceBBox)continue;
      const [l,t,r,b]=region.referenceBBox,marker=button(row.id+' · '+row.name,'source-region-'+row.id,()=>{const card=cards.querySelector('#component-card-'+row.id);card?.scrollIntoView?.({block:'nearest'});card?.focus?.();});
      marker.dataset.componentId=row.id;marker.className='component-source-region'+(observation?'':' pending');marker.style.left=(l/source.width*100)+'%';marker.style.top=(t/source.height*100)+'%';marker.style.width=((r-l)/source.width*100)+'%';marker.style.height=((b-t)/source.height*100)+'%';marker.setAttribute('aria-label',row.id+' '+row.name+'，定位组件卡片');sourceMap.append(marker);
    }
  }
  function renderOrdinary(){ordinary.replaceChildren();for(const item of values().ordinaryTexts??[])ordinary.append(el('p',`${item.content} · ${item.classification==='variable'?'独立数值':item.classification==='uncertain'?'待澄清':'固定文案'} · 独立可编辑文字层`));}
  function cache(){if(!projectId||focusTask||restoredProduction&&!canRestoreProduction(restoredProduction))return;renderOrdinary();try{if(formKey)localStorage.setItem(formKey,JSON.stringify({...values(),selectedComponentIds:selectedIds()}));const previous=JSON.parse(localStorage.getItem(inputKey())||'null'),productionDraft=scopeKey?{scopeKey,budget:productionBudget.value,stop:productionStop.value,members:Object.fromEntries([...memberBudgets].map(([id,n])=>[id,n.value]))}:previous?.productionDraft;localStorage.setItem(inputKey(),JSON.stringify({productionDraft,...(draft?{productionReview:productionReview()}:{}),instructions:instructions.value,instructionsTouched,analysisIntent:analysisIntent.value,analysisMode:batchSource.value,workflowStep:visibleStep,workflowDigest:draft?.digest??null}));}catch{}}
  function addComponent(row){
    const index=componentFields.length,id=`C${String(index+1).padStart(2,'0')}`,tr=el('tr'),fields={};
    const first=el('td'),choose=input('','checkbox');choose.checked=true;checkboxes.set(id,choose);choose.onchange=()=>{if(fields.cardChoice)fields.cardChoice.checked=choose.checked;if(fields.productionChoice)fields.productionChoice.checked=choose.checked;cache();review();};const choice=el('label');choice.append(choose,el('span',id));first.append(choice);
    first.append(button('移除',null,()=>changeMembers('remove',id)));tr.append(first);
    for(const key of ['name','description','outputType','englishName']){const td=el('td'),control=key==='description'?area(row[key]??'',4):key==='outputType'?select([['透明PNG','透明PNG'],['单图','单图']],row[key]):input(row[key]??'');control.oninput=()=>{if(fields.cardControls?.[key])fields.cardControls[key].value=control.value;invalidateObservation(id);cache();};fields[key]=control;td.append(control);tr.append(td);}
    componentFields.push(fields);body.append(tr);
  }
  function records(key,title,columns,items){
    const section=el(key==='ordinaryTexts'?'section':'details'),list=el('div'),rows=[];if(key!=='ordinaryTexts')section.dataset.disclosureKey='records:'+key;section.append(el(key==='ordinaryTexts'?'h3':'summary',title),list);
    const add=item=>{const node=el('div'),controls={},recordIndex=rows.length;const groupKey=key;node.className='plan-record';for(const [key,label,options] of columns){const value=Array.isArray(item[key])?item[key].join(','):item[key]??options?.[0][0]??'';const c=options?select(options,value):input(value);controls[key]=c;c.id='plan-'+groupKey+'-'+recordIndex+'-'+key;c.oninput=cache;node.append(field(label,c));}node.append(button('移除',null,()=>{rows.splice(rows.findIndex(r=>r.controls===controls),1);node.remove();cache();}));list.append(node);rows.push({controls,original:structuredClone(item),originalValues:Object.fromEntries(columns.map(([k])=>[k,controls[k].value]))});};
    section.append(button('添加记录','plan-add-'+key,()=>{add({});cache();}));textLists.append(section);for(const item of items)add(item);
    recordGroups[key]={values:()=>rows.map(({controls,original,originalValues})=>{
      const value=Object.fromEntries(columns.map(([k])=>[k,k==='componentIds'?controls[k].value.split(',').map(v=>v.trim()).filter(Boolean):controls[k].value]));
      if(key==='ordinaryTexts'&&columns.every(([k])=>controls[k].value===originalValues[k]))return {...structuredClone(original),...value};
      return value;
    })};
  }
  function edit(value){
    workingOrigins=structuredClone(value.componentOrigins??value.rows?.map(r=>({componentId:r.id,from:[r.id]}))??[]);regionTarget=null;regionStart=null;sourceMap.style.cursor='';sourceMap.style.touchAction='';workingObservations=structuredClone(value.observations??[]);workingAnnotations=structuredClone(value.annotations??[]);
    cards.replaceChildren();ordinary.replaceChildren();continuousViewKey=null;
    body.replaceChildren();textLists.replaceChildren();componentFields.length=0;checkboxes.clear();
    for(const row of value.rows??[])addComponent(row);
    records('ordinaryTexts','普通文字 · 独立可编辑层',[['content','完整文案'],['classification','分类',[['fixed','固定文案'],['variable','动态数值或文案'],['uncertain','待澄清']]],['owner','归属',[['独立文字层','独立文字层']]]],value.ordinaryTexts??[]);
    records('artworkTexts','艺术字 · 图片组件归属',[['componentId','组件编号'],['content','完整艺术字']],value.artworkTexts??[]);
    records('completions','简单补全 · 同图依据',[['componentId','组件编号'],['basis','具体依据与补全部位']],value.completions??[]);
    records('ambiguities','待澄清 · 仅暂停所列组件',[['componentIds','受影响编号（英文逗号分隔）'],['question','具体问题']],value.ambiguities??[]);
    visualNotes.textContent=value.visualNotes??'';visualDetails.hidden=!visualNotes.textContent;
    const blocked=new Set((value.ambiguities??[]).flatMap(item=>item.componentIds));for(const [id,c] of checkboxes)c.checked=Array.isArray(value.selectedComponentIds)?value.selectedComponentIds.includes(id):!blocked.has(id);
    review();if(continuousState?.draft&&continuousState.draft.digest===draft?.digest)renderContinuous(continuousState);
  }
  function restoreCachedTextMetadata(value){
    if(!draft||value.digest&&value.digest!==draft.digest||!Array.isArray(value.ordinaryTexts)||value.ordinaryTexts.length!==draft.ordinaryTexts.length)return value;
    return {...value,ordinaryTexts:value.ordinaryTexts.map((item,index)=>{
      const saved=draft.ordinaryTexts[index];
      return ['content','classification','owner'].every(key=>item[key]===saved[key])?{...structuredClone(saved),...item}:item;
    })};
  }
  function productionReview(){return {coverage:coverage.value,preservation:Object.fromEntries(Object.entries(preservationFields).map(([k,n])=>[k,n.value])),preservedLayerIds:restoredProduction?.productionReview?.preservedLayerIds??continuousState?.batch?.confirmation?.productionReview?.preservedLayerIds??(getPage()?.instances??[]).map(n=>n.id),textDependencies:[...dependencyFields].map(([textIndex,n])=>({textIndex,content:draft.ordinaryTexts[textIndex].content,kind:n.value===''?'unknown':n.value==='none'?'none':'component',...(n.value&&n.value!=='none'?{componentId:n.value}:{})}))};}
  const productionChanged='原制作草稿的界面、清单或制作范围已变化，请重新审阅当前设置。';
  const restoredBudgets=(input,ids)=>input.memberBudgets??allocateProductionBudgets(draft.rows,ids,input.maxCalls??0);
  function canRestoreProduction(input,replay=false){
    const state=continuousState;
    if(!draft||input.pageId!==pageId||input.listDigest!==draft.digest||state?.draft?.digest!==draft.digest||state.analysis?.isCurrentDraft===false)return false;
    if(!replay&&input.expectedPageDigest!==undefined&&input.expectedPageDigest!==state.pageDigest)return false;
    const ids=input.componentIds??draft.rows.map(row=>row.id);
    if(!state.scope||!Array.isArray(ids)||new Set(ids).size!==ids.length)return false;
    const scope=selectedProductionScope(state.scope,ids);
    if(!scope.members.length||scope.members.length+scope.blockedComponentIds.length!==ids.length)return false;
    if(replay)return !scope.newComponentIds.length;
    if(input.expectedScope!==undefined&&JSON.stringify(canonical(input.expectedScope))!==JSON.stringify(canonical(scope)))return false;
    const newIds=scope.newComponentIds,budgets=restoredBudgets(input,newIds);
    if(!Array.isArray(budgets)||budgets.length!==newIds.length||newIds.some(id=>!budgets.some(member=>member?.componentId===id&&Number.isInteger(member.maxCalls)&&member.maxCalls>0))||budgets.reduce((sum,member)=>sum+member.maxCalls,0)!==(input.maxCalls??0))return false;
    const review=input.productionReview;
    return !review||!!review.preservation&&Array.isArray(review.textDependencies)&&Array.isArray(review.preservedLayerIds);
  }
  function applyProductionSettings(settings){
    const review=settings.productionReview;
    if(review){
      coverage.value=review.coverage;
      for(const [key,node] of Object.entries(preservationFields))node.value=review.preservation[key];
      for(const [i,node] of dependencyFields){const dep=review.textDependencies[i];node.value=dep?.kind==='none'?'none':dep?.componentId??'';}
    }
    const ids=settings.componentIds??draft?.rows.map(row=>row.id)??[];
    for(const [id,node] of checkboxes)node.checked=ids.includes(id);
    scopeKey=null;reviewProduction();
    for(const [id,node] of memberBudgets)node.value=String(settings.memberBudgets?.find(member=>member.componentId===id)?.maxCalls??settings.maxCallsPerComponent??1);
    productionBudget.value=String([...memberBudgets.values()].reduce((sum,node)=>sum+Number(node.value),0));
    productionStop.value=settings.stopCondition??productionStop.value;
    continuousViewKey=null;if(continuousState)renderContinuous(continuousState);
    cache();
  }
  function review(){reviewProduction();}
  const memberControlKey=row=>JSON.stringify(canonical(['component',row,
    draft.componentOrigins?.find(origin=>origin.componentId===row.id)?.from??[row.id],
    draft.layout?.images?.find(item=>item.componentId===row.id)?.sourceBBox??draft.observations?.find(item=>item.componentId===row.id)?.referenceBBox??null]));
  const textControlKey=(text,index)=>JSON.stringify(canonical(['text',text,draft.layout?.texts?.find(item=>item.textIndex===index)?.placement??null]));
  function productionControlKey(node){
    for(let current=node;current;current=current.parentElement)if(current.dataset?.productionControlKey)return current.dataset.productionControlKey;
    return null;
  }
  const matchingTextControls=identity=>[...dependencyFields.values()].filter(node=>productionControlKey(node)===identity);
  function captureProductionFocus(node){
    if(activeRoot!==productionRoot||!node?.id||productionRoot.querySelector('#'+node.id)!==node)return null;
    const identity=productionControlKey(node),text=[...dependencyFields.values()].includes(node);
    return {id:node.id,text,identity:text&&matchingTextControls(identity).length!==1?null:identity};
  }
  function matchProductionFocus(previous){
    if(!previous?.identity)return null;
    if(previous.text){
      const matches=matchingTextControls(previous.identity);
      return matches.length===1?matches[0]:null;
    }
    const matching=productionRoot.querySelector('#'+previous.id);
    return productionControlKey(matching)===previous.identity?matching:null;
  }
  const historicalMember=member=>!!member&&(getProject().portableRecovery?.approvalIds?.includes(member.approvalId)||getProject().portableRecovery?.requestIds?.includes(member.requestId));
  function reviewProduction(){
    showStep();save.disabled=!draft||loading||readingScope;adopt.disabled=loading||readingScope||pendingAnalysis()||!(getProject().stylePages?.creations.some(c=>c.pageId===pageId)||pageSourceImage(getProject(),pageId));
    adopt.textContent=saveAnalysis?'保存本图分析设置并返回批次':'开始分析';
    if(saveAnalysis){adopt.disabled=loading||readingScope;adopt.textContent=analysisSettings.shared?'保存统一分析设置并返回批次':'保存本图分析设置并返回批次';}
    if(readingScope){create.disabled=true;return;}
    if(!draft||continuousState?.draft?.digest!==draft.digest){create.disabled=true;return;}
    if(continuousState.analysis?.isCurrentDraft===false){create.disabled=true;create.textContent='等待新分析 · 保留已有成果';save.disabled=true;productionScope.textContent=continuousState.analysis.message;return;}
    const selected=selectedIds(),scope=continuousState.scope??{},newIds=(scope.newComponentIds??[]).filter(id=>selected.includes(id)),members=(scope.members??[]).filter(m=>selected.includes(m.componentId)),blocked=new Set(scope.blockedComponentIds??[]);
    const nextKey=JSON.stringify({digest:draft.digest,newIds,members:members.map(m=>({id:m.componentId,approvalId:m.approvalId,maxCalls:m.maxCalls})),selected});
    if(nextKey!==scopeKey){scopeKey=nextKey;let saved;try{saved=JSON.parse(localStorage.getItem(inputKey())||'null')?.productionDraft;}catch{}productionBudget.value=saved?.scopeKey===scopeKey?saved.budget:String(newIds.length?Math.max(newIds.length,selected.length===draft.rows.length?scope.maxNewCalls??newIds.length:newIds.length):0);if(saved?.scopeKey===scopeKey)productionStop.value=saved.stop;
      memberBudgetFields.replaceChildren();memberBudgets.clear();for(const id of newIds){const row=draft.rows.find(r=>r.id===id),observed=continuousState.cards.find(c=>c.componentId===id)?.observation,cap=input(saved?.scopeKey===scopeKey?saved.members?.[id]??'1':'1','number');cap.id='continuous-member-budget-'+id;cap.dataset.productionControlKey=memberControlKey(row);cap.min=1;cap.max=row.outputType==='单图'?4:6;cap.oninput=()=>{productionBudget.value=String([...memberBudgets.values()].reduce((n,v)=>n+Number(v.value),0));cache();reviewProduction();};memberBudgets.set(id,cap);memberBudgetFields.append(field(`${id} ${row.name} · ${row.outputType} · 本件最多调用次数`,cap),el('p',`${row.description}；源图范围 [${observed?.referenceBBox?.join(', ')??'待核验'}]；包含：${boundary(observed?.includes)}；排除：${boundary(observed?.excludes)}。`));}if(draft.ordinaryTexts.length)memberBudgetFields.append(el('p',`独立可编辑文字：${draft.ordinaryTexts.map(t=>t.content).join('、')}。`));
    }
    productionBudget.disabled=!newIds.length;
    const omitted=draft.rows.filter(r=>!members.some(m=>m.componentId===r.id)),missingDependencies=[...dependencyFields].filter(([,n])=>!n.value||n.value!=='none'&&!members.some(m=>m.componentId===n.value));
    coverageSummary.textContent=`${coverage.value==='full'?'完整界面':'部分成员'}；实际制作或复用 ${members.map(m=>m.componentId).join('、')||'暂无'}；未制作：${omitted.map(r=>r.id+' '+r.name).join('、')||'清单成员均已纳入'}。${missingDependencies.map(([i,n])=>`文字“${draft.ordinaryTexts[i].content}”的底板${n.value?' '+n.value+' 未制作':'待核对'}`).join('；')}。范围外沿用当前独立图层；生成提示词不构成精确保留证明。`;
    preservationStatus.textContent=(continuousState.productionReview?.status==='failed'?'保留检查未通过：':'')+(continuousState.productionReview?.issues?.join('；')||'保留图层、文字、数值和蒙层需对照实际画布与输出审核；单件合格与整屏合格分别记录。');
    const allReuse=members.length===selected.length&&members.every(m=>m.kind==='qualified-version');
    const originalTotal=members.reduce((n,m)=>n+(m.maxCalls??0),0),allQualified=selected.length>0&&selected.every(id=>continuousState.cards.some(c=>c.componentId===id&&c.versionId&&c.instanceId));
    productionScope.textContent=`工程 ${getProject().name}；组件制作聊天 ${getProject().conversationBindings?.editing?.current?.title??'待准备'}；当前页 ${getPage().name}；清单版本 ${draft.version}；范围：${selected.map(id=>{const member=members.find(m=>m.componentId===id);return `${id} ${draft.rows.find(r=>r.id===id)?.name??''} · ${blocked.has(id)?'观察或内容待澄清，仅此项暂停':newIds.includes(id)?`新增制作范围，最多${memberBudgets.get(id)?.value??1}次`:member?.kind==='qualified-version'?'已选择具体合格素材，0次新增调用':continuousState.cards.some(c=>c.componentId===id&&c.versionId)?'已有合格成果，零新增调用':`沿用原批准${member?.remainingCalls!==undefined&&member.remainingCalls!==null?'，剩余'+member.remainingCalls+'次':''}`}`;}).join('；')}。首次全部合格 ${newIds.length} 次；原范围已分配上限 ${originalTotal} 次；本次新增上限 ${Number(productionBudget.value)} 次。合格图片入库与版本保存、图片与普通文字装配、工程保存均属于本批成果操作。原范围恢复沿用原业务确认；平台审批独立生效。`;
    productionRoute.textContent=allReuse&&!allQualified?'仅装配已选择的具体合格素材，0次新增调用；布局须按实际交付主体独立观察并登记。':allQualified?'当前范围已有合格成果，本次仅查看，0次新增调用。':newIds.length?'新增范围采用透明优先；已有成员沿用各自原批准。具体阶段与回退限制见详情。':members.length?'沿用原批准的制作约束与剩余额度；具体路线与停止条件见详情。':'所选成员待补充实际观察；制作路线尚待核对。';
    routeEvidence.replaceChildren();for(const member of members){const receipt=getProject().referencePlanning.approvals.find(a=>a.id===member.approvalId);if(receipt)routeEvidence.append(el('p',`${member.componentId} · 原路线 ${receipt.route}；本件原分配 ${member.maxCalls} 次；停止条件：${receipt.stopCondition}`));}if(newIds.length)routeEvidence.append(el('p',`新增 ${newIds.join('、')} · 透明优先；阶段与回退受新增批准、每件调用上限和原冻结契约共同限制。`));
    routeDetails.hidden=!(members.length||newIds.length);newBudgetField.hidden=!newIds.length;newStopField.hidden=!newIds.length;productionConfirmation.hidden=!newIds.length;
    create.textContent=allQualified?`查看已有成果 · ${selected.length}件图片 · 0次新增调用`:newIds.length?`生成可编辑图层 · ${selected.length}件图片 · 最多${Number(productionBudget.value)}次新增调用`:allReuse?`装配已有素材 · ${selected.length}件图片 · 0次新增调用`:`${members.length?'继续原任务':'查看待补充项'} · ${selected.length}件图片 · 0次新增调用`;
    if(saveProduction){create.textContent='保存本图制作设置并返回总览';productionConfirmation.hidden=true;}
    create.disabled=loading||!selected.length||coverage.value==='full'&&(omitted.length>0||missingDependencies.length>0);
    if(members.some(historicalMember)){
      productionScope.textContent=productionScope.textContent.replaceAll('沿用原批准','原工程历史批准').replace('原范围恢复沿用原业务确认；平台审批独立生效。','历史批准与余额供核对，副本不继承原请求、批准与预算的执行权。');
      productionRoute.textContent='历史范围只读；副本不继承原工程执行权。请回原工程核对原任务；副本新制作须保存当前清单并另行确认新范围与预算。';
      create.textContent=`历史范围只读 · ${selected.length}件图片`;create.disabled=true;
    }
  }
  const stateLabels={candidate:'合格候选待比较采用',conflict:'合格候选与当前编辑冲突',adopted:'合格候选已采用',permission_consumed:'实际调用已领取，等待原返回',stage_done:'中间图已审核，等待透明化',delivered:'单件已审核交付，等待入库',infrastructure_timeout:'工具等待超时，保留原调用待核对',paused:'已暂停新增调用',blocked_undispatched:'原请求已核实未派发，当前阻塞',queued:'排队中',running:'制作中',dispatched:'制作中',prepared:'已观察，等待制作',saved_pending_review:'原返回已保存，待实际审核',needs_targeted_review:'待针对性实际审核',awaiting_review:'待实际审核',awaiting_delivery:'待入库',awaiting_observation:'观察边界待补充',missing_observation:'观察边界待补充',awaiting_clarification:'内容边界待澄清',applied:'已入库',complete:'已完成',completed:'已完成',unknown:'原请求结果待核实',reconcile:'正在核对原请求',failed:'制作失败',budget_exhausted:'批准额度已用完',approved_limit_reached:'批准额度已用完',ended_with_missing:'已停止，仍有缺件',rejected_content:'内容审核未通过',missing:'缺件',pending:'待制作',ready:'待制作',not_started:'待制作'};
  const boundary=value=>Array.isArray(value)?value.join('、'):value||'未记录';
  function renderContinuous(value){
    const focused=document.activeElement;
    const previous=captureProductionFocus(focused);
    const result=preserveDetails(activeRoot,projectId+':'+pageId,()=>renderContinuousContent(value));
    if(previous&&!focused.isConnected&&(document.activeElement===focused||document.activeElement===document.body)){
      const target=matchProductionFocus(previous);
      (target&&!target.disabled?target:coverage).focus({preventScroll:true});
    }
    return result;
  }
  function renderContinuousContent(value){
    if(value.pageId!==pageId||!draft||value.draft?.digest!==draft.digest)return;
    continuousState=value;
    const dependencyKey=projectId+':'+pageId+':'+draft.digest;
    if(dependencies.dataset.key!==dependencyKey){dependencies.dataset.key=dependencyKey;dependencies.replaceChildren();dependencyFields.clear();let saved;try{const stored=JSON.parse(localStorage.getItem(inputKey())||'null');if(stored?.workflowDigest===draft.digest)saved=stored.productionReview;}catch{}const frozen=value.batch?.confirmation?.productionReview??saved;coverage.value=frozen?.coverage??'partial';for(const [k,n]of Object.entries(preservationFields))n.value=frozen?.preservation?.[k]??n.defaultValue;for(const [i,t]of draft.ordinaryTexts.entries()){const n=select([['','底板待核对'],['none','明确无需底板'],...draft.rows.map(r=>[r.id,r.id+' '+r.name])]);n.id='continuous-text-dependency-'+i;n.dataset.productionControlKey=textControlKey(t,i);const dep=frozen?.textDependencies?.[i];n.value=dep?.kind==='none'?'none':dep?.componentId??'';n.onchange=()=>{cache();reviewProduction();};dependencyFields.set(i,n);dependencies.append(field(`文字“${t.content}”的底板依赖`,n));}}
    const qualified=(value.cards??[]).filter(c=>c.versionId||c.instanceId||c.qualified).length;
    const assemblyIssues=value.assembly?.status==='complete'?[]:[...(value.batch?.deliveryObservationConflicts??[]),...(value.batch?.automaticAssemblyError?[value.batch.automaticAssemblyError]:[])];
    progress.textContent=`当前页面：${qualified} / ${draft.rows.length} 件图片已有合格成果${value.assembly?.status==='complete'?' · 布局已确认，可返回画布继续编辑':qualified&&!value.batch?.plans?.length?' · 待实际观察交付主体并登记布局':' · 保留已完成图层，继续处理其余组件'}。${assemblyIssues.length?'部分布局待核对，已保留当前成果。':''}`;
    if(value.scope?.members.some(historicalMember))progress.textContent=`历史记录 · 原工程：${qualified} / ${draft.rows.length} 件图片已有合格成果；副本保留素材与记录，不继承原任务执行权。`;
    if(value.analysis?.isCurrentDraft===false)progress.textContent=value.analysis.message+` 旧范围保留 ${qualified} / ${draft.rows.length} 件合格图片，可返回画布编辑。`;
    assemblyDetails.hidden=!assemblyIssues.length;assemblyNotes.replaceChildren();for(const issue of assemblyIssues)assemblyNotes.append(el('p',issue));
    const nextViewKey=JSON.stringify({draft:draft.digest,cards:value.cards,source:value.source,ordinaryTexts:value.ordinaryTexts,reuseCandidates:value.reuseCandidates,pageDigest:value.pageDigest,batchId:value.batch?.id});
    if(nextViewKey===continuousViewKey){reviewProduction();return;}continuousViewKey=nextViewKey;cards.replaceChildren();ordinary.replaceChildren();productionMembers.replaceChildren();renderSourceMap();
    for(const [index,row]of values().rows.entries()){
      const originalItem=value.cards?.find(c=>c.componentId===row.id),sameRow=JSON.stringify(originalItem?.row)===JSON.stringify(row),item={...(sameRow?originalItem:{}),componentId:row.id,row,status:sameRow?originalItem.status:'awaiting_observation',observation:workingObservations.find(o=>o.componentId===row.id)};
      const node=el('article');node.className='continuous-component';node.dataset.id=item.componentId;node.id='component-card-'+row.id;node.tabIndex=-1;
      const choose=input('','checkbox'),original=checkboxes.get(item.componentId);choose.checked=original?.checked??true;choose.onchange=()=>{if(original)original.checked=choose.checked;const f=componentFields[index];if(f?.productionChoice)f.productionChoice.checked=choose.checked;cache();review();};
      const title=el('label',`${item.componentId} · ${row.name}`);title.append(choose);node.append(title);
      const observation=item.observation,box=observation?.referenceBBox,caption=el('p');caption.className='observation-caption';
      if(box&&value.source){
        const [left,top,right,bottom]=box,scale=Math.min(180/(right-left),120/(bottom-top)),frame=el('div'),image=el('img');frame.className='observation-crop';
        frame.style.width=`${(right-left)*scale}px`;frame.style.height=`${(bottom-top)*scale}px`;
        image.alt=`${row.name} · 源图观察区域`;image.src=`${base()}/references/${value.source.id}`;
        image.style.width=`${value.source.width*scale}px`;image.style.height=`${value.source.height*scale}px`;image.style.left=`${-left*scale}px`;image.style.top=`${-top*scale}px`;frame.append(image);node.append(frame);
        caption.textContent='源图观察区域 · 参考原图裁区';
      }else caption.textContent='观察边界待补充 · 仅此组件等待实际观察';
      node.append(caption);const borders=el('p',`包含：${boundary(observation?.includes)}；排除：${boundary(observation?.excludes)}。`);borders.className='observation-boundary';node.append(borders);
      if(observation){const evidence=el('details');evidence.dataset.disclosureKey='observation:'+draft.digest+':'+item.componentId;evidence.className='observation-details';evidence.append(el('summary','源图坐标与观察依据'));if(box)evidence.append(el('p',`源图观察范围 [${box.join(', ')}]`));if(observation.evidence)evidence.append(el('p',`观察依据：${boundary(observation.evidence)}`));node.append(evidence);}
      const actual=!!(item.versionId||item.instanceId||item.qualified),member=value.scope?.members?.find(m=>m.componentId===item.componentId),atLimit=member?.remainingCalls===0&&['budget_exhausted','rejected_content','ended_with_missing','failed','needs_targeted_review'].includes(item.status),statusText=actual?'已有合格独立素材':atLimit?'已停止：批准额度已用完，当前缺件保留':stateLabels[item.status]??item.status??'待制作';const statusNode=el('p',`${statusText}${item.instanceId?' · 已在画布中':''}`);node.append(statusNode);if(componentFields[index]){componentFields[index].statusNode=statusNode;componentFields[index].originalStatus=statusNode.textContent;}
      if(historicalMember(member)){statusNode.textContent='历史记录 · 原工程：'+statusNode.textContent;if(componentFields[index])componentFields[index].originalStatus=statusNode.textContent;}
      if(item.versionId){const link=el('a','查看合格原始 PNG');link.href=`${base()}/assets/${item.versionId}`;link.target='_blank';link.rel='noopener';node.append(link);}
      for(const text of draft.artworkTexts??[])if(text.componentId===item.componentId)node.append(el('p',`艺术字：${text.content} · 归属本图片组件`));
      const fields=componentFields[index];if(fields){fields.cardChoice=choose;fields.cardTitle=title;fields.cardControls={};for(const key of ['name','description','outputType','englishName']){const control=key==='description'?area(fields[key].value,3):key==='outputType'?select([['透明PNG','透明PNG'],['单图','单图']],fields[key].value):input(fields[key].value);control.id='component-'+key+'-'+row.id;control.oninput=()=>{fields[key].value=control.value;invalidateObservation(row.id);cache();};fields.cardControls[key]=control;node.append(field({name:'组件名称',description:'内容边界说明',outputType:'输出类型',englishName:'素材英文名'}[key],control));}}
      editBoundary(node,row,item);
      const actions=el('div');actions.append(button('删除本件','component-remove-'+row.id,()=>changeMembers('remove',row.id)),button('拆成两件','component-split-'+row.id,()=>changeMembers('split',row.id)));node.append(actions);
      const productionCard=el('article'),memberChoice=input('','checkbox');memberChoice.checked=original?.checked??true;
      productionCard.dataset.productionControlKey=memberControlKey(row);
      memberChoice.id='production-member-'+row.id;
      memberChoice.onchange=()=>{if(original)original.checked=memberChoice.checked;choose.checked=memberChoice.checked;cache();review();};
      if(fields)fields.productionChoice=memberChoice;
      productionCard.append(field(row.id+' · '+row.name,memberChoice),el('p',statusNode.textContent));productionMembers.append(productionCard);
      const reuseCandidates=item.reuseCandidates??[];
      if(reuseCandidates.length){
        const box=el('details'),list=select([['','请选择具体合格素材版本'],...reuseCandidates.map(v=>[v.versionId,`${v.name} · ${v.sourcePageName} · 版本 ${v.versionId.slice(0,8)}`])]),preview=el('img'),provenance=el('p'),evidence=area('',3),key=`layerscene-reuse-${projectId}-${pageId}-${draft.digest}-${item.componentId}`;
        box.dataset.disclosureKey='reuse:'+draft.digest+':'+item.componentId;box.append(el('summary','选择已有合格素材 · 0次新增调用'));list.id=`continuous-reuse-version-${item.componentId}`;preview.id=`continuous-reuse-preview-${item.componentId}`;preview.style.maxWidth='180px';preview.style.maxHeight='120px';preview.alt='所选具体合格原图';evidence.id=`continuous-reuse-assessment-${item.componentId}`;evidence.maxLength=4000;
        let saved;try{saved=JSON.parse(localStorage.getItem(key)||'null');}catch{}
        list.value=saved?.versionId??item.reuse?.versionId??'';evidence.value=saved?.assessment??item.reuse?.assessment??'';
        const persist=()=>localStorage.setItem(key,JSON.stringify({versionId:list.value,assessment:evidence.value}));
        const show=()=>{const candidate=reuseCandidates.find(v=>v.versionId===list.value);preview.hidden=!candidate;if(candidate){preview.src=`${base()}/assets/${candidate.versionId}`;provenance.textContent=`${candidate.compatibility} 来源：${candidate.sourcePageName} · ${candidate.name} · ${candidate.width} × ${candidate.height}；原规格：${candidate.sourceSpecification?.description??''}`;}else provenance.textContent='逐件对照实际原图与目标边界后选择；同名不能证明适用。';};
        list.oninput=()=>{persist();show();};evidence.oninput=persist;show();
        const saveReuse=button('保存本件复用选择 · 0次新增调用',`continuous-reuse-save-${item.componentId}`,()=>guarded(async target=>{
          if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))))throw new Error('请先保存组件清单修订，再选择适用素材');
          const candidate=reuseCandidates.find(v=>v.versionId===list.value);if(!candidate)throw new Error('请选择具体合格素材版本');
          const result=await api(`${target.base}/continuous-reuse`,{pageId:target.pageId,listDigest:draft.digest,pageDigest:value.pageDigest,componentId:item.componentId,sourceComponentId:candidate.sourceComponentId,versionId:candidate.versionId,sha256:candidate.sha256,...(evidence.value.trim()?{assessment:evidence.value}:{})});
          if(!current(target))return;localStorage.removeItem(key);acceptProject(result.project);render(result.project);renderContinuous(result.state);message('本件已选择具体合格素材，0次新增调用；待实际观察交付主体并登记布局。');
        }));
        const clearReuse=button('选择新制作',`continuous-reuse-clear-${item.componentId}`,()=>guarded(async target=>{const result=await api(`${target.base}/continuous-reuse`,{pageId:target.pageId,listDigest:draft.digest,pageDigest:value.pageDigest,componentId:item.componentId,versionId:null});if(!current(target))return;localStorage.removeItem(key);acceptProject(result.project);render(result.project);continuousViewKey=null;renderContinuous(result.state);}));
        const frozen=value.batch?.listDigest===(value.listDigest??draft.digest)&&value.batch.members.some(m=>m.componentId===item.componentId);saveReuse.disabled=!!frozen;clearReuse.disabled=!!frozen;
        box.append(field('具体素材版本',list),preview,provenance,field('补充复用说明（可选）',evidence),el('p','选用即沿用预览中的原版造型、内容、颜色、材质及状态；普通文字保持独立，新增调用为0。'),saveReuse,clearReuse);productionCard.append(box);if(item.reuseError)productionCard.append(el('p',`${item.componentId} · ${item.reuseError}`));
      }
      cards.append(node);
    }
    renderOrdinary();
    reviewProduction();
  }
  async function loadContinuous(target=freeze()){
    const value=await api(`${target.base}/continuous-state/${target.pageId}`);if(!current(target))return;
    if(value.pageId!==target.pageId)throw new Error('组件状态与当前界面不符，请核对后重新读取');
    readingScope=false;continuousState=value;renderContinuous(value);reviewProduction();locateOriginal();
    if(!draft){const request=getProject().referencePlanning?.requests.filter(r=>r.context?.pageId===pageId&&belongsToCurrentVersion(getProject(),pageId,r.context)).at(-1);progress.textContent=request?analysisFeedback(request):pageSourceImage(getProject(),pageId)?'当前图片已就绪，尚未开始组件分析。':'';}
  }
  function render(p,force=false){preserveDetails(activeRoot,projectId+':'+pageId,()=>renderContent(p,force));locateOriginal(p);onState?.();}
  function renderContent(p,force=false){
    if(p.id!==projectId||getProject()?.id!==projectId||getPage()?.id!==pageId)return;
    const plan=p.referencePlanning??{references:[],requests:[],versions:[],approvals:[]};
    if(force){
      let stored;try{stored=JSON.parse(localStorage.getItem(inputKey())||(p.pages[0].id===pageId?localStorage.getItem(`layerscene-plan-input-${projectId}`):null)||'null');}catch{}
      instructionsTouched=stored?.instructionsTouched===true;
      instructions.value=!instructionsTouched&&legacyDefaultInstructions.has(stored?.instructions)?'':stored?.instructions??'';
      analysisIntent.value=stored?.analysisIntent??'current';
      batchSource.value=stored?.analysisMode??analysisSettings?.mode??'original';
    }
    const currentSource=pageSourceImage(p,pageId);
    imageDialogue.hidden=currentSource?.kind!=='reference'||!!saveAnalysis;
    sourceSummary.textContent=currentSource?'当前图片：'+currentSource.name+'。原图显示在主工作区，点击开始分析即可；有特殊拆分要求时再补充。':'当前页面尚未绑定图片，请在主工作区选择原图后开始分析。';
    const styleCreation=p.stylePages?.creations.find(c=>c.pageId===pageId);if(styleCreation&&!saveAnalysis)sourceSummary.textContent=`正式风格：${styleCreation.style.name}；当前冻结内容：${styleCreation.content}。原图、完整预览及实际组件清单分别核对。`;renderBatchSource();
    const currentDraft=pageDraft(p,pageId);
    const selectedPageDraft=currentDraft?.basis.kind==='image-component-analysis'?currentDraft:stylePageDraft(p,pageId)??currentDraft;
    if(force||draft?.digest!==selectedPageDraft?.digest||styleCreation&&(draft?.basis.visualBasis?.referenceId!==selectedPageDraft?.basis.visualBasis?.referenceId||draft?.reviewDigest!==selectedPageDraft?.reviewDigest)){draft=selectedPageDraft??null;formKey=draft?`layerscene-plan-edit-${projectId}-${pageId}-${draft.digest}${styleCreation?'-'+(draft.basis.visualBasis?.referenceId??'pending')+'-'+(draft.reviewDigest??'draft'):''}`:null;let value=draft;try{value=JSON.parse(localStorage.getItem(formKey)||'null')??draft;}catch{}edit(restoreCachedTextMetadata(value??{}));
      let stored;try{stored=force?JSON.parse(localStorage.getItem(inputKey())||'null'):null;}catch{}
      visibleStep=stored?.workflowDigest===(draft?.digest??null)&&stepNodes[stored.workflowStep]&&(draft||stored.workflowStep==='source')?stored.workflowStep:draft?'result':'source';
    }
    showStep();
    if(draft){draftLabel.textContent=`页面：${p.pages.find(page=>page.id===draft.basis.pageId)?.name} · 清单版本 ${draft.version} · ${draft.rows.length} 件图片。草稿、确认与生成分别记录。`;
      const markdown=['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...draft.rows.map(row=>`| ${row.id} | ${row.name} | ${row.description} | ${row.outputType} | ${row.englishName} |`)].join('\n')+'\n';download.href='data:text/markdown;charset=utf-8,'+encodeURIComponent(markdown);download.download=`组件清单-v${draft.version}.md`;
    }
    const latestAnalysis=plan.requests.filter(r=>r.context?.pageId===pageId&&belongsToCurrentVersion(p,pageId,r.context)).at(-1);
    const nextFeedbackKey=JSON.stringify(latestAnalysis);
    if(nextFeedbackKey!==feedbackKey){feedbackKey=nextFeedbackKey;currentAnalysis.replaceChildren();currentAnalysis.hidden=!latestAnalysis;
    if(latestAnalysis){
      currentAnalysis.append(el('h2','当前分析状态'),el('p',analysisFeedback(latestAnalysis)));
      currentAnalysis.setAttribute('role',latestAnalysis.status==='unknown'||analysisResultIssue(latestAnalysis)?'alert':'status');
      if(!p.portableRecovery?.requestIds?.includes(latestAnalysis.requestId)){
        const target=freeze();
        currentAnalysis.append(originalTaskActions({api,base:target.base,stage:'analysis',requestId:latestAnalysis.requestId,prefix:'planning-original',
          isCurrent:()=>current(target),refresh:()=>poll(true),onCloseAnalysis:onCloseAnalysis&&(()=>onCloseAnalysis(target.projectId,latestAnalysis,async p=>{
            if(current(target)){acceptProject(p);await poll(true);}
          }))}));
      }
    }}
    historyList.replaceChildren();for(const request of [...plan.requests].reverse()){const entry=el('details'),s=el('summary',`${analysisResultIssue(request)||labels[request.status]||request.status} · ${request.text}`);entry.id='planning-request-'+request.requestId;entry.tabIndex=-1;entry.dataset.disclosureKey='request:'+request.requestId;entry.append(s,el('p',analysisFeedback(request)),el('p',request.application?.message??request.error??'原请求已保存，状态可核对。'),el('p',`请求 ${request.requestId}；参考 ${(request.context?.references??[]).map(r=>`${r.name}（${r.role}）`).join('、')}`));historyList.append(entry);}
    for(const version of [...plan.versions].reverse()){const entry=el('details');entry.id='planning-version-'+version.digest;entry.dataset.disclosureKey='plan:'+version.digest;entry.append(el('summary',`清单版本 ${version.version} · ${version.rows.length} 件 · ${version.digest.slice(0,16)}`));for(const row of version.rows)entry.append(el('p',`${row.id} ${row.name} / ${row.outputType} / ${row.englishName}：${row.description}`));historyList.append(entry);}
    for(const item of [...plan.approvals].reverse())historyList.append(el('p',`确认版本 ${item.version} · ${item.componentIds.join('、')} · ${item.route} · 最多 ${item.maxCalls} 次 · ${item.stopCondition} · ${item.actor==='agent-validation'?'代理验收':'用户'} / ${item.purpose==='validation'?'验收样本':'项目制作'} · ${item.digest.slice(0,16)}`));
    const latest=plan.requests.filter(r=>r.context?.pageId===pageId&&belongsToCurrentVersion(p,pageId,r.context)).at(-1);if(latest&&!['completed','failed','closed'].includes(latest.status))active=latest.requestId;
    if(analysisResultIssue(latest))message(analysisResultIssue(latest));
    review();
  }
  async function read(path,payload,connection=binding){if(conversations)return conversations.bridge('/api/planning-codex',path,payload);const response=await fetch(`/api/planning-codex${path}`,{method:payload===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':connection.sessionToken},body:payload===undefined?undefined:JSON.stringify(payload)});const v=await response.json();if(!response.ok)throw new Error(v.error);return v;}
  function locateOriginal(p=getProject()){
    if(!focusTask)return;const plan=p.referencePlanning??{},request=plan.requests?.find(r=>r.requestId===focusTask.requestId);
    for(const node of [...Object.values(stepNodes),steps,progress])node.hidden=true;
    for(const node of [adopt,save,create])node.disabled=true;
    currentAnalysis.hidden=false;currentAnalysis.replaceChildren(el('h2','原分析请求'),el('p',`原请求 ${focusTask.requestId} · ${request?.text??'记录待核对'}`),el('p',request?analysisFeedback(request):'原分析记录与返回待核对'));
    history.open=true;for(const version of plan.versions??[])if(version.basis?.requestId===focusTask.requestId||request?.context?.inputDigest&&version.basis?.inputDigest===request.context.inputDigest){const entry=historyList.querySelector?.('#planning-version-'+version.digest);if(entry)entry.open=true;}
    const entry=historyList.querySelector?.('#planning-request-'+focusTask.requestId);if(entry){entry.open=true;if(!focusLocated){entry.scrollIntoView?.({block:'start'});entry.focus?.();focusLocated=true;}}
    message('只读查看原分析请求与历史清单。');
  }
  function pendingAnalysis(){
    const p=getProject();
    const latest=p.referencePlanning?.requests.findLast(r=>r.context?.pageId===pageId&&belongsToCurrentVersion(p,pageId,r.context));
    return !!latest&&!p.portableRecovery?.requestIds?.includes(latest.requestId)&&!['completed','failed','closed'].includes(latest.status);
  }
  async function adoptSource(){return guarded(async target=>{
    const creation=getProject().stylePages?.creations.find(c=>c.pageId===target.pageId);if(creation){const response=await api(target.base+'/style-page-analysis',{creationId:creation.id,instructions:instructions.value.trim()});if(!current(target))return;acceptProject(response.project);render(response.project);await poll();return;}
    const source=pageSourceImage(getProject(),target.pageId);if(!source)throw new Error('当前页面尚未绑定图片，请在主工作区选择原图后开始分析');
    let referenceId=source.id;
    if(source.kind==='asset'){
      const p=await api(target.base+'/references',{pageId:target.pageId,name:source.name,role:'structure',versionId:source.id});
      if(!current(target))return;acceptProject(p);referenceId=p.referencePlanning.references.at(-1).id;
    }
    const referenceIds=[referenceId];
    const payload={pageId:target.pageId,referenceIds,visualBasis:{mode:'uploaded',referenceId},...(instructions.value.trim()?{instructions:instructions.value.trim()}:{})};
    cache();const response=await api(`${target.base}/continuous-analysis`,payload);if(!current(target))return;
    active=response.requestId??null;if(response.project){acceptProject(response.project);render(response.project);}
    message(response.reused?'已复用当前视觉依据的分析记录，继续原请求。':'已采用视觉依据并提交实际组件分析；组件制作额度将在清单就绪后确认。');
    await poll();
  });}
  function renderBatchSource(){batchSource.children[0].textContent=analysisSettings?.pageScope?'当前界面图片':'导入原图';batchSourceField.hidden=!saveAnalysis;const selected=analysisSettings?.sources?.[batchSource.value];batchPreview.hidden=!saveAnalysis||!selected?.referenceId;if(saveAnalysis){sourceSummary.textContent=`${analysisSettings.shared?'统一分析设置（当前图预览）':'本图分析设置'} · ${selected?.name??'来源待补齐'}。保存后从批次唯一开始分析动作提交；清单修订仍保存到当前图项。`;if(selected?.referenceId){batchPreview.src=base()+(selected.kind==='asset'?'/assets/':'/references/')+selected.referenceId;batchPreview.alt='批次分析来源预览：'+selected.name;}}}
  async function saveAnalysisSettings(){return guarded(async target=>{
    if(analysisIntent.value==='recheck'&&!analysisSettings.shared){if(!draft)throw new Error('请先取得当前清单');if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))))throw new Error('请先保存清单修订，再补充分析');if(analysisSettings.sources?.[batchSource.value]?.referenceId!==draft.basis.visualBasis?.referenceId)throw new Error('所选图片与已保存清单来源不同，请选择“分析当前图片”形成适用清单');}
    cache();await saveAnalysis({mode:batchSource.value,intent:analysisIntent.value,instructions:instructions.value.trim(),...(analysisIntent.value==='recheck'&&!analysisSettings.shared?{listDigest:draft.digest}:{})},()=>current(target));
  });}
  async function poll(explicit=false){clearTimeout(timer);if(!projectId||activeRoot.hidden)return;const ownSession=session,ownBase=base(),target=freeze();
    if(!binding){try{binding=await api('/api/planning-codex/binding');}catch(error){if(current(target))message(`连接失败：${error.message}`);return;}}
    if(ownSession!==session||activeRoot.hidden)return;
    if(active){try{const r=await read(`/requests/${encodeURIComponent(active)}`);if(ownSession!==session||activeRoot.hidden)return;message(analysisResultIssue(r)||r.application?.message||(r.status==='unknown'?'分析结果待核实，可在当前分析状态核对。':labels[r.status]??r.status));if(['completed','failed','closed'].includes(r.status))active=null;}catch(error){if(current(target))message('暂时无法确认原分析结果，可在当前分析状态核对。');}}
    try{const p=await api(ownBase);if(ownSession!==session||activeRoot.hidden)return;if(getProject()?.id===p.id){acceptProject(p);render(p);}if(explicit&&!active&&!analysisResultIssue(p.referencePlanning?.requests.filter(r=>r.context?.pageId===pageId&&belongsToCurrentVersion(p,pageId,r.context)).at(-1)))message('已核对当前工程；可查看历史记录及修订清单。');}catch(error){if(current(target))message(`读取工程失败：${error.message}`);}
    if(current(target)){try{await loadContinuous(target);}catch(error){if(current(target))progress.textContent=`连续状态暂不可读：${error.message}。清单与已保存图层保留。`;}if(current(target)){locateOriginal();timer=setTimeout(poll,1500);}}
  }
  async function createLayers(){return guarded(async target=>{
    if(!draft||continuousState?.draft?.digest!==draft.digest)throw new Error('请先读取当前清单状态');
    if(continuousState.analysis?.isCurrentDraft===false)throw new Error('新分析尚未形成适用清单，请先核对原分析；旧范围成果仍可编辑');
    if(restoredProduction&&!canRestoreProduction(restoredProduction))throw new Error(productionChanged);
    if(continuousState.scope?.members?.some(m=>selectedIds().includes(m.componentId)&&historicalMember(m)))throw new Error('历史范围只读；副本不继承原工程执行权，请回原工程核对原任务');
    if(saveProduction){if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))))throw new Error('存在尚未保存的组件修订，请先保存清单');cache();await saveProduction({componentIds:selectedIds(),productionReview:productionReview(),memberBudgets:[...memberBudgets].map(([componentId,n])=>({componentId,maxCalls:Number(n.value)})),stopCondition:productionStop.value},()=>current(target));return;}
    const selected=selectedIds();if(selected.length&&selected.every(id=>continuousState.cards.some(c=>c.componentId===id&&c.versionId&&c.instanceId))){cache();activeRoot.hidden=true;onBack();return;}
    if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))))throw new Error('存在尚未保存的组件修订，请先保存清单');
    const expectedScope=selectedProductionScope(continuousState.scope,selected);
    const result=await api(`${target.base}/continuous-create`,{pageId:target.pageId,listDigest:draft.digest,componentIds:selected,expectedPageDigest:continuousState.pageDigest,expectedScope,productionReview:productionReview(),maxCalls:Number(productionBudget.value),memberBudgets:[...memberBudgets].map(([componentId,n])=>({componentId,maxCalls:Number(n.value)})),...(memberBudgets.size?{route:'transparent-first-v3',stopCondition:productionStop.value,actor:'user',purpose:'production'}:{})});
    if(!current(target))return;restoredProduction=null;if(result.project){acceptProject(result.project);render(result.project);}if(result.state?.draft)renderContinuous(result.state);else await loadContinuous(target);
    if(!current(target))return;
    message(result.batch?.members.every(m=>m.kind==='qualified-version')?'已冻结具体合格素材，0次新增调用；待实际观察交付主体并登记布局，可返回画布。':'当前范围与新增预算已保存，沿原批准和原请求继续制作；可返回画布编辑已完成图层。');
  });}
  async function saveDraft(){return guarded(async target=>{if(continuousState?.analysis?.isCurrentDraft===false)throw new Error('新分析尚未形成适用清单，请先核对原分析');const selected=selectedIds(),ownKey=formKey,p=await api(`${target.base}/plan`,{...values(),pageId:target.pageId,baseDigest:draft.digest});localStorage.removeItem(ownKey);if(!current(target))return;acceptProject(p);render(p,true);for(const [id,c]of checkboxes)c.checked=selected.includes(id);cache();message('清单修订已保存。可从“组件制作”审阅实际成员、复用与预算。');await loadContinuous(target);});}
  const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  analysisIntent.onchange=cache;
  batchSource.onchange=()=>{cache();renderBatchSource();};
  instructions.oninput=()=>{instructionsTouched=true;cache();};
  productionBudget.oninput=()=>{cache();reviewProduction();};productionStop.oninput=cache;
  return {
    captureProductionFocus,matchProductionFocus,
    listState(){return {projectId,pageId,listDigest:draft?.digest??null,componentIds:selectedIds(),draft:structuredClone(values()),dirty:!!draft&&JSON.stringify(canonical(values()))!==JSON.stringify(canonical(savedValues(draft))),analysis:structuredClone(continuousState?.analysis??null)};},
    releaseRestoredProduction(refresh=false){
      restoredProduction=null;
      if(refresh&&activeRoot===productionRoot&&!activeRoot.hidden){
        productionStop.value=defaultProductionStop;
        return poll();
      }
    },
    close(){cache();clearTimeout(timer);session++;loading=false;root.hidden=true;productionRoot.hidden=true;},
    openProduction(options={}){return this.open({...options,production:true});},
    closeProduction(){if(activeRoot===productionRoot)this.close();},
    async open(options={}){
    const p=getProject();if(!p)return;cache();restoredProduction=null;returnAction=options.onReturn??null;saveProduction=options.onSaveProduction??null;saveAnalysis=options.onSaveAnalysis??null;analysisSettings=options.analysisSettings??null;heading.querySelector('button').textContent=returnAction?'返回批量总览':'返回画布';focusTask=options.requestId?options:null;focusLocated=false;feedbackKey=null;steps.hidden=progress.hidden=false;clearTimeout(timer);session++;projectId=p.id;pageId=getPage().id;draft=null;formKey=null;active=null;loading=false;readingScope=true;continuousState=null;scopeKey=null;continuousViewKey=null;
    cards.replaceChildren();ordinary.replaceChildren();sourceMap.replaceChildren();memberBudgetFields.replaceChildren();memberBudgets.clear();productionScope.textContent='';productionRoute.textContent='';routeEvidence.replaceChildren();productionBudget.value='0';productionStop.value=defaultProductionStop;progress.textContent='正在读取当前界面的组件清单与制作范围…';
    activeRoot=options.production?productionRoot:root;root.hidden=!!options.production;productionRoot.hidden=!options.production;
    for(const node of [status,progress]){node.remove();if(options.production)production.before(node);else steps.before(node);}
    message(options.production?'审阅当前已保存清单的实际成员、复用、路线与预算；尚无清单时请先从“组件分析”完成分析。':'沿用当前图片，点击“开始分析”即可。补充要求可留空；清单保存后从“组件制作”审阅制作。');render(p,true);
    if(options.instructions!==undefined&&!focusTask){instructions.value=options.instructions;instructionsTouched=true;cache();}
    const openingTarget=freeze();await poll();
    if(current(openingTarget)&&saveAnalysis){const signature=JSON.stringify(analysisSettings),settingsKey=inputKey()+'-settings';if(localStorage.getItem(settingsKey)!==signature){instructions.value=analysisSettings.instructions??'';analysisIntent.value=analysisSettings.intent??'current';batchSource.value=analysisSettings.mode??'original';instructionsTouched=true;localStorage.setItem(settingsKey,signature);cache();}reviewProduction();renderBatchSource();message('当前为批次图项分析设置；保存后从批次唯一开始分析动作提交。清单修订仍保存到当前图项。');}
    if(options.restoreProduction){
      if(!current(openingTarget))return false;
      if(options.productionChange){message(options.productionChange);return false;}
      const settings=options.restoreProduction,replay=options.productionReplay===true;
      if(!canRestoreProduction(settings,replay)){message(productionChanged);return false;}
      restoredProduction=replay?null:settings;
      const scope=selectedProductionScope(continuousState.scope,settings.componentIds??draft.rows.map(row=>row.id));
      applyProductionSettings({...settings,memberBudgets:replay?[]:restoredBudgets(settings,scope.newComponentIds)});
    }
    if(current(openingTarget)&&options.productionSettings&&saveProduction){
      const settings=options.productionSettings,settingsKey=inputKey()+'-batch-settings',signature=JSON.stringify({settings,listDigest:draft?.digest});
      if(localStorage.getItem(settingsKey)===signature)return;
      localStorage.setItem(settingsKey,signature);applyProductionSettings(settings);
    }
  }};
}

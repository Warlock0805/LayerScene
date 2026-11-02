export function initReferencePlanning({root,getProject,getPage=()=>getProject().pages[0],acceptProject,api,conversations,onBack,onText,onRegenerate,onRedesign,onStylePage,onRestyle}) {
  const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
  const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
  const input=(value='',type='text')=>{const n=el('input');n.type=type;n.value=value;return n;};
  const area=(value='',rows=3)=>{const n=el('textarea');n.value=value;n.rows=rows;return n;};
  const select=(options,value)=>{const n=el('select');for(const [v,label] of options){const o=el('option',label);o.value=v;n.append(o);}n.value=value??options[0][0];return n;};
  const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=fn;return n;};
  const heading=el('div');heading.className='planning-heading';heading.append(el('h1','当前界面 · 连续分层创作'),button('返回画布','reference-back',()=>{root.hidden=true;onBack();}));
  const scopes=el('nav',null,'creation-scopes');scopes.setAttribute('aria-label','创作作用范围');
  const changes=el('section',null,'continuous-change-options');changes.hidden=true;changes.append(el('p','当前界面修改：选择希望得到的结果。'),button('修改整体外观 · 保留内容与布局','continuous-regenerate',()=>onRegenerate?.()),button('重新设计界面 · 保留内容，探索布局与外观','continuous-redesign',()=>onRedesign?.()));
  scopes.append(button('当前界面：文字或上传图 → 可编辑图层',null,()=>{changes.hidden=true;}),button('沿用项目风格创建页面','continuous-style-page',()=>onStylePage?.()),button('上传界面转换风格 · 保留功能组织，使用正式项目风格','continuous-restyle',()=>onRestyle?.()),button('修改当前界面：外观或布局','continuous-scene-changes',()=>{changes.hidden=!changes.hidden;}));
  const status=el('p','上传并指定参考用途，明确提交后才交给 Codex 分析。','planning-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const source=el('section');source.className='card';source.append(el('h2','1 · 参考与视觉依据'));
  const uploadRole=select([['structure','结构参考：内容与布局'],['style','风格参考：配色与外观']]);uploadRole.id='reference-role';
  const upload=input('','file');upload.id='reference-upload';upload.accept='image/png,.png';
  const refs=el('div');refs.className='reference-grid';
  const mode=select([['uploaded','直接采用上传图作为整体视觉依据'],['explore','方向待探索，后续先确认视觉稿']]);mode.id='visual-mode';
  const visual=select([['','请选择整体视觉依据']]);visual.id='visual-reference';
  const instructions=area('',3);instructions.id='planning-instruction';instructions.placeholder='说明目标页面、目标层、希望保留的内容及拆分要求';instructions.maxLength=12000;
  const analyze=button('提交 Codex 分析','planning-analyze',submit);analyze.className='primary';
  const adopt=button('采用所选上传图，自动分析可编辑图层','continuous-adopt',adoptSource);adopt.className='primary';
  const recover=button('核对请求状态','planning-recover',()=>poll(true));
  const analysisDetails=el('details');analysisDetails.append(el('summary','高级：单独提交分析与核对原请求'),analyze,recover);
  source.append(button('从文字描述开始，先探索整体视觉稿','continuous-text-entry',()=>onText?.()),field('上传用途',uploadRole),field('选择 PNG（25 MB 以内，保留原始文件）',upload),refs,field('视觉方向',mode),field('整体视觉依据',visual),field('分析要求',instructions),adopt,analysisDetails);
  const result=el('section');result.className='card';result.append(el('h2','2 · 当前界面的实际组件'));
  const progress=el('p',null,'continuous-progress'),cards=el('div',null,'continuous-cards');cards.className='continuous-cards';
  const assemblyDetails=el('details',null,'continuous-assembly-details'),assemblyNotes=el('div');assemblyDetails.append(el('summary','装配待核对事项'),assemblyNotes);assemblyDetails.hidden=true;
  const ordinaryHeading=el('h3','普通文字 · 独立可编辑层'),ordinary=el('div',null,'continuous-texts');
  const visualNotes=el('p'),table=el('table');table.id='component-plan-table';table.className='plan-table';
  const visualDetails=el('details',null,'continuous-visual-details');visualDetails.append(el('summary','视觉说明与分析依据'),visualNotes);
  const head=el('thead'),header=el('tr');for(const name of ['组件编号','组件名称','组件描述','输出类型','组件英文名'])header.append(el('th',name));head.append(header);
  const body=el('tbody');table.append(head,body);const wrap=el('div');wrap.className='plan-table-wrap';wrap.append(table);
  const addRow=button('添加图片组件','plan-add-row',()=>{addComponent({});cache();});
  const textLists=el('div');textLists.className='plan-records';
  const save=button('保存清单修订','plan-save',saveDraft);save.className='primary';
  const saveCards=button('保存组件修订','continuous-save',saveDraft),download=el('a','导出已保存的五列组件清单','continuous-plan-export');saveCards.className='primary';
  const draftLabel=el('p');draftLabel.className='muted';
  const advanced=el('details',null,'continuous-plan-details');advanced.append(el('summary','高级：五列权威清单、文字归属与清单导出'),download,wrap,addRow,textLists,save);
  result.append(progress,assemblyDetails,cards,saveCards,ordinaryHeading,ordinary,visualDetails,draftLabel,advanced);
  const production=el('section');production.className='card';production.hidden=true;production.append(el('h2','3 · 生成可编辑图层'));
  const productionScope=el('p',null,'continuous-scope'),productionBudget=input('0','number');productionBudget.id='continuous-budget';productionBudget.min=0;productionBudget.max=1200;
  const productionStop=area('合格组件入库并按已观察布局装配后停止；失败、未知或额度耗尽时核对原请求',2);productionStop.id='continuous-stop';
  const create=button('生成可编辑图层','continuous-create',createLayers);create.className='primary';
  const productionRoute=el('p',null,'continuous-route'),routeDetails=el('details',null,'continuous-route-details'),routeEvidence=el('div');routeDetails.append(el('summary','原批准的路线、上限与停止条件'),routeEvidence);
  const newBudgetField=field('仅新增范围的最多调用次数（含已批准的失败或未知调用）',productionBudget),newStopField=field('新增范围停止条件',productionStop),productionConfirmation=el('p','点击下方操作即由用户确认所选新增范围、预算与停止条件；待观察组件单独等待。');
  production.append(productionScope,productionRoute,routeDetails,newBudgetField,newStopField,productionConfirmation,create);
  const approval=el('section');approval.className='card';approval.append(el('h2','3 · 审阅并确认规划'));
  const route=select([['list-only','仅规划清单（0 次图片调用）'],['transparent-first-v3','透明优先：direct → 实际失败后 solid → alpha']]);route.id='plan-route';
  const budget=input('0','number');budget.id='plan-budget';budget.min=0;budget.max=1200;
  const stop=area('完成组件清单后停止',2);stop.id='plan-stop';
  const actor=select([['user','用户本人确认'],['agent-validation','代理验收操作，仅验证流程']]);actor.id='plan-actor';
  const purpose=select([['production','当前项目制作'],['validation','验收样本']]);purpose.id='plan-purpose';
  const estimate=el('p'),confirmation=el('p');
  const approve=button('确认当前规划方案','plan-approve',approveDraft);approve.className='primary';
  approval.append(el('p','在清单第一列勾选本次范围。清单修订后，旧确认仍可追溯，当前版本需要重新审阅。'),field('制作路线',route),field('最多图片调用次数（包含首轮、失败回退与超时，仍受后续契约限制）',budget),field('停止条件',stop),field('实际确认者',actor),field('用途',purpose),estimate,approve,confirmation);
  const history=el('details');history.className='card';history.append(el('summary','历史清单、请求与确认'));const historyList=el('div');history.append(historyList);
  const legacy=el('details');legacy.append(el('summary','高级：单独确认规划'),approval);approval.className='';
  root.append(heading,scopes,changes,status,source,result,production,legacy,history);
  let binding=null,projectId=null,pageId=null,draft=null,loading=false,timer=null,active=null,formKey=null,referenceKey=null,preferredIds=null,session=0,continuousState=null,scopeKey=null,continuousViewKey=null,instructionsTouched=false;
  const legacyDefaultInstructions=new Set(['依据已确认的整体视觉稿，实际查看图片后生成逐页面五列组件清单；普通文字与数值归入独立文字层，底板排除对应文案。','实际观察整体视觉依据，生成逐页面五列组件清单与源图观察边界；普通文字和数值独立为可编辑文字层，图片底板排除对应文案。']);
  const checkboxes=new Map(),componentFields=[],recordGroups={};
  const labels={submitting:'正在提交',queued:'已排队，等待聊天执行',running:'聊天正在分析',unknown:'结果待核实，请核对原请求',completed:'已收到分析回复',failed:'分析请求失败'};
  const message=value=>{status.textContent=value;};
  const base=()=>`/api/projects/${projectId}`;
  const freeze=()=>({session,projectId,pageId,base:base()});
  const current=target=>target.session===session&&target.projectId===getProject()?.id&&target.pageId===getPage()?.id&&!root.hidden;
  const inputKey=()=>`layerscene-plan-input-${projectId}-${pageId}`;
  async function guarded(fn){if(loading)return;const target=freeze();loading=true;analyze.disabled=true;adopt.disabled=true;save.disabled=true;saveCards.disabled=true;approve.disabled=true;create.disabled=true;try{await fn(target);}catch(error){if(current(target))message(error.message+'。当前输入保留，可修订或返回画布。');}finally{if(target.session===session){loading=false;analyze.disabled=!binding;adopt.disabled=false;save.disabled=!draft;saveCards.disabled=!draft;approve.disabled=!draft;reviewProduction();}}}
  function selectedIds(){return [...checkboxes].filter(([,c])=>c.checked).map(([id])=>id);}
  function values(){return {rows:componentFields.map((f,i)=>({id:`C${String(i+1).padStart(2,'0')}`,name:f.name.value,description:f.description.value,outputType:f.outputType.value,englishName:f.englishName.value})),...Object.fromEntries(Object.entries(recordGroups).map(([key,group])=>[key,group.values()])),visualNotes:visualNotes.textContent};}
  function cache(){if(!projectId)return;try{if(formKey)localStorage.setItem(formKey,JSON.stringify(values()));localStorage.setItem(inputKey(),JSON.stringify({instructions:instructions.value,instructionsTouched,mode:mode.value,referenceId:visual.value,route:route.value,budget:budget.value,stop:stop.value,actor:actor.value,purpose:purpose.value}));}catch{}}
  function addComponent(row){
    const index=componentFields.length,id=`C${String(index+1).padStart(2,'0')}`,tr=el('tr'),fields={};
    const first=el('td'),choose=input('','checkbox');choose.checked=true;checkboxes.set(id,choose);choose.onchange=()=>{if(fields.cardChoice)fields.cardChoice.checked=choose.checked;review();};first.append(choose,el('span',id));
    first.append(button('移除',null,()=>{const rows=values();rows.rows.splice(componentFields.indexOf(fields),1);edit(rows);cache();}));tr.append(first);
    for(const key of ['name','description','outputType','englishName']){const td=el('td'),control=key==='description'?area(row[key]??'',4):key==='outputType'?select([['透明PNG','透明PNG'],['单图','单图']],row[key]):input(row[key]??'');control.oninput=()=>{if(fields.cardControls?.[key])fields.cardControls[key].value=control.value;cache();};fields[key]=control;td.append(control);tr.append(td);}
    componentFields.push(fields);body.append(tr);
  }
  function records(key,title,columns,items){
    const section=el('section'),list=el('div'),rows=[];section.append(el('h3',title),list);
    const add=item=>{const node=el('div'),controls={};node.className='plan-record';for(const [key,label,options] of columns){const value=Array.isArray(item[key])?item[key].join(','):item[key]??options?.[0][0]??'';const c=options?select(options,value):input(value);controls[key]=c;c.oninput=cache;node.append(field(label,c));}node.append(button('移除',null,()=>{rows.splice(rows.findIndex(r=>r.controls===controls),1);node.remove();cache();}));list.append(node);rows.push({controls});};
    section.append(button('添加记录',null,()=>{add({});cache();}));textLists.append(section);for(const item of items)add(item);
    recordGroups[key]={values:()=>rows.map(({controls})=>Object.fromEntries(columns.map(([k])=>[k,k==='componentIds'?controls[k].value.split(',').map(v=>v.trim()).filter(Boolean):controls[k].value])))};
  }
  function edit(value){
    cards.replaceChildren();ordinary.replaceChildren();continuousViewKey=null;
    body.replaceChildren();textLists.replaceChildren();componentFields.length=0;checkboxes.clear();
    for(const row of value.rows??[])addComponent(row);
    records('ordinaryTexts','普通文字 · 独立可编辑层',[['content','完整文案'],['classification','分类',[['fixed','固定文案'],['variable','动态数值或文案'],['uncertain','待澄清']]],['owner','归属',[['独立文字层','独立文字层']]]],value.ordinaryTexts??[]);
    records('artworkTexts','艺术字 · 图片组件归属',[['componentId','组件编号'],['content','完整艺术字']],value.artworkTexts??[]);
    records('completions','简单补全 · 同图依据',[['componentId','组件编号'],['basis','具体依据与补全部位']],value.completions??[]);
    records('ambiguities','待澄清 · 仅暂停所列组件',[['componentIds','受影响编号（英文逗号分隔）'],['question','具体问题']],value.ambiguities??[]);
    visualNotes.textContent=value.visualNotes??'';visualDetails.hidden=!visualNotes.textContent;
    const blocked=new Set((value.ambiguities??[]).flatMap(item=>item.componentIds));for(const [id,c] of checkboxes)c.checked=!blocked.has(id);
    review();
  }
  function review(){estimate.textContent=`当前选择 ${selectedIds().length} 件图片。首次全部通过计划调用 ${route.value==='list-only'?0:selectedIds().length} 次；预算上限 ${budget.value} 次。`;
    const current=getProject()?.referencePlanning?.approvals?.filter(r=>r.digest===draft?.digest)??[];confirmation.textContent=current.length?`当前版本已有 ${current.length} 条确认。最近用途：${current.at(-1).purpose==='validation'?'验收样本':'项目制作'}；确认者：${current.at(-1).actor==='agent-validation'?'代理验收':'用户'}；范围：${current.at(-1).componentIds.join('、')}；路线 ${current.at(-1).route}；上限 ${current.at(-1).maxCalls} 次。`:'当前版本待确认。';reviewProduction();}
  function reviewProduction(){
    production.hidden=!draft;legacy.hidden=!draft;
    if(!draft||continuousState?.draft?.digest!==draft.digest){create.disabled=true;return;}
    if(continuousState.analysis?.isCurrentDraft===false){create.disabled=true;create.textContent='等待新分析 · 保留已有成果';approve.disabled=true;save.disabled=true;saveCards.disabled=true;productionScope.textContent=continuousState.analysis.message;return;}
    const selected=selectedIds(),scope=continuousState.scope??{},newIds=(scope.newComponentIds??[]).filter(id=>selected.includes(id)),members=(scope.members??[]).filter(m=>selected.includes(m.componentId)),blocked=new Set(scope.blockedComponentIds??[]);
    const nextKey=JSON.stringify({digest:draft.digest,newIds,members:members.map(m=>({id:m.componentId,approvalId:m.approvalId,maxCalls:m.maxCalls})),selected});
    if(nextKey!==scopeKey){scopeKey=nextKey;productionBudget.value=String(newIds.length?Math.max(newIds.length,selected.length===draft.rows.length?scope.maxNewCalls??newIds.length:newIds.length):0);}
    productionBudget.disabled=!newIds.length;
    const allReuse=members.length===selected.length&&members.every(m=>m.kind==='qualified-version');
    const originalTotal=members.reduce((n,m)=>n+(m.maxCalls??0),0),allQualified=selected.length>0&&selected.every(id=>continuousState.cards.some(c=>c.componentId===id&&c.versionId&&c.instanceId));
    productionScope.textContent=`当前页 ${getPage().name}；清单版本 ${draft.version}；范围：${selected.map(id=>{const member=members.find(m=>m.componentId===id);return `${id} ${draft.rows.find(r=>r.id===id)?.name??''} · ${blocked.has(id)?'观察或内容待澄清，仅此项暂停':newIds.includes(id)?'新增制作范围':member?.kind==='qualified-version'?'已选择具体合格素材，0次新增调用':continuousState.cards.some(c=>c.componentId===id&&c.versionId)?'已有合格成果，零新增调用':`沿用原批准${member?.remainingCalls!==undefined&&member.remainingCalls!==null?'，剩余'+member.remainingCalls+'次':''}`}`;}).join('；')}。原范围已分配上限 ${originalTotal} 次；本次新增上限 ${Number(productionBudget.value)} 次。`;
    productionRoute.textContent=allReuse&&!allQualified?'仅装配已选择的具体合格素材，0次新增调用；布局须按实际交付主体独立观察并登记。':allQualified?'当前范围已有合格成果，本次仅查看，0次新增调用。':newIds.length?'新增范围采用透明优先；已有成员沿用各自原批准。具体阶段与回退限制见详情。':members.length?'沿用原批准的制作约束与剩余额度；具体路线与停止条件见详情。':'所选成员待补充实际观察；制作路线尚待核对。';
    routeEvidence.replaceChildren();for(const member of members){const receipt=getProject().referencePlanning.approvals.find(a=>a.id===member.approvalId);if(receipt)routeEvidence.append(el('p',`${member.componentId} · 原路线 ${receipt.route}；本件原分配 ${member.maxCalls} 次；停止条件：${receipt.stopCondition}`));}if(newIds.length)routeEvidence.append(el('p',`新增 ${newIds.join('、')} · 透明优先；阶段与回退受新增批准、每件调用上限和原冻结契约共同限制。`));
    routeDetails.hidden=!(members.length||newIds.length);newBudgetField.hidden=!newIds.length;newStopField.hidden=!newIds.length;productionConfirmation.hidden=!newIds.length;
    create.textContent=allQualified?`查看已有成果 · ${selected.length}件图片 · 0次新增调用`:newIds.length?`生成可编辑图层 · ${selected.length}件图片 · 最多${Number(productionBudget.value)}次新增调用`:allReuse?`装配已有素材 · ${selected.length}件图片 · 0次新增调用`:`${members.length?'继续原任务':'查看待补充项'} · ${selected.length}件图片 · 0次新增调用`;
    create.disabled=loading||!selected.length;
  }
  const stateLabels={candidate:'合格候选待比较采用',conflict:'合格候选与当前编辑冲突',adopted:'合格候选已采用',permission_consumed:'实际调用已领取，等待原返回',stage_done:'中间图已审核，等待透明化',delivered:'单件已审核交付，等待入库',infrastructure_timeout:'工具等待超时，保留原调用待核对',paused:'已暂停新增调用',blocked_undispatched:'原请求已核实未派发，当前阻塞',queued:'排队中',running:'制作中',dispatched:'制作中',prepared:'已观察，等待制作',saved_pending_review:'原返回已保存，待实际审核',needs_targeted_review:'待针对性实际审核',awaiting_review:'待实际审核',awaiting_delivery:'待入库',awaiting_observation:'观察边界待补充',missing_observation:'观察边界待补充',awaiting_clarification:'内容边界待澄清',applied:'已入库',complete:'已完成',completed:'已完成',unknown:'原请求结果待核实',reconcile:'正在核对原请求',failed:'制作失败',budget_exhausted:'批准额度已用完',approved_limit_reached:'批准额度已用完',ended_with_missing:'已停止，仍有缺件',rejected_content:'内容审核未通过',missing:'缺件',pending:'待制作',ready:'待制作',not_started:'待制作'};
  const boundary=value=>Array.isArray(value)?value.join('、'):value||'未记录';
  function renderContinuous(value){
    if(value.pageId!==pageId||!draft||value.draft?.digest!==draft.digest)return;
    continuousState=value;
    const qualified=(value.cards??[]).filter(c=>c.versionId||c.instanceId||c.qualified).length;
    const assemblyIssues=value.assembly?.status==='complete'?[]:[...(value.batch?.deliveryObservationConflicts??[]),...(value.batch?.automaticAssemblyError?[value.batch.automaticAssemblyError]:[])];
    progress.textContent=`当前页面：${qualified} / ${draft.rows.length} 件图片已有合格成果${value.assembly?.status==='complete'?' · 布局已确认，可返回画布继续编辑':qualified&&!value.batch?.plans?.length?' · 待实际观察交付主体并登记布局':' · 保留已完成图层，继续处理其余组件'}。${assemblyIssues.length?'部分布局待核对，已保留当前成果。':''}`;
    if(value.analysis?.isCurrentDraft===false)progress.textContent=value.analysis.message+` 旧范围保留 ${qualified} / ${draft.rows.length} 件合格图片，可返回画布编辑。`;
    assemblyDetails.hidden=!assemblyIssues.length;assemblyNotes.replaceChildren();for(const issue of assemblyIssues)assemblyNotes.append(el('p',issue));
    const nextViewKey=JSON.stringify({draft:draft.digest,cards:value.cards,source:value.source,ordinaryTexts:value.ordinaryTexts,reuseCandidates:value.reuseCandidates,pageDigest:value.pageDigest,batchId:value.batch?.id});
    if(nextViewKey===continuousViewKey){reviewProduction();return;}continuousViewKey=nextViewKey;cards.replaceChildren();ordinary.replaceChildren();
    for(const [index,item]of (value.cards??[]).entries()){
      const row=item.row,node=el('article');node.className='continuous-component';node.dataset.id=item.componentId;
      const choose=input('','checkbox'),original=checkboxes.get(item.componentId);choose.checked=original?.checked??true;choose.onchange=()=>{if(original)original.checked=choose.checked;review();};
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
      if(observation){const evidence=el('details');evidence.className='observation-details';evidence.append(el('summary','源图坐标与观察依据'));if(box)evidence.append(el('p',`源图观察范围 [${box.join(', ')}]`));if(observation.evidence)evidence.append(el('p',`观察依据：${boundary(observation.evidence)}`));node.append(evidence);}
      const actual=!!(item.versionId||item.instanceId||item.qualified),member=value.scope?.members?.find(m=>m.componentId===item.componentId),atLimit=member?.remainingCalls===0&&['budget_exhausted','rejected_content','ended_with_missing','failed','needs_targeted_review'].includes(item.status),statusText=actual?'已有合格独立素材':atLimit?'已停止：批准额度已用完，当前缺件保留':stateLabels[item.status]??item.status??'待制作';node.append(el('p',`${statusText}${item.instanceId?' · 已在画布中':''}`));
      if(item.versionId){const link=el('a','查看合格原始 PNG');link.href=`${base()}/assets/${item.versionId}`;link.target='_blank';link.rel='noopener';node.append(link);}
      for(const text of draft.artworkTexts??[])if(text.componentId===item.componentId)node.append(el('p',`艺术字：${text.content} · 归属本图片组件`));
      const fields=componentFields[index];if(fields){fields.cardChoice=choose;fields.cardControls={};for(const key of ['name','description']){const control=key==='description'?area(fields[key].value,3):input(fields[key].value);control.oninput=()=>{fields[key].value=control.value;cache();};fields.cardControls[key]=control;node.append(field(key==='name'?'组件名称':'内容边界说明',control));}}
      if(value.reuseCandidates?.length){
        const box=el('details'),list=select([['','请选择具体合格素材版本'],...value.reuseCandidates.map(v=>[v.versionId,`${v.name} · ${v.sourcePageName} · 版本 ${v.versionId.slice(0,8)}`])]),preview=el('img'),provenance=el('p'),evidence=area('',3),key=`layerscene-reuse-${projectId}-${pageId}-${draft.digest}-${item.componentId}`;
        box.append(el('summary','选择已有合格素材 · 0次新增调用'));list.id=`continuous-reuse-version-${item.componentId}`;preview.id=`continuous-reuse-preview-${item.componentId}`;preview.style.maxWidth='180px';preview.style.maxHeight='120px';preview.alt='所选具体合格原图';evidence.id=`continuous-reuse-assessment-${item.componentId}`;evidence.maxLength=4000;
        let saved;try{saved=JSON.parse(localStorage.getItem(key)||'null');}catch{}
        list.value=saved?.versionId??item.reuse?.versionId??'';evidence.value=saved?.assessment??item.reuse?.assessment??'';
        const persist=()=>localStorage.setItem(key,JSON.stringify({versionId:list.value,assessment:evidence.value}));
        const show=()=>{const candidate=value.reuseCandidates.find(v=>v.versionId===list.value);preview.hidden=!candidate;if(candidate){preview.src=`${base()}/assets/${candidate.versionId}`;provenance.textContent=`来源：${candidate.sourcePageName} · ${candidate.name} · ${candidate.width} × ${candidate.height}；原规格：${candidate.sourceSpecification?.description??''}`;}else provenance.textContent='逐件对照实际原图与目标边界后选择；同名不能证明适用。';};
        list.oninput=()=>{persist();show();};evidence.oninput=persist;show();
        const saveReuse=button('保存本件复用选择 · 0次新增调用',`continuous-reuse-save-${item.componentId}`,()=>guarded(async target=>{
          if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical({rows:draft.rows,ordinaryTexts:draft.ordinaryTexts,artworkTexts:draft.artworkTexts,completions:draft.completions,ambiguities:draft.ambiguities,visualNotes:draft.visualNotes})))throw new Error('请先保存组件清单修订，再选择适用素材');
          const candidate=value.reuseCandidates.find(v=>v.versionId===list.value);if(!candidate)throw new Error('请选择具体合格素材版本');
          const result=await api(`${target.base}/continuous-reuse`,{pageId:target.pageId,listDigest:draft.digest,pageDigest:value.pageDigest,componentId:item.componentId,sourceComponentId:candidate.sourceComponentId,versionId:candidate.versionId,sha256:candidate.sha256,assessment:evidence.value});
          if(!current(target))return;localStorage.removeItem(key);acceptProject(result.project);render(result.project);renderContinuous(result.state);message('本件已选择具体合格素材，0次新增调用；待实际观察交付主体并登记布局。');
        }));
        const clearReuse=button('清除本件复用选择',`continuous-reuse-clear-${item.componentId}`,()=>guarded(async target=>{const result=await api(`${target.base}/continuous-reuse`,{pageId:target.pageId,listDigest:draft.digest,pageDigest:value.pageDigest,componentId:item.componentId,versionId:null});if(!current(target))return;localStorage.removeItem(key);acceptProject(result.project);render(result.project);continuousViewKey=null;renderContinuous(result.state);}));
        const frozen=value.batch?.listDigest===draft.digest&&value.batch.members.some(m=>m.componentId===item.componentId);saveReuse.disabled=!!frozen;clearReuse.disabled=!!frozen;
        box.append(field('具体素材版本',list),preview,provenance,field('复用依据：造型、功能、固定内容、颜色、材质和状态（逐项说明）',evidence),el('p','仅复用所选原图；普通文字保持独立，新增调用为0。'),saveReuse,clearReuse);node.append(box);if(item.reuseError)node.append(el('p',`${item.componentId} · ${item.reuseError}`));
      }
      cards.append(node);
    }
    for(const item of value.ordinaryTexts??draft.ordinaryTexts??[])ordinary.append(el('p',`${item.content} · ${item.classification==='variable'?'独立数值':item.classification==='uncertain'?'待澄清':'固定文案'} · 独立可编辑文字层`));
    reviewProduction();
  }
  async function loadContinuous(target=freeze()){
    const value=await api(`${target.base}/continuous-state/${target.pageId}`);if(current(target))renderContinuous(value);
  }
  function render(p,force=false){
    if(p.id!==projectId||getProject()?.id!==projectId||getPage()?.id!==pageId)return;
    const plan=p.referencePlanning??{references:[],requests:[],versions:[],approvals:[]};
    const key=JSON.stringify(plan.references);
    if(force||key!==referenceKey){referenceKey=key;
    refs.replaceChildren();visual.replaceChildren();const empty=el('option','请选择整体视觉依据');empty.value='';visual.append(empty);
    for(const ref of plan.references){const card=el('div'),choice=input('','checkbox');choice.checked=!preferredIds||preferredIds.includes(ref.id);choice.dataset.id=ref.id;
      const image=el('img');image.src=`${base()}/references/${ref.id}`;image.alt=ref.name;const caption=el('p',`${ref.role==='structure'?'结构':'风格'} · ${ref.name} · ${ref.width} × ${ref.height}`);card.append(choice,image,caption);refs.append(card);const option=el('option',ref.name);option.value=ref.id;visual.append(option);}
    let stored;try{stored=JSON.parse(localStorage.getItem(inputKey())||(p.pages[0].id===pageId?localStorage.getItem(`layerscene-plan-input-${projectId}`):null)||'null');}catch{}
    instructionsTouched=stored?.instructionsTouched===true;instructions.value=!instructionsTouched&&legacyDefaultInstructions.has(stored?.instructions)?'':stored?.instructions??'';mode.value=stored?.mode??'uploaded';visual.value=stored?.referenceId??plan.references[0]?.id??'';for(const [key,node]of Object.entries({route,budget,stop,actor,purpose}))if(stored?.[key]!==undefined)node.value=stored[key];
    }
    const analyses=p.continuousCreation?.analyses??[],selectedAnalysis=analyses.find(a=>a.key===p.continuousCreation?.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),selectedInput=plan.requests.find(r=>r.requestId===selectedAnalysis?.requestId)?.context?.inputDigest??selectedAnalysis?.draftInputDigest;
    const versions=[...plan.versions].reverse().filter(v=>v.basis.pageId===pageId),pageDraft=versions.find(v=>selectedInput&&v.basis.inputDigest===selectedInput)??versions[0];
    if(force||draft?.digest!==pageDraft?.digest){draft=pageDraft??null;formKey=draft?`layerscene-plan-edit-${projectId}-${pageId}-${draft.digest}`:null;let value=draft;try{value=JSON.parse(localStorage.getItem(formKey)||'null')??draft;}catch{}edit(value??{});}
    result.hidden=!draft;approval.hidden=!draft;
    if(draft){draftLabel.textContent=`页面：${p.pages.find(page=>page.id===draft.basis.pageId)?.name} · 清单版本 ${draft.version} · ${draft.rows.length} 件图片。草稿、确认与生成分别记录。`;
      const markdown=['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...draft.rows.map(row=>`| ${row.id} | ${row.name} | ${row.description} | ${row.outputType} | ${row.englishName} |`)].join('\n')+'\n';download.href='data:text/markdown;charset=utf-8,'+encodeURIComponent(markdown);download.download=`组件清单-v${draft.version}.md`;
    }
    historyList.replaceChildren();for(const request of [...plan.requests].reverse()){const entry=el('details'),s=el('summary',`${labels[request.status]??request.status} · ${request.text}`);entry.append(s,el('p',request.application?.message??request.error??'原请求已保存，状态可核对。'),el('p',`请求 ${request.requestId}；参考 ${(request.context?.references??[]).map(r=>`${r.name}（${r.role}）`).join('、')}`));historyList.append(entry);}
    for(const version of [...plan.versions].reverse()){const entry=el('details');entry.append(el('summary',`清单版本 ${version.version} · ${version.rows.length} 件 · ${version.digest.slice(0,16)}`));for(const row of version.rows)entry.append(el('p',`${row.id} ${row.name} / ${row.outputType} / ${row.englishName}：${row.description}`));historyList.append(entry);}
    for(const item of [...plan.approvals].reverse())historyList.append(el('p',`确认版本 ${item.version} · ${item.componentIds.join('、')} · ${item.route} · 最多 ${item.maxCalls} 次 · ${item.stopCondition} · ${item.actor==='agent-validation'?'代理验收':'用户'} / ${item.purpose==='validation'?'验收样本':'项目制作'} · ${item.digest.slice(0,16)}`));
    const latest=plan.requests.filter(r=>r.context?.pageId===pageId).at(-1);if(latest&&!['completed','failed'].includes(latest.status))active=latest.requestId;
    review();save.disabled=!draft;approve.disabled=!draft;analyze.disabled=!binding||loading;
  }
  async function read(path,payload,connection=binding){if(conversations)return conversations.bridge('/api/planning-codex',path,payload);const response=await fetch(`/api/planning-codex${path}`,{method:payload===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':connection.sessionToken},body:payload===undefined?undefined:JSON.stringify(payload)});const v=await response.json();if(!response.ok)throw new Error(v.error);return v;}
  async function submit(){if(mode.value==='uploaded'){if(!instructions.value.trim()){message('请填写分析要求');return;}return adoptSource();}return guarded(async target=>{
    if(active)throw new Error('原分析请求仍待核实，请先核对状态，不能重复派发');
    if(!instructions.value.trim())throw new Error('请填写分析要求');
    const referenceIds=[...refs.querySelectorAll('input')].filter(n=>n.checked).map(n=>n.dataset.id);if(!referenceIds.length)throw new Error('请选择至少一张参考图');
    cache();const id=crypto.randomUUID();active=id;
    const connection=binding;
    try{const response=await read('/requests',{requestId:id,targetThreadId:connection.targetThreadId,text:instructions.value,context:{projectId:target.projectId,pageId:target.pageId,referenceIds,visualBasis:{mode:mode.value,...(mode.value==='uploaded'?{referenceId:visual.value}:{})}}},connection);if(!current(target))return;message(labels[response.status]??'请求已接收');}
    catch(error){if(current(target)&&/参考|视觉|页面|输入|内容|过长/.test(error.message))active=null;throw error;}
    if(!current(target))return;
    await poll();
  });}
  async function adoptSource(){if(mode.value==='explore'){onText?.();return;}return guarded(async target=>{
    const referenceId=visual.value;if(!referenceId)throw new Error('请选择要采用的整体视觉依据');
    const referenceIds=[...refs.querySelectorAll('input')].filter(n=>n.checked).map(n=>n.dataset.id);if(!referenceIds.includes(referenceId))referenceIds.push(referenceId);
    const payload={pageId:target.pageId,referenceIds,visualBasis:{mode:'uploaded',referenceId},...(instructions.value.trim()?{instructions:instructions.value.trim()}:{})};
    cache();const response=await api(`${target.base}/continuous-analysis`,payload);if(!current(target))return;
    active=response.requestId??null;if(response.project){acceptProject(response.project);render(response.project);}
    message(response.reused?'已复用当前视觉依据的分析记录，继续原请求。':'已采用视觉依据并提交实际组件分析；组件制作额度将在清单就绪后确认。');
    await poll();
  });}
  async function poll(explicit=false){clearTimeout(timer);if(!projectId||root.hidden)return;const ownSession=session,ownBase=base(),target=freeze();
    if(!binding){try{binding=await api('/api/planning-codex/binding');}catch(error){if(current(target))message(`连接失败：${error.message}`);return;}}
    if(ownSession!==session||root.hidden)return;
    if(active){try{const r=await read(`/requests/${encodeURIComponent(active)}`);if(ownSession!==session||root.hidden)return;message(r.application?.message??`${labels[r.status]??r.status}${r.error?'：'+r.error:''}`);if(['completed','failed'].includes(r.status))active=null;}catch(error){if(current(target))message(`请求核对失败：${error.message}。已保存请求仍保留，不自动重新派发。`);}}
    try{const p=await api(ownBase);if(ownSession!==session||root.hidden)return;if(getProject()?.id===p.id){acceptProject(p);render(p);}if(explicit&&!active)message('已核对当前工程；可查看历史记录及修订清单。');}catch(error){if(current(target))message(`读取工程失败：${error.message}`);}
    if(ownSession===session&&!root.hidden){try{await loadContinuous();}catch(error){if(ownSession===session&&!root.hidden)progress.textContent=`连续状态暂不可读：${error.message}。清单与已保存图层保留。`;}timer=setTimeout(poll,1500);}
  }
  async function createLayers(){return guarded(async target=>{
    if(!draft||continuousState?.draft?.digest!==draft.digest)throw new Error('请先读取当前清单状态');
    if(continuousState.analysis?.isCurrentDraft===false)throw new Error('新分析尚未形成适用清单，请先核对原分析；旧范围成果仍可编辑');
    const selected=selectedIds();if(selected.length&&selected.every(id=>continuousState.cards.some(c=>c.componentId===id&&c.versionId&&c.instanceId))){cache();root.hidden=true;onBack();return;}
    if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical({rows:draft.rows,ordinaryTexts:draft.ordinaryTexts,artworkTexts:draft.artworkTexts,completions:draft.completions,ambiguities:draft.ambiguities,visualNotes:draft.visualNotes})))throw new Error('存在尚未保存的组件修订，请先保存清单');
    const result=await api(`${target.base}/continuous-create`,{pageId:target.pageId,listDigest:draft.digest,componentIds:selectedIds(),maxCalls:Number(productionBudget.value),stopCondition:productionStop.value,actor:'user',purpose:'production'});
    if(!current(target))return;if(result.project){acceptProject(result.project);render(result.project);}if(result.state?.draft)renderContinuous(result.state);else await loadContinuous(target);
    if(!current(target))return;
    message(result.batch?.members.every(m=>m.kind==='qualified-version')?'已冻结具体合格素材，0次新增调用；待实际观察交付主体并登记布局，可返回画布。':'当前范围与新增预算已保存，沿原批准和原请求继续制作；可返回画布编辑已完成图层。');
  });}
  async function saveDraft(){return guarded(async target=>{if(continuousState?.analysis?.isCurrentDraft===false)throw new Error('新分析尚未形成适用清单，请先核对原分析');const ownKey=formKey,p=await api(`${target.base}/plan`,{...values(),baseDigest:draft.digest});localStorage.removeItem(ownKey);if(!current(target))return;acceptProject(p);render(p,true);message('清单修订已保存。请审阅当前范围、路线和预算后确认。');await loadContinuous(target);});}
  const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
  async function approveDraft(){return guarded(async target=>{if(JSON.stringify(canonical(values()))!==JSON.stringify(canonical({rows:draft.rows,ordinaryTexts:draft.ordinaryTexts,artworkTexts:draft.artworkTexts,completions:draft.completions,ambiguities:draft.ambiguities,visualNotes:draft.visualNotes})))throw new Error('存在尚未保存的清单修订，请先保存后再确认');const p=await api(`${target.base}/approve-plan`,{digest:draft.digest,componentIds:selectedIds(),route:route.value,maxCalls:Number(budget.value),stopCondition:stop.value,actor:actor.value,purpose:purpose.value});if(!current(target))return;acceptProject(p);render(p);message('当前规划方案已确认并保存。');});}
  upload.onchange=async()=>{const file=upload.files[0],role=uploadRole.value;upload.value='';if(!file)return;await guarded(async target=>{if(file.size>25*1024*1024)throw new Error('请选择25 MB以内的PNG');if(!/\.png$/i.test(file.name))throw new Error('当前参考上传支持PNG');const png=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(new Error('参考图片读取失败'));r.readAsDataURL(file);});if(!current(target))return;const p=await api(`${target.base}/references`,{name:file.name,role,png});if(!current(target))return;acceptProject(p);render(p);message('参考图已上传并保存，可选择直接采用，或继续探索视觉稿。');});};
  for(const node of [mode,visual])node.oninput=cache;
  instructions.oninput=()=>{instructionsTouched=true;cache();};
  for(const node of [route,budget,stop,purpose])node.onchange=()=>{review();cache();};
  actor.onchange=()=>{if(actor.value==='agent-validation')purpose.value='validation';cache();};
  productionBudget.oninput=reviewProduction;
  return {close(){cache();clearTimeout(timer);session++;loading=false;root.hidden=true;},async open(options={}){const p=getProject();if(!p)return;cache();session++;projectId=p.id;pageId=getPage().id;draft=null;active=null;loading=false;continuousState=null;scopeKey=null;continuousViewKey=null;preferredIds=options.referenceIds??null;if(options.visualBasis)localStorage.setItem(inputKey(),JSON.stringify({instructions:options.instructions??'',mode:options.visualBasis.mode,referenceId:options.visualBasis.referenceId}));root.hidden=false;render(p,true);message('从文字描述或上传图开始；采用视觉依据后自动分析，组件制作需要独立确认。');if(options.autoAnalyze)await adoptSource();else await poll();}};
}

import { preserveDetails } from './disclosure-state.js';
import { renderPagePreview } from './export-panel.js';

export function initStylePages({ root, api, getProject, getPage, acceptProject, onBack, onPage, onVisual, onGenerate, onCreation, endpointPrefix = 'style-page', idPrefix = 'style-page', title = '沿用项目风格创建页面', hideStart = false, unified = false, productionRoot, creationMode = 'new-page' }) {
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; };
  const field = (label, node) => { const n = el('label', label); n.append(node); return n; };
  const input = (id, value = '', tag = 'input') => { const n = el(tag, null, `${idPrefix}-${id}`); n.value = value; return n; };
  let epoch = 0, projectId, sourcePageId, currentId, operation, busyEpoch = null, polling, loadedPlan, returnAction, reviewStage='analysis';
  const drafts = new Map(), key = () => `${projectId}:${sourcePageId}:${reviewStage}`, base = () => `/api/projects/${projectId}`;
  const revisionOperations = new Map();
  const endpoint = action => `${base()}/${endpointPrefix}-${action}`;
  const current = () => getProject()?.stylePages?.creations.find(c => c.id === currentId);
  const analysisView=(p,a)=>{const r=p?.referencePlanning?.requests.find(r=>r.requestId===a?.requestId);return {status:r?.status??a?.status,applicationStatus:r?.application?.status??a?.applicationStatus,message:r?.application?.message??a?.applicationMessage??r?.error??a?.error};};
  const canRevise=(c,v)=>!!c&&!c.plan&&(v.status==='failed'||v.status==='completed'&&['rejected','conflict'].includes(v.applicationStatus));
  const status = el('p', null, `${idPrefix}-status`), scope = el('p', null, `${idPrefix}-scope`), progress = el('p', null, `${idPrefix}-progress`); status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  const name = input('name'), width = input('width'), height = input('height'), content = input('content','','textarea'), instructions = input('instructions','','textarea'), styles = input('style','','select'), creations = input('creation','','select');
  width.type = height.type = 'number'; width.min = height.min = '1'; width.max = height.max = '8192'; name.maxLength = 120; content.maxLength = instructions.maxLength = 10000;
  const styleGallery = el('div'), cards = el('div', null, `${idPrefix}-components`), ordinary = el('div'), preview = el('div', null, `${idPrefix}-preview`), detail = el('details'); styleGallery.className = 'reference-grid'; cards.className = 'continuous-cards';
  const evidence = input('evidence','','textarea'), contentEvidence = input('content-evidence','','textarea'), styleEvidence = input('style-evidence','','textarea'), contentCheck = input('content-check'), styleCheck = input('style-check'); contentCheck.type = styleCheck.type = 'checkbox';
  const newBudget = input('budget','0'), newStop = input('stop','新增组件合格后停止；失败、未知或额度用尽核对原任务'); newBudget.type = 'number'; newBudget.min = '0';
  const visualCalls = input('visual-budget','1'), visualScope = input('visual-scope','本新页面的整体视觉稿探索'), visualStop = input('visual-stop','取得一份视觉稿后停止；失败或未知停止核对'); visualCalls.type = 'number'; visualCalls.min = '1'; visualCalls.max = '20';
  const own = turn => turn === epoch && getProject()?.id === projectId && !root.hidden;
  async function request(path, body) { const turn = epoch, result = await api(path, body); if (!own(turn)) throw new Error('面板已切换；已保存结果可在原工程继续查看'); return result; }
  async function refresh() { const p = await request(base()); acceptProject(p); render(); }
  async function accept(result) { acceptProject(result.project); currentId = result.creation?.id ?? currentId; render(); }
  async function guard(fn) { const turn = epoch; if (busyEpoch === turn) return; busyEpoch = turn; try { await fn(); } catch (error) { if (own(turn)) status.textContent = `${error.message}。已有成果与输入保留，可返回画布或修订后继续。`; } finally { if (busyEpoch === turn) busyEpoch = null; } }
  const button = (id, label, action) => { const n = el('button',label,`${idPrefix}-${id}`); n.type='button'; n.onclick=()=>guard(action); return n; };
  const required = () => { const c = current(); if (!c) throw new Error('请先明确需求与正式风格并创建独立目标'); return c; };
  const confirm = () => ({ actor:'user', contentMatches:contentCheck.checked===true, styleMatches:styleCheck.checked===true, contentEvidence:contentEvidence.value.trim(), styleEvidence:styleEvidence.value.trim(), evidence:evidence.value.trim() });
  const start = button('start','保存新页面需求',async()=>{
    const body={sourcePageId,name:name.value.trim(),width:Number(width.value),height:Number(height.value),content:content.value.trim(),instructions:instructions.value.trim(),styleVersionId:styles.value};
    const signature=JSON.stringify(body); if(operation?.signature!==signature)operation={id:crypto.randomUUID(),signature};
    await accept(await request(endpoint('start'),{operationId:operation.id,...body})); status.textContent='新页需求和正式版本已冻结。下一步提交零图片调用规划，原页面仍可继续编辑。';
  });
  const analyze = button('analyze','规划新页 · 0 次图片调用',async()=>{await accept(await request(endpoint('analysis'),{creationId:required().id}));status.textContent='已沿用持久分析身份，请等待同一聊天返回或核对原请求。';schedule();});
  const revise = button('revise-analysis','修订本次规划 · 0次图片调用',async()=>{
    const c=required(),a=c.analyses.at(-1),v=analysisView(getProject(),a);if(!canRevise(c,v))throw new Error('只能明确修订已确定失败、拒收或冲突的规划；处理中或未知须核对原请求');
    const key=`${c.id}:${a.requestId}`;if(!revisionOperations.has(key))revisionOperations.set(key,crypto.randomUUID());
    await accept(await request(endpoint('analysis'),{creationId:c.id,revisionId:revisionOperations.get(key),baseRequestId:a.requestId}));status.textContent='已明确修订本次规划，沿用相同页面与冻结范围；0次图片调用，等待绑定聊天返回。';schedule();
  });
  const renderPreview = button('render-preview','查看完整组装预览 · 0 次图片调用',async()=>{
    const c=required(),snapshot=await request(endpoint('preview'),{creationId:c.id}),turn=epoch;
    status.textContent='正在使用具体原始 PNG 与独立文字绘制完整预览…';const png=await renderPagePreview(snapshot);if(!own(turn))return;
    await accept(await request(endpoint('store-preview'),{creationId:c.id,planDigest:snapshot.planDigest,snapshotDigest:snapshot.snapshotDigest,png}));status.textContent='完整组装预览已保存，尚待查看并确认内容与正式风格。';
  });
  const visualConfirm = button('confirm-visual','确认完整预览的内容与风格',async()=>{await accept(await request(endpoint('confirm-visual'),{creationId:required().id,previewSha256:required().preview?.sha256,...confirm()}));status.textContent='完整预览已明确确认，请逐项核对组件清单中的复用、新增和待明确范围。';});
  const planConfirm = button('confirm-plan','确认复用、新增与待明确清单',async()=>{const c=required();await accept(await request(endpoint('confirm-plan'),{creationId:c.id,planDigest:c.plan?.digest,actor:'user',evidence:evidence.value.trim()}));status.textContent='已保存新页权威组件清单；仅新增成员需要另行确认制作路线与预算。';});
  const create = button('create','生成可编辑图层',async()=>{const c=required(),fresh=c.plan?.mappings.filter(m=>m.usage==='new')??[];await accept(await request(endpoint('create'),{creationId:c.id,maxCalls:Number(newBudget.value),...(fresh.length?{actor:'user',purpose:'production',route:'transparent-first-v3',stopCondition:newStop.value.trim()}:{} )}));status.textContent=fresh.length?'已按新增范围的原批准进入组件协调，可核对实际单件审核与成果。':'全复用批次已建立，新增调用0次；可装配新页面。';});
  const assemble = button('assemble','装配并查看可编辑新页面',async()=>{const c=required();const result=await request(endpoint('assemble'),{creationId:c.id});await accept(result);onPage(c.pageId);status.textContent=result.state.status==='awaiting_layout_review'?'图片与普通文字已装配，可在画布微调；实际整屏核对后才能完成。':'已装配当前合格成果；缺件与待明确项继续保留。';});
  const review = button('review','确认新页面布局、内容与风格',async()=>{const c=required(),batch=getProject().sceneAssembly?.batches.find(b=>b.id===c.batchId);if(!batch)throw new Error('请先建立并完成装配批次');const state=await request(base()+'/assembly-state/'+batch.id);await accept(await request(endpoint('review'),{creationId:c.id,pageDigest:state.pageDigest,status:'pass',...confirm()}));status.textContent='新页面已完成实际确认，可返回画布选择并微调图层，保存后继续编辑。';});
  const explore = button('explore','确认独立视觉范围并探索',async()=>{const c=required();await accept(await request(endpoint('explore'),{creationId:c.id,actor:'user',evidence:evidence.value.trim(),scope:visualScope.value.trim(),maxCalls:Number(visualCalls.value),stopCondition:visualStop.value.trim()}));onPage(c.pageId);onVisual();});
  const useVisual = button('use-visual','沿用已选择的实际视觉稿',async()=>{await accept(await request(endpoint('use-visual'),{creationId:required().id}));status.textContent='实际视觉稿已绑定新页；请按该视觉依据重新规划并逐项确认清单。';});
  const back=el('button','返回画布',`${idPrefix}-back`);back.onclick=()=> (returnAction??onBack)();
  const source=button('source','返回原页面',()=>{onPage(required().sourcePageId);onBack();}),target=button('target','查看新页面',()=>{onPage(required().pageId);onBack();}),generation=button('generation','查看新增组件制作与审核',()=>{onPage(required().pageId);onGenerate();});
  const form=el('section');form.className='card';form.hidden=hideStart;form.append(field('正式风格版本',styles),styleGallery,field('新页面名称',name),field('目标宽度',width),field('目标高度',height),field('功能、完整文案及数值',content),field('沿用风格与布局要求',instructions),start);
  const confirmationFields=el('section');confirmationFields.append(field('已实际核对完整内容与普通文字',contentCheck),field('内容对照依据',contentEvidence),field('已实际核对造型、配色与材质',styleCheck),field('风格对照依据',styleEvidence),field('本次明确确认依据',evidence));
  const previewSection=el('section');previewSection.className='card';previewSection.append(el('h3','预览与实际组件'),analyze,revise,renderPreview,preview,cards,ordinary,confirmationFields,visualConfirm,planConfirm);
  const production=el('section');production.className='card';production.append(el('h3','仅新增范围的制作批准'),el('p','透明优先路线：direct → 实际失败后 solid → alpha；取得合格交付后停止。复用组件保持具体原版本和0次新增调用。'),field('仅新增范围的最多调用次数',newBudget),field('新增范围停止条件',newStop),create,generation,assemble,review);
  const exploration=el('details');exploration.append(el('summary','新增美术：独立探索整体视觉稿'),el('p','整体视觉稿与组件制作分别批准，实际生图继续使用原聊天认证及调用领取门禁。'),field('整体视觉探索范围',visualScope),field('整体视觉最多调用次数',visualCalls),field('探索停止条件',visualStop),explore,useVisual);
  detail.append(el('summary','具体版本、原请求与执行详情'));
  if(hideStart||unified)root.append(styleGallery);
  if(unified){previewSection.replaceChildren(el('h3','正式风格预览与范围确认'),revise,renderPreview,preview,confirmationFields,visualConfirm,planConfirm);production.replaceChildren(el('h3','正式页面装配与布局确认'),assemble,review);root.append(el('h2',title),scope,status,progress,previewSection,source,target,button('refresh','核对原请求和已保存成果',refresh),detail);productionRoot.append(production);}else root.append(back,el('h2',title),el('p','优先复用适用的合格具体版本，新增组件单独批准。新页具有独立内容、布局与审核。'),scope,status,field('继续已有新页任务',creations),form,progress,previewSection,exploration,production,source,target,button('refresh','核对原请求和已保存成果',refresh),detail);
  creations.onchange=()=>{clearTimeout(polling);currentId=creations.value;loadedPlan=null;render();if(analysisPending())schedule();};
  styles.onchange=renderStyle;
  function cache(){if(projectId)drafts.set(key(),{name:name.value,width:width.value,height:height.value,content:content.value,instructions:instructions.value,style:styles.value,currentId,operation,evidence:evidence.value,contentEvidence:contentEvidence.value,styleEvidence:styleEvidence.value,contentMatches:contentCheck.checked,styleMatches:styleCheck.checked,planDigest:loadedPlan,newBudget:newBudget.value,newStop:newStop.value});}
  function renderStyle(){styleGallery.replaceChildren();const v=getProject()?.styleLibrary?.versions.find(v=>v.id===styles.value);if(!v)return;styleGallery.append(el('p',`${v.name} · 配色：${v.rules.palette}；造型：${v.rules.shape}；材质：${v.rules.material}`));for(const ref of v.references){const img=el('img');img.src=`${base()}/style-reference/${v.id}?referenceId=${ref.id}`;img.alt=`正式风格参考：${ref.name}`;styleGallery.append(img);}}
  function render(){return preserveDetails(root,projectId+':'+currentId,renderContent);}
  function renderContent(){
    const p=getProject(),c=current();if(!p||p.id!==projectId)return;onCreation?.(c);creations.replaceChildren();for(const v of (p.stylePages?.creations??[]).filter(c=>(c.mode??'new-page')===creationMode)){const o=el('option',v.name);o.value=v.id;creations.append(o);}creations.value=c?.id??'';
    scope.textContent=`工程：${p.name}；原页面：${p.pages.find(p=>p.id===sourcePageId)?.name??'已保存原范围'}${c?`；新页面：${c.name} · ${c.width} × ${c.height}；正式版本：${c.style.name} v${c.style.number}`:''}`;
    cards.replaceChildren();ordinary.replaceChildren();preview.replaceChildren();detail.dataset.disclosureKey='style-page-details';detail.replaceChildren(el('summary','具体版本、原请求与执行详情'));
    revise.hidden=true;revise.disabled=true;
    if(!c){progress.textContent='明确需求后再提交规划。';return;}
    const plan=c.plan,a=c.analyses.at(-1),outcome=analysisView(p,a),fresh=plan?.mappings.filter(m=>m.usage==='new')??[],pending=plan?.mappings.filter(m=>m.usage==='unresolved')??[];
    const rejected=outcome.status==='completed'&&['rejected','conflict'].includes(outcome.applicationStatus),label=rejected?(outcome.applicationStatus==='conflict'?'规划结果存在冲突，原结果保留':'规划结果被拒收，尚未形成可用清单'):({reserved:'原分析待核对',submitting:'正在提交原请求',queued:'分析已排队',running:'正在实际规划',unknown:'原分析结果待核实，停止重发',failed:'分析失败，原成果保留',completed:'实际规划已返回'}[outcome.status]??'原分析状态待核对');
    const recoverable=canRevise(c,outcome);revise.hidden=!recoverable;revise.disabled=!recoverable;
    progress.textContent=`${a?label:'尚未分析'}${outcome.message?'；'+outcome.message:''}${recoverable?'；核对原因后可点击“修订本次规划”，0次图片调用':''}；${plan?`${plan.mappings.filter(m=>m.usage==='reuse').length} 件复用，${fresh.length} 件新增，${pending.length} 件待明确`:'等待实际清单'}${c.review?'；已保存本页确认记录':''}`;
    if(plan&&loadedPlan!==plan.digest){loadedPlan=plan.digest;const draft=drafts.get(key()),saved=draft?.planDigest===plan.digest?draft:reviewStage==='production'?c.review:c.visualReview?.planDigest===plan.digest?c.visualReview:null;contentCheck.checked=saved?.contentMatches??false;styleCheck.checked=saved?.styleMatches??false;contentEvidence.value=saved?.contentEvidence??'';styleEvidence.value=saved?.styleEvidence??'';evidence.value=saved?.evidence??'';newBudget.value=draft?.planDigest===plan.digest?draft.newBudget:String(fresh.length);}
    for(const row of plan?.rows??[]){
      const m=plan.mappings.find(m=>m.componentId===row.id),card=el('article');card.className='card';
      if(m?.versionId){const img=el('img');img.src=`${base()}/assets/${m.versionId}`;img.alt=`复用：${row.name}`;card.append(img);}
      const basis=el('details');basis.dataset.disclosureKey='mapping:'+row.id;basis.append(el('summary','复用依据'),el('p',m?.assessment??''));
      card.append(el('h4',`${row.name} · ${{reuse:'复用具体合格版本',new:'新增',unresolved:'待明确'}[m?.usage]??'待核对'}`),el('p',row.description),basis);cards.append(card);
    }
    for(const t of plan?.ordinaryTexts??[])ordinary.append(el('p',`普通文字 · ${t.classification==='variable'?'可变数值':'固定文案'}：${t.content} · 独立可编辑`));
    if(c.preview){const img=el('img');img.src=`${base()}/references/${c.preview.referenceId}`;img.alt=`${c.name} · ${c.preview.kind==='browser-composite'?'组装预览':'实际整体视觉稿'}`;img.style.maxWidth='100%';preview.append(el('p',`${c.preview.kind==='browser-composite'?'具体原PNG与独立文字的组装预览':'实际整体视觉稿'} · ${c.visualReview?'已明确确认':'待用户查看确认'}`),img);}
    create.textContent=fresh.length?`确认仅新增范围并生成 · ${fresh.length} 件图片 · 最多 ${newBudget.value} 次`:'建立全复用可编辑图层 · 0 次新增调用';
    const b=p.sceneAssembly?.batches.find(b=>b.id===c.batchId);for(const task of p.componentGeneration?.tasks.filter(t=>t.pageId===c.pageId)??[])if(task.error||['unknown','failed','budget_exhausted'].includes(task.status))progress.textContent+=`；${task.row.name}：${task.error??task.status}`;
    if(b?.automaticAssemblyError)progress.textContent+=`；${b.automaticAssemblyError}`;
    detail.append(el('pre',JSON.stringify({creationId:c.id,styleVersionId:c.styleVersionId,analyses:c.analyses.map(a=>({...a,...analysisView(p,a)})),preview:c.preview,visualReview:c.visualReview,planReview:c.planReview,batchId:c.batchId,review:c.review},null,2)));
  }
  const analysisPending=()=>['reserved','submitting','queued','running','unknown'].includes(analysisView(getProject(),current()?.analyses.at(-1)).status);
  function schedule(){clearTimeout(polling);const turn=epoch;polling=setTimeout(()=>poll(turn),1500);}
  async function poll(turn){
    if(!own(turn))return;
    if(busyEpoch===turn){schedule();return;}
    try{
      // 原认证回写已将请求状态持久化到工程；沿用编辑器凭据只读，不重新提交。
      await refresh();
    }catch(error){
      if(own(turn))status.textContent=`原请求状态暂未读到：${error.message}。稍后继续核对，当前输入保留，不重新派发。`;
    }finally{
      if(own(turn)&&analysisPending())schedule();
    }
  }
  return {observe(){if(projectId===getProject()?.id&&!root.hidden)render();},close(){cache();epoch++;clearTimeout(polling);root.hidden=true;if(productionRoot)productionRoot.hidden=true;},async open(options={}){
    reviewStage=options.stage??'analysis';returnAction=options.onReturn??null;back.textContent=returnAction?'返回批量总览':'返回画布';
    if(unified){for(const node of [confirmationFields,status,progress,source,target]){if(node.parentElement)node.remove();(options.stage==='production'?production:previewSection).append(node);}productionRoot.hidden=options.stage!=='production';}
    epoch++;projectId=getProject().id;sourcePageId=getPage().id;root.hidden=false;loadedPlan=null;const draft=drafts.get(key()),p=getProject();
    styles.replaceChildren();for(const v of p.styleLibrary?.versions??[]){const o=el('option',`${v.name} · 正式 v${v.number}`);o.value=v.id;styles.append(o);}styles.value=options.styleVersionId??draft?.style??p.styleLibrary?.selectedVersionId??p.styleLibrary?.versions.at(-1)?.id??'';
    name.value=draft?.name??'';width.value=draft?.width??String(getPage().width);height.value=draft?.height??String(getPage().height);content.value=draft?.content??'';instructions.value=draft?.instructions??'';evidence.value=draft?.evidence??'';contentEvidence.value=draft?.contentEvidence??'';styleEvidence.value=draft?.styleEvidence??'';operation=draft?.operation;newBudget.value=draft?.newBudget??'0';if(draft?.newStop)newStop.value=draft.newStop;
    currentId=options.creationId??draft?.currentId??p.stylePages?.creations.filter(c=>(c.mode??'new-page')===creationMode&&(c.pageId===sourcePageId||c.sourcePageId===sourcePageId)).at(-1)?.id;if(current()){styles.value=current().styleVersionId;if(!draft){name.value=current().name;width.value=String(current().width);height.value=String(current().height);content.value=current().content;instructions.value=current().instructions;}}renderStyle();render();status.textContent='请明确新页面需求与正式版本；可继续原任务、查看预览或返回原画布。';
    if(analysisPending())schedule();
  }};
}

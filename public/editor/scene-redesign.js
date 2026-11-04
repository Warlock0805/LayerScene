import { preserveDetails } from './disclosure-state.js';
import { pageDraft } from './page-state.js';
export function initSceneRedesign({root,api,getProject,getPage,acceptProject,onBack,onPage,onVisual,onPlan,onGenerate,readSettings,readCandidate}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const input=(id,value='',tag='input')=>{const n=el(tag,null,id);n.value=value;return n;};
 const field=(label,n)=>{const l=el('label',label);l.append(n);return l;};
 const button=(id,label,fn)=>{const n=el('button',label,id);n.onclick=()=>guarded(fn);return n;};
 let busy=false,currentId=null,projectId=null,session=0,restoreOperation=null,formContext=null,sourceReview=null,sourceOperation=null;
 const base=()=>`/api/projects/${projectId}`;
 async function request(path,body){const ownProject=projectId,ownSession=session;const result=await api(path,body);if(ownSession!==session||getProject()?.id!==ownProject||root.hidden)throw new Error('面板已切换，请在对应工程查看已保存结果');return result;}
 const progress=el('p',null,'redesign-progress');
 const status=el('p',null,'redesign-status');status.setAttribute('role','status');
 const current=()=>getProject()?.sceneRedesign?.versions.find(v=>v.id===currentId);
 const form=()=>{const s=readSettings();return {pageId:getPage().id,requirements:s.input.visualRequirements?.trim()??'',scope:s.approval.scope.trim(),maxCalls:s.approval.maxCalls,stopCondition:s.approval.stopCondition.trim(),creationSettings:s};};
 const versions=input('redesign-version','','select'),content=el('div',null,'redesign-content'),summary=el('p'),candidate={get value(){return readCandidate();}},contentChecks=el('div',null,'redesign-content-checks'),layout=input('redesign-layout','','input'),evidence=input('redesign-evidence','','textarea'),mapping=el('div',null,'redesign-mapping'),details=el('details');
 layout.type='checkbox';
 async function save(settings){const v=await request(base()+'/redesign-proposal',{operationId:crypto.randomUUID(),...form(),creationSettings:settings});currentId=v.id;acceptProject(await request(base()));render();status.textContent='已冻结原页面及内容清单，请对照统一创作设置、范围和次数后确认。';}
 const approve=button('redesign-approve','确认探索范围与调用上限',async()=>{const v=required(),value=form();if(['requirements','scope','maxCalls','stopCondition'].some(k=>value[k]!==v[k])||JSON.stringify({...value.creationSettings.input,functions:''})!==JSON.stringify({...v.creationSettings?.input??value.creationSettings.input,functions:''}))throw new Error('需求、范围或次数已有改变，请重新审阅');const result=await request(base()+'/approve-redesign',{redesignId:v.id,digest:v.digest,actor:'user',evidence:'用户在重新设计面板对照原内容清单，明确确认显示的探索范围、调用上限与停止条件'});await accept(result);onVisual(current());status.textContent='已确认重新设计探索范围；可进入视觉稿探索，组件制作另行审阅范围与预算。';});
 const explore=button('redesign-explore','探索整体视觉稿',async()=>{const v=required();await activate('redesign');onVisual(v,{results:true});});
 const confirmVisual=button('redesign-confirm-visual','确认保留内容与新的布局',async()=>{if(!layout.checked)throw new Error('请实际查看所选视觉稿并确认新的布局');const result=await request(base()+'/redesign-visual',{redesignId:required().id,candidateId:candidate.value,contentIds:Array.from(contentChecks.children).filter(n=>n.querySelector('input')?.checked).map(n=>n.querySelector('input').value),actor:'user',evidence:evidence.value,layoutEvidence:'用户实际查看所选视觉稿并确认新的布局与外观'});await accept(result);status.textContent='视觉稿内容与新布局已确认，可分析并逐项核对组件清单。';});
 const plan=button('redesign-open-plan','查看与修订组件清单',async()=>{const v=required();await activate('redesign');if(!v.workflow?.selection)throw new Error('请先确认视觉稿保留内容与新的布局');onPlan(v.workflow.selection);});
 const confirmPlan=button('redesign-confirm-plan','确认组件清单保留全部内容',async()=>{const v=required(),d=pageDraft(getProject(),v.pageId);if(!d||d.basis.pageId!==v.pageId)throw new Error('请先分析当前重新设计视觉稿并保存组件清单');const images=Array.from(mapping.children).map(n=>({contentId:n.querySelector('select').dataset.contentId,componentId:n.querySelector('select').value}));await accept(await request(base()+'/redesign-plan',{redesignId:v.id,listDigest:d.digest,images,evidence:evidence.value,actor:'user'}));status.textContent='组件清单内容对应已确认；请在清单面板另行审阅组件制作范围、路线与调用上限。';});
 const generate=button('redesign-generate','查看组件制作与装配',async()=>{await activate('redesign');onGenerate();});
 const adopt=button('redesign-adopt','采用新的分层版本',async()=>{const v=required(),batch=getProject().sceneAssembly?.batches.filter(b=>b.pageId===v.pageId&&b.listDigest===v.planReview?.listDigest).at(-1);await accept(await request(base()+'/adopt-redesign',{redesignId:v.id,batchId:batch?.id,actor:'user',evidence:evidence.value}));status.textContent='新的分层版本已采用，图片与普通文字可分别编辑，原内容版本已保留。';});
 const source=button('redesign-source','查看原页面',()=>activate('source')),draft=button('redesign-draft','查看新的分层版本',()=>activate('redesign')),restore=button('redesign-restore','恢复原内容为独立版本',async()=>{restoreOperation??=crypto.randomUUID();await accept(await request(base()+'/restore-redesign-source',{redesignId:required().id,operationId:restoreOperation}));status.textContent='已恢复原内容为独立版本，可在画布继续编辑。';});
 const refresh=button('redesign-refresh','核对已保存进度',async()=>{acceptProject(await request(base()));render();status.textContent='已读取原记录和成果，可继续当前步骤或返回原页面。';});
 const sourceSummary=el('p',null,'redesign-source-summary'),sourceKeep=input('redesign-source-keep'),sourceEvidence=input('redesign-source-evidence','','textarea');sourceKeep.type='checkbox';
 const reviewSource=button('redesign-review-source','再核对当前原页面',async()=>{const v=required();sourceReview=await request(base()+'/reconcile-redesign-source',{redesignId:v.id,candidateId:candidate.value,reviewOnly:true});sourceOperation=crypto.randomUUID();sourceKeep.checked=false;sourceEvidence.value='';acceptProject(await request(base()));onPage(sourceReview.sourcePage.id);render();status.textContent='请对照画布上的当前原页和所选已有视觉稿，明确保留当前编辑后继续。';});
 const confirmSource=button('redesign-confirm-source','保留当前原页编辑，继续已有视觉稿',async()=>{const v=required();if(!sourceReview||sourceReview.redesignId!==v.id||sourceReview.candidateId!==candidate.value)throw new Error('请先再核对当前原页面与所选已有视觉稿');if(!sourceKeep.checked||!sourceEvidence.value.trim())throw new Error('请明确勾选保留当前原页编辑，并填写实际核对依据');const result=await request(base()+'/reconcile-redesign-source',{redesignId:v.id,operationId:sourceOperation,reviewDigest:sourceReview.digest,candidateId:candidate.value,actor:'user',evidence:sourceEvidence.value.trim()});sourceReview=null;await accept(result);status.textContent='当前原页编辑已保留，可继续确认同一已有视觉稿的内容和新布局；本次核对 0 次调用。';});
 const sourceSection=el('section');sourceSection.className='card';sourceSection.append(el('h2','原页编辑与已有视觉稿'),el('p','原页效果、位置或版本变化后，可逐项再核对。功能内容、普通文字、角色和图片具体版本须与原方案一致。保留当前原页编辑并继续所选已有候选，本操作 0 次调用。'),reviewSource,sourceSummary,field('已对照当前原页，保留全部编辑并继续所选已有视觉稿',sourceKeep),field('原页再核对依据',sourceEvidence),confirmSource);
 
 const section=el('section');section.className='card';section.append(approve,summary,content);
 const execution=el('section');execution.className='card';execution.append(el('h2','确认视觉方向与内容'),progress,explore,contentChecks,field('已实际查看并确认新的布局与外观',layout),field('实际对照与确认依据',evidence),confirmVisual,plan,mapping,confirmPlan,generate,adopt);
 details.append(el('summary','版本与执行详情'));
 root.append(el('h2','同一界面的设计版本'),el('p','保留内容，重新探索布局与外观。先确认新的整体视觉稿与组件清单，再单独批准组件制作。'),status,field('重新设计版本',versions),section,sourceSection,execution,source,draft,restore,refresh,details);
 versions.onchange=()=>{currentId=versions.value;restoreOperation=null;sourceReview=null;loadForm();render();};
 function loadForm(){}
 function required(){const v=current();if(!v)throw new Error('请先审阅重新设计范围');return v;}
 async function accept(result){acceptProject(result.project);if(result.pageId)onPage(result.pageId);render();}
 async function activate(version){await accept(await request(base()+'/activate-redesign',{redesignId:required().id,version}));status.textContent=version==='source'?'已返回原页面，原视觉依据与组件清单可继续查看。':'已返回新的分层版本，原请求和剩余额度保持。';}
 async function guarded(fn){if(busy)return;busy=true;const own=session;try{await fn();}catch(error){if(own===session)status.textContent=`${error.message}。已有成果与输入保留，可修订或返回画布。`;}finally{busy=false;}}
 function render(){return preserveDetails(root,projectId+':'+currentId,renderContent);}
 function renderContent(){
  const p=getProject();if(p?.id!==projectId)return;
  const own=current(),all=(p.sceneRedesign?.versions??[]).filter(v=>v.pageId===getPage().id||v.sourcePage.id===getPage().id||v.restores?.some(r=>r.pageId===getPage().id));versions.replaceChildren();for(const [i,v]of all.entries()){const o=el('option',`方案 ${i+1} · ${v.sourcePage.name}`);o.value=v.id;versions.append(o);}versions.value=own?.id??'';
  sourceSummary.textContent=sourceReview&&sourceReview.redesignId===own?.id?`已查看当前原页 ${sourceReview.content.length} 项内容。确认后保留当前全部编辑，继续所选已有视觉稿，0 次调用。`:own?.sourceReconciliations?.length?'已保存原页再核对记录；后续编辑须再次明确核对。':'查看当前原页与已有候选后，明确保留当前编辑并继续。';
  content.replaceChildren();contentChecks.replaceChildren();mapping.replaceChildren();details.dataset.disclosureKey='redesign-details';details.replaceChildren(el('summary','版本与执行详情'));
  if(!own){progress.textContent='';summary.textContent='先审阅当前页面的功能、普通文字、范围与次数。';return;}
  const attempts=p.visualDrafts?.attempts.filter(a=>a.approvalId===own.visualApprovalId)??[],used=attempts.filter(a=>a.dispatchedAt).length;
  summary.textContent=`保留 ${own.content.length} 项内容；探索最多 ${own.maxCalls} 次，已领取 ${used} 次，剩余 ${own.maxCalls-used} 次。${own.approval?'范围已确认。':'待用户确认范围。'}${own.status==='adopted'?'新的分层版本已采用。':''}`;
  for(const c of own.content){content.append(el('p',`${c.kind==='text'?'普通文字':'功能图片'}：${c.content}`));const box=input(null,c.id);box.type='checkbox';contentChecks.append(field(`已在所选视觉稿中核对：${c.content}`,box));}
  const d=pageDraft(p,own.pageId);
  if(d?.basis.pageId===own.pageId)for(const c of own.content.filter(c=>c.kind==='image')){const select=input(null,'','select');select.dataset.contentId=c.id;for(const row of d.rows){const o=el('option',row.name);o.value=row.id;select.append(o);}select.value=own.planReview?.images.find(m=>m.contentId===c.id)?.componentId??d.rows.find(r=>`${r.name} ${r.description}`.includes(c.content))?.id??'';mapping.append(field(`保留“${c.content}”的组件`,select));}
  const notices=[];for(const a of attempts){const state={failed:'生成失败',unknown:'返回待核实',dispatched:'已调用，等待原返回',completed:'已保全原返回',queued:'已排队，尚未调用'};const label=state[a.status]??'等待处理';notices.push(`${label}${a.error?'：'+a.error:''}`);const entry=el('details');entry.dataset.disclosureKey='redesign-attempt:'+a.id;entry.append(el('summary',label),el('p',a.error??'沿用既有视觉稿请求、调用和原返回归属'),el('pre',JSON.stringify(a,null,2)));details.append(entry);if(['failed','unknown'].includes(a.status))status.textContent=`${label}：${a.error??'请核对原请求'}。已有成果保留，可返回原页面。`;}
  if(used>=own.maxCalls&&!candidates.length)notices.push('探索预算已用尽，停止新的生成；可核对原结果、修订范围或返回原页面。');
  for(const t of p.componentGeneration?.tasks.filter(t=>t.pageId===own.pageId)??[])if(t.error||['failed','unknown','exhausted'].includes(t.status))notices.push(`组件“${t.row.name}”：${t.error??({'failed':'生成失败','unknown':'返回待核实','exhausted':'预算已用尽'}[t.status])}，可保留成果并返回对应制作记录。`);
  progress.textContent=notices.join('；');
  details.append(el('pre',JSON.stringify({sourceVersion:own.sourceVersion,redesignId:own.id,visualApprovalId:own.visualApprovalId,sourceReconciliations:own.sourceReconciliations,sourceReview,visualReview:own.visualReview,planReview:own.planReview,adoption:own.adoption},null,2)));
 }
 return {save,close(){session++;root.hidden=true;},open(){session++;projectId=getProject().id;root.hidden=false;const all=getProject().sceneRedesign?.versions??[];const relevant=all.filter(v=>v.pageId===getPage().id||v.sourcePage.id===getPage().id||v.restores?.some(r=>r.pageId===getPage().id));currentId=relevant.find(v=>v.id===currentId)?.id??relevant.at(-1)?.id??null;const nextContext=`${projectId}:${currentId}`;if(formContext!==nextContext){formContext=nextContext;sourceReview=null;loadForm();}render();status.textContent='审阅原页面内容，确认本次探索的需求、范围与调用次数。';}};
}

import {validateAnalyzedList} from './component-analysis-rules.js';
import {validateAuthorityRevision} from './batch-workbench-list-review.js';
import { requestArtifact } from './portable-project.js';
import { scopedReferenceInput, scopedReferencePrompt } from './scoped-references.js';
import { pageDraft, basisVersionId, belongsToCurrentVersion } from './page-state.js';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pngSize } from './png.js';
import { ProjectError, checkedId } from './project-service.js';
import { guardRedesignPlan, guardRedesignRequest } from './scene-redesign.js';
import { guardStylePagePlan } from './style-pages.js';
import { createPlanningRequestStore } from './planning-request-store.js';
import { validateObservations, rebaseObservations, validateAnnotations } from './component-observations.js';
import { createWorkflowRuntime } from './component-runtime.js';
import { assertVisualCandidateReviewed } from './visual-preservation.js';
import {approvedPhaseLimits} from './component-phase-limits.js';

const clone = value => structuredClone(value);
export const digest = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const text = (value,max=10000) => typeof value==='string' && value.trim().length>0 && value.length<=max;
const fail = message => {throw new ProjectError(message);};
export function validatePlan(input) {
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>200)fail('组件清单缺项：请至少填写一个图片组件');
  const names=new Set();
  const rows=input.rows.map((row,index)=>{
    if(row.id!==`C${String(index+1).padStart(2,'0')}`||!text(row.name,120)||!text(row.description)||!['透明PNG','单图'].includes(row.outputType)||!text(row.englishName,120)||! /^[a-z][a-z0-9-]*$/.test(row.englishName)||names.has(row.englishName))fail(`组件第 ${index+1} 行无效：编号须连续，五列完整，英文名须为唯一小写连字符名称`);
    names.add(row.englishName);
    if([row.name,row.description].some(v=>/[|\r\n]/.test(v)))fail(`组件 ${row.id} 内容不能含表格分隔符或换行`);
    return Object.fromEntries(['id','name','description','outputType','englishName'].map(key=>[key,row[key]]));
  });
  for(const key of ['ordinaryTexts','artworkTexts','completions','ambiguities'])if(!Array.isArray(input[key]))fail(`清单须明确记录 ${key}，没有条目时填写空列表`);
  for(const item of input.ordinaryTexts)if(!text(item.content)||!['fixed','variable','uncertain'].includes(item.classification)||item.owner!=='独立文字层')fail('普通文字须分类并归入独立文字层');
  for(const item of input.artworkTexts)if(!text(item.content)||!rows.some(row=>row.id===item.componentId))fail('艺术字须写明完整文字并绑定图片组件');
  for(const item of input.completions)if(!rows.some(row=>row.id===item.componentId)||!text(item.basis))fail('简单补全须绑定组件并写明同图依据');
  for(const item of input.ambiguities)if(!text(item.question)||!Array.isArray(item.componentIds)||!item.componentIds.length||item.componentIds.some(id=>!rows.some(r=>r.id===id)))fail('关键歧义须定位受影响组件');
  for(const item of input.ordinaryTexts) {
    const exclusion=item.exclusion;
    if(exclusion!==undefined){
      if(exclusion?.protocol!=='ordinary-text-exclusion-v1'||!text(exclusion.sourceReferenceId,100)||!/^[a-f0-9]{64}$/.test(exclusion.sourceSha256??'')||!['标题','说明','普通文字','文字','文案'].includes(exclusion.category)||!text(exclusion.evidence)||!Array.isArray(exclusion.componentIds)||!exclusion.componentIds.length||new Set(exclusion.componentIds).size!==exclusion.componentIds.length||exclusion.componentIds.some(id=>!rows.some(row=>row.id===id&&row.description.split(/[。；;]/).some(clause=>/(不包含|去除|排除)/.test(clause)&&clause.includes(exclusion.category)))))fail(`普通文字“${item.content}”的本图分类排除协议不完整或图片未明确排除该类内容`);
    }else if(!rows.some(row=>row.description.includes(item.content)&&/(不包含|去除|排除)/.test(row.description)))fail(`普通文字“${item.content}”须在图片描述中明确排除`);
    if(item.classification==='uncertain'&&!input.ambiguities.length)fail('不确定文字须记录受影响项的待澄清问题');
  }
  return {rows,ordinaryTexts:clone(input.ordinaryTexts),artworkTexts:clone(input.artworkTexts),completions:clone(input.completions),ambiguities:clone(input.ambiguities),visualNotes:typeof input.visualNotes==='string'?input.visualNotes:''};
}
const markdown = rows => ['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...rows.map(row=>`| ${row.id} | ${row.name} | ${row.description} | ${row.outputType} | ${row.englishName} |`)].join('\n')+'\n';
export function createReferencePlanning(service) {
  const runtime=createWorkflowRuntime();
  const requestStore=createPlanningRequestStore(service);
  const freshReference=(id,reference)=>{
    const result=clone(reference);
    if(service.current(id).portableRecovery&&typeof result.file==='string')result.path=resolve(service.directory(id),result.file);
    return requestArtifact(service,id,result);
  };
  const state = id => {
    const p = service.current(id);
    p.referencePlanning ??= { references: [], requests: [], versions: [], approvals: [], draft: null };
    return p.referencePlanning;
  };
  const selectedDraft=(id,pageId)=>{
    const p=service.current(id),plan=state(id),s=p.continuousCreation,analyses=(s?.analyses??[]).filter(a=>belongsToCurrentVersion(p,pageId,a)),selected=analyses.find(a=>a.key===s.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),versions=[...plan.versions].reverse().filter(d=>d.basis.pageId===pageId&&belongsToCurrentVersion(p,pageId,d.basis));
    if(!selected){const draft=pageDraft(p,pageId);return draft&&belongsToCurrentVersion(p,pageId,draft.basis)?draft:undefined;}
    const request=plan.requests.find(r=>r.requestId===selected.requestId),inputDigest=request?.context?.inputDigest??selected.draftInputDigest;
    if((request?.status??selected.status)!=='completed')return undefined;
    return versions.find(d=>d.basis.inputDigest===inputDigest);
  };
  async function upload(id, { name, role, png, pageId, versionId, includeReferenceId }) {
    if (!['structure','style'].includes(role)) throw new ProjectError('参考用途须为结构或风格');
    if (typeof name !== 'string' || !name.trim() || name.length > 120 || !/\.png$/i.test(name) || /[\\/\x00-\x1f]/.test(name)) throw new ProjectError('参考图须使用有效的 PNG 文件名');
    const page=pageId!==undefined?service.pageFor(service.current(id),pageId):null;
    if(versionId&&(!page||role!=='structure'||png!==undefined||!page.instances.some(i=>i.type==='image'&&i.versionId===versionId)))throw new ProjectError('请选择当前界面的图片作为原图');
    const bytes = versionId?await service.asset(id,versionId):Buffer.from(png ?? '', 'base64'), size = pngSize(bytes), referenceId = randomUUID();
    const directory = join(service.directory(id), 'references');
    await mkdir(directory,{recursive:true});
    const filename = `${referenceId}.png`;
    await writeFile(join(directory,filename),bytes,{flag:'wx'});
    const project=service.current(id),plan=state(id);
    plan.references.push({id:referenceId,name,role,...size,sha256:digest(bytes),file:`references/${filename}`,path:resolve(directory,filename),...(page&&role==='structure'?{source:{kind:'page-source',pageId,createdAt:new Date().toISOString(),...(versionId?{versionId}:{})}}:{})});
    project.revision++;
    try{await service.save(id);}catch(error){if(service.current(id)===project){plan.references=plan.references.filter(r=>r.id!==referenceId);project.revision--;}throw error;}
    const savedProject=clone(service.current(id));
    return includeReferenceId===true?{project:savedProject,referenceId}:savedProject;
  }
  async function image(id, referenceId) {
    const ref=state(id).references.find(r=>r.id===checkedId(referenceId));
    if(!ref)throw new ProjectError('参考图不存在',404);
    const bytes=await readFile(join(service.directory(id),ref.file));
    if(digest(bytes)!==ref.sha256)throw new ProjectError(`参考图摘要不符：${ref.name}，请重新上传`,409);
    return bytes;
  }
  async function storeDraft(id,input,basis,selection) {
    const project=service.current(id),plan=state(id),value=validatePlan(input),version=plan.versions.length+1;
    const dialogue=basis.kind==='image-component-analysis';
    const initial=dialogue?JSON.stringify(project):null;
    const reference=plan.references.find(r=>r.id===basis.visualBasis.referenceId)||plan.references.find(r=>basis.references.some(b=>b.id===r.id));
    for(const item of value.ordinaryTexts)if(item.exclusion&&(item.exclusion.sourceReferenceId!==reference?.id||item.exclusion.sourceSha256!==reference?.sha256))fail('普通文字分类排除须属于本图已冻结的来源与摘要');
    const observations=validateObservations(input,{...value,basis,version},reference);
    const annotations=validateAnnotations(input,{...value,basis,version},reference);
    if(annotations.some(a=>observations.some(o=>o.componentId===a.componentId)))fail('同一组件的待核验标注与已确认观察不能混用，请先核对边界');
    const body={...value,observations,...(annotations.length?{annotations}:{}),basis:clone(basis),version},hash=digest(body);
    const stem=reference.file.slice(0,-4);
    const historyFile=dialogue?`references/plan-${hash}(组件列表).md`:`references/plan-${String(version).padStart(4,'0')}(组件列表).md`;
    const listFile=dialogue?historyFile:`${stem}(组件列表).md`;
    const historyText=markdown(value.rows),historyPath=join(service.directory(id),historyFile);
    if(dialogue&&basis.workflow&&selection?.continuousCreation)
      await validateAuthorityRevision(service,{entry:{artifact:{path:historyPath}},markdown:historyText},
        file=>validateAnalyzedList(service,file,basis.workflow));
    let historyWritten=false;
    try{await writeFile(historyPath,historyText,{flag:'wx'});historyWritten=true;}
    catch(error){if(error.code!=='EEXIST'||await readFile(historyPath,'utf8')!==historyText)throw error;}
    const draft={...body,digest:hash,listFile,historyFile,createdAt:new Date().toISOString()};
    if(dialogue){
      const referencePlanning={...plan,versions:[...plan.versions,draft],draft};
      try{
        return await service.save(id,{componentList:{referencePlanning,continuousCreation:selection?.continuousCreation},validate(){
          if(service.current(id)!==project||JSON.stringify(project)!==initial)
            throw new ProjectError('保存清单期间工程已变化，请重新核对。',409);
        }});
      }catch(error){
        if(historyWritten)await rm(historyPath,{force:true}).catch(()=>{});
        throw error;
      }
    }
    await writeFile(join(service.directory(id),listFile),markdown(value.rows));
    plan.versions.push(clone(draft));if(belongsToCurrentVersion(service.current(id),basis.pageId,basis))plan.draft=draft;service.current(id).revision++;
    await service.save(id);return clone(service.current(id));
  }
  async function revise(id,input) {
    return service.candidateOperation(id,async()=>{
    const plan=state(id),original=plan.versions.find(d=>d.digest===input.baseDigest),draft=selectedDraft(id,original?.basis.pageId);
    if(!draft||input.baseDigest!==draft.digest)throw new ProjectError('清单版本已变化，请返回当前清单后修订',409);
    return storeDraft(id,{...input,observations:input.observations??rebaseObservations(draft,input.rows)},draft.basis);
    });
  }
  async function approve(id,input,{persist=true}={}) {
    const plan=state(id),original=plan.versions.find(d=>d.digest===input.digest),draft=selectedDraft(id,original?.basis.pageId);
    if(!draft||input.digest!==draft.digest)throw new ProjectError('清单摘要已变化，请审阅当前版本后确认',409);
    guardRedesignPlan(service,id,draft,input);
    guardStylePagePlan(service,id,draft,input);
    if(!Array.isArray(input.componentIds)||!input.componentIds.length||new Set(input.componentIds).size!==input.componentIds.length||input.componentIds.some(id=>!draft.rows.some(row=>row.id===id)))fail('请明确选择当前清单内的组件范围');
    if(!['list-only','transparent-first-v3'].includes(input.route))fail('请选择仅规划清单或透明优先路线');
    if(!Number.isInteger(input.maxCalls)||input.maxCalls<0||input.maxCalls>1200||(input.route==='list-only'?input.maxCalls!==0:input.maxCalls<input.componentIds.length))fail('调用预算无效：仅规划须为0，制作路线须覆盖所选范围首轮调用');
    if(input.memberBudgets!==undefined&&(!Array.isArray(input.memberBudgets)||input.memberBudgets.length!==input.componentIds.length||new Set(input.memberBudgets.map(m=>m.componentId)).size!==input.componentIds.length||input.memberBudgets.some(m=>!input.componentIds.includes(m.componentId)||!Number.isInteger(m.maxCalls)||m.maxCalls<1||m.maxCalls>(draft.rows.find(r=>r.id===m.componentId).outputType==='单图'?4:6))||input.memberBudgets.reduce((n,m)=>n+m.maxCalls,0)!==input.maxCalls))fail('逐件调用额度须唯一覆盖批准成员，且合计等于调用上限');
    for(const member of input.memberBudgets??[])approvedPhaseLimits(input,member.componentId,draft.rows.find(row=>row.id===member.componentId).outputType);
    if(!text(input.stopCondition,2000))fail('请填写明确停止条件');
    if(!['user','agent-validation'].includes(input.actor)||!['production','validation'].includes(input.purpose))fail('请明确实际确认者及生产或验收用途');
    if(input.actor==='agent-validation'&&input.purpose!=='validation')fail('代理验收确认不能作为生产授权');
    if(input.route!=='list-only') {
      if(draft.basis.visualBasis.mode!=='uploaded')fail('当前仍待视觉稿确认，请先仅确认清单规划');
      const blocked=draft.ambiguities.flatMap(item=>item.componentIds);
      if(input.componentIds.some(id=>blocked.includes(id)))fail('所选范围含待澄清组件，请先排除受影响项或修订清单');
    }
    for(const ref of draft.basis.references)if(digest(await image(id,ref.id))!==ref.sha256)fail('参考图与当前清单的冻结摘要不符，请重新分析');
    const receipt={id:randomUUID(),digest:draft.digest,version:draft.version,pageId:draft.basis.pageId,interfaceId:draft.basis.interfaceId??service.current(id).conversationBindings.interfaces.find(i=>i.pageIds.includes(draft.basis.pageId))?.id,interfaceVersionId:basisVersionId(service.current(id),draft.basis),requestId:draft.basis.requestId??null,listFile:draft.listFile,historyFile:draft.historyFile,inputDigest:draft.basis.inputDigest,references:await Promise.all(draft.basis.references.map(ref=>freshReference(id,ref))),componentIds:clone(input.componentIds),route:input.route,maxCalls:input.maxCalls,stopCondition:input.stopCondition,actor:input.actor,purpose:input.purpose,source:'local-editor-explicit-confirmation',productionAuthorized:input.actor==='user'&&input.purpose==='production'&&input.route!=='list-only',createdAt:new Date().toISOString()};
    if(input.memberBudgets)receipt.memberBudgets=clone(input.memberBudgets);
    plan.approvals.push(receipt);service.current(id).revision++;if(persist)await service.save(id);return clone(service.current(id));
  }
  const hooks={saveRequest:requestStore.save,restoreRequest:requestStore.restore,
    async prepareRequest(input) {
      const c=input.context;
      if(!c||!Array.isArray(c.referenceIds)||!c.referenceIds.length||new Set(c.referenceIds).size!==c.referenceIds.length)fail('请先上传并选择参考图');
      const project=service.current(c.projectId),page=project.pages.find(p=>p.id===c.pageId),plan=state(project.id);
      const redesign=guardRedesignRequest(service,project.id,c.pageId);
      if(!page)fail('目标页面不存在');
      const usage=await scopedReferenceInput(service,{state,image},project.id,c.referenceBindings===undefined?plan.pageReferenceUsages?.[page.id]??{}:c);
      const referenceIds=[...new Set([...c.referenceIds,...(usage.referenceBindings??[]).map(b=>b.referenceId)])];
      const references=await Promise.all(referenceIds.map(id=>{const r=plan.references.find(value=>value.id===id);if(!r||r.deletedAt)fail('选中的参考图已删除，请先恢复或重新选择');return freshReference(project.id,r);}));
      for(const ref of references)await image(project.id,ref.id);
      for(const ref of references){const candidate=project.visualDrafts?.candidates.find(c=>c.id===ref.source?.candidateId);if(candidate)assertVisualCandidateReviewed(service,project.id,candidate);}
      if(!['uploaded','explore'].includes(c.visualBasis?.mode))fail('请明确直接采用上传图或先探索视觉稿');
      if(c.visualBasis.mode==='uploaded'&&!references.some(r=>r.id===c.visualBasis.referenceId))fail('请从选中参考中指定整体视觉依据');
      const workflow=await (service.workflowRuntime??runtime).requireWorkflow();
      const interfaceVersionId=basisVersionId(project,c),interfaceId=project.conversationBindings.interfaces.find(i=>i.pageIds.includes(page.id))?.id;
      if(interfaceVersionId&&!project.visualDrafts?.pageSelections?.[page.id]&&project.visualDrafts?.selection?.pageId!==page.id){const versions=plan.pageVersionSelections??={};if(versions[page.id]!==interfaceVersionId)service.bumpTargets(project.id,page.instances.map(i=>i.id));versions[page.id]=interfaceVersionId;}
      const previousDraft=[...plan.versions].reverse().find(d=>d.basis.pageId===page.id&&basisVersionId(project,d.basis)===interfaceVersionId);
      const frozen={kind:'reference-analysis',...usage,...(usage.referenceBindings?.length?{referenceInstructions:scopedReferencePrompt(usage.referenceBindings,usage.referenceResolutions)}:{}),workflow,projectId:project.id,pageId:page.id,interfaceId,interfaceVersionId,requestId:input.requestId,page:{id:page.id,name:page.name,width:page.width,height:page.height},references,visualBasis:clone(c.visualBasis),instructions:input.text,...(c.observationProtocol?{observationProtocol:c.observationProtocol}:{}),...(redesign?{preservedContent:clone(redesign.content),redesignId:redesign.id}:{}),previousDraftDigest:previousDraft?.digest??null,...(previousDraft?{previousDraft:clone(Object.fromEntries(['digest','version','rows','ordinaryTexts','artworkTexts','completions','ambiguities','visualNotes','observations','annotations'].filter(key=>previousDraft[key]!==undefined).map(key=>[key,previousDraft[key]])))}:{})};
      return {context:{...frozen,inputDigest:digest(frozen),taskRef:'.scratch/layerscene/issues/07-reference-and-component-plan.md'}};
    },
    async onRecordChange(record) {
      const plan=state(record.context.projectId),prior=plan.requests.find(r=>r.requestId===record.requestId);
      const {persisting,...safe}=record;
      if(safe.application){const {project,...application}=safe.application;safe.application=application;}
      // 凭据由消息桥持有，工程只保存可核对的请求与结果。
      if(prior)Object.assign(prior,clone(safe));else plan.requests.push(clone(safe));
      if(record.status==='closed'){
        for(const mirror of service.current(record.context.projectId).continuousCreation?.analyses??[])if(mirror.requestId===record.requestId)mirror.status='closed';
      }
      await service.save(record.context.projectId);
    },
    async completeRequest(record,event) {
      return service.candidateOperation(record.context.projectId,async()=>{
      const c=record.context,r=event.result,plan=state(c.projectId);
      const rejected=message=>({status:'rejected',message,candidate:clone(r??null)});
      if(!r||r.projectId!==c.projectId||r.pageId!==c.pageId||r.inputDigest!==c.inputDigest)return rejected('分析回写的页面或冻结输入摘要不符');
      const currentDigest=()=>[...state(c.projectId).versions].reverse().find(d=>d.basis.pageId===c.pageId&&(!c.interfaceVersionId||basisVersionId(service.current(c.projectId),d.basis)===c.interfaceVersionId))?.digest??null;
      const alreadySaved=record.requestId&&plan.versions.find(d=>d.basis.requestId===record.requestId&&d.basis.inputDigest===c.inputDigest);
      if(alreadySaved){
        if(digest(validatePlan(r))!==digest(Object.fromEntries(Object.keys(validatePlan(r)).map(k=>[k,alreadySaved[k]]))))return rejected('原分析已有不同清单结果，禁止覆盖');
        await service.save(c.projectId);
        const activate=belongsToCurrentVersion(service.current(c.projectId),c.pageId,c)&&currentDigest()===alreadySaved.digest;
        return {status:activate?'applied':'archived',message:'同一原分析清单已恢复保存，当前编辑保留。',project:clone(service.current(c.projectId))};
      }
      if(currentDigest()!==c.previousDraftDigest)return {status:'conflict',message:'分析期间清单已有修订，结果保留为候选，当前草稿受到保护。',candidate:clone(r)};
      try {
        for(const ref of c.references)if(digest(await image(c.projectId,ref.id))!==ref.sha256)fail('参考图与冻结分析输入的摘要不符');
        if(currentDigest()!==c.previousDraftDigest)return {status:'conflict',message:'分析期间清单已有修订，结果保留为候选，当前草稿受到保护。',candidate:clone(r)};
        const page=service.current(c.projectId).pages.find(p=>p.id===c.pageId);if(!page||page.width!==c.page.width||page.height!==c.page.height)return rejected('分析期间目标页面尺寸已变化，请重新核对');
        const project=await storeDraft(c.projectId,r,c),activate=belongsToCurrentVersion(service.current(c.projectId),c.pageId,c);
        return {status:activate?'applied':'archived',message:activate?'分析已形成清单草稿，请逐项检查后另行确认规划范围。':'分析已保存到原界面版本；采用该版本后可查看，当前版本与编辑受到保护。',project};
      }catch(error){if(error.code||error.status>=500)throw error;return rejected(error.message);}
      });
    },
  };
  return {state,upload,image,revise,approve,hooks,storeDraft};
}

import { randomUUID } from 'node:crypto';
import { assertPriorProductionPreservation, assertProductionPreservedLayers, freezeProductionReview, matchesProductionContract, matchesProductionReplayScope, productionDraftChange, styleProductionBatchKey } from './production-scope.js';
import { allocateProductionBudgets, selectedProductionScope } from '../../public/editor/business-operation.js';
import { assertVisualCandidateReviewed } from './visual-preservation.js';
import { isDeepStrictEqual } from 'node:util';
import { digest, validatePlan } from './reference-planning.js';
import { ProjectError } from './project-service.js';
import { qualifiedVersion, checkedQualifiedVersion, checkReuseAssessment } from './version-reuse.js';
import { join } from 'node:path';
import { pngSize } from './png.js';
import { createAssemblyBatch, planAssembly, applyAssembly, reviewAssembly } from './scene-assembly.js';
import { visualPageState, stylePageDraft } from './page-state.js';
import { validateObservations, validateAnnotations } from './component-observations.js';
import { requestArtifact } from './portable-project.js';
import { scopedReferenceInput, checkScopedReference, scopedReferencePrompt } from './scoped-references.js';
import {preDispatchRejection} from '../bridge/server.js';

const copy = value => structuredClone(value);
const fail = message => { throw new ProjectError(message, 409); };
const text = (value, max = 10000) => typeof value === 'string' && !!value.trim() && value.length <= max;
export const stylePageFor = (project, pageId) => project.stylePages?.creations.find(c => c.pageId === pageId);
export function guardStylePageContent(service, id, c, action) {
  const candidate=service.current(id).visualDrafts?.candidates.find(v=>v.id===c.visualSource?.candidateId);if(candidate)assertVisualCandidateReviewed(service,id,candidate);
  if (service.stylePageGuard) return service.stylePageGuard(c, { action, project: service.current(id) });
  if (c.mode === 'restyle') fail('上传转换须先在上传入口确认结构和内容对应');
}
export function guardStylePagePlan(service, id, draft, input) {
  const c = stylePageFor(service.current(id), draft?.basis?.pageId); if (!c || input.route === 'list-only') return;
  guardStylePageContent(service, id, c, 'approve-plan');
  if (!c.planReview || c.planReview.listDigest !== draft.digest || c.visualReview?.planDigest !== c.plan.digest || draft.basis.styleVersionId !== c.styleVersionId) fail('请在沿用项目风格入口确认当前完整预览及组件清单');
  if (input.componentIds?.some(id => c.plan.mappings.find(m => m.componentId === id)?.usage !== 'new')) fail('仅新增清单成员可以获得新制作批准；复用与待明确项不进入调用预算');
}
export function guardStylePageMembers(service, id, pageId, listDigest, members) {
  const c = stylePageFor(service.current(id), pageId); if (!c) return;
  guardStylePageContent(service, id, c, 'assembly-members');
  if (c.planReview?.listDigest !== listDigest || c.visualReview?.planDigest !== c.plan?.digest) fail('请先确认当前同风格页面的完整预览及清单');
  for (const m of members ?? []) { const mapping = c.plan.mappings.find(v => v.componentId === m.componentId); if (!mapping || mapping.usage === 'unresolved' || (mapping.usage === 'reuse' ? m.kind !== 'qualified-version' || m.versionId !== mapping.versionId || m.sourceComponentId !== mapping.sourceComponentId : m.kind === 'qualified-version')) fail(`组件 ${m.componentId} 超出已确认的复用或新增范围`); }
}

// 正式版本是不可变输入；创建页、分析、预览和装配分别保存自己的身份。
export function createStylePages(service, { planning, visual, guardCreation }) {
  if (guardCreation) service.stylePageGuard = guardCreation;
  const state = id => service.current(id).stylePages ??= { creations: [] };
  const creation = (id, key) => { const c = state(id).creations.find(c => c.id === key); if (!c) fail('同风格页面记录不存在'); return c; };
  const save = async id => { service.current(id).revision++; await service.save(id); return copy(service.current(id)); };
  const inspect = (id, key) => {
    const c = copy(creation(id, key));
    if (!service.current(id).pages.some(p=>p.id===c.pageId)) { c.status='target_missing'; c.assembly={status:'target_missing',message:'目标页面已被撤销，原需求、版本及合格素材仍保留'}; }
    else if (c.batchId) { c.assembly = service.assemblyState(id, c.batchId); if (c.status === 'complete' && c.assembly.status !== 'complete') c.status = c.assembly.status; }
    return { creation: c, project: copy(service.current(id)) };
  };
  async function resolveStyle(id, versionId, pageId) {
    const p = service.current(id), library = await service.styleVersions(id, { pageId });
    if (service.current(id) !== p) fail('读取正式风格时工程已重开，请重新核对');
    const version = library.versions.find(v => v.id === versionId);
    if (!version?.available) fail(`正式风格不可用：${version?.warnings?.join('；') ?? '请选择具体正式版本'}`);
    const { available, warnings, ...frozen } = version;
    return frozen;
  }
  async function start(id, input) {
    // createPage 已提供串行、撤销和稳定 operationId。外层不重复持锁。
    if (!text(input.operationId, 90) || !/^[\w-]+$/.test(input.operationId)) fail('需要稳定的操作标识');
    const prior = state(id).creations.find(c => c.operationId === input.operationId);
    if (prior) { if (!isDeepStrictEqual(prior.input, input)) fail('操作标识已有其他页面范围'); await service.save(id); return inspect(id, prior.id); }
    if (!text(input.name, 120) || !text(input.content) || !text(input.instructions)) fail('请明确新页面名称、功能与普通文字内容、风格要求');
    if (![input.width, input.height].every(n => Number.isInteger(n) && n >= 1 && n <= 8192)) fail('页面尺寸须为1至8192整数');
    const p = service.current(id), source = service.pageFor(p, input.sourcePageId);
    const style = await resolveStyle(id, input.styleVersionId, source.id);
    let creationSettings;
    if(input.creationSettings){
      const settings=input.creationSettings,expectedMode=input.mode==='restyle'?'style-restyle':'style-new-page';
      if(settings.mode!==expectedMode||settings.input?.pageId!==source.id||settings.range?.kind!=='single'||settings.range.pageIds?.length!==1||settings.range.pageIds[0]!==source.id||settings.input.width!==input.width||settings.input.height!==input.height)fail('统一创作设置与新页面范围不符，请重新核对');
      creationSettings={...copy(settings),input:{...copy(settings.input),...await scopedReferenceInput(service,planning,id,settings.input)}};
    }
    const reuseCandidates = [];
    for (const version of p.versions) {
      try { const { task } = qualifiedVersion(service, id, version.componentId, version.id); reuseCandidates.push({ componentId: version.componentId, versionId: version.id, name: p.components.find(c=>c.id===version.componentId).name, path: join(service.directory(id),'assets',`${version.id}.png`), sha256: version.sha256, width: version.width, height: version.height, sourceSpecification: copy(task.row), sourceTaskId: task.id }); } catch { /* 没有生产归属的导入图不作为合格复用候选。 */ }
    }
    let structure = null;
    if (input.mode !== undefined && !['new-page','restyle'].includes(input.mode)) fail('创建模式无效');
    if (input.mode === 'restyle') {
      const ref = planning.state(id).references.find(r => r.id === input.structureReferenceId && !r.deletedAt);
      if (!ref) fail('上传转换须明确真实结构参考');
      await planning.image(id, ref.id); structure = { ...copy(ref), role: 'structure' };
    } else if (input.structureReferenceId !== undefined) fail('结构参考须明确使用上传转换范围');
    if (service.current(id) !== p || !p.pages.includes(source)) fail('创建期间原页面已变化，请重新核对');
    const result = await service.createPage(id, { operationId: `style-${input.operationId}`, name: input.name, width: input.width, height: input.height });
    return service.candidateOperation(id, async () => {
      const old = state(id).creations.find(c => c.operationId === input.operationId);
      if (old) { if (!isDeepStrictEqual(old.input, input)) fail('操作标识已有其他页面范围'); return inspect(id, old.id); }
      const pageId = result.pageOperations.find(o => o.operationId === `style-${input.operationId}`).pageId;
      service.pageFor(service.current(id), pageId);
      const body = { mode: input.mode ?? 'new-page', ...(creationSettings?{creationSettings}:{}), structure, reuseCandidates, sourcePageId: source.id, pageId, name: input.name.trim(), width: input.width, height: input.height, content: input.content.trim(), instructions: input.instructions.trim(), styleVersionId: style.id, style };
      const c = { id: randomUUID(), operationId: input.operationId, input: copy(input), ...body, digest: digest(body), analyses: [], status: 'awaiting_analysis', createdAt: new Date().toISOString() };
      state(id).creations.push(c); await save(id); return inspect(id, c.id);
    });
  }
  function currentPlanPage(id, c) {
    const page = service.pageFor(service.current(id), c.pageId);
    if (page.width !== c.width || page.height !== c.height) fail('目标页面尺寸已变化，请返回需求修订；已有成果保留');
    return page;
  }
  const scopeFor = c => digest({ creationDigest: c.digest, visualReferenceId: c.visualSource?.referenceId ?? null });
  const latestAnalysis = c => [...c.analyses].reverse().find(a => a.scopeKey === scopeFor(c));
  function analysisOutcome(id, analysis) {
    const record = planning.state(id).requests.find(r => r.requestId === analysis.requestId);
    return { status: record?.status ?? analysis.status, applicationStatus: record?.application?.status ?? analysis.applicationStatus, message: record?.application?.message ?? analysis.applicationMessage ?? record?.error ?? analysis.error, inputDigest: record?.context?.inputDigest ?? analysis.inputDigest ?? null };
  }
  async function analyze(id, input, submit) {
    const reservation = await service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId); currentPlanPage(id, c);
      const scopeKey = scopeFor(c), prior = latestAnalysis(c);
      const replayAnalysis=async analysis=>{
        const failure=analysis.submissionFailure,request=failure?.input;
        if(analysis!==prior||analysis.scopeKey!==scopeKey||analysis.creationDigest!==c.digest||
           analysis.status!=='blocked_before_dispatch'||failure?.protocol!=='bridge-pre-dispatch-rejection-v1'||
           !['resolve-target','prepare-request','verify-prepared-request'].includes(failure.phase)||!Number.isFinite(Date.parse(failure.rejectedAt))||
           failure.requestId!==analysis.requestId||request?.requestId!==analysis.requestId||
           request.context?.projectId!==id||request.context?.creationId!==c.id||request.context?.creationDigest!==c.digest||
           failure.inputSha256!==digest({text:request.text,context:request.context})||
           planning.state(id).requests.some(record=>record.requestId===analysis.requestId))
          return {existing:true,analysis:copy(analysis)};
        analysis.status='reserved';delete analysis.submissionFailure;
        await save(id);
        return {analysis:copy(analysis),creationId:c.id,request:copy(request)};
      };
      let revision;
      if(input.analysisRevision!==undefined){
        if(!text(input.analysisRevision,100)||!/^[\w-]+$/.test(input.analysisRevision))fail('补充核验需要稳定的analysisRevision');
        const replay=c.analyses.find(a=>a.analysisRevision===input.analysisRevision);if(replay)return replayAnalysis(replay);
        const plan=requiredPlan(c);if(input.basePlanDigest!==plan.digest)fail('当前正式风格清单已变化，请先重新读取并保存修订');
        if(prior&&!['completed','failed','closed'].includes(analysisOutcome(id,prior).status))fail('原规划仍在处理或返回未知，请核对原请求');
        revision={analysisRevision:input.analysisRevision,previousDraft:copy(plan),instructions:input.instructions??''};
      }else if (input.revisionId !== undefined) {
        if (!text(input.revisionId,100) || !/^[\w-]+$/.test(input.revisionId)) fail('规划修订需要稳定的revisionId');
        const replay = c.analyses.find(a => a.revisionId === input.revisionId);
        if (replay) {
          if (replay.scopeKey !== scopeKey || input.baseRequestId !== undefined && input.baseRequestId !== replay.previousRequestId) fail('此修订标识已用于另一份原规划范围');
          return replayAnalysis(replay);
        }
        if (!prior) fail('请先提交原规划，再对已确定失败的结果明确修订');
        if (c.plan) fail('当前已有有效规划，不能通过失败修订静默替换');
        if (input.baseRequestId !== undefined && input.baseRequestId !== prior.requestId) fail('原规划已变化，请查看当前拒收或失败结果后修订');
        const outcome = analysisOutcome(id,prior);
        if (!(outcome.status === 'failed' || outcome.status === 'completed' && ['rejected','conflict'].includes(outcome.applicationStatus))) fail('原规划仍在处理、返回未知或尚无明确拒收结论；只能核对原请求，不能修订或重新派发');
        revision = { revisionId: input.revisionId, previousRequestId: prior.requestId, previousInputDigest: outcome.inputDigest, reason: outcome.message ?? '原规划已确定失败' };
      } else if (prior) return replayAnalysis(prior);
      const instructions = input.instructions ?? '';
      if (typeof instructions !== 'string' || instructions.length > 12000) fail('补充分析要求须为不超过12000字的文本，可留空');
      await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      const analysis = { requestId: randomUUID(), status: 'reserved', createdAt: new Date().toISOString(), creationDigest: c.digest, scopeKey, ...(revision ?? {}), instructions: instructions.trim() };
      c.analyses.push(analysis); if(!c.plan)c.status='awaiting_analysis'; await save(id);
      return { analysis: copy(analysis), creationId: c.id };
    });
    if (reservation.existing) return { ...inspect(id, input.creationId), request: reservation.analysis };
    const c = creation(id, reservation.creationId), request = reservation.request??{ requestId: reservation.analysis.requestId, text: (reservation.analysis.previousDraft?'实际查看当前源图，对照context.previousDraft已保存清单与标注补充核验；保留明确修订意图，补齐所有成员布局和普通文字。\n':'')+analysisInstructions(c,reservation.analysis), context: { projectId: id, pageId: c.pageId, creationId: c.id, creationDigest: c.digest, ...(reservation.analysis.revisionId ? { revisionId: reservation.analysis.revisionId } : {}) } };
    try {
      const record = await submit(request);
      const a = creation(id, c.id).analyses.find(a => a.requestId === request.requestId);
      a.status = planning.state(id).requests.find(r=>r.requestId===record.requestId)?.status ?? record.status;
      delete a.error;delete a.submissionFailure;await service.save(id);
      return { ...inspect(id, c.id), request: record };
    } catch (error) {
      const a = creation(id, c.id).analyses.find(a => a.requestId === request.requestId);
      const proof=error.notDispatched&&preDispatchRejection(error);
      if(proof?.requestId===request.requestId){
        a.status='blocked_before_dispatch';a.error=error.message;a.submissionFailure={...proof,input:copy(request)};
      }else{
        a.status='unknown';a.error=`原请求待核对：${error.message}；不自动重新派发`;
        delete a.submissionFailure;
      }
      await service.save(id);throw error;
    }
  }
  function analysisInstructions(c,analysis) {
    return `${analysis?.revisionId ? `用户已明确修订本次规划，沿用相同creation/page及冻结内容与正式版本；原结果和终态保留。本次须纠正原拒收或失败原因：${analysis.reason}\n` : ''}${c.mode === 'restyle' ? (c.creationSettings?.input?.creationControls?.layout==='change'?'实际查看上传结构参考，按目标设计尺寸修改布局，保留功能内容、控件数量与业务状态，按正式风格重设计。':'实际查看上传结构参考，保留其功能内容及组织，仅将外观转换为正式风格。') : ''}实际查看冻结正式风格参考及合格组件原图，为新页面规划完整的可编辑界面。新页内容：${c.content}\n风格要求：${c.instructions}\n${analysis?.instructions ? `补充分析要求：${analysis.instructions}\n` : ''}优先复用具体合格版本；按造型、功能、固定内容、颜色、材质和状态判断，不按名称猜测。返回五列rows、ordinaryTexts、artworkTexts、completions、ambiguities；图片描述明确排除普通文字。另返回mappings，每项componentId、usage(reuse/new/unresolved)、assessment；assessment必须是1至4000字的string文本，使用七项标签：造型：…；功能：…；固定内容：…；颜色：…；材质：…；状态：…；适用依据：…，不能传object或字段字典；reuse带sourceComponentId/versionId。返回layout:{evidence,images:[{componentId,sourceBBox,placement:{x,y,width,height,rotation},z,evidence}],texts:[{textIndex,placement,style,z,evidence}]}。sourceBBox为${c.visualSource ? `已选择原图 ${c.visualSource.width}×${c.visualSource.height} 原始像素中的观察框` : `待审阅 ${c.width}×${c.height} 新页组装预览中的观察框`}，placement为目标画布中交付图的独立显示框。所有图片和普通文字均须完整覆盖，不补造模板。不能复用的项明确为新增或待明确；本请求只规划，不授权生图。原图与具体素材路径在context中。结果带projectId/pageId/creationId/styleVersionId/inputDigest。`;
  }
  function placement(p) {
    if (!p || !['x','y','width','height'].every(k => Number.isFinite(p[k]) && Math.abs(p[k]) <= 100000) || p.width <= 0 || p.height <= 0 || p.rotation !== undefined && !Number.isFinite(p.rotation)) fail('每个成员需要独立有效的交付显示框');
    return { x: p.x, y: p.y, width: p.width, height: p.height, rotation: p.rotation ?? 0 };
  }
  async function validateResult(id, c, result) {
    const plan = validatePlan(result), mappings = result.mappings, layout = result.layout;
    if (!Array.isArray(mappings) || mappings.length !== plan.rows.length || new Set(mappings.map(m => m.componentId)).size !== mappings.length) fail('须逐项标记组件复用、新增或待明确');
    for (const row of plan.rows) {
      const m = mappings.find(m => m.componentId === row.id);
      if (!m || !['reuse','new','unresolved'].includes(m.usage)) fail(`组件 ${row.id} 的复用归属待明确`);
      if (!text(m.assessment,4000)) fail(`组件 ${row.id} 的assessment须为1至4000字的string文本，按造型、功能、固定内容、颜色、材质、状态、适用依据七项标签填写，不能传object`);
      checkReuseAssessment(service, m.assessment);
      if (m.usage === 'reuse') {
        if (!c.reuseCandidates.some(s => s.versionId === m.versionId && s.componentId === m.sourceComponentId)) fail(`组件 ${row.id} 必须引用冻结候选中的具体合格版本`);
        await checkedQualifiedVersion(service, id, m.sourceComponentId, m.versionId);
      } else if ('versionId' in m || 'sourceComponentId' in m) fail(`组件 ${row.id} 新增或待明确项不能冒用旧版本`);
    }
    if (!layout || !text(layout.evidence) || !Array.isArray(layout.images) || !Array.isArray(layout.texts) || layout.images.length !== plan.rows.length || layout.texts.length !== plan.ordinaryTexts.length) fail('完整预览须逐项记录图片和独立普通文字布局');
    const imageIds = new Set(), textIds = new Set();
    const images = layout.images.map(m => {
      if (!plan.rows.some(r => r.id === m.componentId) || imageIds.has(m.componentId)) fail('图片布局归属重复或缺失'); imageIds.add(m.componentId);
      if (!Array.isArray(m.sourceBBox) || m.sourceBBox.length !== 4 || !m.sourceBBox.every(Number.isInteger) || m.sourceBBox[0] < 0 || m.sourceBBox[1] < 0 || m.sourceBBox[2] <= m.sourceBBox[0] || m.sourceBBox[3] <= m.sourceBBox[1] || m.sourceBBox[2] > (c.visualSource?.width ?? c.width) || m.sourceBBox[3] > (c.visualSource?.height ?? c.height)) fail('新页源图观察框超出目标视觉依据');
      if (!text(m.evidence) || !Number.isFinite(m.z)) fail('每个图片布局需要实际依据和层级');
      return { componentId: m.componentId, sourceBBox: copy(m.sourceBBox), placement: placement(m.placement), z: m.z, evidence: m.evidence };
    });
    const texts = layout.texts.map(m => {
      if (!Number.isInteger(m.textIndex) || !plan.ordinaryTexts[m.textIndex] || textIds.has(m.textIndex)) fail('普通文字必须逐项独立布局'); textIds.add(m.textIndex);
      if (!text(m.evidence) || !Number.isFinite(m.z)) fail('每项文字需要实际依据和层级');
      service.validateText({ style: m.style });
      if (!m.style || !['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight'].every(k => m.style[k] !== undefined)) fail('普通文字预览须有明确完整样式');
      return { textIndex: m.textIndex, placement: placement(m.placement), style: copy(m.style), z: m.z, evidence: m.evidence };
    });
    return { ...plan, mappings: copy(mappings), layout: { evidence: layout.evidence, images, texts } };
  }
  const requiredPlan = c => { if (!c.plan) fail('请先取得实际规划，不能用空页面代替创建结果'); return c.plan; };
  function listState(id,pageId){
    const p=service.current(id),c=stylePageFor(p,pageId),draft=stylePageDraft(p,pageId);if(!c)fail('正式风格目标不存在');
    const source=p.referencePlanning.references.find(r=>r.id===draft?.basis.visualBasis.referenceId),batch=p.sceneAssembly?.batches.find(b=>b.id===c.batchId),assembly=batch?service.assemblyState(id,batch.id):null,scope={members:[],newComponentIds:[],existingComponentIds:[],blockedComponentIds:[],maxNewCalls:0};
    const cards=(draft?.rows??[]).map(row=>{const mapping=c.plan.mappings.find(m=>m.componentId===row.id),member=(p.sceneAssembly?.batches??[]).filter(b=>b.pageId===pageId&&b.listDigest===c.planReview?.listDigest).flatMap(b=>b.members).find(m=>m.componentId===row.id),observation=draft.observations.find(o=>o.componentId===row.id),reuseCandidates=c.reuseCandidates.filter(v=>v.sourceSpecification.outputType===row.outputType).map(v=>({...copy(v),sourceComponentId:v.componentId,sourcePageName:c.style.page.name,compatibility:'冻结正式风格中的具体合格版本，仍须核对当前内容与边界。'}));
      const task=member&&p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId),execution=assembly?.members.find(m=>m.componentId===row.id),instance=service.pageFor(p,pageId).instances.find(n=>n.id===(execution?.instanceId??task?.binding?.instanceId)),versionId=execution?.versionId??task?.binding?.versionId;
      if(mapping?.usage==='reuse'){const sha256=member?.source?.sha256??p.versions.find(version=>version.id===mapping.versionId)?.sha256;scope.members.push({...copy(member??{...mapping,kind:'qualified-version',maxCalls:0}),sha256});scope.existingComponentIds.push(row.id);}else if(mapping?.usage==='new'){scope.members.push(member?{...copy(member),qualified:!!versionId,remainingCalls:task?.recovery?.remainingCalls??null}:{componentId:row.id});if(member){scope.existingComponentIds.push(row.id);}else scope.newComponentIds.push(row.id);}else scope.blockedComponentIds.push(row.id);
      return {componentId:row.id,row:copy(row),status:mapping?.usage==='unresolved'?'awaiting_clarification':task?.requestStatus==='unknown'?'unknown':task?.requestStatus==='failed'?'failed':task?.status??'ready',observation,reuseCandidates,...(mapping?.usage==='reuse'?{reuse:copy(mapping),versionId:mapping.versionId}:{}),...(versionId?{versionId}:{}),...(instance?{instanceId:instance.id}:{})};
    });scope.maxNewCalls=scope.newComponentIds.length;
    return {pageId,pageDigest:digest(service.pageFor(p,pageId)),draft,listDigest:c.planReview?.listDigest??null,source:copy(source),cards,ordinaryTexts:copy(draft?.ordinaryTexts??[]),analysis:{status:draft?'completed':'not_started',isCurrentDraft:!!draft},scope,batch:copy(batch),assembly};
  }
  async function replacePlan(id,c,next,metadata={}){
    const p=service.current(id),previous=copy(c);
    c.planRevisions??=[];c.planRevisions.push({plan:copy(c.plan),visualReview:copy(c.visualReview),planReview:copy(c.planReview),restyleReview:copy(c.restyleReview),batchId:c.batchId,review:copy(c.review)});
    c.plan={...next,digest:digest(next),targetVersion:c.plan.targetVersion,analysisInputDigest:c.plan.analysisInputDigest,requestId:c.plan.requestId,listVersion:(c.plan.listVersion??1)+1,status:'pending-review',...metadata};
    for(const key of ['visualReview','planReview','restyleReview','previewRequest','batchId','review','assemblyStarted','appliedMembers'])delete c[key];c.status='awaiting_preview';
    if(c.visualSource)c.preview={kind:'visual-draft',...copy(c.visualSource),planDigest:c.plan.digest,status:'pending-user-review'};
    try{await save(id);}catch(error){if(service.current(id)===p){p.stylePages.creations[p.stylePages.creations.findIndex(v=>v.id===c.id)]=previous;p.revision--;}throw error;}
    return {project:copy(p),state:listState(id,c.pageId)};
  }
  async function revisePlan(id,input){return service.candidateOperation(id,async()=>{
    const p=service.current(id),c=stylePageFor(p,input.pageId),old=requiredPlan(c);if(input.baseDigest!==old.digest)fail('正式风格清单版本已变化，请重新读取当前清单');assertPlanTarget(id,c);
    const value=validatePlan(input),draft=stylePageDraft(p,c.pageId),source=p.referencePlanning.references.find(r=>r.id===draft.basis.visualBasis.referenceId),ordered=items=>copy(items??[]).sort((a,b)=>a.componentId.localeCompare(b.componentId));
    if(isDeepStrictEqual(value,Object.fromEntries(Object.keys(value).map(k=>[k,draft[k]])))&&[draft,old,stylePageDraft(p,c.pageId,{review:false})].some(base=>isDeepStrictEqual(ordered(input.observations),ordered(base.observations))&&isDeepStrictEqual(ordered(input.annotations),ordered(base.annotations))))return {project:copy(p),state:listState(id,c.pageId)};
    const observations=validateObservations(input,{...value,basis:draft.basis,version:draft.version+1},source),annotations=validateAnnotations(input,{...value,basis:draft.basis,version:draft.version+1},source);
    const origins=input.componentOrigins??value.rows.map(r=>({componentId:r.id,from:[r.id]})),mappings=[],images=[];
    for(const row of value.rows){const from=origins.find(o=>o.componentId===row.id)?.from??[],prior=from.map(id=>old.rows.find(r=>r.id===id)).find(Boolean),mapping=prior&&old.mappings.find(m=>m.componentId===prior.id),image=prior&&old.layout.images.find(m=>m.componentId===prior.id);
      mappings.push(prior&&from.length===1&&isDeepStrictEqual({...row,id:prior.id},prior)?{...copy(mapping),componentId:row.id}:{componentId:row.id,usage:'unresolved',assessment:'清单内容或成员已修订，请在组件制作中明确具体合格版本或选择新制作，并重新核对完整预览。'});
      if(image){const region=observations.find(o=>o.componentId===row.id)??annotations.find(a=>a.componentId===row.id);images.push({...copy(image),componentId:row.id,...(region?{sourceBBox:copy(region.referenceBBox)}:{})});}
    }
    const texts=old.layout.texts.filter(m=>value.ordinaryTexts[m.textIndex]).map(copy);
    return replacePlan(id,c,{...value,observations,annotations,mappings,layout:{...copy(old.layout),images,texts}});
  });}
  async function selectReuse(id,input){return service.candidateOperation(id,async()=>{
    const c=stylePageFor(service.current(id),input.pageId),plan=requiredPlan(c);if(input.listDigest!==plan.digest||input.pageDigest!==digest(currentPlanPage(id,c)))fail('正式风格清单或目标已变化，请重新审阅');
    if(c.batchId)fail('当前清单已有冻结制作范围，请保留原批准或先明确修订清单');const row=plan.rows.find(r=>r.id===input.componentId);if(!row)fail('组件不属于当前正式风格清单');
    let mapping={componentId:row.id,usage:'new',assessment:'用户明确选择按当前正式风格与清单制作新组件，普通文字独立。'};
    if(input.versionId!==null){const candidate=c.reuseCandidates.find(v=>v.versionId===input.versionId&&v.componentId===input.sourceComponentId);if(!candidate||candidate.sourceSpecification.outputType!==row.outputType)fail('请选择适配当前输出类型的冻结合格版本');const {version}=await checkedQualifiedVersion(service,id,input.sourceComponentId,input.versionId);if(version.sha256!==input.sha256)fail('合格素材摘要已变化');const assessment=input.assessment??'用户对照原图确认造型、功能、固定内容、颜色、材质和状态适用，普通文字独立';checkReuseAssessment(service,assessment);mapping={...mapping,usage:'reuse',versionId:version.id,sourceComponentId:version.componentId,assessment};}
    return replacePlan(id,c,{...Object.fromEntries(['rows','ordinaryTexts','artworkTexts','completions','ambiguities','visualNotes','observations','annotations','layout'].filter(k=>plan[k]!==undefined).map(k=>[k,copy(plan[k])])),mappings:plan.mappings.map(m=>m.componentId===row.id?mapping:copy(m))});
  });}
  const assertPlanTarget = (id,c,onChange=fail) => { if (digest(currentPlanPage(id,c)) !== c.plan.targetVersion) onChange('规划后目标页面已有编辑，请返回需求修订或明确关联当前对象；当前编辑保留'); };
  async function preview(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), plan = requiredPlan(c), p = service.current(id), page = currentPlanPage(id, c), targetDigest = digest(page);
      assertPlanTarget(id,c);await validateResult(id,c,plan);
      if (plan.mappings.some(m => m.usage !== 'reuse')) fail('包含新增或待明确组件；请先按独立预算探索整体视觉稿，不能用缺件合成预览确认');
      await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      const assets = [], layers = [];
      for (const image of plan.layout.images) {
        const mapping = plan.mappings.find(m => m.componentId === image.componentId);
        await checkedQualifiedVersion(service, id, mapping.sourceComponentId, mapping.versionId);
        const bytes = await service.asset(id, mapping.versionId);
        assets.push({ versionId: mapping.versionId, png: bytes.toString('base64') });
        layers.push({ id: image.componentId, type: 'image', name: plan.rows.find(r => r.id === image.componentId).name, versionId: mapping.versionId, ...image.placement, z: image.z, effectiveVisible: true });
      }
      for (const item of plan.layout.texts) layers.push({ id: `T${item.textIndex}`, type: 'text', content: plan.ordinaryTexts[item.textIndex].content, style: copy(item.style), ...item.placement, z: item.z, effectiveVisible: true });
      if (service.current(id) !== p || digest(currentPlanPage(id, c)) !== targetDigest) fail('预览期间目标页面已变化；当前编辑保留，请重新查看');
      const snapshot = { creationId: c.id, planDigest: plan.digest, layout: { width: c.width, height: c.height, layers: layers.sort((a,b) => a.z-b.z) }, assets };
      const snapshotDigest = digest(snapshot);
      c.previewRequest = { snapshotDigest, planDigest: plan.digest, targetDigest }; await save(id);
      return { ...snapshot, snapshotDigest };
    });
  }
  async function storePreview(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), plan = requiredPlan(c), request = c.previewRequest;
      if (!request || input.planDigest !== plan.digest || input.snapshotDigest !== request.snapshotDigest || digest(currentPlanPage(id, c)) !== request.targetDigest) fail('合成预览与冻结页面或清单不符，请重新查看完整预览');
      const bytes = Buffer.from(input.png ?? '', 'base64'), size = pngSize(bytes);
      if (size.width !== c.width || size.height !== c.height) fail('完整合成预览尺寸须与新页面一致');
      if (c.preview?.sha256 === digest(bytes) && c.preview.planDigest === plan.digest) return inspect(id, c.id);
      await planning.upload(id, { name: '同风格页面组装预览.png', role: 'structure', png: input.png });
      const reference = planning.state(id).references.at(-1);
      reference.source = { kind: 'browser-composite', creationId: c.id, planDigest: plan.digest, snapshotDigest: request.snapshotDigest, styleVersionId: c.styleVersionId };
      c.preview = { kind: 'browser-composite', referenceId: reference.id, sha256: reference.sha256, planDigest: plan.digest, snapshotDigest: request.snapshotDigest, status: 'pending-user-review' };
      delete c.visualReview; delete c.planReview; c.status = 'awaiting_visual_confirmation'; await save(id); return inspect(id, c.id);
    });
  }
  function confirmation(input) {
    if (input.actor !== 'user' || input.contentMatches !== true || !text(input.contentEvidence)) fail('请实际核对完整页面内容与普通文字，并记录内容确认依据');
    if (input.styleMatches !== true || !text(input.styleEvidence)) fail('风格不符或尚未确认；请对照正式版本的造型、配色与材质返回修订');
    if (!text(input.evidence)) fail('须记录用户的明确确认依据');
  }
  async function confirmVisual(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), plan = requiredPlan(c); confirmation(input);await validateResult(id,c,plan);
      assertPlanTarget(id,c);
      guardStylePageContent(service, id, c, 'confirm-visual');
      if (!c.preview || c.preview.sha256 !== input.previewSha256 || c.preview.planDigest !== plan.digest) fail('请先查看当前清单的完整视觉预览');
      await planning.image(id, c.preview.referenceId); await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      c.visualReview = { ...copy(input), planDigest: plan.digest, referenceId: c.preview.referenceId, source: c.preview.kind, confirmedAt: new Date().toISOString() };
      c.preview.status = 'user-confirmed'; c.status = 'awaiting_plan_confirmation'; await save(id); return inspect(id, c.id);
    });
  }
  async function explore(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId); currentPlanPage(id, c);
      if(c.visualApprovalId){const current=visualPageState(service.current(id),c.pageId),approval=current.approvals.find(a=>a.id===c.visualApprovalId);if(input.input&&(current.input?.digest!==c.visualInputDigest||['scope','maxCalls','stopCondition'].some(key=>input[key]!==approval?.[key])))fail('正式风格视觉探索的原输入或预算已变化，请恢复原输入并在原批准范围内修订');return inspect(id,c.id);}
      if (input.actor !== 'user' || !text(input.evidence) || !text(input.scope) || !text(input.stopCondition) || !Number.isInteger(input.maxCalls) || input.maxCalls < 1 || input.maxCalls > 20) fail('整体视觉探索须独立确认范围、1至20次上限与停止条件');
      await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      if(input.input&&(input.input.functions!==c.content||input.input.width!==c.width||input.input.height!==c.height))fail('正式风格新页的冻结内容与尺寸已变化，请返回当前需求核对');
      await visual.saveInput(id, { ...input.input, pageId: c.pageId, width: c.width, height: c.height, functions: c.content, visualRequirements: input.input?.visualRequirements??`${c.instructions}\n正式规则：${JSON.stringify(c.style.rules)}` });
      const inputState = visualPageState(service.current(id), c.pageId).input;
      await visual.approve(id, { pageId: c.pageId, inputDigest: inputState.digest, scope: input.scope, maxCalls: input.maxCalls, stopCondition: input.stopCondition, actor: 'user', purpose: 'production', authorizationEvidence: input.evidence });
      c.visualApprovalId = visual.state(id).approvals.at(-1).id; c.visualInputDigest = inputState.digest; c.status = 'exploring_visual'; await save(id); return inspect(id, c.id);
    });
  }
  async function useGeneratedVisual(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), state = visualPageState(service.current(id), c.pageId), selected = state.selection, candidate = state.candidates.find(v => v.id === selected?.candidateId);
      if (!candidate || state.input?.digest !== c.visualInputDigest || selected.inputDigest !== c.visualInputDigest || candidate.approvalId !== c.visualApprovalId) fail('请先在本页独立批准的视觉探索中明确选用实际视觉稿');
      assertVisualCandidateReviewed(service,id,candidate);
      await visual.image(id, candidate.id);
      const ref = planning.state(id).references.find(r => r.id === selected.referenceId);
      if (!ref || ref.source?.candidateId !== candidate.id) fail('视觉稿原图与选用记录不符');
      if (c.visualSource?.referenceId === ref.id) return inspect(id, c.id);
      c.visualSource = { referenceId: ref.id, sha256: ref.sha256, width: ref.width, height: ref.height, candidateId: candidate.id, rawResultPath: candidate.rawResultPath };
      delete c.plan; delete c.preview; delete c.visualReview; delete c.planReview; c.status = 'awaiting_analysis'; await save(id); return inspect(id, c.id);
    });
  }
  async function confirmPlan(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), plan = requiredPlan(c);
      guardStylePageContent(service, id, c, 'confirm-plan');
      assertPlanTarget(id,c);
      if (input.actor !== 'user' || !text(input.evidence) || input.planDigest !== plan.digest || c.visualReview?.planDigest !== plan.digest) fail('请先确认当前完整视觉预览，再明确确认组件清单与复用、新增及待明确范围');
      if (c.planReview?.planDigest === plan.digest) { await service.save(id); return inspect(id, c.id); }
      const ref = planning.state(id).references.find(r => r.id === c.preview.referenceId); await planning.image(id, ref.id);
      const references = [copy(ref), ...(c.structure && c.structure.id !== ref.id ? [copy(c.structure)] : []), ...c.style.references.filter(r => r.id !== ref.id).map(r => ({ ...copy(r), role: 'style' }))];
      const basis = { kind: 'style-page-plan', projectId: id, pageId: c.pageId, page: { id: c.pageId, name: c.name, width: c.width, height: c.height }, creationId: c.id, styleVersionId: c.styleVersionId, styleDigest: c.style.digest, inputDigest: plan.analysisInputDigest, references, visualBasis: { mode: 'uploaded', referenceId: ref.id } };
      const observations = plan.layout.images.map(m => ({ componentId: m.componentId, sourceReferenceId: ref.id, sourceSha256: ref.sha256, referenceBBox: copy(m.sourceBBox), includes: plan.rows.find(r => r.id === m.componentId).description, excludes: `独立普通文字：${plan.ordinaryTexts.map(t => t.content).join('、') || '无'}；其余组件`, evidence: `${m.evidence}；用户对照完整预览确认：${c.visualReview.contentEvidence}；${c.visualReview.styleEvidence}`, observationMethod: 'actual-image-review', status: 'observed' }));
      await planning.storeDraft(id, { ...plan, observations, annotations:[] }, basis);
      const d = planning.state(id).draft;
      c.planReview = { planDigest: plan.digest, listDigest: d.digest, actor: input.actor, evidence: input.evidence }; c.status = 'awaiting_creation'; await save(id); return inspect(id, c.id);
    });
  }
  function productionBatch(id,c,ids){
    const batches=service.current(id).sceneAssembly?.batches??[];
    if(!c.planReview)return {batches};
    const key=styleProductionBatchKey(c.id,c.planReview.listDigest,c.plan.rows.filter(row=>ids.includes(row.id)).map(row=>row.id));
    const prior=batches.find(batch=>batch.operationId===key)||(c.batchId?batches.find(batch=>batch.id===c.batchId&&batch.listDigest===c.planReview.listDigest&&batch.members.length===ids.length&&batch.members.every(member=>ids.includes(member.componentId))):null);
    return {key,batches,prior};
  }
  async function create(id, input) {
    return service.candidateOperation(id, async () => {
      const p=service.current(id);let createdApprovalId,createdBatchId,ownRevision=0,changedCreation,previousCreation;try{
      const c=creation(id,input.creationId);
      if(!p.pages.some(page=>page.id===c.pageId))throw productionDraftChange(service,'目标页面已删除，请重新审阅制作范围');
      if(input.listDigest!==undefined&&input.listDigest!==c.plan?.digest)throw productionDraftChange(service,'正式风格清单已修订，请重新审阅实际成员与预算');
      const plan=requiredPlan(c);
      guardStylePageContent(service, id, c, 'create');
      if (!c.planReview || c.planReview.planDigest !== plan.digest || c.visualReview?.planDigest !== plan.digest) fail('请先分别确认完整预览和当前组件清单');
      currentPlanPage(id, c); await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      const ids=input.componentIds??plan.rows.map(r=>r.id);if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!plan.rows.some(r=>r.id===id)))fail('请选择当前实际清单中的制作成员');
      const {key,batches,prior}=productionBatch(id,c,ids);
      if(!prior&&input.expectedPageDigest!==undefined&&input.expectedPageDigest!==digest(currentPlanPage(id,c)))throw productionDraftChange(service,'目标页面已变化，请重新审阅本图范围');
      if(!prior&&input.expectedScope!==undefined&&!isDeepStrictEqual(input.expectedScope,selectedProductionScope(listState(id,c.pageId).scope,ids)))throw productionDraftChange(service,'组件成员、复用版本或执行范围已变化，请重新审阅本图');
      const page=currentPlanPage(id,c),draft=p.referencePlanning.versions.find(d=>d.digest===c.planReview.listDigest),scope={members:plan.mappings.filter(m=>ids.includes(m.componentId)&&m.usage!=='unresolved').map(m=>({componentId:m.componentId,kind:m.usage==='reuse'?'qualified-version':'production'}))};
      const priorReview=prior?.confirmation?.productionReview;
      if(input.productionReview!==undefined)assertProductionPreservedLayers(service,page,input.productionReview,priorReview);
      assertPriorProductionPreservation(service,id,prior);
      const productionReview=prior?priorReview:freezeProductionReview(service,p,page,draft,scope,input.productionReview);
      if(!prior&&!productionReview)fail('新制作批次须先完成覆盖与保留要求审阅');
      if(prior){
        if(priorReview&&input.productionReview!==undefined){
          const {preservedLayers,...original}=priorReview;
          const {preservedLayers:ignored,...current}=freezeProductionReview(service,p,page,draft,scope,input.productionReview);
          if(!isDeepStrictEqual(original,current))throw productionDraftChange(service,'制作范围与保留要求已变化，请重新审阅新范围；原任务保留');
        }
        if(!matchesProductionContract(prior,input)||!matchesProductionReplayScope(prior,input.expectedScope))throw productionDraftChange(service,'制作契约已变化，请修订清单并重新审阅确认；原批准与任务保留');c.batchId=prior.id;return {...inspect(id,c.id),batch:copy(prior)};
      }
      const earlier=batches.filter(b=>b.pageId===c.pageId&&b.listDigest===c.planReview.listDigest).flatMap(b=>b.members);
      if(!earlier.length)assertPlanTarget(id,c,message=>{throw productionDraftChange(service,message);});
      const unresolved=plan.mappings.filter(m=>ids.includes(m.componentId)&&m.usage==='unresolved').map(m=>m.componentId),selected=plan.mappings.filter(m=>ids.includes(m.componentId)&&!unresolved.includes(m.componentId)),fresh=selected.filter(m=>m.usage==='new'&&!earlier.some(v=>v.componentId===m.componentId)),members=[];
      if (!selected.length) fail('全部组件待明确；请返回需求修订，已有素材保留');
      if (fresh.length) {
        if (input.actor !== 'user' || input.purpose !== 'production' || input.route !== 'transparent-first-v3' || !text(input.stopCondition) || !Number.isInteger(input.maxCalls) || input.maxCalls < fresh.length) fail('新增组件须单独确认范围、透明优先路线、调用上限和停止条件');
        if (input.maxCalls > fresh.reduce((n,m) => n + (plan.rows.find(r => r.id === m.componentId).outputType === '单图' ? 4 : 6), 0)) fail('新增调用上限超过所选组件路线允许次数');
        await planning.approve(id, { digest: c.planReview.listDigest, componentIds: fresh.map(m => m.componentId), route: input.route, maxCalls: input.maxCalls, stopCondition: input.stopCondition, actor: input.actor, purpose: input.purpose, ...(input.memberBudgets?{memberBudgets:input.memberBudgets}:{}) },{persist:false});
        const approval = planning.state(id).approvals.at(-1);createdApprovalId=approval.id;ownRevision++;let remaining = input.maxCalls;

        const budgets=input.memberBudgets??allocateProductionBudgets(plan.rows,fresh.map(member=>member.componentId),input.maxCalls);
        for (const m of fresh) { const maxCalls=budgets.find(budget=>budget.componentId===m.componentId).maxCalls;members.push({ componentId: m.componentId, approvalId: approval.id, maxCalls }); remaining -= maxCalls; }
        if (remaining) fail('新增调用上限超过所选组件路线允许次数');
      } else if (input.maxCalls !== 0) fail('全部复用时新增调用上限须为0');
      for (const m of selected.filter(m => m.usage === 'reuse')) members.push({ kind: 'qualified-version', componentId: m.componentId, sourceComponentId: m.sourceComponentId, versionId: m.versionId, assessment: m.assessment });
      for(const m of selected.filter(m=>m.usage==='new'&&earlier.some(v=>v.componentId===m.componentId)))members.push(copy(earlier.find(v=>v.componentId===m.componentId)));
      members.sort((a,b) => plan.rows.findIndex(r => r.id === a.componentId)-plan.rows.findIndex(r => r.id === b.componentId));
      const batch = await createAssemblyBatch(service, id, { operationId: key, pageId: c.pageId, listDigest: c.planReview.listDigest, confirmation:{route:input.route??'transparent-first-v3',maxCalls:input.maxCalls,stopCondition:input.stopCondition,memberBudgets:input.memberBudgets??null,productionReview},members },{persist:false});
      createdBatchId=batch.id;ownRevision++;changedCreation=c;previousCreation={batchId:c.batchId,status:c.status};c.batchId = batch.id; c.status = fresh.length ? 'creating_components' : 'awaiting_assembly';ownRevision++;await save(id); return { ...inspect(id, c.id), batch };
      }catch(error){if(service.current(id)===p){p.referencePlanning.approvals=p.referencePlanning.approvals.filter(a=>a.id!==createdApprovalId);if(p.sceneAssembly)p.sceneAssembly.batches=p.sceneAssembly.batches.filter(b=>b.id!==createdBatchId);if(changedCreation){if(previousCreation.batchId===undefined)delete changedCreation.batchId;else changedCreation.batchId=previousCreation.batchId;changedCreation.status=previousCreation.status;}p.revision-=ownRevision;}throw error;}
    });
  }
  async function assemble(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), p = service.current(id), batch = p.sceneAssembly?.batches.find(b => b.id === c.batchId);
      guardStylePageContent(service, id, c, 'assemble');
      if (!batch || c.planReview?.listDigest !== batch.listDigest) fail('请先确认组件清单与范围并建立原装配批次');
      const placed = new Set(c.appliedMembers ?? []), images = [];
      for (const m of c.plan.layout.images.filter(m => batch.members.some(b => b.componentId === m.componentId) && !placed.has(m.componentId))) {
        const member = batch.members.find(v => v.componentId === m.componentId), task = p.componentGeneration?.tasks.find(t => t.requestId === member.requestId);
        if (member.kind !== 'qualified-version' && !task?.binding) continue;
        const node = currentPlanPage(id, c).instances.find(n => n.id === task?.binding?.instanceId);
        if (task?.binding && !node) fail(`组件 ${m.componentId} 已被撤销，保留素材，不由装配恢复原对象`);
        if (node && (!isDeepStrictEqual(node, task.assemblyInitialTarget?.instance) || service.targetVersion(id,node) !== task.assemblyInitialTarget?.targetVersion)) fail(`组件 ${m.componentId} 已有人工编辑，请返回原装配入口明确关联，当前布局保留`);
        images.push({ componentId: m.componentId, ...(node ? { instanceId: node.id, placeExisting: true } : {}), referenceBBox: copy(m.sourceBBox), placement: copy(m.placement), z: m.z, evidence: m.evidence, restoreMissing: true });
      }
      if (!images.length && c.assemblyStarted) return { ...inspect(id, c.id), state: service.assemblyState(id, batch.id) };
      const texts = c.plan.layout.texts.map(m => ({ textRef: batch.texts[m.textIndex].textRef, placement: copy(m.placement), style: copy(m.style), z: m.z, evidence: m.evidence }));
      const plan = await planAssembly(service, id, { batchId: batch.id, sourceReferenceId: batch.source.id, sourceSha256: batch.source.sha256, evidence: c.plan.layout.evidence, images, texts });
      const result = await applyAssembly(service, id, { batchId: batch.id, planDigest: plan.digest, operationId: `style-page-apply-${plan.digest}`, restoreMissing: true });
      c.assemblyStarted = true; c.appliedMembers = [...new Set([...(c.appliedMembers ?? []), ...Object.keys(batch.imageBindings ?? {})])];
      c.status = result.state.status === 'awaiting_layout_review' ? 'awaiting_layout_review' : 'partial'; await save(id);
      return { ...inspect(id, c.id), state: service.assemblyState(id, batch.id) };
    });
  }
  async function review(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId); if (!c.batchId) fail('请先完成组件制作与装配');
      guardStylePageContent(service, id, c, 'review');
      await resolveStyle(id, c.styleVersionId, c.sourcePageId);
      if (input.status === 'pass') confirmation(input);
      const page = currentPlanPage(id, c), batch = service.current(id).sceneAssembly.batches.find(b => b.id === c.batchId);
      if (input.status === 'pass') {
        for (const [index,t] of c.plan.ordinaryTexts.entries()) { const n = page.instances.find(n => n.id === batch.textBindings?.[batch.texts[index].textRef]); if (n?.type !== 'text' || n.content !== t.content) fail(`普通文字“${t.content}”缺失或不符，保留已有图层，可返回修改`); }
        if (c.plan.mappings.some(m => m.usage === 'unresolved')) fail('仍有待明确组件，当前只为部分成果');
      }
      const result = await reviewAssembly(service, id, { batchId: c.batchId, pageDigest: input.pageDigest, status: input.status, reviewer: input.actor, evidence: [input.evidence,input.contentEvidence,input.styleEvidence].filter(Boolean).join('；') });
      c.review = { ...copy(input), pageDigest: result.pageDigest }; c.status = input.status === 'pass' ? 'complete' : 'needs_revision'; await save(id); return { ...inspect(id, c.id), state: result };
    });
  }
  const hooks = {
    ...planning.hooks,
    async prepareRequest(input) {
      if (!input.context?.creationId) return planning.hooks.prepareRequest(input);
      const ctx = input.context, c = creation(ctx.projectId, ctx.creationId); currentPlanPage(ctx.projectId, c);
      if (ctx.pageId !== c.pageId || ctx.creationDigest !== c.digest || !c.analyses.some(a => a.requestId === input.requestId)) fail('分析与冻结新页面范围不符');
      const analysis = c.analyses.find(a=>a.requestId===input.requestId);
      if (analysis.revisionId !== ctx.revisionId || latestAnalysis(c)?.requestId !== input.requestId) fail('规划请求已被明确修订，请只沿用当前分析身份');
      await resolveStyle(ctx.projectId, c.styleVersionId, c.sourcePageId);
      const references = [];
      for (const r of c.style.references) { await service.styleReference(ctx.projectId, { versionId: c.styleVersionId, referenceId: r.id }); references.push({ ...await requestArtifact(service, ctx.projectId, r), role: 'style' }); }
      if (c.structure) { await planning.image(ctx.projectId, c.structure.id); references.push(await requestArtifact(service, ctx.projectId, c.structure)); }
      if (c.visualSource) { await planning.image(ctx.projectId, c.visualSource.referenceId); references.push({ ...await requestArtifact(service, ctx.projectId, planning.state(ctx.projectId).references.find(r => r.id === c.visualSource.referenceId)), role: 'structure' }); }
      const reuseCandidates = await Promise.all(c.reuseCandidates.map(v => requestArtifact(service, ctx.projectId, v, `assets/${v.versionId}.png`)));
      const scoped={referenceBindings:[],referenceResolutions:copy(c.creationSettings?.input.referenceResolutions??[])};
      for(const binding of c.creationSettings?.input.referenceBindings??[]){const reference=await checkScopedReference(service,planning,ctx.projectId,binding.reference);scoped.referenceBindings.push({...copy(binding),reference});if(!references.some(r=>r.id===reference.id))references.push(reference);}
      const body = { kind: 'style-page-analysis', projectId: ctx.projectId, pageId: c.pageId, creationId: c.id, creationDigest: c.digest, instructions: analysis.instructions ?? '', ...(analysis.revisionId ? { analysisRevision: { revisionId: analysis.revisionId, previousRequestId: analysis.previousRequestId, previousInputDigest: analysis.previousInputDigest, reason: analysis.reason } } : {}), ...(c.creationSettings?{...scoped,referenceInstructions:scopedReferencePrompt(scoped.referenceBindings,scoped.referenceResolutions)}:{}), ...(analysis.previousDraft?{previousDraft:copy(analysis.previousDraft),analysisRevision:analysis.analysisRevision}:{}), visualSource: copy(c.visualSource ?? null), styleVersionId: c.styleVersionId, style: copy(c.style), reuseCandidates, requirements: { name: c.name, width: c.width, height: c.height, content: c.content, instructions: c.instructions }, references, targetVersion: digest(currentPlanPage(ctx.projectId, c)), protocol: 'style-page-plan-v1' };
      analysis.inputDigest=digest(body);
      return { context: { ...body, inputDigest: digest(body), taskRef: c.mode === 'restyle' ? '.scratch/layerscene/issues/18-restyle-uploaded-scene.md' : '.scratch/layerscene/issues/17-new-scene-from-style.md' } };
    },
    async onRecordChange(record) {
      if (record.context?.kind === 'style-page-analysis') {
        const c = creation(record.context.projectId, record.context.creationId), a = c.analyses.find(a => a.requestId === record.requestId);
        if (a) {
          a.status = record.status; a.error = record.error;
          if(record.application){a.applicationStatus=record.application.status;a.applicationMessage=record.application.message;}
          if(latestAnalysis(c)?.requestId===record.requestId&&!c.plan){if(record.status==='failed')c.status='analysis_failed';else if(record.status==='completed'&&['rejected','conflict'].includes(record.application?.status))c.status=`analysis_${record.application.status}`;}
        }
      }
      return planning.hooks.onRecordChange(record);
    },
    async completeRequest(record, event) {
      if (record.context?.kind !== 'style-page-analysis') return planning.hooks.completeRequest(record, event);
      return service.candidateOperation(record.context.projectId, async () => {
        const ctx = record.context, r = event.result, c = creation(ctx.projectId, ctx.creationId), reject = message => ({ status: 'rejected', message, candidate: copy(r ?? null) });
        if(latestAnalysis(c)?.requestId!==record.requestId)return {...reject('此规划已有明确修订，迟到原结果仅保留为候选，当前规划受到保护'),status:'conflict'};
        if (!r || r.projectId !== ctx.projectId || r.pageId !== ctx.pageId || r.creationId !== ctx.creationId || r.styleVersionId !== ctx.styleVersionId || r.inputDigest !== ctx.inputDigest) return reject('规划回写的工程、页面、正式风格或冻结输入不符');
        if (c.digest !== ctx.creationDigest || !isDeepStrictEqual(c.visualSource ?? null, ctx.visualSource) || digest(currentPlanPage(ctx.projectId, c)) !== ctx.targetVersion) return { ...reject('分析期间目标页面或视觉依据已有编辑，结果保留为候选'), status: 'conflict' };
        if(ctx.previousDraft&&c.plan?.digest!==ctx.previousDraft.digest)return {...reject('补充核验期间实际清单已修订，当前清单和确认保留'),status:'conflict'};
        if (c.plan&&!ctx.previousDraft) return { status: 'applied', message: '原规划已保留，未重复建立清单', planDigest: c.plan.digest };
        try {
          await resolveStyle(ctx.projectId, c.styleVersionId, c.sourcePageId);
          const p = service.current(ctx.projectId), validated = await validateResult(ctx.projectId, c, r);
          if (service.current(ctx.projectId) !== p || digest(currentPlanPage(ctx.projectId, c)) !== ctx.targetVersion) return { ...reject('读取原素材期间目标页面已变化'), status: 'conflict' };
          if(ctx.previousDraft){await replacePlan(ctx.projectId,c,validated,{targetVersion:ctx.targetVersion,analysisInputDigest:ctx.inputDigest,requestId:record.requestId});return {status:'applied',message:'已保存清单的补充核验结果已应用，请重新核对实际成员、完整预览和适用范围',planDigest:c.plan.digest};}
          c.plan = { ...validated, digest: digest(validated), targetVersion: ctx.targetVersion, analysisInputDigest: ctx.inputDigest, requestId: record.requestId, status: 'pending-review' };
          if (c.visualSource) c.preview = { kind: 'visual-draft', ...copy(c.visualSource), planDigest: c.plan.digest, status: 'pending-user-review' };
          c.status = 'awaiting_preview'; await save(ctx.projectId);
          return { status: 'applied', message: '规划已保存；请查看完整预览、实际组件和普通文字后分别确认', planDigest: c.plan.digest };
        } catch (error) { return reject(error.message); }
      });
    }
  };
  return { state, inspect, start, resolveStyle, analyze, hooks, preview, storePreview, confirmVisual, confirmPlan, explore, useGeneratedVisual, productionBatch, create, assemble, review, listState, revisePlan, selectReuse };
}

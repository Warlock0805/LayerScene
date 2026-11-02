import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pngSize } from './png.js';
import { ProjectError, checkedId } from './project-service.js';
import { guardRedesignPlan, guardRedesignRequest } from './scene-redesign.js';
import { guardStylePagePlan } from './style-pages.js';
import { createPlanningRequestStore } from './planning-request-store.js';
import { validateObservations, rebaseObservations } from './component-observations.js';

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
    if(!rows.some(row=>row.description.includes(item.content)&&/(不包含|去除|排除)/.test(row.description)))fail(`普通文字“${item.content}”须在图片描述中明确排除`);
    if(item.classification==='uncertain'&&!input.ambiguities.length)fail('不确定文字须记录受影响项的待澄清问题');
  }
  return {rows,ordinaryTexts:clone(input.ordinaryTexts),artworkTexts:clone(input.artworkTexts),completions:clone(input.completions),ambiguities:clone(input.ambiguities),visualNotes:typeof input.visualNotes==='string'?input.visualNotes:''};
}
const markdown = rows => ['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...rows.map(row=>`| ${row.id} | ${row.name} | ${row.description} | ${row.outputType} | ${row.englishName} |`)].join('\n')+'\n';
export function createReferencePlanning(service) {
  const requestStore=createPlanningRequestStore(service);
  const freshReference=(id,reference)=>{
    const result=clone(reference);
    if(service.current(id).portableRecovery&&typeof result.file==='string')result.path=resolve(service.directory(id),result.file);
    return result;
  };
  const state = id => {
    const p = service.current(id);
    p.referencePlanning ??= { references: [], requests: [], versions: [], approvals: [], draft: null };
    return p.referencePlanning;
  };
  const selectedDraft=(id,pageId)=>{
    const p=service.current(id),plan=state(id),s=p.continuousCreation,analyses=s?.analyses??[],selected=analyses.find(a=>a.key===s.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),versions=[...plan.versions].reverse().filter(d=>d.basis.pageId===pageId);
    if(!selected)return versions[0];
    const request=plan.requests.find(r=>r.requestId===selected.requestId),inputDigest=request?.context?.inputDigest??selected.draftInputDigest;
    if((request?.status??selected.status)!=='completed')return undefined;
    return versions.find(d=>d.basis.inputDigest===inputDigest);
  };
  async function upload(id, { name, role, png }) {
    if (!['structure','style'].includes(role)) throw new ProjectError('参考用途须为结构或风格');
    if (typeof name !== 'string' || !name.trim() || name.length > 120 || !/\.png$/i.test(name) || /[\\/\x00-\x1f]/.test(name)) throw new ProjectError('参考图须使用有效的 PNG 文件名');
    const bytes = Buffer.from(png ?? '', 'base64'), size = pngSize(bytes), referenceId = randomUUID();
    const directory = join(service.directory(id), 'references');
    await mkdir(directory,{recursive:true});
    const filename = `${referenceId}.png`;
    await writeFile(join(directory,filename),bytes,{flag:'wx'});
    state(id).references.push({id:referenceId,name,role,...size,sha256:digest(bytes),file:`references/${filename}`,path:resolve(directory,filename)});
    service.current(id).revision++;
    await service.save(id); return clone(service.current(id));
  }
  async function image(id, referenceId) {
    const ref=state(id).references.find(r=>r.id===checkedId(referenceId));
    if(!ref)throw new ProjectError('参考图不存在',404);
    const bytes=await readFile(join(service.directory(id),ref.file));
    if(digest(bytes)!==ref.sha256)throw new ProjectError(`参考图摘要不符：${ref.name}，请重新上传`,409);
    return bytes;
  }
  async function storeDraft(id,input,basis) {
    const plan=state(id),value=validatePlan(input),version=plan.versions.length+1;
    const reference=plan.references.find(r=>r.id===basis.visualBasis.referenceId)||plan.references.find(r=>basis.references.some(b=>b.id===r.id));
    const observations=validateObservations(input,{...value,basis,version},reference);
    const body={...value,observations,basis:clone(basis),version},hash=digest(body);
    const stem=reference.file.slice(0,-4),listFile=`${stem}(组件列表).md`;
    const historyFile=`references/plan-${String(version).padStart(4,'0')}(组件列表).md`;
    await writeFile(join(service.directory(id),historyFile),markdown(value.rows),{flag:'wx'});
    await writeFile(join(service.directory(id),listFile),markdown(value.rows));
    const draft={...body,digest:hash,listFile,historyFile,createdAt:new Date().toISOString()};
    plan.versions.push(clone(draft));plan.draft=draft;service.current(id).revision++;
    await service.save(id);return clone(service.current(id));
  }
  async function revise(id,input) {
    return service.candidateOperation(id,async()=>{
    const plan=state(id),original=plan.versions.find(d=>d.digest===input.baseDigest),draft=selectedDraft(id,original?.basis.pageId);
    if(!draft||input.baseDigest!==draft.digest)throw new ProjectError('清单版本已变化，请返回当前清单后修订',409);
    return storeDraft(id,{...input,observations:input.observations??rebaseObservations(draft,input.rows)},draft.basis);
    });
  }
  async function approve(id,input) {
    const plan=state(id),original=plan.versions.find(d=>d.digest===input.digest),draft=selectedDraft(id,original?.basis.pageId);
    if(!draft||input.digest!==draft.digest)throw new ProjectError('清单摘要已变化，请审阅当前版本后确认',409);
    guardRedesignPlan(service,id,draft,input);
    guardStylePagePlan(service,id,draft,input);
    if(!Array.isArray(input.componentIds)||!input.componentIds.length||new Set(input.componentIds).size!==input.componentIds.length||input.componentIds.some(id=>!draft.rows.some(row=>row.id===id)))fail('请明确选择当前清单内的组件范围');
    if(!['list-only','transparent-first-v3'].includes(input.route))fail('请选择仅规划清单或透明优先路线');
    if(!Number.isInteger(input.maxCalls)||input.maxCalls<0||input.maxCalls>1200||(input.route==='list-only'?input.maxCalls!==0:input.maxCalls<input.componentIds.length))fail('调用预算无效：仅规划须为0，制作路线须覆盖所选范围首轮调用');
    if(!text(input.stopCondition,2000))fail('请填写明确停止条件');
    if(!['user','agent-validation'].includes(input.actor)||!['production','validation'].includes(input.purpose))fail('请明确实际确认者及生产或验收用途');
    if(input.actor==='agent-validation'&&input.purpose!=='validation')fail('代理验收确认不能作为生产授权');
    if(input.route!=='list-only') {
      if(draft.basis.visualBasis.mode!=='uploaded')fail('当前仍待视觉稿确认，请先仅确认清单规划');
      const blocked=draft.ambiguities.flatMap(item=>item.componentIds);
      if(input.componentIds.some(id=>blocked.includes(id)))fail('所选范围含待澄清组件，请先排除受影响项或修订清单');
    }
    for(const ref of draft.basis.references)if(digest(await image(id,ref.id))!==ref.sha256)fail('参考图与当前清单的冻结摘要不符，请重新分析');
    const receipt={id:randomUUID(),digest:draft.digest,version:draft.version,pageId:draft.basis.pageId,listFile:draft.listFile,historyFile:draft.historyFile,inputDigest:draft.basis.inputDigest,references:draft.basis.references.map(ref=>freshReference(id,ref)),componentIds:clone(input.componentIds),route:input.route,maxCalls:input.maxCalls,stopCondition:input.stopCondition,actor:input.actor,purpose:input.purpose,source:'local-editor-explicit-confirmation',productionAuthorized:input.actor==='user'&&input.purpose==='production'&&input.route!=='list-only',createdAt:new Date().toISOString()};
    plan.approvals.push(receipt);service.current(id).revision++;await service.save(id);return clone(service.current(id));
  }
  const hooks={saveRequest:requestStore.save,restoreRequest:requestStore.restore,
    async prepareRequest(input) {
      const c=input.context;
      if(!c||!Array.isArray(c.referenceIds)||!c.referenceIds.length||new Set(c.referenceIds).size!==c.referenceIds.length)fail('请先上传并选择参考图');
      const project=service.current(c.projectId),page=project.pages.find(p=>p.id===c.pageId),plan=state(project.id);
      const redesign=guardRedesignRequest(service,project.id,c.pageId);
      if(!page)fail('目标页面不存在');
      const references=c.referenceIds.map(id=>{const r=plan.references.find(value=>value.id===id);if(!r)fail('选中的参考图不存在');return freshReference(project.id,r);});
      for(const ref of references)await image(project.id,ref.id);
      if(!['uploaded','explore'].includes(c.visualBasis?.mode))fail('请明确直接采用上传图或先探索视觉稿');
      if(c.visualBasis.mode==='uploaded'&&!references.some(r=>r.id===c.visualBasis.referenceId))fail('请从选中参考中指定整体视觉依据');
      const frozen={kind:'reference-analysis',projectId:project.id,pageId:page.id,page:{id:page.id,name:page.name,width:page.width,height:page.height},references,visualBasis:clone(c.visualBasis),instructions:input.text,...(c.observationProtocol?{observationProtocol:c.observationProtocol}:{}),...(redesign?{preservedContent:clone(redesign.content),redesignId:redesign.id}:{}),previousDraftDigest:[...plan.versions].reverse().find(d=>d.basis.pageId===page.id)?.digest??null};
      return {context:{...frozen,inputDigest:digest(frozen),taskRef:'.scratch/layerscene/issues/07-reference-and-component-plan.md'}};
    },
    async onRecordChange(record) {
      const plan=state(record.context.projectId),prior=plan.requests.find(r=>r.requestId===record.requestId);
      const {persisting,...safe}=record;
      if(safe.application){const {project,...application}=safe.application;safe.application=application;}
      // 凭据由消息桥持有，工程只保存可核对的请求与结果。
      if(prior)Object.assign(prior,clone(safe));else plan.requests.push(clone(safe));
      await service.save(record.context.projectId);
    },
    async completeRequest(record,event) {
      return service.candidateOperation(record.context.projectId,async()=>{
      const c=record.context,r=event.result,plan=state(c.projectId);
      const rejected=message=>({status:'rejected',message,candidate:clone(r??null)});
      if(!r||r.projectId!==c.projectId||r.pageId!==c.pageId||r.inputDigest!==c.inputDigest)return rejected('分析回写的页面或冻结输入摘要不符');
      const currentDigest=()=>[...state(c.projectId).versions].reverse().find(d=>d.basis.pageId===c.pageId)?.digest??null;
      if(currentDigest()!==c.previousDraftDigest)return {status:'conflict',message:'分析期间清单已有修订，结果保留为候选，当前草稿受到保护。',candidate:clone(r)};
      try {
        for(const ref of c.references)if(digest(await image(c.projectId,ref.id))!==ref.sha256)fail('参考图与冻结分析输入的摘要不符');
        if(currentDigest()!==c.previousDraftDigest)return {status:'conflict',message:'分析期间清单已有修订，结果保留为候选，当前草稿受到保护。',candidate:clone(r)};
        const page=service.current(c.projectId).pages.find(p=>p.id===c.pageId);if(!page||page.width!==c.page.width||page.height!==c.page.height)return rejected('分析期间目标页面尺寸已变化，请重新核对');
        const project=await storeDraft(c.projectId,r,c);
        return {status:'applied',message:'分析已形成清单草稿，请逐项检查后另行确认规划范围。',project};
      }catch(error){return rejected(error.message);}
      });
    },
  };
  return {state,upload,image,revise,approve,hooks,storeDraft};
}

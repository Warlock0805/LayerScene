import {restoreRevision} from './revision-sync.js';
import {textRoleChange} from './text-binding.js';
import {projectRevision} from './manual-revision.js';
import {withImageVersionAdoption} from './image-version-canvas.js';
import {supportsProject,manualRevisionFeature,addedLayerFeatures} from './project-features.js';
import {hasInstanceState,presentationFeature,stateIssue,controlIssue} from './instance-presentation.js';
import {imageVersionDeletionBlocker} from './image-version-node-deletion.js';
import { purgeProject, purgeReceipt, pendingPurges, retireProject, previewProjectRetirement, previewProjectPurge } from './project-purge.js';
import { previewResourcePurge, purgeResource } from './resource-purge.js';
import { previewResourceBatch, deleteResourceBatch, pageDeletionBlocker } from './resource-batch-deletion.js';
import { pendingResourceWork, projectPresence, projectArchiveId, changeProjectPresence, changeReferencePresence } from './resource-presence.js';
import { preparePageExport, finishPageExport, exportFile, existingAssetsExportState, verifyExistingAssetsExportFile } from './page-export.js';
import { saveSuiteScope, confirmSuiteScope, suiteState, createSuitePlanning, exportSuitePlan, reviseSuitePlan } from './suite-plan.js';
import { createAssemblyBatch, planAssembly, applyAssembly, assemblyState, reviewAssembly } from './scene-assembly.js';
import { saveStyle, savedStyles, savedStyleImage, savedStyleSources, savedStyleSourceImage, importSavedStyle } from './saved-styles.js';
import { createGlobalStyles } from './global-styles.js';
import { finalizeStyle, styleVersions, selectStyleVersion, styleReference } from './style-versions.js';
import { targetVersion, stageCandidate, instanceCandidates, adoptCandidate, restoreVersion } from './instance-candidates.js';
import { mkdir, mkdtemp, open, readFile, writeFile, rename, readdir, stat, rm } from 'node:fs/promises';
import { renameSync, existsSync, readFileSync, lstatSync, linkSync, copyFileSync, constants } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { join, relative } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { prepareVersionPlacement, prepareImportedPlacement } from './version-reuse.js';
import { backupProject, importProject, recoveryStatus, archivedQualification } from './portable-project.js';
import { prepareVersionSyncPreview, prepareVersionSync } from './version-sync.js';
import { pngSize } from './png.js';
import { EditHistory } from './edit-history.js';
import { batchImageLayerVersions, cancelledBatchVisualApproval, directionReplacementFor, visualCanvasFit, visualPageState, visualStoppedBeforeExecution } from './page-state.js';
import { layerTarget, assertEditable, editLayers, validateLayerOrganization, changedLayerIds } from './layer-operations.js';
import {resizedLayerGeometry} from '../../public/editor/layer-organization.js';
import { ensureConversationBindings, conversationState, selectCodexProject, beginConversationCreation, finishConversationCreation, bindConversation } from './conversation-bindings.js';
import { startImageImport, uploadImageImportItem, imageImportState, imageImportSource, importCanvasImage } from './batch-image-import.js';

export class ProjectError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const copy = value => structuredClone(value);
function initialProject(id,name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 120) throw new ProjectError('请输入 1 至 120 字的工程名称');
  return {schemaVersion:1,id,name:name.trim(),revision:0,pages:[],components:[],versions:[]};
}
function validateText(changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || Object.keys(changes).some(key => !['name','content','role','style'].includes(key))) throw new ProjectError('文字属性无效');
  if ('name' in changes && (typeof changes.name !== 'string' || !changes.name.trim() || changes.name.length > 120)) throw new ProjectError('文字图层名称须为 1 至 120 字');
  if ('content' in changes && (typeof changes.content !== 'string' || changes.content.length > 10000)) throw new ProjectError('文字内容须为不超过 10000 字的文本');
  if ('role' in changes && !['ordinary','value'].includes(changes.role)) throw new ProjectError('文字用途无效');
  if ('style' in changes) {
    const s = changes.style;
    if (!s || typeof s !== 'object' || Array.isArray(s) || Object.keys(s).some(key => !['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight','gradient','stroke','shadow'].includes(key))) throw new ProjectError('文字样式无效');
    if ('fontFamily' in s && (typeof s.fontFamily !== 'string' || !s.fontFamily.trim() || s.fontFamily.length > 200 || /[\x00-\x1f]/.test(s.fontFamily))) throw new ProjectError('文字字体名称须为 1 至 200 字');
    if ('fontSize' in s && (typeof s.fontSize !== 'number' || !Number.isFinite(s.fontSize) || s.fontSize < 1 || s.fontSize > 1000)) throw new ProjectError('文字字号须为 1 至 1000');
    if ('color' in s && (typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color))) throw new ProjectError('文字颜色须为六位十六进制颜色');
    if ('textAlign' in s && !['left','center','right'].includes(s.textAlign)) throw new ProjectError('文字对齐方式无效');
    if ('fontWeight' in s && (!Number.isInteger(s.fontWeight) || s.fontWeight<100 || s.fontWeight>900)) throw new ProjectError('文字字重须为 100 至 900 的整数');
    if ('lineHeight' in s && (typeof s.lineHeight !== 'number' || !Number.isFinite(s.lineHeight) || s.lineHeight < 0.5 || s.lineHeight > 5)) throw new ProjectError('文字行高须为 0.5 至 5');
    const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
    const number=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
    const effect=(key,fields,valid)=>{
      if (!(key in s) || s[key]===null) return;
      const value=s[key];
      if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!fields.includes(k)) || !fields.every(k=>k in value) || !valid(value)) throw new ProjectError(`文字${key==='gradient'?'渐变':key==='stroke'?'描边':'阴影'}样式无效`);
    };
    effect('gradient',['startColor','endColor','angle'],v=>color(v.startColor)&&color(v.endColor)&&number(v.angle,0,360));
    effect('stroke',['width','color'],v=>color(v.color)&&number(v.width,0,20));
    effect('shadow',['offsetX','offsetY','blur','color'],v=>color(v.color)&&number(v.offsetX,-100,100)&&number(v.offsetY,-100,100)&&number(v.blur,0,100));
  }
}
export function checkedId(id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new ProjectError('工程或素材标识无效');
  return id;
}
export class ProjectService {
  historyBarriers = new Map();

  startImageImport(id,input) { return this.candidateOperation(id,()=>startImageImport(this,id,input)); }
  uploadImageImportItem(id,input) { return this.candidateOperation(id,()=>uploadImageImportItem(this,id,input)); }
  imageImportState(id) { return imageImportState(this,id); }
  imageImportSource(id,batchId,itemId) { return imageImportSource(this,id,batchId,itemId); }
  async readCanvasProject(id) {
    if(this.projects.has(id))return this.current(id);
    if((await projectPresence(this,id)).deleted)throw new ProjectError('该工程已删除，请在画布中重新选择',409);
    try{return JSON.parse(await readFile(join(this.directory(id),'project.json'),'utf8'));}
    catch(error){if(error.code==='ENOENT')throw new ProjectError('未找到指定工程，请在画布中重新选择',404);throw error;}
  }
  saveCanvasMaterialsDirectory(id,{pageId,directory,materialize}) {
    return this.protectHistoryDuring(id,async()=>{
      if(!this.projects.has(id))await this.open(id,{onlyIfClosed:true});
      const project=this.current(id);
      if(pageId)this.pageFor(project,pageId);
      const filePath=await materialize?.(),previous=project.canvasMaterialsDirectory;
      if(directory!==previous){
        project.canvasMaterialsDirectory=directory;project.revision++;
        try{await this.save(id);}catch(error){
          if(previous)project.canvasMaterialsDirectory=previous;else delete project.canvasMaterialsDirectory;
          project.revision--;throw error;
        }
      }
      return {project:copy(project),filePath};
    });
  }
  importCanvasImage(id,input,{createProject=false}={}) {
    return this.protectHistoryDuring(id,async()=>{
      let project,creating=false;
      if(!this.projects.has(id)){
        try{await this.open(id,{onlyIfClosed:true});}catch(error){if(!createProject||error.code!=='ENOENT')throw error;creating=true;}
      }
      if(creating){
        project=initialProject(id,input.name.replace(/\.[^.]+$/,'').trim().slice(0,120)||'图片工程');
      }else{
        project=this.current(id);
        if(createProject&&!project.imageImport?.batches.some(batch=>batch.operationId===input.operationId))throw new ProjectError('原操作标识已对应其他工程，请核对目标',409);
        if(input.pageId)this.pageFor(project,input.pageId);
      }
      try{
        return await importCanvasImage(this,project,input,()=>{
          if(creating)this.projects.set(id,project);
          return this.save(id);
        });
      }catch(error){if(creating)this.projects.delete(id);throw error;}
    });
  }
  operateCanvasImageBatch(id,projectName,operation) {
    return this.protectHistoryDuring(id,async()=>{
      let creating=false;
      if(!this.projects.has(id)){
        try{await this.open(id,{onlyIfClosed:true});}
        catch(error){
          if(!projectName||error.code!=='ENOENT')throw error;
          this.projects.set(id,initialProject(id,projectName));
          creating=true;
        }
      }
      const project=this.current(id);
      try{return await operation(project,creating);}
      catch(error){
        if(creating&&!project.imageImport?.batches.length)this.projects.delete(id);
        throw error;
      }
    });
  }
  conversationState(id,input) { return conversationState(this,id,input); }
  selectCodexProject(id,input) { return selectCodexProject(this,id,input); }
  beginConversationCreation(id,input) { return beginConversationCreation(this,id,input); }
  finishConversationCreation(id,input,options) { return finishConversationCreation(this,id,input,options); }
  bindConversation(id,input,options) { return bindConversation(this,id,input,options); }
  saveSuiteScope(id,input) { return this.candidateOperation(id,()=>saveSuiteScope(this,id,input)); }
  confirmSuiteScope(id,input) { return this.candidateOperation(id,()=>confirmSuiteScope(this,id,input)); }
  suiteState(id) { return suiteState(this,id); }
  reviseSuitePlan(id,input) { return this.candidateOperation(id,()=>reviseSuitePlan(this,id,input)); }
  exportSuitePlan(id) { return exportSuitePlan(this,id); }
  suiteRequest(id,input,submit) { return this.suitePlanner.request(id,input,submit); }
  constructor(root, { styleAdapter, reuseAdapter, projectFileIO, requestFileIO, globalStyleDirectory=join(root,'.global-styles') } = {}) { this.projectFileIO=projectFileIO??{writeFile};this.requestFileIO=requestFileIO??{rename};this.root = root; this.deletedProjects=new Set(); this.styleAdapter = styleAdapter; this.reuseAdapter = reuseAdapter; this.projects = new Map(); this.targetEpochs = new Map(); this.history = new EditHistory(); this.saving = new Map(); this.candidateLocks=new Map(); this.suitePlanner=createSuitePlanning(this);this.globalStyles=createGlobalStyles(this,globalStyleDirectory); }
  backupProject(id) { return this.candidateOperation(id,()=>backupProject(this,id)); }
  importProject(input) { return importProject(this,input); }
  recoveryStatus(id) { return recoveryStatus(this,id); }
  async readQualifiedDelivery(id,version) {
    const archived=await archivedQualification(this,id,version);if(archived)return archived;
    const { createArchiveReader } = await import('./portable-skill.js');
    const taskId=checkedId(version.generation.taskId);
    const task=this.current(id).componentGeneration?.tasks?.find(t=>t?.id===taskId);
    return (this.reuseAdapter??this.styleAdapter??createArchiveReader({runtime:this.workflowRuntime}))({operation:'delivery',task:taskId,workflow:task?.workflow,output:join(this.directory(id),'generation',taskId,'workflow'),evidence:join(this.directory(id),'generation',taskId,'evidence')});
  }
  saveStyle(id,input) { return this.candidateOperation(id,()=>saveStyle(this,id,input)); }
  saveGlobalStyle(id,input,styleNode) { return this.candidateOperation(id,()=>saveStyle(this,id,input,{global:true,styleNode})); }
  savedStyles(id) { return savedStyles(this,id); }
  savedStyleImage(id,input) { return savedStyleImage(this,id,input); }
  savedStyleSources(id) { return savedStyleSources(this,id); }
  savedStyleSourceImage(id,input) { return savedStyleSourceImage(this,id,input); }
  importSavedStyle(id,input) { return this.candidateOperation(id,()=>importSavedStyle(this,id,input)); }
  finalizeStyle(id,input) { return this.candidateOperation(id,()=>finalizeStyle(this,id,input)); }
  styleVersions(id,input) { return styleVersions(this,id,input); }
  selectStyleVersion(id,input) { return this.candidateOperation(id,()=>selectStyleVersion(this,id,input)); }
  styleReference(id,input) { return styleReference(this,id,input); }
  validateText(changes) { validateText(changes); }
  preparePageExport(id,input) { return input.existingAssets===undefined?preparePageExport(this,id,input):this.candidateOperation(id,()=>preparePageExport(this,id,input)); }
  finishPageExport(id,input) { return this.candidateOperation(id,()=>finishPageExport(this,id,input)); }
  existingAssetsExportState(id,exportId,expected) { return this.candidateOperation(id,()=>existingAssetsExportState(this,id,exportId,expected)); }
  verifyExistingAssetsExportFile(id,exportId,path) { return verifyExistingAssetsExportFile(this,id,exportId,path); }
  exportFile(id,exportId,path) { return exportFile(this,id,exportId,path); }
  createAssemblyBatch(id,input) { return this.candidateOperation(id,()=>createAssemblyBatch(this,id,input)); }
  planAssembly(id,input) { return this.candidateOperation(id,()=>planAssembly(this,id,input)); }
  applyAssembly(id,input) { return this.candidateOperation(id,()=>applyAssembly(this,id,input)); }
  reviewAssembly(id,input) { return this.candidateOperation(id,()=>reviewAssembly(this,id,input)); }
  assemblyState(id,batchId) { return assemblyState(this,id,batchId); }
  get errorClass() { return ProjectError; }
  editError(message,status) { return new ProjectError(message,status); }
  targetVersion(id,instance) { return targetVersion(this.current(id),instance); }
  stageCandidate(id,input) { return this.candidateOperation(id,()=>stageCandidate(this,id,input)); }
  instanceCandidates(id,input) { return instanceCandidates(this,id,input); }
  adoptCandidate(id,input) { return this.candidateOperation(id,()=>adoptCandidate(this,id,input)); }
  restoreVersion(id,input) { return this.candidateOperation(id,()=>restoreVersion(this,id,input)); }
  async candidateOperation(id,fn) { const prior=this.candidateLocks.get(id)??Promise.resolve(),operation=prior.catch(()=>{}).then(fn);this.candidateLocks.set(id,operation);try{return await operation;}finally{if(this.candidateLocks.get(id)===operation)this.candidateLocks.delete(id);} }
  targetEpoch(id, instanceId) { return this.targetEpochs.get(`${id}:${instanceId}`) ?? 0; }
  bumpTargets(id, instanceIds) { for (const instanceId of new Set(instanceIds)) { this.targetEpochs.set(`${id}:${instanceId}`, this.targetEpoch(id, instanceId) + 1);const p=this.projects.get(id);if(p)(p.targetVersions??={})[instanceId]=(p.targetVersions[instanceId]??0)+1; } }
  directory(id) { return join(this.root, checkedId(id)); }
  // 保留同工程版本操作的提交顺序。读取原图和审核档案期间，撤销与删除仍可取得工程写锁。
  versionOperation(id,input,prepare) {
    const submitted=copy(input);
    return this.candidateOperation('version:'+id,async()=>{
      const {read,commit}=await this.candidateOperation(id,()=>prepare(this,id,submitted));
      const evidence=await read();
      return this.candidateOperation(id,()=>commit(evidence));
    });
  }
  placeImportedVersion(id,input) { return this.versionOperation(id,input,prepareImportedPlacement); }
  placeVersion(id,input) { return this.versionOperation(id,input,prepareVersionPlacement); }
  previewVersionSync(id,input) { return this.versionOperation(id,input,prepareVersionSyncPreview); }
  applyVersionSync(id,input) { return this.versionOperation(id,input,prepareVersionSync); }
  createPage(id,input) { return this.candidateOperation(id,async()=>{
    const p=this.current(id),operations=p.pageOperations??=[];
    if(typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw new ProjectError('需要稳定的操作标识');
    const prior=operations.find(o=>o.operationId===input.operationId);
    if(prior){if(!isDeepStrictEqual(prior.input,input))throw new ProjectError('页面操作标识已有其他内容',409);await this.save(id);return copy(p);}
    const page=this.appendPage(p,input,{recordHistory:true});page.nameAutomatic=input.nameAutomatic===true;
    operations.push({operationId:input.operationId,input:copy(input),pageId:page.id});p.revision++;await this.save(id);return copy(p);
  }); }
  appendPage(project,input,{recordHistory=false}={}) {
    if(typeof input.name!=='string'||!input.name.trim()||input.name.length>120)throw new ProjectError('页面名称须为 1 至 120 字');
    if(![input.width,input.height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192))throw new ProjectError('页面尺寸须为 1 至 8192 的整数');
    const page={id:randomUUID(),name:input.name.trim(),width:input.width,height:input.height,instances:[],createdAt:new Date().toISOString()};if(recordHistory)this.history.record(project);project.pages.push(page);return page;
  }
  renamePage(id,{pageId,name}) { return this.candidateOperation(id,async()=>{
    if(typeof pageId!=='string'||!pageId)throw new ProjectError('请选择要重命名的界面');
    if(typeof name!=='string'||!name.trim()||name.trim().length>120)throw new ProjectError('界面名称须为 1 至 120 字');
    const project=this.current(id),page=this.pageFor(project,pageId),label=name.trim();
    if(page.name===label&&page.nameAutomatic===false)return copy(project);
    return this.save(id,{pageRename:{pageId,name:label}});
  }); }
  validateCanvasSize(project,page,size) {
    if(![size?.width,size?.height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192))
      throw new ProjectError('画布宽高须为 1 至 8192 的整数');
    if(page.width===size.width&&page.height===size.height)return;
    const task=pendingResourceWork(project).find(item=>(item.pageId===page.id||item.pageIds?.includes(page.id))&&
      !(item.kind==='整体视觉稿'&&visualStoppedBeforeExecution(project,item.requestId)));
    if(task)throw new ProjectError(`当前界面有${task.kind}任务${task.reason}，请在「任务」中处理后再调整画布尺寸。`,409);
  }
  resizePage(id,{pageId,width,height,expectedRevision}) { return this.candidateOperation(id,async()=>{
    const project=this.current(id),page=this.pageFor(project,pageId),size={width,height};
    const validate=()=>{
      if(!pageId||project.revision!==expectedRevision||this.current(id)!==project)
        throw new ProjectError('工程已更新，请重新打开画布尺寸设置。',409);
      this.validateCanvasSize(project,page,size);
    };
    validate();
    if(width===page.width&&height===page.height)return copy(project);
    return this.save(id,{pageResize:{pageId,...size},validate});
  }); }
  deletePage(id,input) { return this.changePagePresence(id,input,false); }
  restorePage(id,input) { return this.changePagePresence(id,input,true); }
  changePagePresence(id,input,restore) { return this.candidateOperation(id,async()=>{
    const p=this.current(id),kind=restore?'restore-page':'delete-page',operations=p.pageOperations??[];
    if(p.resourceBatchOperations?.some(r=>r.state==='removing'&&r.input.kind==='page'&&r.input.resourceIds.includes(input.pageId)))throw new ProjectError('此页面有尚未完成的批量清理，请先按原范围重试',409);
    if(typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw new ProjectError('需要稳定的操作标识');
    const prior=operations.find(o=>o.operationId===input.operationId);
    if(prior){if(prior.kind!==kind||!isDeepStrictEqual(prior.input,input))throw new ProjectError('页面操作标识已有其他内容',409);await this.save(id);return copy(p);}
    if(input.revision!==p.revision)throw new ProjectError('工程已更新，请重新核对页面后操作',409);
    const index=restore?(p.deletedPages??[]).findIndex(r=>r.page.id===input.pageId):p.pages.findIndex(page=>page.id===input.pageId);
    if(index<0)throw new ProjectError(restore?'未找到已删除页面':'未找到目标页面',404);
    if(restore&&p.pages.some(page=>page.id===input.pageId))throw new ProjectError('页面已存在，无法覆盖',409);
    if(!restore){
      if(p.pages.length<=1)throw new ProjectError('工程至少保留一个页面，请先新建页面');
      const blocker=await pageDeletionBlocker(this,p,input.pageId);
      if(blocker)throw new ProjectError('此页面'+blocker.reason,409);
      if(this.current(id)!==p||p.revision!==input.revision)throw new ProjectError('工程已更新，请重新核对页面后操作',409);
    }
    this.history.record(p);
    let page;
    if(restore){const record=p.deletedPages.splice(index,1)[0];page=record.page;p.pages.splice(Math.min(record.index,p.pages.length),0,page);}
    else{page=p.pages.splice(index,1)[0];(p.deletedPages??=[]).push({page,index,deletedAt:new Date().toISOString()});}
    this.bumpTargets(id,page.instances.map(i=>i.id));
    (p.pageOperations??=[]).push({operationId:input.operationId,kind,input:copy(input),pageId:page.id});
    p.revision++;await this.save(id);return copy(p);
  }); }
  savedDigests=new Map();
  interruptedWrites=new WeakMap();
  async create({ name, width, height }) {
    const project=initialProject(randomUUID(),name);
    this.appendPage(project,{name:'页面 1',width,height});
    this.projects.set(project.id, project);
    await this.save(project.id);
    return copy(project);
  }
  async createRestorationProject({id,name,page,components,versions,assets,origin}) {
    return this.candidateOperation(id,async()=>{
      const destination=this.directory(id);
      const prior=await readFile(join(destination,'project.json'),'utf8').then(JSON.parse,error=>{
        if(error.code!=='ENOENT')throw error;
        return null;
      });
      if(prior){
        if(!isDeepStrictEqual(prior.restorationOrigin,origin))throw new ProjectError('还原工程位置已被使用',409);
        return prior;
      }
      const project={...initialProject(id,name),pages:[page],components,versions,restorationOrigin:origin};
      validateLayerOrganization(page,ProjectError);
      ensureConversationBindings(project);
      await mkdir(this.root,{recursive:true});
      const staging=await mkdtemp(join(this.root,'.pending-restoration-'));
      try {
        if(assets.size)await mkdir(join(staging,'assets'));
        for(const [versionId,bytes] of assets)
          await writeFile(join(staging,'assets',checkedId(versionId)+'.png'),bytes,{flag:'wx'});
        await writeFile(join(staging,'project.json'),JSON.stringify(project,null,2),{flag:'wx'});
        await rename(staging,destination);
        return copy(project);
      } finally {
        await rm(staging,{recursive:true,force:true});
      }
    });
  }
  async extendRestorationProject({id,pageId,expectedRevision,instances,components,versions,assets,reboundInstances=[]}) {
    return this.candidateOperation(id,async()=>{
      await this.open(id,{onlyIfClosed:true});
      const project=this.current(id);
      if(project.revision!==expectedRevision)throw new ProjectError('当前还原稿有编辑，请保存后重新核对组件和实例。',409);
      const directory=join(this.directory(id),'assets');
      await mkdir(directory,{recursive:true});
      for(const [versionId,bytes] of assets){
        const target=join(directory,checkedId(versionId)+'.png');
        const temporary=join(directory,randomUUID()+'.tmp');
        try{
          await writeFile(temporary,bytes,{flag:'wx'});
          await rename(temporary,target);
        }finally{await rm(temporary,{force:true});}
      }
      return this.save(id,{restorationAdditions:{pageId,instances,components,versions,reboundInstances}},expectedRevision);
    });
  }
  previewResourcePurge(id,input) { return this.candidateOperation(id,()=>previewResourcePurge(this,id,input)); }
  previewResourceBatch(id,input) { return this.candidateOperation(id,()=>previewResourceBatch(this,id,input)); }
  deleteResourceBatch(id,input) { return this.protectHistoryDuring(id,()=>deleteResourceBatch(this,id,input)); }
  purgeResource(id,input) { return this.protectHistoryDuring(id,()=>purgeResource(this,id,input)); }
  protectHistoryDuring(id,run) {
    return this.candidateOperation(id,()=>this.withHistoryBarrier(id,run));
  }
  async withHistoryBarrier(id,run) {
    const operation=run();
    this.historyBarriers.set(id,operation);
    try{return await operation;}finally{this.historyBarriers.delete(id);}
  }
  purgeProject(id,input) { return this.candidateOperation(id,()=>purgeProject(this,id,input)); }
  previewProjectPurge(id,input) { return this.candidateOperation(id,()=>previewProjectPurge(this,id,input)); }
  // 仅供停止产品服务后的独立维护实例使用，不通过 HTTP 暴露。
  retireProject(id,input) { return retireProject(this,id,input); }
  async preserveProjectStyles(id){
    const warnings=await this.globalStyles.migrateProject(id);
    if(warnings.length)throw new ProjectError(warnings.join('；'),409);
  }
  previewProjectRetirement(id) { return previewProjectRetirement(this,id); }
  changeProjectPresence(id,input,deleted) { return this.protectHistoryDuring(id,()=>changeProjectPresence(this,id,input,deleted)); }
  changeReferencePresence(id,input) { return this.candidateOperation(id,()=>changeReferencePresence(this,id,input)); }
  async list({includeDeleted=false}={}) {
    await mkdir(this.root, { recursive: true });
    const result = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[0-9a-f-]{36}$/.test(entry.name)) continue;
      try { const p = JSON.parse(await readFile(join(this.root, entry.name, 'project.json'), 'utf8')); const presence=await projectPresence(this,p.id);if(includeDeleted||!presence.deleted)result.push({ id: p.id, name: p.name,projectFile:entry.name+'/project.json',revision:this.projects.get(p.id)?.revision??p.revision,...(presence.deleted?{deleted:true,archiveId:projectArchiveId(presence)}: {}) }); } catch {}
    }
    if(includeDeleted)for(const entry of await pendingPurges(this)){const old=result.find(p=>p.id===entry.id);if(old)Object.assign(old,entry);else result.push(entry);}
    return result;
  }
  async open(id,{onlyIfClosed=false}={}) {
    if(onlyIfClosed&&this.projects.has(id))return copy(this.current(id));
    if(await purgeReceipt(this,id))throw new ProjectError('工程已进入永久删除流程，不能打开或恢复',409);
    if((await projectPresence(this,id)).deleted)throw new ProjectError('工程已删除，请先从已删除工程恢复',409);
    const original=await readFile(join(this.directory(id),'project.json'));
    const p=JSON.parse(original);
    if(!supportsProject(p))throw new ProjectError('工程包含较新格式，请升级叠境或打开兼容副本。',409);
    for(const page of p.pages)validateLayerOrganization(page,ProjectError);
    for (const page of p.pages) for (const layer of page.instances) {
      if (!['image','text'].includes(layer.type)) throw new ProjectError(`图层“${layer.name}”：无法识别的图层类型`);
      if (layer.type === 'text') {
        try {
          validateText({name:layer.name,content:layer.content,role:layer.role,style:layer.style});
          if (['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight'].some(key=>!(key in layer.style))) throw new ProjectError('文字样式字段缺失');
        } catch(error) { throw new ProjectError(`图层“${layer.name}”：${error.message}`); }
      }
    }
    if(onlyIfClosed&&this.projects.has(id))return copy(this.current(id));
    if(p.imageImport){
      // 保留旧批次与原图层的对应关系，即使之后更换原图或移除图层。
      const legacyIds=batchImageLayerVersions(p).filter(version=>!version.batchImageLayer).map(version=>version.id);
      if(legacyIds.length)p.imageImport.legacyLayerVersionIds=legacyIds;
    }
    this.bumpTargets(id, [...(this.projects.get(id)?.pages ?? []), ...p.pages].flatMap(page => page.instances.map(instance => instance.id)));
    this.savedDigests.set(id,createHash('sha256').update(original).digest('hex'));
    this.projects.set(id, p);
    this.history.reset(id);
    const latest=p.revisionSync?.find(item=>item.revision===p.revision);
    if(latest)this.history.recordRevision(id,latest.operationId,latest.applied?undefined:'undo');
    const bindingsBefore=JSON.stringify(p.conversationBindings);
    ensureConversationBindings(p);
    if(JSON.stringify(p.conversationBindings)!==bindingsBefore)await this.save(id);
    const result=copy(p); result.warnings=[];
    for(const version of p.versions) {
      try { await this.asset(id,version.id); }
      catch(error) { result.warnings.push(error.message); }
    }
    return result;
  }
  current(id) {
    if(existsSync(join(this.root,'.purged-projects',checkedId(id)+'.json')))throw new ProjectError('工程已进入永久删除流程，不能继续原操作',409);
    if(this.deletedProjects.has(id))throw new ProjectError('工程已删除，请先从已删除工程恢复',409);
    const p = this.projects.get(checkedId(id));
    if (!p) throw new ProjectError('请先打开工程', 404);
    ensureConversationBindings(p);
    return p;
  }
  pageFor(project,pageId,instanceId){
    const page=pageId===undefined?(instanceId?project.pages.find(p=>p.instances.some(n=>n.id===instanceId)||p.groups?.some(g=>g.id===instanceId)):project.pages[0]):project.pages.find(p=>p.id===pageId);
    if(!page)throw new ProjectError('未找到目标页面或图层',404);
    return page;
  }
  async importPng(id, { name, bytes, artworkText, pageId }) {
    const p = this.current(id), page=this.pageFor(p,pageId), size = pngSize(bytes), componentId = randomUUID(), versionId = randomUUID();
    if (artworkText !== undefined && (typeof artworkText !== 'string' || !artworkText.trim() || artworkText.length > 10000)) throw new ProjectError('艺术字图片须填写其承载的文字内容');
    const label = typeof name === 'string' && name.trim() ? name.trim().slice(0,120) : '图片组件';
    const assetDir = join(this.directory(id), 'assets');
    await mkdir(assetDir, { recursive: true });
    await writeFile(join(assetDir, `${versionId}.png`), bytes, { flag: 'wx' });
    this.current(id);
    this.history.record(p);
    p.components.push({ id: componentId, name: label, ...(artworkText === undefined ? {} : {textTreatment:{kind:'artwork',content:artworkText}}) });
    p.versions.push({ id: versionId, componentId, createdAt:new Date().toISOString(), mime: 'image/png', sha256: createHash('sha256').update(bytes).digest('hex'), ...size, originalFile: `assets/${versionId}.png` });
    page.instances.push({ id: randomUUID(), type: 'image', name: label, componentId, versionId, x: 0, y: 0, ...size, rotation: 0 });
    p.revision++;
    return copy(p);
  }
  async placeStyleReference(id,{pageId,styleId,styleDigest,referenceId,operationId}) {
    return this.candidateOperation(id,async()=>{
      if(![pageId,styleId,referenceId,operationId].every(value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value))||
         typeof styleDigest!=='string'||!/^[a-f0-9]{64}$/.test(styleDigest))throw new ProjectError('请选定具体界面与风格参考图');
      const project=this.current(id),page=this.pageFor(project,pageId);
      const source={pageId,styleId,styleDigest,referenceId};
      const prior=project.versions.find(version=>version.id===operationId);
      if(prior){
        if(!isDeepStrictEqual(prior.styleReference,source))throw new ProjectError('原放置操作已对应其他界面或图片',409);
        return copy(project);
      }
      const {width:canvasWidth,height:canvasHeight}=page;
      const {name,bytes,sha256}=await this.globalStyles.selectedImage(id,source);
      const size=pngSize(bytes),{mode,width,height}=visualCanvasFit(page,size),componentId=randomUUID(),instanceId=randomUUID();
      const originalFile=`assets/${operationId}.png`,label=`风格参考 · ${name}`.slice(0,120);
      const file=join(this.directory(id),originalFile);
      const validate=()=>{
        if(this.current(id)!==project||!project.pages.includes(page)||page.width!==canvasWidth||page.height!==canvasHeight)
          throw new ProjectError('界面或画布尺寸已变化，请重新核对参考图',409);
      };
      validate();
      await mkdir(join(this.directory(id),'assets'),{recursive:true});
      try{await writeFile(file,bytes,{flag:'wx'});}catch(error){
        if(error.code!=='EEXIST'||!bytes.equals(await readFile(file)))throw error;
      }
      const visualPlacement={pageId,component:{id:componentId,name:label},
        version:{id:operationId,componentId,createdAt:new Date().toISOString(),mime:'image/png',sha256,...size,originalFile,batchImageLayer:true,styleReference:source},
        instance:{id:instanceId,type:'image',name:label,componentId,versionId:operationId,x:(canvasWidth-width)/2,y:(canvasHeight-height)/2,width,height,rotation:0,...(mode==='cover'?{imageFit:'cover'}:{})}};
      return this.save(id,{visualPlacement,validate});
    });
  }
  async placeVisualPng(id,candidateId,bytes,expectedSize,{useEffective=false}={}) {
    return this.candidateOperation(id,async()=>{
      const p=this.current(id),candidate=p.visualDrafts?.candidates.find(item=>item.id===candidateId);
      if(!candidate)throw new ProjectError('未找到要放入画布的视觉稿',404);
      if(candidate.canvasPlacement)return copy(candidate.canvasPlacement);
      if(candidate.canvasReview&&candidate.canvasReview.status!=='pass')return null;
      const attempt=p.visualDrafts.attempts?.find(item=>item.id===candidate.attemptId);
      const stillCurrent=()=>{
        const page=p.pages.find(page=>page.id===candidate.pageId);
        const replacement=page?.sourceImageReplacement;
        const sourceUnchanged=Object.hasOwn(attempt?.context??{},'pageSourceReplacementId')?
          (replacement?.referenceId??null)===attempt.context.pageSourceReplacementId:
          !(replacement&&replacement.replacedAt>=attempt?.createdAt);
        return !!page&&(!expectedSize||page.width===expectedSize.width&&page.height===expectedSize.height)&&
          sourceUnchanged&&visualPageState(p,candidate.pageId).input?.digest===candidate.inputDigest&&!directionReplacementFor(p,candidate)&&
          !cancelledBatchVisualApproval(p,candidate.approvalId);
      };
      if(!stillCurrent())return null;
      const artifactSha=()=>useEffective?(candidate.effective?.sha256??candidate.sha256):candidate.sha256;
      const page=this.pageFor(p,candidate.pageId),size=pngSize(bytes),sha256=createHash('sha256').update(bytes).digest('hex');
      if(sha256!==artifactSha())throw new ProjectError('待放入画布的视觉稿摘要已变化',409);
      const versionId=candidate.id,componentId=randomUUID(),instanceId=randomUUID(),name='生成的视觉稿';
      const directory=join(this.directory(id),'assets'),file=join(directory,versionId+'.png');
      await mkdir(directory,{recursive:true});
      try{await writeFile(file,bytes,{flag:'wx'});}catch(error){
        if(error.code!=='EEXIST'||!bytes.equals(await readFile(file)))throw error;
      }
      const validate=()=>{
        if(this.current(id)!==p||!p.pages.includes(page)||!p.visualDrafts.candidates.includes(candidate)||
           candidate.canvasPlacement||!stillCurrent()||sha256!==artifactSha()||p.versions.some(version=>version.id===versionId))
          throw new ProjectError('画布或视觉稿已变化，请恢复保存原结果',409);
      };
      validate();
      const {mode,width,height}=visualCanvasFit(page,size);
      const placement={pageId:page.id,instanceId,versionId};
      const visualPlacement={candidateId,pageId:page.id,placement,component:{id:componentId,name},
        version:{id:versionId,componentId,createdAt:new Date().toISOString(),mime:'image/png',sha256,...size,originalFile:`assets/${versionId}.png`},
        instance:{id:instanceId,type:'image',name,componentId,versionId,x:(page.width-width)/2,y:(page.height-height)/2,width,height,rotation:0,...(mode==='cover'?{imageFit:'cover'}:{})}};
      await this.save(id,{visualPlacement,validate});
      return copy(placement);
    });
  }
  async transform(id, instanceId, changes, pageId) {
    const p=this.current(id), page=this.pageFor(p,pageId,instanceId), target=layerTarget(page,instanceId,ProjectError), instance=target.layer;
    const allowed=['x','y','width','height','rotation',...(instance?.type==='image'?['name']:[])];
    if(instance&&p.artDelivery?.pageId===page.id&&p.requiredFeatures?.includes(presentationFeature))allowed.push('presentation','interactable');
    if (!changes || Object.keys(changes).some(key=>!allowed.includes(key))) throw new ProjectError('布局属性无效');
    const issue=stateIssue(changes);
    if(issue)throw new ProjectError(issue);
    for(const [key,value] of Object.entries(changes)) {
      if(key==='presentation'||key==='interactable')continue;
      if(key==='name'){
        if(typeof value!=='string'||!value.trim()||value.trim().length>120)throw new ProjectError('图层名称须为 1 至 120 个字符');
        continue;
      }
      if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>100000||(['width','height'].includes(key)&&value<=0)) throw new ProjectError('位置与旋转须为有限数字，显示尺寸须大于零');
    }
    const affected=changes.interactable!==undefined&&instance.controlId?
      page.instances.filter(layer=>layer.controlId===instance.controlId):target.members;
    assertEditable(page,affected,ProjectError);
    if (target.group) {
      if (Object.keys(changes).some(key=>!['x','y'].includes(key))) throw new ProjectError('图层组支持 X、Y 平移；尺寸与旋转请编辑成员');
      const x=Math.min(...target.members.map(n=>n.x)), y=Math.min(...target.members.map(n=>n.y));
      if(target.members.some(n=>Math.abs(n.x+(changes.x??x)-x)>100000||Math.abs(n.y+(changes.y??y)-y)>100000))throw new ProjectError('位置须在有效范围内，组成员超出范围');
      this.history.record(p);
      for (const member of target.members) { member.x+=(changes.x??x)-x; member.y+=(changes.y??y)-y; }
    } else {
      const before={...instance};
      if(instance.controlId&&changes.presentation?.state!==undefined){
        const members=page.instances.filter(layer=>layer.controlId===instance.controlId);
        const conflict=controlIssue(members.map(layer=>layer===instance?
          {...layer,presentation:{...layer.presentation,...changes.presentation}}:layer));
        if(conflict)throw new ProjectError(conflict);
      }
      this.history.record(p);Object.assign(instance,changes);
      if(changes.presentation)instance.presentation={...before.presentation,...changes.presentation};
      if(changes.interactable!==undefined)for(const layer of affected)layer.interactable=changes.interactable;
      const version=instance.type==='image'?p.versions.find(item=>item.id===instance.versionId):null;
      const restoredComponent=instance.type==='image'&&!instance.sourceImage&&
        page.canvasLayoutVersions?.current&&page.canvasLayoutVersions.current!=='manual';
      if(restoredComponent||instance.canvasPlacement||instance.restorationMember||version?.canvasDelivery||version?.generation)
        for(const key of ['width','height'])if(changes[key]!==undefined)instance[key]=Math.max(1,Math.round(changes[key]));
      Object.assign(instance,resizedLayerGeometry(before,instance.width,instance.height));
      if(changes.name!==undefined)instance.name=changes.name.trim();
    }
    p.revision++; this.bumpTargets(id,affected.map(member=>member.id)); return copy(p);
  }
  async addText(id, { name = '普通文字', content = '文字', role = 'ordinary', pageId } = {}) {
    const p = this.current(id),page=this.pageFor(p,pageId);
    validateText({name,content,role});
    const layer = { id: randomUUID(), type: 'text', name, content, role, x: 24, y: 24, width: 240, height: 80, rotation: 0,
      style: { fontFamily: 'sans-serif', fontSize: 32, color: '#ffffff', textAlign: 'left', fontWeight: 400, lineHeight: 1.2 } };
    this.history.record(p); page.instances.push(layer); p.revision++; return copy(p);
  }
  async updateText(id, instanceId, changes, pageId) {
    const p = this.current(id), page=this.pageFor(p,pageId,instanceId), layer = page.instances.find(item => item.id === instanceId);
    if (!layer || layer.type !== 'text') throw new ProjectError('请选择普通文字层', 404);
    validateText(changes);
    assertEditable(page,[layer],ProjectError);
    this.history.record(p);
    const updated=copy(changes);
    Object.assign(layer, textRoleChange(layer,updated.role), updated, { style: { ...layer.style, ...updated.style } });
    p.revision++; this.bumpTargets(id,[instanceId]); return copy(p);
  }
  async readLayerImage(id,{png,versionId}) {
    const project=this.current(id);
    if(png!==undefined){
      if(typeof png!=='string'||versionId!==undefined)throw new ProjectError('请选择一个 PNG 或工程素材版本');
      const bytes=Buffer.from(png,'base64');
      return {bytes,size:pngSize(bytes)};
    }
    const source=project.versions.find(item=>item.id===versionId);
    if(!source||project.libraryTrash?.includes(versionId)||!project.components.some(c=>c.id===source.componentId))
      throw new ProjectError('所选版本已移除，请重新选择。',404);
    const bytes=await this.asset(id,versionId),size=pngSize(bytes);
    if(size.width!==source.width||size.height!==source.height||source.sha256&&createHash('sha256').update(bytes).digest('hex')!==source.sha256)
      throw new ProjectError('素材文件与所选版本不符，请恢复原图。',409);
    return {bytes,size,source};
  }
  async replaceLayerImage(id,{pageId,instanceId,expectedRevision,versionId,png,sync=[],mergeGray=false}) {
    this.checkEditorRevision(id,expectedRevision);
    const project=this.current(id),page=this.pageFor(project,pageId),layer=page.instances.find(item=>item.id===instanceId);
    if(!layer||layer.type!=='image')throw new ProjectError('请先选择图片图层');
    assertEditable(page,[layer],ProjectError);
    if(!Array.isArray(sync))throw new ProjectError('请核对同步范围。');
    const targets=new Set([layer]);
    for(const selected of sync){
      const other=project.pages.find(item=>item.id===selected?.pageId);
      const target=other?.instances.find(item=>item.id===selected.instanceId);
      if(!target||targets.has(target)||target.type!=='image'||target.componentId!==layer.componentId||target.versionId!==layer.versionId)
        throw new ProjectError('所选实例已变化，请重新核对同步范围。',409);
      assertEditable(other,[target],ProjectError);
      targets.add(target);
    }
    const {bytes,size,source}=await this.readLayerImage(id,{png,versionId});
    let presentationBackup;
    if(mergeGray){
      if(mergeGray!==true||!source||source.id===layer.versionId||source.presentation?.grayscale||
         project.versions.find(v=>v.id===layer.versionId)?.protected)
        throw new ProjectError('请选择同款正常版进行合并，独立手修版请保留原绑定。',409);
      if(!project.requiredFeatures?.includes(presentationFeature)){
        const archive=await backupProject(this,id);
        presentationBackup='LayerScene-'+archive.id+'.layerscene.json';
        await writeFile(join(this.directory(id),presentationBackup),JSON.stringify(archive),{flag:'wx'});
      }
    }
    let version=source;
    if(!source){
      const key=randomUUID();
      version={id:key,componentId:layer.componentId,createdAt:new Date().toISOString(),mime:'image/png',
        sha256:createHash('sha256').update(bytes).digest('hex'),...size,originalFile:'assets/'+key+'.png'};
      await mkdir(join(this.directory(id),'assets'),{recursive:true});
    }
    let created;
    try{
      if(!source){
        const path=join(this.directory(id),version.originalFile);
        const file=await open(path,'wx');
        created=path;
        try{await file.writeFile(bytes);}finally{await file.close();}
      }
      this.checkEditorRevision(id,expectedRevision);
      if(this.current(id)!==project)throw new ProjectError('工程已重开，请重新选择图片图层。',409);
      if(source?.id===layer.versionId)return copy(project);
      this.history.record(project);
    }catch(error){
      if(created)await rm(created,{force:true});
      throw error;
    }
    if(presentationBackup){
      project.presentationBackup=presentationBackup;
      project.requiredFeatures=[...(project.requiredFeatures??[]),presentationFeature];
    }
    if(!source)project.versions.push(version);
    for(const target of targets){
      target.componentId=version.componentId;target.versionId=version.id;
      if(mergeGray)target.presentation={...target.presentation,grayscale:1};
      delete target.reuse;
    }
    this.bumpTargets(id,[...targets].map(target=>target.id));project.revision++;
    return copy(project);
  }
  async layers(id, command) {
    if(command?.action==='inspect-revision'||command?.action==='apply-revision')
      return this.candidateOperation(id,()=>projectRevision(this,id,command));
    if(command?.action==='read-image'){
      const {bytes,size,source}=await this.readLayerImage(id,command);
      return source?{...size,png:bytes.toString('base64')}:size;
    }
    if(command?.action==='replace-image')return command.mergeGray?this.candidateOperation(id,()=>this.replaceLayerImage(id,command)):this.replaceLayerImage(id,command);
    if(command.expectedRevision!==undefined)this.checkEditorRevision(id,command.expectedRevision);
    const p=this.current(id),page=this.pageFor(p,command.pageId),next=copy(page);
    editLayers(next,command,ProjectError,randomUUID);
    this.bumpTargets?.(id,changedLayerIds(page,next));
    this.history.record(p); p.pages[p.pages.indexOf(page)]=next; p.revision++; return copy(p);
  }
  renameComponent(id,{componentId,displayName}) { return this.candidateOperation(id,async()=>{
    if(typeof displayName!=='string'||!displayName.trim()||displayName.trim().length>120)
      throw new ProjectError('组件显示名须为 1 至 120 字');
    const project=this.current(id),component=project.components.find(item=>item.id===componentId);
    if(!component)throw new ProjectError('未找到组件',404);
    const name=displayName.trim();
    if((component.displayName??component.name)===name)return this.save(id,undefined,project.revision);
    return this.save(id,{componentRename:{componentId,displayName:name}});
  }); }
  async library(id, { versionId, deleted }) {
    const p=this.current(id);
    if(p.resourceBatchOperations?.some(r=>r.state==='removing'&&r.input.kind==='version'&&r.input.resourceIds.includes(versionId)))throw new ProjectError('此组件有尚未完成的批量清理，请先按原范围重试',409);
    if(!p.versions.some(v=>v.id===versionId))throw new ProjectError('未找到组件版本',404);
    if(typeof deleted!=='boolean')throw new ProjectError('组件库操作无效');
    const trash=p.libraryTrash??[];
    if(trash.includes(versionId)===deleted)return copy(p);
    this.history.record(p);
    p.libraryTrash=deleted?[...trash,versionId]:trash.filter(value=>value!==versionId);
    p.revision++;return copy(p);
  }
  async undo(id,input) { return this.restoreHistoryAction(id,'undo',input); }
  async redo(id,input) { return this.restoreHistoryAction(id,'redo',input); }
  restoreHistoryAction(id,direction,input){
    if(input?.syncId===undefined)return this.restoreEdit(id,direction);
    return this.protectHistoryDuring(id,()=>{
      this.checkEditorRevision(id,input.expectedRevision);
      return restoreRevision(this,id,input.syncId,direction);
    });
  }
  async restoreEdit(id,direction,checkingDeletion=false) {
    // 资源状态保存或回滚结束后，再读取当前工程和历史。
    while(this.historyBarriers.has(id))await this.historyBarriers.get(id).catch(()=>{});
    const syncId=this.history.revisionTarget(id,direction);
    if(syncId){
      const restore=()=>restoreRevision(this,id,syncId,direction);
      return checkingDeletion?this.withHistoryBarrier(id,restore):this.protectHistoryDuring(id,restore);
    }
    const move=this.history.positionTarget(id,direction);
    if(move){
      const restore=async()=>{
        const validate=()=>{
          if(this.history.positionTarget(id,direction)!==move)
            throw new ProjectError('编辑历史已变化，请核对后重试。',409);
        };
        validate();
        const {pageId,nodeId,position}=move;
        const saved=await this.save(id,{imageVersionLayout:{pageId,nodeId,changes:{position},direction},validate},this.current(id).revision);
        return {...saved,editorDirty:false};
      };
      return checkingDeletion?this.withHistoryBarrier(id,restore):this.protectHistoryDuring(id,restore);
    }
    const before=this.current(id),next=this.history.target(before,direction);
    if(next){
      const removals=before.pages.flatMap(page=>{
        const saved=next.pages.find(item=>item.id===page.id)?.deletedImageVersionNodes??[];
        const ids=saved.filter(nodeId=>!page.deletedImageVersionNodes?.includes(nodeId));
        return ids.length?[{page,ids}]:[];
      });
      const deletingPages=before.pages.some(page=>!next.pages.some(item=>item.id===page.id));
      if((deletingPages||removals.length)&&!checkingDeletion)
        return this.candidateOperation(id,()=>this.restoreEdit(id,direction,true));
      const revision=before.revision;
      if(removals.length){
        for(const {page,ids} of removals)for(const nodeId of ids){
          const reason=await imageVersionDeletionBlocker(this,before,page,nodeId,{removing:ids});
          if(reason)throw new ProjectError(reason,409);
        }
        if(this.current(id)!==before||before.revision!==revision)
          throw new ProjectError('工程已变化，请重新核对要删除的节点。',409);
      }
      for(const page of before.pages){
        const nextPage=next.pages.find(p=>p.id===page.id);
        if(nextPage&&(page.width!==nextPage.width||page.height!==nextPage.height))this.validateCanvasSize(before,page,nextPage);
        if(nextPage)continue;
        const blocker=await pageDeletionBlocker(this,before,page.id);
        if(this.current(id)!==before||before.revision!==revision)
          throw new ProjectError('工程已更新，请重新核对页面后操作',409);
        if(blocker)throw new ProjectError('此页面'+blocker.reason,409);
        if(page.visualDetailBranch&&!next.deletedPages?.some(record=>record.page.id===page.id)){
          const visual=visualPageState(before,page.id);
          if(visual.attempts.length||visual.requests.length||visual.candidates.length||visual.selection)throw new ProjectError('此独立局部修改页面已有任务或视觉稿，请通过页面删除入口保留可恢复记录',409);
        }
      }
      const pending=[...(before.resourceBatchOperations??[]).filter(r=>r.state==='removing').flatMap(r=>r.input.resourceIds.map(resourceId=>({kind:r.input.kind,resourceId}))),...(before.resourcePurges??[]).filter(r=>r.state==='removing')];
      const state=(snapshot,{kind,resourceId})=>kind==='page'?{page:snapshot.pages.find(p=>p.id===resourceId),deleted:snapshot.deletedPages?.find(r=>r.page.id===resourceId)}:kind==='version'?{version:snapshot.versions.find(v=>v.id===resourceId),deleted:!!snapshot.libraryTrash?.includes(resourceId),instances:[...snapshot.pages,...(snapshot.deletedPages??[]).map(r=>r.page)].flatMap(page=>page.instances.filter(i=>i.versionId===resourceId).map(instance=>({pageId:page.id,instance})))}:null;
      if(pending.some(resource=>!isDeepStrictEqual(state(before,resource),state(next,resource))))throw new ProjectError('资源清理尚未完成，请先按原范围继续清理，再撤销或恢复相关编辑',409);
    }
    const p=this.history.restore(before,direction,ProjectError,next);
    // 图版保存独立于分层编辑历史，按页面身份保留活动及软删除页面的最新图版。
    const currentPages=new Map([...before.pages,...(before.deletedPages??[]).map(record=>record.page)]
      .map(page=>[page.id,page]));
    for(const page of [...p.pages,...(p.deletedPages??[]).map(record=>record.page)]){
      const currentPage=currentPages.get(page.id);
      if(!currentPage)continue;
      if(currentPage.imageVersionCanvas)page.imageVersionCanvas=currentPage.imageVersionCanvas;
      else delete page.imageVersionCanvas;
    }
    // 候选与生成协调独立于编辑历史，保留运行记录以接收在途回执。
    if(before.sceneAssembly)p.sceneAssembly=before.sceneAssembly;
    if(before.pageOperations)p.pageOperations=before.pageOperations;
    if(before.imageVersionLayouts)p.imageVersionLayouts=before.imageVersionLayouts;
    if(before.reuseOperations)p.reuseOperations=before.reuseOperations;
    if(before.versionSync)p.versionSync=before.versionSync;
    if(before.revisionSync)p.revisionSync=before.revisionSync;
    if(before.sceneVisuals)p.sceneVisuals=before.sceneVisuals;
    if(before.savedStyles)p.savedStyles=copy(before.savedStyles);
    if(before.projectStyles)p.projectStyles=copy(before.projectStyles);else delete p.projectStyles;
    if(before.styleLibrary)p.styleLibrary=copy(before.styleLibrary);
    if(before.projectDialogue)p.projectDialogue=before.projectDialogue;
    if(before.suitePlanning)p.suitePlanning=copy(before.suitePlanning);
    if(before.instanceEditing)p.instanceEditing=before.instanceEditing;
    if(before.targetVersions)p.targetVersions=copy(before.targetVersions);
    if(before.referencePlanning)p.referencePlanning=copy(before.referencePlanning);
    if(before.imageImport)p.imageImport=copy(before.imageImport);
    if(before.canvasMaterialsDirectory)p.canvasMaterialsDirectory=before.canvasMaterialsDirectory;
    if(before.canvasComponentLists)p.canvasComponentLists=copy(before.canvasComponentLists);
    if(before.colorVariantBackup){
      p.colorVariantBackup=before.colorVariantBackup;
      p.requiredFeatures=copy(before.requiredFeatures);
    }
    if(before.manualRevisionBackup){
      p.manualRevisionBackup=before.manualRevisionBackup;
      p.requiredFeatures=copy(before.requiredFeatures);
    }
    if(before.presentationBackup){
      p.presentationBackup=before.presentationBackup;
      p.requiredFeatures=copy(before.requiredFeatures);
    }
    if(before.layerFeatureBackups){
      p.layerFeatureBackups=copy(before.layerFeatureBackups);
      p.requiredFeatures=copy(before.requiredFeatures);
    }
    if(before.canvasAssemblyOperations)p.canvasAssemblyOperations=copy(before.canvasAssemblyOperations);
    if(before.canvasBatchAttachments)p.canvasBatchAttachments=copy(before.canvasBatchAttachments);
    if(before.canvasSkillResults)p.canvasSkillResults=copy(before.canvasSkillResults);
    if(before.batchComponentProduction)p.batchComponentProduction=copy(before.batchComponentProduction);
    if(before.componentBatchScheduling)p.componentBatchScheduling=copy(before.componentBatchScheduling);
    if(before.batchVisualCreation)p.batchVisualCreation=copy(before.batchVisualCreation);
    if(before.referenceOperations)p.referenceOperations=copy(before.referenceOperations);
    if(before.resourcePurges)p.resourcePurges=copy(before.resourcePurges);
    if(before.resourceBatchOperations)p.resourceBatchOperations=copy(before.resourceBatchOperations);
    if(before.visualDrafts)p.visualDrafts=copy(before.visualDrafts);
    if(before.continuousCreation)p.continuousCreation=copy(before.continuousCreation);
    if(before.executionStops)p.executionStops=copy(before.executionStops);
    if(before.taskContinuation)p.taskContinuation=copy(before.taskContinuation);
    if(before.directionReplacements)p.directionReplacements=copy(before.directionReplacements);
    if(before.sceneRedesign)p.sceneRedesign=before.sceneRedesign;
    if(before.conversationBindings)p.conversationBindings=before.conversationBindings;
    if(before.onboarding)p.onboarding=before.onboarding;
    if(before.stylePages)p.stylePages=before.stylePages;
    if(before.componentGeneration){
      if(before.componentImageCoordination)p.componentImageCoordination=copy(before.componentImageCoordination);
      p.componentGeneration=before.componentGeneration;
      for(const version of before.versions.filter(v=>v.generation)){
        if(!p.versions.some(v=>v.id===version.id))p.versions.push(copy(version));
        const component=before.components.find(c=>c.id===version.componentId);
        if(component&&!p.components.some(c=>c.id===component.id))p.components.push(copy(component));
      }
    }
    if(before.productionExperience)p.productionExperience=copy(before.productionExperience);
    this.projects.set(id,p);
    this.bumpTargets?.(id,before.pages.flatMap(page=>{const next=p.pages.find(n=>n.id===page.id);return next?changedLayerIds(page,next):page.instances.map(n=>n.id);}));
    this.projects.set(id,p); return copy(p);
  }
  async asset(id, versionId) {
    const p=this.current(id), version=p.versions.find(v=>v.id===checkedId(versionId));
    if(!version) throw new ProjectError('未找到素材版本',404);
    try { return await readFile(join(this.directory(id),'assets',`${version.id}.png`)); }
    catch { throw new ProjectError(`素材缺失：${version.id}.png。请恢复工程 assets 目录中的原图。`,404); }
  }
  async saveBeforeUpdate(id,revision,digest){
    return this.projectWriteOperation(id,()=>this.writeProject(id,undefined,revision,undefined,digest));
  }
  async save(id, bindingChange, expectedRevision) {
    if(expectedRevision!==undefined&&!Number.isSafeInteger(expectedRevision))throw new ProjectError('需要已核对的工程版本');
    return this.projectWriteOperation(id,()=>this.writeProject(id,bindingChange,expectedRevision));
  }
  checkEditorRevision(id,expectedRevision) {
    if(!Number.isSafeInteger(expectedRevision))throw new ProjectError('需要已核对的工程版本');
    if(this.current(id).revision!==expectedRevision)
      throw Object.assign(new ProjectError('工程修订冲突，当前输入已保留，请核对最新内容后重试。',409),{errorCode:'project_revision_conflict'});
  }
  async saveEditorProject(id,expectedRevision=this.current(id).revision) {
    this.checkEditorRevision(id,expectedRevision);
    const submitted=copy(this.current(id));
    return this.projectWriteOperation(id,()=>this.writeProject(id,undefined,expectedRevision,submitted));
  }
  async projectWriteOperation(id,write) {
    const prior=this.saving.get(id)??Promise.resolve();
    const operation=prior.catch(()=>{}).then(write);
    this.saving.set(id,operation);
    try{return await operation;}finally{if(this.saving.get(id)===operation)this.saving.delete(id);}
  }
  // 只允许同一工程重试同一份写入。目录占位消失后用独占创建，外部恢复的文件仍按原摘要核对。
  checkSaveDestination(current,{destination,temp,bytes,diskDigest,canResume,assertCurrent}) {
    const info=lstatSync(destination,{throwIfNoEntry:false});
    const prior=this.interruptedWrites.get(current);
    this.interruptedWrites.delete(current);
    if(info?.isDirectory()){
      if(canResume)this.interruptedWrites.set(current,createHash('sha256').update(bytes).digest('hex'));
      throw new Error('工程文件位置被目录占用');
    }
    if(!info&&canResume&&prior&&prior===createHash('sha256').update(bytes).digest('hex')){
      assertCurrent();
      try{linkSync(temp,destination);}
      catch(error){
        if(!['EPERM','ENOSYS','ENOTSUP'].includes(error.code))throw error;
        copyFileSync(temp,destination,constants.COPYFILE_EXCL);
      }
      return prior;
    }
    if(!info?.isFile()||createHash('sha256').update(readFileSync(destination)).digest('hex')!==diskDigest)
      throw new ProjectError('保存冲突，原工程已改变，请核对磁盘内容。',409);
  }
  async writeProject(id,bindingChange,expectedRevision,submitted,diskDigest) {
    const current=this.current(id),revision=current.revision;
    if(!supportsProject(current))throw new ProjectError('工程包含较新格式，请升级叠境或打开兼容副本。',409);
    const directSave=!bindingChange&&diskDigest===undefined;
    diskDigest??=this.savedDigests.get(id);
    const nodePresence=bindingChange?.imageVersionNodePresence;
    const applyNodePresence=nodePresence&&(project=>{
      const {pageId,nodeId,deleted}=nodePresence,page=this.pageFor(project,pageId);
      const removed=new Set(page.deletedImageVersionNodes);
      if(deleted)removed.add(nodeId);
      else removed.delete(nodeId);
      page.deletedImageVersionNodes=[...removed];
    });
    const imageVersionLayout=bindingChange?.imageVersionLayout;
    const applyImageVersionLayout=imageVersionLayout&&(project=>{
      const {pageId,nodeId,changes}=imageVersionLayout;
      const pages=project.imageVersionLayouts??{};
      const nodes={...pages[pageId]},node={...nodes[nodeId],...changes};
      if(!node.position)delete node.position;
      if(Object.keys(node).length)nodes[nodeId]=node;
      else delete nodes[nodeId];
      project.imageVersionLayouts={...pages,[pageId]:nodes};
    });
    const stopping=bindingChange&&Object.hasOwn(bindingChange,'executionStops');
    const pageSourceEdit=bindingChange?.pageSourceEdit;
    const applyPageSource=pageSourceEdit&&(project=>{
      const {pageId,reference,replacement,previousOriginal,changes,replaceId,asBackground,pageName,canvasSize}=pageSourceEdit,page=this.pageFor(project,pageId);
      if(canvasSize&&(canvasSize.width!==page.width||canvasSize.height!==page.height)){
        const {width,height}=canvasSize;
        Object.assign(page,{width,height,canvasSizeOverride:{width,height}});
      }
      if(pageName){page.name=pageName;page.nameAutomatic=false;}
      if(reference){
        project.referencePlanning??={references:[],requests:[],versions:[],approvals:[],draft:null};
        project.referencePlanning.references.push(reference);
      }
      for(const {component,version,instance} of changes){
        if(version){project.components.push(component);project.versions.push(version);}
        if(replaceId)page.instances[page.instances.findIndex(layer=>layer.id===replaceId)]=instance;
        else if(asBackground)page.instances.unshift(instance);
        else page.instances.push(instance);
      }
      if(replacement)page.sourceImageReplacement=replacement;
      else if(replaceId)delete page.sourceImageReplacement;
      if(previousOriginal){
        const canvas=page.imageVersionCanvas??={};
        const historicalOriginals=canvas.historicalOriginals??=[];
        const prior=historicalOriginals.find(source=>source.id===previousOriginal.id);
        if(prior)Object.assign(prior,previousOriginal);
        else historicalOriginals.push(previousOriginal);
      }
      if(replaceId){
        if(project===current)this.bumpTargets(id,[replaceId]);
        else{const versions=(project.targetVersions??={});versions[replaceId]=(versions[replaceId]??0)+1;}
      }
    });
    const applyPageRename=bindingChange?.pageRename&&(project=>{
      const {pageId,name}=bindingChange.pageRename,page=this.pageFor(project,pageId);
      page.name=name;page.nameAutomatic=false;
    });
    const applyComponentRename=bindingChange?.componentRename&&(project=>{
      const {componentId,displayName}=bindingChange.componentRename;
      project.components.find(item=>item.id===componentId).displayName=displayName;
    });
    const applyPageResize=bindingChange?.pageResize&&(project=>{
      const {pageId,width,height}=bindingChange.pageResize,page=this.pageFor(project,pageId);
      Object.assign(page,{width,height,canvasSizeOverride:{width,height}});
    });
    const visualDetailFork=bindingChange?.visualDetailFork;
    const visualPlacement=bindingChange?.visualPlacement;
    const canvasRestyle=bindingChange?.canvasRestyle;
    const applyCanvasRestyle=canvasRestyle&&(project=>{
      project.visualDrafts=canvasRestyle.visualDrafts;
      if(canvasRestyle.referencePlanning)project.referencePlanning=canvasRestyle.referencePlanning;
      for(const {pageId,adoption} of canvasRestyle.adoptions??[]){
        const page=this.pageFor(project,pageId);
        page.imageVersionCanvas=withImageVersionAdoption(page.imageVersionCanvas,adoption);
      }
      if(canvasRestyle.targets){
        if(project===current)this.bumpTargets(id,canvasRestyle.targets);
        else for(const instanceId of canvasRestyle.targets){const versions=(project.targetVersions??={});versions[instanceId]=(versions[instanceId]??0)+1;}
      }
    });
    const applyVisualPlacement=visualPlacement&&(project=>{
      project.components.push(visualPlacement.component);project.versions.push(visualPlacement.version);
      this.pageFor(project,visualPlacement.pageId).instances.push(visualPlacement.instance);
      if(visualPlacement.candidateId)
        project.visualDrafts.candidates.find(candidate=>candidate.id===visualPlacement.candidateId).canvasPlacement=visualPlacement.placement;
    });
    const projectDialogue=bindingChange?.projectDialogue;
    const suitePlanning=projectDialogue&&bindingChange.suitePlanning;
    const taskContinuation=projectDialogue&&bindingChange.taskContinuation;
    const componentList=bindingChange?.componentList;
    const canvasComponentLists=bindingChange?.canvasComponentLists;
    const canvasAssembly=bindingChange?.canvasAssembly;
    const applyCanvasAssembly=canvasAssembly&&(project=>{
      const {pageId,changes,operation}=canvasAssembly,page=this.pageFor(project,pageId);
      for(const {component,version,instance} of changes){
        if(component)project.components.push(component);
        if(version)project.versions.push(version);
        page.instances.push(instance);
      }
      (project.canvasAssemblyOperations??=[]).push(operation);
    });
    const restorationAdditions=bindingChange?.restorationAdditions;
    const applyRestoration=restorationAdditions&&(project=>{
      const {components,versions,pages=[restorationAdditions]}=restorationAdditions;
      project.components.push(...components);
      project.versions.push(...versions);
      for(const {pageId,instances,reboundInstances} of pages){
        const page=this.pageFor(project,pageId);
        page.instances=copy(instances);
        validateLayerOrganization(page,ProjectError);
        if(project===current)this.bumpTargets(id,reboundInstances);
        else for(const instanceId of reboundInstances){
          const targets=(project.targetVersions??={});
          targets[instanceId]=(targets[instanceId]??0)+1;
        }
      }
    });
    const applyImageVersionCanvas=bindingChange?.qualityGraphs?(project=>{
      for(const {pageId,graph} of bindingChange.qualityGraphs)this.pageFor(project,pageId).imageVersionCanvas=copy(graph);
    }):bindingChange?.imageVersionCanvas&&(project=>{
      const {pageId,graph,standards=[]}=bindingChange.imageVersionCanvas;
      for(const {name,version} of standards){
        if(!project.components.some(c=>c.id===version.componentId))project.components.push({id:version.componentId,name});
        project.versions.push(copy(version));
      }
      this.pageFor(project,pageId).imageVersionCanvas=copy(graph);
    });
    const applyLayerReview=bindingChange?.applyLayerReview&&(project=>{
      bindingChange.applyLayerReview(project);
      if(project===current)this.bumpTargets(id,bindingChange.changed);
      else for(const instanceId of bindingChange.changed){
        const targets=(project.targetVersions??={});
        targets[instanceId]=(targets[instanceId]??0)+1;
      }
    });
    const pageLayoutSelection=bindingChange?.pageLayoutSelection;
    const applyPageLayout=pageLayoutSelection&&(project=>{
      const {pageId,layout,choices,components,versions,changedInstances}=pageLayoutSelection;
      const page=this.pageFor(project,pageId),{canvasSizeOverride,groups,...surface}=layout;
      Object.assign(page,copy(surface),{canvasLayoutVersions:copy(choices)});
      if(canvasSizeOverride)page.canvasSizeOverride=copy(canvasSizeOverride);
      else delete page.canvasSizeOverride;
      if(groups)page.groups=copy(groups);
      else delete page.groups;
      validateLayerOrganization(page,ProjectError);
      project.components.push(...components);
      project.versions.push(...versions);
      if(project===current)this.bumpTargets(id,changedInstances);
      else for(const instanceId of changedInstances){
        const targets=(project.targetVersions??={});
        targets[instanceId]=(targets[instanceId]??0)+1;
      }
    });
    const canvasSkillResults=bindingChange?.canvasSkillResults;
    const applyCanvasSkillResults=project=>{
      project.canvasSkillResults=copy(canvasSkillResults);
      project.canvasMaterialsDirectory=bindingChange.canvasMaterialsDirectory;
    };
    const canvasMaterialRelocation=bindingChange?.canvasMaterialRelocation;
    const applyMaterialRelocation=canvasMaterialRelocation&&(project=>{
      (project.imageImport.materialRelocations??=[]).push(copy(canvasMaterialRelocation));
      if(!project.canvasMaterialsDirectory||!relative(project.canvasMaterialsDirectory,canvasMaterialRelocation.fromDirectory))
        project.canvasMaterialsDirectory=canvasMaterialRelocation.directory;
    });
    const applyComponentList=componentList&&(project=>{
      project.referencePlanning=componentList.referencePlanning;
      if(componentList.continuousCreation)project.continuousCreation=componentList.continuousCreation;
    });
    const dialogueBase=projectDialogue&&JSON.stringify(current);
    const visualDetailBase=visualDetailFork&&JSON.stringify(current);
    const applyVisualDetailFork=visualDetailFork&&(project=>{
      const {page,input,record,interfaceId}=visualDetailFork;
      project.pages.push(page);
      (project.pageOperations??=[]).push(record);
      (project.visualDrafts.pageInputs??={})[page.id]=input;
      project.conversationBindings.interfaces.find(v=>v.id===interfaceId).pageIds.push(page.id);
    });
    if(stopping&&(!Array.isArray(bindingChange.executionStops)||bindingChange.executionStops.length!==(current.executionStops?.length??0)+1||!isDeepStrictEqual(bindingChange.executionStops.slice(0,-1),current.executionStops??[])))throw new ProjectError('停止记录只能在原历史后追加一次，不得覆盖原停止范围',409);
    // 图卡排列独立落盘，保留分层版本的 revision。
    const p=bindingChange?{...copy(current),revision:imageVersionLayout?revision:revision+1}:current;
    if(applyImageVersionLayout)applyImageVersionLayout(p);
    else if(applyNodePresence)applyNodePresence(p);
    else if(canvasRestyle)applyCanvasRestyle(p);
    else if(visualPlacement)applyVisualPlacement(p);
    else if(pageSourceEdit)applyPageSource(p);
    else if(bindingChange?.projectStyles)p.projectStyles=copy(bindingChange.projectStyles);
    else if(applyPageRename)applyPageRename(p);
    else if(applyComponentRename)applyComponentRename(p);
    else if(applyPageResize)applyPageResize(p);
    else if(visualDetailFork)applyVisualDetailFork(p);
    else if(stopping)p.executionStops=copy(bindingChange.executionStops);
    else if(projectDialogue){
      p.projectDialogue=copy(projectDialogue);
      if(suitePlanning)p.suitePlanning=copy(suitePlanning);
      if(taskContinuation)p.taskContinuation=copy(taskContinuation);
    }
    else if(componentList)applyComponentList(p);
    else if(canvasComponentLists)p.canvasComponentLists=copy(canvasComponentLists);
    else if(bindingChange?.colorVariants){
      p.components.push(...bindingChange.colorComponents);
      p.versions.push(...bindingChange.colorVariants);
      p.requiredFeatures=[...new Set([...(p.requiredFeatures??[]),'recolor-v1'])];
      p.colorVariantBackup=bindingChange.colorVariantBackup;
      if(bindingChange.colorVariantTracks)p.colorVariantTracks=bindingChange.colorVariantTracks;
      if(bindingChange.colorVariantTracks||bindingChange.colorVariants.some(v=>v.recipe?.algorithmVersion==='recolor-v2'))
        p.requiredFeatures=[...new Set([...p.requiredFeatures,'recolor-v2'])];
    }
    else if(applyCanvasAssembly)applyCanvasAssembly(p);
    else if(applyRestoration)applyRestoration(p);
    else if(applyLayerReview)applyLayerReview(p);
    else if(applyPageLayout)applyPageLayout(p);
    else if(applyImageVersionCanvas)applyImageVersionCanvas(p);
    else if(bindingChange?.canvasBatchAttachments)p.canvasBatchAttachments=copy(bindingChange.canvasBatchAttachments);
    else if(canvasSkillResults)applyCanvasSkillResults(p);
    else if(applyMaterialRelocation)applyMaterialRelocation(p);
    else if(bindingChange)p.conversationBindings=copy(bindingChange.conversationBindings);
    // 交付等操作在发布时仍须核对当前版本，编辑器只提交已经核对的那次修订。
    if(submitted)this.checkEditorRevision(id,expectedRevision);
    const verify=expectedRevision!==undefined&&!bindingChange&&!submitted;
    const changed=()=>new ProjectError('保存期间工程已变化，当前编辑已保留，请刷新后核对',409);
    if(expectedRevision!==undefined&&revision!==expectedRevision)throw changed();
    const snapshot=submitted??(bindingChange?p:copy(p)),serialized=()=>JSON.stringify(snapshot,null,2);
    const added=addedLayerFeatures(snapshot);
    let expected=verify&&added.length?{...snapshot}:snapshot;
    const assertCurrent=()=>{if(this.current(id)!==current||current.revision!==revision||!isDeepStrictEqual(current,expected))throw changed();};
    const dir = this.directory(id);
    await mkdir(dir, { recursive: true });
    const temp = join(dir, `${randomUUID()}.tmp`);
    try {
      if(!current.requiredFeatures?.includes(manualRevisionFeature)&&
         (bindingChange?.syncId||bindingChange?.imageVersionCanvas?.manualRevision||
          restorationAdditions?.versions?.some(v=>v.origin==='manual-revision'))){
        const archive=await backupProject(this,id);
        const file='LayerScene-'+archive.id+'.layerscene.json';
        await writeFile(join(dir,file),JSON.stringify(archive),{flag:'wx'});
        snapshot.manualRevisionBackup=file;
        snapshot.requiredFeatures=[...(snapshot.requiredFeatures??[]),manualRevisionFeature];
      }
      if(canvasComponentLists&&!current.requiredFeatures?.includes(presentationFeature)&&canvasComponentLists.some(hasInstanceState)){
        const archive=await backupProject(this,id);
        const file='LayerScene-'+archive.id+'.layerscene.json';
        await writeFile(join(dir,file),JSON.stringify(archive),{flag:'wx'});
        snapshot.presentationBackup=file;
        snapshot.requiredFeatures=[...(snapshot.requiredFeatures??[]),presentationFeature];
      }
      if(added.length){
        // 工程内快照引用原有的不可变版本和素材，保留切换能力之前的完整工程索引。
        const prior=await readFile(join(dir,'project.json')).catch(error=>{if(error.code!=='ENOENT')throw error;});
        if(prior){
          const sha256=createHash('sha256').update(prior).digest('hex');
          if(diskDigest&&sha256!==diskDigest)throw changed();
          const file='LayerScene-'+randomUUID()+'.snapshot.json';
          await writeFile(join(dir,file),prior,{flag:'wx'});
          snapshot.layerFeatureBackups=[...(snapshot.layerFeatureBackups??[]),{file,sha256,features:added}];
        }
        snapshot.requiredFeatures=[...(snapshot.requiredFeatures??[]),...added];
      }
      if(this.preserveCanvasRestorations)await this.preserveCanvasRestorations(snapshot);
      const bytes=serialized();
      await this.projectFileIO.writeFile(temp, bytes);
      const destination=join(dir,'project.json'),waits=[20,40,80,160,200];
      for(let attempt=0;;attempt++){
        try{
          if(diskDigest){
            const restored=this.checkSaveDestination(current,{destination,temp,bytes,diskDigest,canResume:directSave&&!added.length,assertCurrent});
            if(restored){
              this.savedDigests.set(id,restored);
              await rm(temp,{force:true}).catch(()=>{});
              break;
            }
          }
          if(bindingChange){
            bindingChange.validate?.();
            if(projectDialogue&&(this.current(id)!==current||current.revision!==revision||JSON.stringify(current)!==dialogueBase))throw new ProjectError('工程在保存分析期间已更新，请重新核对。',409);
            if(this.current(id)!==current||current.revision!==revision||visualDetailFork&&JSON.stringify(current)!==visualDetailBase)throw new ProjectError(visualDetailFork?'保存独立页面期间工程已有新编辑，请核对后重试':stopping?'工程在保存停止记录期间已变化，请重新核对原批次':'工程在保存候选绑定期间已编辑，请重新核对后仅保存原结果',409);
            // 原子替换与内存发布在同一同步窗口。
            renameSync(temp,destination);
            if(applyImageVersionLayout){
              const {pageId,nodeId,changes}=imageVersionLayout;
              if(Object.hasOwn(changes,'position')&&!isDeepStrictEqual(current.imageVersionLayouts?.[pageId]?.[nodeId]?.position,changes.position))
                this.history.recordPosition(current,imageVersionLayout);
              applyImageVersionLayout(current);
            }
            else if(applyNodePresence){this.history.record(current);applyNodePresence(current);}
            else if(canvasRestyle)applyCanvasRestyle(current);
            else if(visualPlacement){this.history.record(current);applyVisualPlacement(current);}
            else if(pageSourceEdit){this.history.record(current);applyPageSource(current);}
            else if(bindingChange.projectStyles)current.projectStyles=p.projectStyles;
            else if(applyPageRename){this.history.record(current);applyPageRename(current);}
            else if(applyComponentRename){this.history.record(current);applyComponentRename(current);}
            else if(applyPageResize){this.history.record(current);applyPageResize(current);}
            else if(visualDetailFork){this.history.record(current);applyVisualDetailFork(current);}
            else if(stopping)current.executionStops=p.executionStops;
            else if(projectDialogue){
              current.projectDialogue=p.projectDialogue;
              if(suitePlanning)current.suitePlanning=p.suitePlanning;
              if(taskContinuation)current.taskContinuation=p.taskContinuation;
            }
            else if(componentList)applyComponentList(current);
            else if(canvasComponentLists){
              current.canvasComponentLists=p.canvasComponentLists;
              if(p.presentationBackup){
                current.presentationBackup=p.presentationBackup;
                current.requiredFeatures=p.requiredFeatures;
              }
            }
            else if(bindingChange.colorVariants){
              this.history.record(current);current.versions=p.versions;current.components=p.components;
              current.requiredFeatures=p.requiredFeatures;current.colorVariantBackup=p.colorVariantBackup;
              if(p.colorVariantTracks)current.colorVariantTracks=p.colorVariantTracks;
            }
            else if(applyCanvasAssembly){this.history.record(current);applyCanvasAssembly(current);}
            else if(applyRestoration){this.history.record(current);applyRestoration(current);}
            else if(applyLayerReview){
              if(bindingChange.syncId)this.history.recordRevision(id,bindingChange.syncId,bindingChange.direction);
              else this.history.record(current);
              applyLayerReview(current);
            }
            else if(applyPageLayout){this.history.record(current);applyPageLayout(current);}
            else if(applyImageVersionCanvas)applyImageVersionCanvas(current);
            else if(bindingChange.canvasBatchAttachments)current.canvasBatchAttachments=p.canvasBatchAttachments;
            else if(canvasSkillResults)applyCanvasSkillResults(current);
            else if(applyMaterialRelocation)applyMaterialRelocation(current);
            else current.conversationBindings=p.conversationBindings;
            if(p.manualRevisionBackup){
              current.manualRevisionBackup=p.manualRevisionBackup;
              current.requiredFeatures=p.requiredFeatures;
            }
            current.revision=p.revision;
          }else if(verify){
            assertCurrent();
            renameSync(temp,destination);
          }
          else await rename(temp,destination);
          if(added.length){
            current.requiredFeatures=copy(snapshot.requiredFeatures);
            if(snapshot.layerFeatureBackups)current.layerFeatureBackups=copy(snapshot.layerFeatureBackups);
            expected=snapshot;
          }
          this.savedDigests.set(id,createHash('sha256').update(bytes).digest('hex'));
          break;
        }
        catch(error){
          // Windows 短暂读占用会拒绝替换；始终重试同一原子 rename，不删除原工程。
          if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
          const target=await stat(destination).catch(()=>null);
          if(!target?.isFile()||!(target.mode&0o200))throw error;
          await delay(waits[attempt]);
        }
      }
      if(verify){
        if(await readFile(destination,'utf8')!==serialized())throw new ProjectError('磁盘工程与保存版本不一致，请核对原工程',409);
        assertCurrent();
      }
    }
    catch (error) {
      await rm(temp,{force:true}).catch(()=>{});
      if(error instanceof ProjectError)throw error;
      throw new ProjectError(`保存失败：${error.code || error.message}。当前编辑仍保留，请检查工程目录后重试。`, 500);
    }
    return bindingChange?copy(snapshot):snapshot;
  }
}



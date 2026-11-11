import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectError } from './project-service.js';
import { layerDetailTarget } from './detail-target.js';
import { requestArtifact } from './portable-project.js';

const clone = value => structuredClone(value);
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
const fingerprint = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const object = value => value && typeof value === 'object' && !Array.isArray(value);

export function validateEditingInput({context}) {
  if (!object(context) || !Number.isInteger(context.inputRevision) || !object(context.targetSnapshot)) throw new ProjectError('提交须包含工程、页面、目标快照与输入版本。请返回原功能重新选择对象后新建请求。');
}

// 仅通过工程公共编辑入口应用，手动操作与 Codex 共用相同校验与历史。
export function createCodexEditing(service) {
  function target(context) {
    const project = service.current(context.projectId);
    const page = project.pages.find(value => value.id === context.pageId);
    const instance = page?.instances.find(value => value.id === context.instanceId);
    if (!instance) throw new ProjectError('原请求目标已不存在，请重新选择对象后新建请求', 404);
    return { project, page, instance };
  }
  return {
    async lookupRequest(requestId) {
      let record;
      for(const project of service.projects.values()){record=project.instanceEditing?.requests.find(r=>r.requestId===requestId);if(record)break;}
      if(!record)for(const item of await service.list()){
        if(service.projects.has(item.id))continue;
        try{const project=JSON.parse(await readFile(join(service.directory(item.id),'project.json'),'utf8'));record=project.instanceEditing?.requests.find(r=>r.requestId===requestId);}catch{}
        if(record)break;
      }
      if(!record)return null;
      if(['completed','failed'].includes(record.status))return {...clone(record),persisted:true};
      return {...clone(record),persisted:true,status:'unknown',lastConfirmedStatus:record.lastConfirmedStatus??record.status,reasonCode:'service-restarted',error:'服务已重新启动，原请求执行结果待核实。请核对原聊天与请求记录，不重新派发。'};
    },
    async prepareRequest(input) {
      validateEditingInput(input);
      const context = input.context;
      const { project, page, instance } = target(context);
      if(project.instanceEditing?.requests.some(r=>r.requestId===input.requestId))throw new ProjectError('原请求已持久化，请查看候选与历史，不重新派发',409);
      if (context.inputRevision > project.revision || fingerprint(context.targetSnapshot) !== fingerprint(instance)) throw new ProjectError('选中目标已经变化，请刷新目标后重新提交', 409);
      const version=project.versions.find(value=>value.id===instance.versionId),assetVersion=version?await requestArtifact(service,project.id,{...version,path:join(service.directory(project.id),version.originalFile)},version.originalFile):null;
      const references=await Promise.all((context.referenceIds??[]).map(id=>{const ref=project.referencePlanning?.references.find(r=>r.id===id&&!r.deletedAt);if(!ref)throw new ProjectError('本次选择的参考已缺失，请重新选择',409);return requestArtifact(service,project.id,ref);}));
      return { context: clone({ projectId: project.id, pageId: page.id, instanceId: instance.id, inputRevision: project.revision, targetVersion: service.targetVersion(project.id,instance), targetSnapshot: instance,
        project: { id: project.id, name: project.name, revision: project.revision }, page: { id: page.id, name: page.name, width: page.width, height: page.height },
        component: project.components.find(value => value.id === instance.componentId) ?? null, assetVersion,
        references, detailTarget:layerDetailTarget(project,page,instance,service.targetVersion(project.id,instance),input.text), taskRef: '.scratch/layerscene/issues/12-instance-regeneration-history.md' }) };
    },
    async onRecordChange(record) {
      const p=service.current(record.context.projectId),state=p.instanceEditing??={candidates:[],operations:[],requests:[]};
      const old=state.requests.find(r=>r.requestId===record.requestId);
      if(old)Object.assign(old,clone(record));else state.requests.push(clone(record));
      await service.save(p.id);
    },
    async completeRequest(record, event) {
      const context = record.context, result = event.result;
      const rejected = message => ({ status: 'rejected', message, candidate: clone(result ?? null) });
      if (!object(result) || ['projectId','pageId','instanceId','inputRevision','targetVersion'].some(key => result[key] !== context[key])) return rejected('回写目标或输入版本不匹配，请查看原请求并新建请求恢复');
      if (!Array.isArray(result.commands) || result.commands.length !== 1) return rejected('每次回写须包含一条受控文字或布局命令');
      const command = result.commands[0];
      if (!object(command) || Object.keys(command).some(key => !['type','changes'].includes(key)) || !object(command.changes) || !Object.keys(command.changes).length || !['updateText','transform'].includes(command.type)) return rejected('回写命令无效，请修正要求后新建请求');
      try {
        const candidate=await service.stageCandidate(context.projectId,{requestId:record.requestId,pageId:context.pageId,instanceId:context.instanceId,targetVersion:context.targetVersion,targetSnapshot:context.targetSnapshot,...(context.detailTarget?{detailTarget:context.detailTarget}:{}),command,requirements:record.text,source:clone(event.source??null),kind:'codex-edit'});
        return {status:candidate.status,message:candidate.message,candidate,candidateId:candidate.id};
      } catch(error) { return rejected(error.message); }
    },
  };
}

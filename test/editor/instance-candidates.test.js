import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createCodexEditing } from '../../src/editor/codex-editing.js';

test('文字候选先保留原文，保存重启后预览采用可撤销且重试幂等', async t => {
 const root=await mkdtemp(join(tmpdir(),'ls-candidates-'));t.after(()=>rm(root,{recursive:true,force:true}));
 let service=new ProjectService(root),p=await service.create({name:'候选',width:512,height:512});p=await service.addText(p.id,{content:'购买'});
 const instance=p.pages[0].instances[0],context={projectId:p.id,pageId:p.pages[0].id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance};
 const hooks=createCodexEditing(service),prepared=await hooks.prepareRequest({requestId:'text-1',text:'改成领取',context});
 const result={...Object.fromEntries(['projectId','pageId','instanceId','inputRevision','targetVersion'].map(k=>[k,prepared.context[k]])),commands:[{type:'updateText',changes:{content:'领取'}}]};
 const done=await hooks.completeRequest({requestId:'text-1',text:'改成领取',context:prepared.context},{result,source:{host:'controlled'}});
 assert.equal(done.status,'candidate');assert.equal(service.current(p.id).pages[0].instances[0].content,'购买');
 service=new ProjectService(root);await service.open(p.id);
 const listed=service.instanceCandidates(p.id,{pageId:context.pageId,instanceId:instance.id});assert.equal(listed.candidates.length,1);
 const candidate=listed.candidates[0];assert.equal(candidate.preview.content,'领取');
 const applied=await service.adoptCandidate(p.id,{candidateId:candidate.id});assert.equal(applied.pages[0].instances[0].content,'领取');
 assert.equal((await service.adoptCandidate(p.id,{candidateId:candidate.id})).revision,applied.revision);
 const undone=await service.undo(p.id);assert.equal(undone.pages[0].instances[0].content,'购买');assert.equal(undone.instanceEditing.candidates.length,1);
 assert.equal((await service.redo(p.id)).pages[0].instances[0].content,'领取');
});
test('目标改后恢复同值并重启仍冲突；其他对象编辑不阻塞候选且非首页按pageId采用',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-candidate-conflict-'));t.after(()=>rm(root,{recursive:true,force:true}));
 let service=new ProjectService(root),p=await service.create({name:'隔离',width:512,height:512});
 // 多页面测试输入；页面管理属于后续任务，编辑使用公共服务。
 service.current(p.id).pages.push({id:'11111111-1111-1111-1111-111111111111',name:'页面2',width:512,height:512,instances:[]});
 const pageId=service.current(p.id).pages[1].id;p=await service.addText(p.id,{content:'原文',pageId});const target=p.pages[1].instances[0];
 const hooks=createCodexEditing(service),context={projectId:p.id,pageId,instanceId:target.id,inputRevision:p.revision,targetSnapshot:target};
 const prepared=await hooks.prepareRequest({requestId:'frozen',text:'新文案',context});
 await service.updateText(p.id,target.id,{content:'新编辑'},pageId);await service.updateText(p.id,target.id,{content:'原文'},pageId);await service.save(p.id);
 service=new ProjectService(root);await service.open(p.id);
 const record={requestId:'frozen',text:'新文案',context:prepared.context},result={...Object.fromEntries(['projectId','pageId','instanceId','inputRevision','targetVersion'].map(k=>[k,prepared.context[k]])),commands:[{type:'updateText',changes:{content:'迟到'}}]};
 const done=await createCodexEditing(service).completeRequest(record,{result});assert.equal(done.status,'conflict');
 await assert.rejects(service.adoptCandidate(p.id,{candidateId:done.candidateId}),/已有新编辑/);assert.equal(service.current(p.id).pages[1].instances[0].content,'原文');
 const fresh=await createCodexEditing(service).prepareRequest({requestId:'fresh',text:'修改',context:{...context,inputRevision:service.current(p.id).revision}});
 await service.addText(p.id,{content:'首页保留'});
 const next=await createCodexEditing(service).completeRequest({requestId:'fresh',context:fresh.context},{result:{...result,targetVersion:fresh.context.targetVersion,inputRevision:fresh.context.inputRevision}});
 assert.equal(next.status,'candidate');const applied=await service.adoptCandidate(p.id,{candidateId:next.candidateId});assert.equal(applied.pages[1].instances[0].content,'迟到');assert.equal(applied.pages[0].instances[0].content,'首页保留');
});

test('候选采用并发重传只记录一次，保存失败保留结果且原操作重试可恢复持久化',async t=>{
 const {mkdir}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'ls-candidate-save-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root);let p=await service.create({name:'保存恢复',width:256,height:256});p=await service.addText(p.id,{content:'原文'});
 const layer=p.pages[0].instances[0],candidate=await service.stageCandidate(p.id,{requestId:'retryable',pageId:p.pages[0].id,instanceId:layer.id,targetVersion:service.targetVersion(p.id,layer),targetSnapshot:layer,command:{type:'updateText',changes:{content:'候选文案'}}});
 await rm(join(root,p.id,'project.json'));await mkdir(join(root,p.id,'project.json'));
 await assert.rejects(service.adoptCandidate(p.id,{candidateId:candidate.id}),/保存失败/);assert.equal(service.current(p.id).pages[0].instances[0].content,'候选文案');
 await rm(join(root,p.id,'project.json'),{recursive:true});
 const [first,second]=await Promise.all([service.adoptCandidate(p.id,{candidateId:candidate.id}),service.adoptCandidate(p.id,{candidateId:candidate.id})]);assert.equal(first.revision,second.revision);
 assert.equal((await new ProjectService(root).open(p.id)).pages[0].instances[0].content,'候选文案');
 const undone=await service.undo(p.id);assert.equal(undone.pages[0].instances[0].content,'原文');
});
test('候选等待期间移动又撤销，保存并更换服务后保留冲突及完整预览',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-candidate-undo-'));t.after(()=>rm(root,{recursive:true,force:true}));
 let service=new ProjectService(root),p=await service.create({name:'撤销保护',width:256,height:256});p=await service.addText(p.id,{content:'保留'});const target=p.pages[0].instances[0];
 const candidate=await service.stageCandidate(p.id,{requestId:'before-move',pageId:p.pages[0].id,instanceId:target.id,targetVersion:service.targetVersion(p.id,target),targetSnapshot:target,command:{type:'transform',changes:{x:120}}});
 await service.transform(p.id,target.id,{x:200});await service.undo(p.id);await service.save(p.id);
 service=new ProjectService(root);const reopened=await service.open(p.id);assert.equal(reopened.pages[0].instances[0].x,24);
 const view=service.instanceCandidates(p.id,{pageId:p.pages[0].id,instanceId:target.id});assert.equal(view.candidates[0].conflict,true);assert.equal(view.candidates[0].preview.x,120);
 await assert.rejects(service.adoptCandidate(p.id,{candidateId:candidate.id}),/已有新编辑/);assert.equal(service.current(p.id).pages[0].instances[0].x,24);
});

async function imageVersions(t){
 const {readFile,writeFile}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'ls-adopt-race-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));let p=await service.create({name:'异步原图',width:256,height:256});p=await service.importPng(p.id,{name:'目标',bytes:png});p=await service.importPng(p.id,{name:'备用版本',bytes:png});
 // 独立工程输入包含同一组件的两个有效原始PNG版本。
 const instance=p.pages[0].instances[0],versionId=p.versions[1].id;p.versions[1].componentId=instance.componentId;p.pages[0].instances.pop();
 await writeFile(join(root,p.id,'project.json'),JSON.stringify(p));await service.open(p.id);await service.transform(p.id,instance.id,{x:20});
 const current=service.current(p.id),candidate=await service.stageCandidate(p.id,{requestId:'image-candidate',pageId:p.pages[0].id,instanceId:instance.id,targetSnapshot:structuredClone(current.pages[0].instances[0]),targetVersion:service.targetVersion(p.id,current.pages[0].instances[0]),versionId});
 return {root,service,p,instance,versionId,candidate};
}
function delayAsset(service){
 const original=service.asset.bind(service);let release,arrive;const gate=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);let once=true;
 service.asset=async(...args)=>{const bytes=await original(...args);if(once){once=false;arrive();await gate;}return bytes;};return {release,arrived};
}
test('采用与恢复等待原图期间撤销替换工程对象时，拒绝旧目标并保留当前绑定及记录',async t=>{
 for(const operation of ['adopt','restore']){
  const f=await imageVersions(t),gate=delayAsset(f.service),input={operationId:'restore-race',pageId:f.p.pages[0].id,instanceId:f.instance.id,versionId:f.versionId,targetVersion:f.candidate.targetVersion};
  const pending=operation==='adopt'?f.service.adoptCandidate(f.p.id,{candidateId:f.candidate.id}):f.service.restoreVersion(f.p.id,input);
  await gate.arrived;await f.service.undo(f.p.id);gate.release();
  await assert.rejects(pending,/已有新编辑|已变化/);
  const current=f.service.current(f.p.id);assert.equal(current.pages[0].instances[0].x,0);assert.equal(current.pages[0].instances[0].versionId,f.instance.versionId);assert.equal(current.instanceEditing.candidates[0].adoptedAt,undefined);assert.equal(current.instanceEditing.operations.length,0);
 }
});
test('等待原图期间仅撤销其他对象，采用与恢复更新最新工程并保存当前记录',async t=>{
 for(const operation of ['adopt','restore']){
  const f=await imageVersions(t);let p=await f.service.addText(f.p.id,{content:'保留其他对象'});const other=p.pages[0].instances[1];await f.service.transform(f.p.id,other.id,{x:80});
  const gate=delayAsset(f.service),input={operationId:'restore-current',pageId:f.p.pages[0].id,instanceId:f.instance.id,versionId:f.versionId,targetVersion:f.candidate.targetVersion};
  const pending=operation==='adopt'?f.service.adoptCandidate(f.p.id,{candidateId:f.candidate.id}):f.service.restoreVersion(f.p.id,input);
  await gate.arrived;await f.service.undo(f.p.id);gate.release();const result=await pending;
  assert.equal(result.pages[0].instances[0].versionId,f.versionId);const current=f.service.current(f.p.id);assert.equal(current.pages[0].instances[0].versionId,f.versionId);assert.equal(current.pages[0].instances[0].x,20);assert.equal(current.pages[0].instances[1].x,24);
  if(operation==='adopt')assert.ok(current.instanceEditing.candidates[0].adoptedAt);else assert.equal(current.instanceEditing.operations.length,1);
  const reopened=await new ProjectService(f.root).open(f.p.id);assert.equal(reopened.pages[0].instances[0].versionId,f.versionId);
 }
});

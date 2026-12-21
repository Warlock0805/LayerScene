import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'ls-r-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(join(root,'project'));
 const {id}=await service.create({name:'修图',width:120,height:80});
 const original=solidPng(16,16),edited=solidPng(32,16,55);
 const imported=await service.importPng(id,{name:'按钮',bytes:original});
 const page=imported.pages[0],layer=page.instances[0],version=imported.versions[0];
 await service.placeImportedVersion(id,{pageId:page.id,componentId:layer.componentId,versionId:layer.versionId,operationId:randomUUID()});
 const before=structuredClone(service.current(id));
 await service.save(id);
 const command={pageId:page.id,instanceId:layer.id,expectedRevision:before.revision,parentVersionId:version.id,
  parentSha256:version.sha256,fileName:'按钮.png',png:edited.toString('base64'),operationId:randomUUID()};
 return {root,service,id,original,edited,command,before,version,layer};
}

test('工程分层先核对原件、留白和比例，原件相同则不新增版本',async t=>{
 const {service,id,original,command,before}=await setup(t);
 const preview=await service.layers(id,{...command,action:'inspect-revision'});
 assert.equal(preview.same,false);
 assert.deepEqual(preview.before.alphaBounds,[0,0,16,16]);
 assert.deepEqual(preview.after.alphaBounds,[0,0,32,16]);
 assert.equal(preview.warnings[0].kind,'aspect-ratio');
 assert.deepEqual(preview.frames,{keep:{width:16,height:16},fit:{width:16,height:8},native:{width:32,height:16}});
 const unchanged=await service.layers(id,{...command,action:'apply-revision',png:original.toString('base64')});
 assert.deepEqual(unchanged,before);
});

test('单实例人工修订保留原件、其他引用，撤销重做及离线备份恢复后可读前后版本',async t=>{
 const {root,service,id,original,edited,command,before,version,layer}=await setup(t);
 const input={...command,action:'apply-revision',mode:'fit'};
 const saved=await service.layers(id,input),next=saved.versions.at(-1);
 assert.equal(saved.versions.length,2);
 assert.equal(next.componentId,layer.componentId);
 assert.equal(next.parentVersionId,layer.versionId);
 assert.equal(next.origin,'manual-revision');
 assert.equal(next.protected,true);
 assert.equal(next.reviewStatus,'pending');
 assert.equal(next.artRevision.replacesSha256,version.sha256);
 assert.equal(next.artRevision.instanceId,layer.id);
 const expected=[{...layer,versionId:next.id,height:8},before.pages[0].instances[1]];
 assert.deepEqual(saved.pages[0].instances,expected);
 assert.deepEqual((await service.undo(id)).pages[0].instances,before.pages[0].instances);
 assert.deepEqual((await service.redo(id)).pages[0].instances,expected);
 await service.save(id);
 assert.deepEqual((await service.open(id)).pages[0].instances,expected);
 const copy=new ProjectService(join(root,'copy'));
 const {project}=await copy.importProject({archive:await service.backupProject(id)});
 assert.deepEqual(project.pages[0].instances,expected);
 assert.deepEqual(await copy.asset(project.id,version.id),original);
 assert.deepEqual(await copy.asset(project.id,next.id),edited);
});

test('写入中断不发布半次修订，原件摘要异常时要求重连，重试与清理均保护原件',async t=>{
 const {service,id,command,before,original,edited,version}=await setup(t);
 const input={...command,action:'apply-revision'},path=join(service.directory(id),version.originalFile);
 await writeFile(path,edited);
 await assert.rejects(service.layers(id,input),/重连原件或重新导入/);
 await writeFile(path,original);
 const io=service.projectFileIO;
 service.projectFileIO={async writeFile(){throw new Error('写入中断');}};
 await assert.rejects(service.layers(id,input),/写入中断/);
 service.projectFileIO=io;
 assert.deepEqual(service.current(id),before);
 assert.deepEqual((await service.open(id)).pages,before.pages);
 assert.deepEqual(await service.asset(id,version.id),original);
 const saved=await service.layers(id,input);
 assert.deepEqual(saved.pages[0].instances[0],{...before.pages[0].instances[0],versionId:saved.versions.at(-1).id});
 await service.layers(id,{pageId:command.pageId,action:'delete',ids:[before.pages[0].instances[1].id]});
 await service.library(id,{versionId:version.id,deleted:true});
 const purge=await service.previewResourcePurge(id,{kind:'version',resourceId:version.id});
 assert.match(purge.blockers.join(' '),/人工修订/);
});

test('首次手修声明工程能力，并能从兼容备份独立恢复旧绑定',async t=>{
 const {root,service,id,command,before}=await setup(t);
 const saved=await service.layers(id,{...command,action:'apply-revision'});
 assert.deepEqual(saved.requiredFeatures,['manual-revision-v1']);
 const reopened=await service.open(id);
 const archive=JSON.parse(await readFile(join(service.directory(id),reopened.manualRevisionBackup)));
 const {project}=await new ProjectService(join(root,'previous')).importProject({archive});
 assert.deepEqual(project.pages,before.pages);
 assert.equal(project.requiredFeatures,undefined);
});

test('未知工程能力拒绝自动补写和直接保存，保留原始字节',async t=>{
 const {service,id,before}=await setup(t);
 const file=join(service.directory(id),'project.json');
 const bytes=JSON.stringify({...before,conversationBindings:undefined,requiredFeatures:['future-v9']});
 await writeFile(file,bytes);
 await assert.rejects(service.open(id),/升级/);
 await assert.rejects(service.save(id),{status:409});
 assert.equal(await readFile(file,'utf8'),bytes);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createScopedArtifacts} from '../../src/editor/scoped-artifacts.js';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';

async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'叠境 资料-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const install=join(root,'工具 安装'),data=join(root,'本机 数据');
 await mkdir(install,{recursive:true});for(const path of ['AGENTS.md','CONTEXT.md','docs/adr/0003-project-and-interface-conversations.md','docs/codex-editing.md']){await mkdir(resolve(install,path,'..'),{recursive:true});await writeFile(join(install,path),path+' 版本一');}
 const service=new ProjectService(data),project=await service.create({name:'奖励弹窗',width:100,height:100});
 const binding={id:'binding-1',host:'host-1',projectId:'other-project',threadId:'thread-1',cwd:join(root,'其他 项目')};
 return {root,install,data,service,project,binding,id:project.id,input:{kind:'editing',role:'editing',pageId:project.pages[0].id}};
}
const allowed=async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({path:f.path,sha256:f.sha256,readable:true}))});
test('其他Codex项目收到安装规则及工程资料的绝对路径、版本与摘要，服务可读仍需宿主核验',async t=>{
 const f=await setup(t),unchecked=await createScopedArtifacts({service:f.service,installationRoot:f.install}).check(f);
 assert.equal(unchecked.checks.find(c=>c.id==='artifacts').ready,true);
 assert.equal(unchecked.checks.find(c=>c.id==='artifact-access').status,'unverified');
 const result=await createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}).check(f);
 assert.ok(result.checks.every(c=>c.ready));assert.equal(result.manifest.locations.installation,f.install);
 assert.equal(result.manifest.locations.data,f.data);assert.equal(result.manifest.locations.project,f.service.directory(f.id));assert.equal(result.manifest.locations.codexWorkspace.directory,f.binding.cwd);
 const protocol=result.manifest.files.find(file=>file.relativePath==='docs/codex-editing.md');assert.equal(protocol.path,join(f.install,'docs/codex-editing.md'));assert.match(protocol.sha256,/^[a-f0-9]{64}$/);assert.equal(protocol.version,protocol.sha256);
 assert.ok(result.manifest.files.every(file=>!file.path.startsWith(f.binding.cwd)));
});
test('仅核对本次选定素材；摘要变化阻止提交并列出恢复动作，不读取任意外部路径',async t=>{
 const f=await setup(t),path=join(f.service.directory(f.id),'references','选择 原图.png'),bytes=Buffer.from('original image');await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path,bytes);
 const reference={id:'selected',path,file:'references/选择 原图.png',sha256:createHash('sha256').update(bytes).digest('hex')};f.service.current(f.id).referencePlanning={references:[reference,{id:'unselected',path:join(f.root,'missing.png'),sha256:'a'.repeat(64)}]};
 f.input.context={projectId:f.id,referenceIds:['selected']};const checker=createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed});
 const checked=await checker.check(f);assert.ok(checked.checks.every(c=>c.ready));assert.ok(checked.manifest.files.some(file=>file.path===path));
 await writeFile(path,'changed image');const changed=await checker.check(f);assert.equal(changed.checks[0].ready,false);assert.match(changed.checks[0].files[0].message,/摘要/);assert.match(changed.checks[0].files[0].action,/恢复原素材/);
 f.input.context={references:[{path:join(f.install,'CONTEXT.md'),sha256:'a'.repeat(64)}]};const escaped=await checker.check(f);assert.equal(escaped.checks[0].ready,false);assert.match(escaped.checks[0].files[0].message,/当前工程/);
});
test('新安装位置使用当前协议；历史交接保留原位置与指纹；缺失和宿主拒绝仅影响本次操作',async t=>{
 const f=await setup(t),checker=createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed});
 const old=(await checker.check(f)).manifest,frozen=structuredClone(old),next=join(f.root,'新安装');await mkdir(next);for(const file of old.files.filter(file=>file.source==='installation')){await mkdir(dirname(file.path.replace(f.install,next)),{recursive:true});await writeFile(file.path.replace(f.install,next),'发布版本二');}
 const current=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f);assert.ok(current.checks.every(c=>c.ready));assert.notEqual(current.manifest.files[0].sha256,old.files[0].sha256);assert.deepEqual(old,frozen);
 const denied=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:async()=>({status:'denied',message:'当前宿主未授权工具目录'})}).check(f);assert.equal(denied.checks.at(-1).status,'denied');assert.ok(denied.checks.at(-1).files.length);
 await rm(join(next,'docs/codex-editing.md'));const missing=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f);assert.equal(missing.checks[0].ready,false);assert.match(missing.checks[0].files[0].message,/缺失/);
 f.input.kind='manual-binding';assert.ok((await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f)).checks.every(c=>c.ready));
});
test('组件任务交接真实随附规则的全部文件及发布指纹，指定历史版本缺失时阻止替用',async t=>{
 const f=await setup(t),runtime=createWorkflowRuntime(),rules=await runtime.requireWorkflow();f.input={kind:'component-generation',context:{workflow:rules}};
 await writeFile(join(f.install,'docs/component-generation.md'),'组件执行协议');
 const checker=createScopedArtifacts({service:f.service,installationRoot:f.install,workflowRuntime:runtime,verifyHostAccess:allowed});
 const checked=await checker.check(f);assert.ok(checked.checks.every(c=>c.ready));assert.equal(checked.manifest.workflow.fingerprint,rules.fingerprint);assert.ok(checked.manifest.files.some(file=>file.path===rules.skillFile));
 f.input.context.workflow={...rules,version:'历史未提供版本'};const missing=await checker.check(f);assert.equal(missing.checks[0].ready,false);assert.match(missing.checks[0].files.at(-1).message,/历史未提供版本/);
});
test('独立恢复副本的新交接使用校验后的当前素材，原参考和历史交接保持原路径',async t=>{
 const f=await setup(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await f.service.importPng(f.id,{name:'原始素材',bytes:png});
 const version=f.service.current(f.id).versions[0],reference={path:join(f.service.directory(f.id),version.originalFile),sha256:version.sha256};
 const oldManifest=(await createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}).check({...f,input:{kind:'editing',references:[reference]}})).manifest;
 const archive=await f.service.backupProject(f.id),copy=new ProjectService(join(f.root,'独立 副本')),{project}=await copy.importProject({archive});
 const oldPath=reference.path,original=structuredClone(oldManifest);await rm(f.data,{recursive:true,force:true});
 const current=await createScopedArtifacts({service:copy,installationRoot:f.install,verifyHostAccess:allowed}).check({id:project.id,input:{kind:'editing',references:[reference]},binding:f.binding});
 assert.ok(current.checks.every(c=>c.ready),JSON.stringify(current.checks));assert.ok(current.manifest.files.some(file=>file.path===join(copy.directory(project.id),version.originalFile)));assert.equal(reference.path,oldPath);assert.deepEqual(oldManifest,original);
 const index=join(copy.directory(project.id),'.portable/index.json');await writeFile(index,'tampered');const corrupted=await createScopedArtifacts({service:copy,installationRoot:f.install,verifyHostAccess:allowed}).check({id:project.id,input:{kind:'editing',references:[reference]},binding:f.binding});assert.equal(corrupted.checks[0].ready,false);assert.match(corrupted.checks[0].files[0].message,/索引/);
});

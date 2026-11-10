import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
const base=resolve('E:/LayerScene/.scratch/open-tasks-20261110');
const receipt=join(base,'p12-fixture-prepared.json');
try{console.log(await readFile(receipt,'utf8'));process.exit(0);}catch(error){if(error.code!=='ENOENT')throw error;}
const fixture=join(base,'p12-fixture');
try{await stat(fixture);throw Error('准备目录已存在，请核对同一次本地准备，不重新恢复');}catch(error){if(error.code!=='ENOENT')throw error;}
await mkdir(fixture);
const sourceRoot=resolve('E:/LayerScene/.runtime/editor-projects');
const sourceId='4097515c-3aca-4862-b3d5-45cd7a7c2ddf';
const sourcePath=join(sourceRoot,sourceId,'project.json');
const before=await readFile(sourcePath),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=new ProjectService(sourceRoot);await source.open(sourceId);
const archive=await source.backupProject(sourceId);
await writeFile(join(fixture,'project.layerscene.json'),JSON.stringify(archive),{flag:'wx'});
const dataRoot=join(fixture,'data'),localAppData=join(fixture,'local-appdata');
await mkdir(dataRoot);await mkdir(localAppData);
const target=new ProjectService(dataRoot),restored=await target.importProject({archive});
const project=restored.project,page=project.pages.find(p=>p.id==='1b9e81e7-0a99-4001-adee-c2859942057a');
const instance=page?.instances.find(i=>i.id==='b19c89ce-7206-47ba-a5d3-8f7b6b1fe3df');
if(!instance||instance.type!=='text'||instance.content!=='已回流文字')throw Error('准备副本目标不符，请保留本次恢复并核对');
if(!before.equals(await readFile(sourcePath)))throw Error('源工程发生变化，请核对，不重复恢复');
const result={at:new Date().toISOString(),kind:'local-preparation-only',sourceProjectId:sourceId,sourceRevision:JSON.parse(before).revision,sourceSha256:hash(before),archiveId:archive.id,archiveDigest:archive.digest,archiveFiles:archive.files.length,dataRoot,localAppData,projectId:project.id,projectName:project.name,revision:project.revision,pageId:page.id,instanceId:instance.id,targetSnapshot:instance,requestedText:'P12接续确认',sourceUnchanged:true,activeBindingsEmpty:!project.conversationBindings?.codexProject&&!project.conversationBindings?.planning?.current&&!project.conversationBindings?.editing?.current,privateConfigurationPreloaded:false,newMainChats:0,identityDeliveries:0,diagnosticDeliveries:0,textCandidateRequests:0,imageCalls:0,qualification:'仅本地正式应用服务恢复准备，不计为真实浏览器或宿主接入验收'};
if(!result.activeBindingsEmpty)throw Error('副本含有效绑定，保留原物并停止');
await writeFile(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));

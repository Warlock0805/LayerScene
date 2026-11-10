import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,parse,resolve} from 'node:path';
import {ProjectService} from '../../../src/editor/project-service.js';
import {createEditorServer} from '../../../src/editor/server.js';
import {createReferencePlanning} from '../../../src/editor/reference-planning.js';
import {startTestServer} from '../../../test-support/test-server.js';

const temporary=await mkdtemp(join(tmpdir(),'叠境 跨盘资料-')),installation=resolve('.');
let server;
try {
 const service=new ProjectService(join(temporary,'本机 数据')),project=await service.create({name:'跨盘资料受控核对',width:100,height:100}),planning=createReferencePlanning(service);
 await planning.upload(project.id,{name:'选定 原图.png',role:'structure',png:(await readFile('test/fixtures/panel.png')).toString('base64')});
 const reference=planning.state(project.id).references[0];
 await service.selectCodexProject(project.id,{actor:'user',host:'controlled-host',projectId:'controlled-other-project',name:'其他 项目'});
 await service.bindConversation(project.id,{actor:'user',role:'editing',pageId:project.pages[0].id,operationId:'controlled-binding',evidence:'受控宿主身份',binding:{host:'controlled-host',projectId:'controlled-other-project',threadId:'00000000-0000-0000-0000-000000000032',title:'受控聊天'}});
 let submits=0;
 const running=await startTestServer(()=>createEditorServer({root:service.root,service,codex:{transport:{async submit(){submits++;return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback','imageRead'].map(key=>[key,{status:'verified'}])),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({path:file.path,sha256:file.sha256,readable:true}))})}}));
 server=running.server;
 const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],response=await fetch(running.origin+`/api/projects/${project.id}/conversations/preflight`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({role:'editing',kind:'editing',pageId:project.pages[0].id,referenceIds:[reference.id]})}),result=await response.json();
 assert.equal(result.ready,true,JSON.stringify(result));assert.notEqual(parse(installation).root,parse(service.root).root);assert.ok(result.artifacts.files.some(file=>file.path===reference.path));assert.equal(submits,0);
 const receipt={date:new Date().toISOString(),boundary:'受控宿主返回；真实临时文件；公开HTTP预检；不构成真实Codex跨项目证据',installation,data:service.root,reference:{path:reference.path,sha256:reference.sha256},httpStatus:response.status,ready:result.ready,submits,manifest:result.artifacts};
 const output='.scratch/portable-codex-connection/evidence/20261110-p09-cross-volume-controlled.json';await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,JSON.stringify(receipt,null,2));console.log(JSON.stringify({output,installation,data:service.root,ready:result.ready,submits}));
} finally {
 if(server)await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});
 await rm(temporary,{recursive:true,force:true});
}

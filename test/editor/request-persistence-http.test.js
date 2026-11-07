import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

const threadId='00000000-0000-0000-0000-000000000091';
async function fixture(t,requestFileIO){
 const root=await mkdtemp(join(tmpdir(),'ls-request-save-')),service=new ProjectService(root,{requestFileIO}),envelopes=[];
 let live,token;const start=async()=>{live=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,threadId,transport:{async submit(envelope){envelopes.push(envelope);return {};}}}}));token=(await(await fetch(live.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];};
 const stop=async()=>{live.server.closeAllConnections();await new Promise(r=>live.server.close(r));};await start();t.after(async()=>{await stop();await rm(root,{recursive:true,force:true});});
 const call=async(path,body,headers={})=>{const r=await fetch(live.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'原请求持久保护',width:512,height:512});await service.addText(p.id,{content:'原文'});const project=structuredClone(service.current(p.id)),layer=project.pages[0].instances[0],binding=(await call('/api/codex/binding')).value;
 const submitted=await call('/api/codex/requests',{requestId:'preserve-original-callback',targetThreadId:threadId,text:'修订文案',context:{projectId:p.id,pageId:project.pages[0].id,instanceId:layer.id,inputRevision:project.revision,targetSnapshot:layer}},{'x-layerscene-session':binding.sessionToken});assert.equal(submitted.status,202);
 while(!envelopes.length)await new Promise(r=>setImmediate(r));
 const e=envelopes[0],event={requestId:e.requestId,targetThreadId:threadId,status:'completed',response:'原返回',source:{host:'controlled',interface:'test',responseId:e.requestId},result:{projectId:p.id,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'已修订'}}]}};
 return {service,id:p.id,envelopes,call,callback:()=>call('/api/codex/callback/'+e.requestId,event,{authorization:'Bearer '+e.callback.token}),async restart(){await stop();await service.open(p.id);await start();}};
}

test('原认证保存持续受阻时保留原返回，恢复后同callback只形成一个候选且不重新派发',{skip:process.platform!=='win32'},async t=>{
 let blocked=false;const f=await fixture(t,{async rename(...args){if(blocked)throw Object.assign(new Error('受控Windows原子替换占用'),{code:'EPERM'});return rename(...args);}});
 blocked=true;const failed=await f.callback();assert.equal(failed.status,500);assert.equal((await f.call('/api/projects/'+f.id)).value.pages[0].instances[0].content,'原文');assert.equal((await f.call('/api/projects/'+f.id)).value.instanceEditing?.candidates?.length??0,0);
 blocked=false;const recovered=await f.callback();assert.equal(recovered.status,200,JSON.stringify(recovered.value));const candidateId=recovered.value.application.candidateId;assert.ok(candidateId);
 await f.restart();const duplicate=await f.callback();assert.equal(duplicate.status,200,JSON.stringify(duplicate.value));assert.equal(duplicate.value.application.candidateId,candidateId);assert.equal(f.envelopes.length,1);assert.equal((await f.call('/api/projects/'+f.id)).value.instanceEditing.candidates.length,1);
});

test('Windows短暂替换占用沿同一原返回重试，原token重开可用且无重复候选',{skip:process.platform!=='win32'},async t=>{
 const faults=[];const f=await fixture(t,{async rename(...args){const code=faults.shift();if(code)throw Object.assign(new Error('受控短暂文件占用'),{code});return rename(...args);}});
 faults.push('EPERM','EACCES','EBUSY');const returned=await f.callback();assert.equal(returned.status,200,JSON.stringify(returned.value));const candidateId=returned.value.application.candidateId;
 await f.restart();const duplicate=await f.callback();assert.equal(duplicate.status,200);assert.equal(duplicate.value.application.candidateId,candidateId);assert.equal((await f.call('/api/projects/'+f.id)).value.instanceEditing.candidates.length,1);assert.equal(f.envelopes.length,1);
});

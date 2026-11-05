import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formalStyleFixture} from '../../test-support/formal-style-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {createEditorServer} from '../../src/editor/server.js';
import {createPlanningRequestStore} from '../../src/editor/planning-request-store.js';
import {createSuiteRequestStore} from '../../src/editor/suite-request-store.js';
import {createComponentRequestStore} from '../../src/editor/component-request-store.js';
import {routedRequestStore} from '../../src/editor/routed-request-store.js';

test('旧规划、整套和组件认证记录重开后仍核对原请求，错误凭据与冲突身份保持拒绝',async t=>{
 const f=await formalStyleFixture(t),task=f.service.current(f.id).componentGeneration.tasks[0],threadId='00000000-0000-0000-0000-000000000001',token='controlled-original-credential',sent=[];
 const records=[
  {namespace:'planning',prefix:'planning-codex',store:createPlanningRequestStore(f.service),id:'legacy-planning',context:{projectId:f.id,inputDigest:'planning-original',kind:'style-page-analysis'}},
  {namespace:'suite',prefix:'suite-codex',store:createSuiteRequestStore(f.service),id:'legacy-suite',context:{projectId:f.id,inputDigest:'suite-original',kind:'suite-plan'}},
  {namespace:'component',prefix:'component-codex',store:createComponentRequestStore(f.service),id:task.requestId,context:{projectId:f.id,id:task.id,kind:'component-generation'}}
 ];
 for(const entry of records){entry.record={requestId:entry.id,targetThreadId:threadId,text:'原请求',context:entry.context,status:'completed',revision:1,createdAt:'2026-11-05T00:00:00.000Z',response:'已保全的原结果'};await entry.store.save(entry.record,token);}
 const start=async()=>{const running=await startTestServer(()=>createEditorServer({root:f.root,service:f.service,codex:{routing:false,threadId,transport:{async submit(e){sent.push(e);return {};}}}}));t.after(()=>new Promise(r=>{running.server.closeAllConnections();running.server.close(r);}));return running;};
 const running=await start(),callback=async(server,entry,credential)=>{const response=await fetch(server.origin+`/api/${entry.prefix}/callback/${entry.id}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+credential},body:JSON.stringify({requestId:entry.id,targetThreadId:threadId,status:'queued',reasonCode:'busy'})});return {httpStatus:response.status,...await response.json()};};
 for(const entry of records){assert.equal((await callback(running,entry,'wrong-credential')).httpStatus,403);const checked=await callback(running,entry,token);assert.equal(checked.httpStatus,200,JSON.stringify(checked));assert.equal(checked.requestId,entry.id);assert.equal(checked.status,'completed');assert.equal(checked.response,'已保全的原结果');}
 // 同时存在的两个认证存储必须指向同一原身份；冲突不采用任一名称推定。
 for(const entry of records)await routedRequestStore(f.service,entry.namespace).saveRequest({...entry.record,targetThreadId:'00000000-0000-0000-0000-000000000099'},token);
 const reopened=await start();for(const entry of records){const conflict=await callback(reopened,entry,token);assert.equal(conflict.httpStatus,409);assert.match(conflict.error,/认证.*冲突/);}
 assert.equal(sent.length,0);assert.equal(f.service.current(f.id).componentGeneration.tasks.length,1);
});

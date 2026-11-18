import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {join} from 'node:path';
import {requestDialogueAnalysis} from '../../src/editor/dialogue-responses.js';
import {createProjectDialogue} from '../../src/editor/project-dialogue.js';

const hash=text=>createHash('sha256').update(text).digest('hex');
const projectId='evidence-project',accountId='original-account',requestId='original-analysis';
const context={projectId,pageId:'original-page'};
const input={text:'核对签到反馈。'};
const task={id:requestId,accountId,context,input,kind:'text-analysis',references:[]};
const result={advice:['显示签到进度。'],questions:[]};
const providerUsage={input_tokens:2,output_tokens:3,total_tokens:5};
const noReturn={status:'not-started',id:null,rawText:''};
const running={status:'running',startedAt:'2026-11-18T00:00:00Z',saveStatus:'saved',usageStatus:'unknown',
 response:noReturn,validation:{status:'not-run'}};
const receipt={status:'completed',id:'resp_original',rawText:JSON.stringify(result),usage:providerUsage};
const record=response=>({requestDigest:hash(JSON.stringify([requestId,input,context,task.kind,task.references])),response});
const unverified={kind:'unreadable-evidence'};

function evidenceFixture(t){
 const directory=join('projects',projectId);
 const projectFile=join(directory,'project.json');
 const originalFile=join(directory,'generation','project-dialogue',hash(requestId)+'.json');
 const readFile=fs.readFile;
 let storedTask,original;
 const mock=t.mock.method(fs,'readFile',async(path,...options)=>{
  if(path===projectFile)return JSON.stringify({id:projectId,projectDialogue:{tasks:[storedTask]}});
  if(path===originalFile){
   if(original instanceof Error)throw original;
   return original;
  }
  return readFile(path,...options);
 });
 syncBuiltinESMExports();
 t.after(()=>{mock.mock.restore();syncBuiltinESMExports();});
 const dialogue=createProjectDialogue({service:{directory:()=>directory}});
 return async (snapshot,file)=>{
  storedTask={...task,...snapshot};
  original=file;
  return (await dialogue.readOriginalOutcome({projectId,requestIds:[requestId]})).get(requestId);
 };
}

test('无用量的原返回只有与已完成工程任务一致时才视为已保存成功',async t=>{
 const scan=evidenceFixture(t);
 const response={...receipt,usage:{}};
 const file=JSON.stringify(record(response));
 const saved={status:'completed',saveStatus:'saved',validation:{status:'valid'},result,usageStatus:'unknown'};
 const outcome={kind:'original-receipt',accountId,response,savedSuccessWithoutUsage:true};

 assert.deepEqual(await scan({...saved,response:noReturn},file),unverified);
 assert.deepEqual(await scan({...saved,response},file),outcome);
 assert.deepEqual(await scan({...saved,response},Object.assign(new Error('尚无原返回文件'),{code:'ENOENT'})),outcome);

 assert.deepEqual(await scan(running,file),{...outcome,savedSuccessWithoutUsage:false});
});

test('原文件无法读取或解析时，独立核对已保存的完成、结果和用量',async t=>{
 const scan=evidenceFixture(t);
 for(const [response,file] of [
  [receipt,Object.assign(new Error('受控文件读取权限错误'),{code:'EACCES'})],
  [{...receipt,usage:{}},'{']
 ]){
  const withUsage=Object.keys(response.usage).length>0;
  const saved={status:'completed',saveStatus:'saved',validation:{status:'valid'},result,
   usageStatus:withUsage?'reported':'unknown',response};
  assert.deepEqual(await scan(saved,file),
   {kind:'original-receipt',accountId,response,savedSuccessWithoutUsage:!withUsage});
  assert.deepEqual(await scan({...saved,result:{advice:['其他结果'],questions:[]}},file),unverified);
  assert.deepEqual(await scan({...saved,usageStatus:withUsage?'unknown':'reported'},file),unverified);
  assert.deepEqual(await scan(saved,JSON.stringify({...record(response),requestDigest:'0'.repeat(64)})),unverified);
  assert.deepEqual(await scan(saved,JSON.stringify({...record(response),accountId:'other-account'})),unverified);
  assert.deepEqual(await scan(saved,JSON.stringify(record({...response,id:'resp_conflict'}))),unverified);
  assert.deepEqual(await scan(saved,'null'),unverified);
  assert.deepEqual(await scan(running,file),unverified);
 }
});

test('缺少独立原返回时，仅已落盘的运行中空壳可识别为历史未知',async t=>{
 const scan=evidenceFixture(t);
 const missing=Object.assign(new Error('尚无原返回文件'),{code:'ENOENT'});
 assert.deepEqual(await scan(running,missing),{kind:'recognized-unknown',accountId});
 for(const extra of [{usage:{}},{code:'responses-rate-limit'},{streamedText:''}]){
  assert.deepEqual(await scan({...running,response:{...noReturn,...extra}},missing),unverified);
 }
 for(const [field,value] of Object.entries({
  endedAt:'2026-11-18T01:00:00Z',code:'subscription-platform-rate-limit',revisionId:'published-revision'
 })){
  await t.test(field,async()=>assert.deepEqual(await scan({...running,[field]:value},missing),unverified));
 }
});

test('实际适配器的断流、缺媒体类型和通用 HTTP 错误可沿原证据识别',async t=>{
 const scan=evidenceFixture(t);
 const event=new TextEncoder().encode('data: '+JSON.stringify({type:'response.created',response:{id:'resp_partial'}})+'\n\n');
 const terminal=new TextEncoder().encode('data: '+JSON.stringify({type:'response.completed',
  response:{id:'resp_completed',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:receipt.rawText}]}]}})+'\n\n');
 for(const [label,fetchImpl,kind] of [
  ['传输中断',()=>{throw new Error('受控断连');},'recognized-unknown'],
  ['缺头断流',()=>new Response(event),'recognized-unknown'],
  ['缺头完成',()=>new Response(terminal),'original-receipt'],
  ['HTTP 503',()=>new Response(null,{status:503}),'recognized-unknown'],
  ['HTTP 429',()=>new Response(null,{status:429}),'original-receipt']
 ]){
  const response=await requestDialogueAnalysis(fetchImpl,{model:'controlled',accessToken:'fixture'},task);
  const outcome=await scan(running,JSON.stringify(record(response)));
  assert.equal(outcome.kind,kind,label);
  assert.deepEqual(outcome.response,response,label);
 }
});

test('HTTP 503 速率限制可识别无诊断的兼容形状，损坏形状仍拒绝',async t=>{
 const scan=evidenceFixture(t);
 const current=await requestDialogueAnalysis(()=>Response.json({error:{code:'rate_limit_exceeded'}},{status:503}),
  {model:'controlled',accessToken:'fixture'},task);
 assert.equal(current.diagnostic.httpStatus,503);
 const {diagnostic,...legacy}=current;
 assert.deepEqual(legacy,{status:'unknown',id:null,rawText:'',code:'responses-rate-limit'});
 for(const response of [current,legacy]){
  assert.deepEqual(await scan(running,JSON.stringify(record(response))),{kind:'recognized-unknown',accountId,response});
 }
 for(const response of [{...legacy,code:undefined},{...legacy,id:'resp_wrong'},{...legacy,rawText:'unexpected'},
  {...legacy,usage:{}},{...legacy,streamedText:''},{...current,diagnostic:{...diagnostic,httpStatus:429}}]){
  assert.deepEqual(await scan(running,JSON.stringify(record(response))),unverified);
 }
});

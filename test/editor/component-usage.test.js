import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,mkdir,appendFile,writeFile,readdir,readFile,rm} from 'node:fs/promises';
import {sampleUsage} from '../../src/editor/component-meter.js';
import {componentUsage} from '../../src/editor/component-usage.js';
import {executeComponent} from '../../src/editor/component-executor.js';

const digest=data=>createHash('sha256').update(data).digest('hex');
const id='a'.repeat(32);
const row=(type,payload)=>JSON.stringify({timestamp:'2026-12-16T10:00:00Z',type,payload})+'\n';
const usage=(input,cached,output)=>({input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output});
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAwMCAO+nR3kAAAAASUVORK5CYII=';
const sha256=digest(Buffer.from(png,'base64'));

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-component-meter-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const taskId='task1',folder=join(root,'tasks',taskId),outputDirectory=join(root,'output');
 await mkdir(folder,{recursive:true});
 const task={schema:'layerscene-image-task-v1',taskId,scope:{id:'approval'},outputDirectory};
 async function publish(name,body){
  const packagePath=join(folder,name),bytes=JSON.stringify(body);
  await writeFile(packagePath,bytes);
  return {packagePath,packageSha256:digest(bytes)};
 }
 const ref=await publish('task.json',task),alpha=await publish('alpha-'+id+'.json',{schema:'layerscene-alpha-v1',taskId,role:'alpha',attemptId:id,packageSha256:ref.packageSha256});
 const run={outputDirectory,confirmation:{confirmation_id:'approval'},target:{componentIds:['C21','C22','C23']},
  summary:{reserved_calls:3,actual_calls:null,call_evidence:{recorded_return_receipts:2,unknown_dispatch_calls:1}},
  members:[
   {qualification:'qualified',stages:[{phase:'direct',status:'done',attemptId:'first',usage:{reserved:1,receipts:1,startedAtMs:1000,finishedAtMs:1400,
    attemptIds:['first'],images:[{attemptId:'first',sha256}]}}]},
   {qualification:'pending',stages:[{phase:'alpha',usage:{reserved:2,receipts:1,startedAtMs:1800,finishedAtMs:3200,attemptIds:['second',id]}}]},
   {qualification:'pending',stages:[]}
  ]};
 let nth=0;
 async function session(role='image'){
  const now=new Date(),stamp=now.getTime().toString(16).padStart(12,'0');
  const thread=stamp.slice(0,8)+'-'+stamp.slice(8)+'-7b23-b6d1-'+String(++nth).padStart(12,'0');
  const dir=join(root,'sessions',String(now.getFullYear()),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0'));
  const file=join(dir,'rollout-2026-'+thread+'.jsonl');
  await mkdir(dir,{recursive:true});
  const env={CODEX_HOME:root,CODEX_THREAD_ID:thread};
  const params=role==='alpha'?{...alpha,attemptId:id}:ref;
  const meter=(action,binding=params)=>sampleUsage({...binding,role,action},env);
  const token=(index,overrides={})=>row('token_usage_record',{thread_id:thread,turn_id:'turn',response_id:'resp-'+thread+index,
   usage:usage(20,15,2),thread_token_usage:usage(20*index,15*index,2*index),...overrides});
  await writeFile(file,row('response_item',{type:'function_call',call_id:'prior'})+token(1));
  return {meter,file,token,thread,env};
 }
 return {run,ref,alpha,folder,task,session};
}

test('预留、回执和实际调用分开，按确认编号还原阶段统计，旧记录缺证据保留未知',async t=>{
 const {run}=await fixture(t);
 const u=await componentUsage(run);
 assert.equal(u.actual,null);assert.equal(u.actualLowerBound,0);
 assert.equal(u.reserved,3);assert.equal(u.receipts,2);assert.equal(u.unknown,1);
 assert.equal(u.firstPassRate,0.5);assert.equal(u.firstPass,1);assert.equal(u.qualified,1);
 assert.equal(u.durationMs,2200);assert.equal(u.toolCalls,null);assert.equal(u.tokens.total,null);
 assert.deepEqual(u.components.map(c=>[c.componentId,c.unknown,c.firstPass]),[['C21',0,true],['C22',1,false],['C23',0,null]]);
 delete run.members[0].stages[0].usage;
 const historical=await componentUsage(run);
 assert.equal(historical.firstPassRate,null);assert.equal(historical.components[0].reserved,null);
});

test('主、图、独立 alpha 只合计本任务区间增量，缓存不重复计入，重读去重，输出不保存会话内容',async t=>{
 const {run,ref,session,folder}=await fixture(t);
 for(const role of ['main','image','alpha']){
  const {file,meter,token,thread}=await session(role);
  assert.equal((await meter('begin')).status,'started');
  const call=row('response_item',{type:'custom_tool_call',call_id:'tool-'+role,input:'sensitive-prompt'});
  const event=row('event_msg',{thread_id:thread,turn_id:'turn',type:'item_completed',item:{kind:'image_gen.generation',status:'completed',generationId:'generation',result:png}});
  await appendFile(file,call+call+token(2)+token(2)+(role==='image'?event+event:'')+token(3));
  assert.equal((await meter('end')).status,'partial');assert.equal((await meter('end')).status,'unknown');
 }
 const u=await componentUsage(run,ref);
 assert.deepEqual(u,await componentUsage(run,ref));
 assert.equal(u.actualLowerBound,1);assert.equal(u.actual,null);
 assert.equal(u.coverage,'partial');assert.equal(u.toolCalls,3);
 assert.deepEqual(u.tokens,{input:120,cachedInput:90,uncachedInput:30,output:12,total:132,averagePerQualified:null,observedPerQualified:132});
 assert.deepEqual(u.roles.map(r=>r.tokens.total),[44,44,44]);
 run.members[1].qualification='qualified';
 const resumed=await componentUsage(run,ref);
 assert.equal(resumed.qualified,2);
 assert.equal(resumed.tokens.observedPerQualified,132);
 for(const name of await readdir(join(folder,'usage'))){
  const data=await readFile(join(folder,'usage',name),'utf8');
  assert(!data.includes(png)&&!data.includes('sensitive-prompt')&&!data.includes('resp-'));
 }
 run.confirmation.confirmation_id='another';
 assert.equal((await componentUsage(run,ref)).coverage,'unknown');
});

test('缺失边界、重置、混合线程、并发归属或已改动的任务包均不混计',async t=>{
 const {run,ref,session,task,folder}=await fixture(t);
 for(const invalid of [{turn_id:'other'},{thread_id:'other'},{usage:usage(20,21,2)},{thread_token_usage:usage(0,0,0)}]){
  const {meter,file,token}=await session();
  assert.equal((await meter('begin')).status,'started');
  assert.equal((await meter('begin')).status,'unknown');
  await appendFile(file,token(2,invalid)+token(3));
  assert.equal((await meter('end')).status,'unknown');
 }
 const {meter,file,token}=await session();
 assert.equal((await meter('end')).status,'unknown');
 assert.equal((await meter('begin')).status,'started');
 const folder2=join(folder,'..','task2');
 await mkdir(folder2);
 const body=JSON.stringify({...task,taskId:'task2'});
 await writeFile(join(folder2,'task.json'),body);
 assert.equal((await meter('begin',{packagePath:join(folder2,'task.json'),packageSha256:digest(body)})).status,'unknown');
 await appendFile(file,token(2));
 assert.equal((await meter('end')).status,'partial');
 assert.equal((await componentUsage(run,ref)).tokens.total,22);
 assert.equal((await meter('begin')).status,'started');
 await appendFile(file,token(3));
 assert.equal((await meter('end')).status,'partial');
 assert.equal((await componentUsage(run,ref)).tokens.total,44);
 await appendFile(ref.packagePath,' ');
 const u=await componentUsage(run,ref);
 assert.equal(u.tokens.total,null);assert.equal(u.qualified,1);
});

test('独立命令核对包摘要和服务，透明执行者只发送调用标识并单独计量，不上传包正文',async t=>{
 const {run,ref,alpha,session,folder}=await fixture(t);
 const calls=[];
 const server=createServer(async(req,res)=>{
  if(req.url==='/')return res.end('<meta name="editor-token" content="test">');
  if(req.url!=='/api/canvas/component-production/execute'||req.headers['x-layerscene-token']!=='test'){
   res.statusCode=403;return res.end('{}');
  }
  let body='';for await(const chunk of req)body+=chunk;
  const payload=JSON.parse(body);calls.push(payload);
  res.end(JSON.stringify({action:payload.action}));
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const image=await session(),child=await session('alpha');
 const command=(action,paramsPath)=>executeComponent({action,...ref,paramsPath},{origin,env:image.env});
 const single=action=>executeComponent({action,...alpha},{origin,env:child.env});
 await assert.rejects(executeComponent({action:'take',...ref,packageSha256:'0'.repeat(64)},{origin,env:image.env}),/摘要/);
 await assert.rejects(executeComponent({action:'take',...ref},{origin:'http://example.com',env:image.env}),/本机/);
 await assert.rejects(single('advance'),/角色/);
 assert.equal(calls.length,0);
 assert.equal((await command('take')).action,'take');
 const paramsPath=join(folder,'request.json');
 await writeFile(paramsPath,JSON.stringify({actor:'other',component_id:'C21'}));
 await command('accept',paramsPath);
 assert.equal(calls[1].actor,image.thread);
 assert.equal(calls[1].params.component_id,'C21');
 await single('alpha-take');
 assert.deepEqual(calls[2],{actor:child.thread,action:'alpha-take',taskId:'task1',
  packageSha256:ref.packageSha256,alphaSha256:alpha.packageSha256,attemptId:id});
 await appendFile(child.file,child.token(2));
 assert.equal((await single('alpha-end')).status,'partial');
 assert.equal(calls.length,3);
 await appendFile(image.file,image.token(2));
 await command('finish');
 const u=await componentUsage(run,ref);
 assert.deepEqual(u.roles.map(r=>r.tokens.total),[null,22,22]);
});

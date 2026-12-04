import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {currentSessionVisualExecutionInstructions} from '../../src/bridge/queue-transport.js';
import {archiveNativeVisualReturn,visualReturnProtocol} from '../../src/editor/visual-return.js';
import {startTestServer} from '../../test-support/test-server.js';
import {createServer} from 'node:http';

const runner=fileURLToPath(new URL('../../src/bridge/visual-return-runner.mjs',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(...args)=>JSON.parse(execFileSync(process.execPath,[runner,...args],{encoding:'utf8',windowsHide:true,stdio:'pipe'}));
async function freezeParameters(directory,parameters){
 const bytes=JSON.stringify(parameters);
 await writeFile(join(directory,'tool-parameters.json'),bytes,{flag:'wx'});
 return hash(bytes);
}

test('固定执行代码只读取参数并生图，原 PNG 用于审核且服务原样保存完整返回',async t=>{
 const root=await mkdtemp(join(tmpdir(),'test-visual-return-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'visual-drafts','capture-1');await mkdir(directory,{recursive:true});
 const images=join(root,'generated_images'),native=join(images,'00000000-0000-0000-0000-000000000021');
 await mkdir(native,{recursive:true});
 const path=join(native,'exec-00000000-0000-0000-0000-000000000022.png');
 const rawResultPath=join(directory,'raw-result.json');
 const parameters={prompt:'冻结参数',transparent_background:false};
 const parametersSha256=await freezeParameters(directory,parameters);
 const storage={directory,parametersSha256,rawResultPath,returnProtocol:visualReturnProtocol};
 const instructions=currentSessionVisualExecutionInstructions({context:{parameters,attemptId:'capture-1',storage,canvasReview:{}}});
 assert.ok(instructions.some(line=>line.includes('独立审核者')&&line.includes('png.sha256')));
 assert.ok(instructions.some(line=>line.includes('application.reviewTask.message')&&line.includes('首条任务消息')&&line.includes('fork_turns="none"')));
 assert.match(instructions.join('\n'),/准备并退出。随后用 followup_task 或 send_input 向同一审核者原样发送 application\.reviewTask\.message/);
 const code=instructions[instructions.indexOf('LAYERSCENE_VISUAL_CAPTURE_CODE')+1];assert.ok(code);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await writeFile(path,png,{flag:'wx'});
 const actual={image_url:`data:image/png;base64,${png.toString('base64')}`,output_hint:`Generated images are saved to ${native} as ${path} by default.\n原图留在宿主。`,extra:{nested:['完整保留 🎨']}};
 const records=new Map(),reported=[];let calls=0,commands=0,rendered=0;
 const tools={
  async exec_command({cmd,sandbox_permissions}){
   commands++;assert.equal(sandbox_permissions,undefined);
   assert.match(cmd,/['"]parameters['"]/);assert.ok(cmd.includes(parametersSha256));
   return {exit_code:0,output:JSON.stringify(run('parameters',directory,parametersSha256))};
  },
  async image_gen__imagegen(input){calls++;assert.equal(JSON.stringify(input),JSON.stringify(parameters));return actual;},
 };
 const execute=()=>runInNewContext(`(async()=>{${code}\n})()`,{tools,load:key=>records.get(key),store:(key,value)=>records.set(key,value),text:value=>reported.push(structuredClone(value)),generatedImage:value=>{assert.equal(value,actual);rendered++;}});
 await execute();
 await assert.rejects(execute(),/本次调用已开始/);
 assert.deepEqual([calls,commands,rendered],[1,1,1]);
 const [receipt]=reported;
 assert.deepEqual(receipt.png,{pointer:'/image_url',encoding:'data-url',sha256:hash(png)});
 assert.equal(receipt.pngPath,path);
 assert.equal(receipt.rawResultSha256,hash(JSON.stringify(actual)));
 assert.equal(JSON.parse(receipt.generatedReturn.template).image_url,null);
 await assert.rejects(readFile(receipt.rawResultPath),{code:'ENOENT'});
 await assert.rejects(archiveNativeVisualReturn(storage,{...receipt,rawResultSha256:'0'.repeat(64)},images),/完整工具返回.*摘要不符/);
 await assert.rejects(archiveNativeVisualReturn(storage,{...receipt,png:{...receipt.png,sha256:'0'.repeat(64)}},images),/原始|宿主 PNG/);
 await assert.rejects(archiveNativeVisualReturn(storage,receipt,directory),/生图目录/);
 await assert.rejects(readFile(receipt.rawResultPath),{code:'ENOENT'});
 assert.deepEqual((await archiveNativeVisualReturn(storage,receipt,images)).bytes,png);
 const raw=await readFile(receipt.rawResultPath);
 assert.equal(raw.toString('utf8'),JSON.stringify(actual));
 assert.deepEqual(await readFile(path),png);
});

for(const outcome of ['null-success','queued-then-available','queued-then-denied','queued-still-full','rejected','reservation-receipt-lost','image-receipt-lost','wrong-attempt','tool-throws','tool-malformed'])test('固定生图授权回执：'+outcome,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-visual-auth-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'visual-drafts','receipt-attempt');await mkdir(directory,{recursive:true});
 const parameters={prompt:'受控视觉参数',transparent_background:false},parametersSha256=await freezeParameters(directory,parameters);
 const context={kind:'visual-draft',attemptId:'receipt-attempt',inputDigest:hash('input'),requestDigest:hash('request'),parameters,
  storage:{directory,parametersSha256,rawResultPath:join(directory,'raw-result.json'),returnProtocol:visualReturnProtocol}};
 const requestId='receipt-request',targetThreadId='00000000-0000-0000-0000-000000000021',token='0'.repeat(64);
 const operations=[],executorId='/root/fixture',execution={executorId};
 let claims=0;
 const {server,origin}=await startTestServer(()=>createServer(async(req,res)=>{
  operations.push(req.method==='GET'?'connection':null);
  if(req.method==='GET'){res.writeHead(200).end();return;}
  assert.equal(req.url,'/api/visual-codex/callback/'+requestId);assert.equal(req.headers.authorization,'Bearer '+token);
  const chunks=[];for await(const b of req)chunks.push(b);
  const event=JSON.parse(Buffer.concat(chunks));assert.equal(event.requestId,requestId);assert.equal(event.targetThreadId,targetThreadId);
  const {operation}=event.result;operations[operations.length-1]=operation;
  let status='running',application;
  if(operation==='execution-claim'){
   claims++;
   assert.equal(event.result.executorId,executorId);
   if(outcome==='reservation-receipt-lost'){req.socket.destroy();return;}
   if(outcome==='queued-then-denied'&&claims>1){res.writeHead(403,{'Content-Type':'application/json'}).end(JSON.stringify({error:'受控原检查不允许继续'}));return;}
   status='queued';application={status:'execution-reserved',executionGranted:true};
   if(outcome==='queued-still-full'||outcome.startsWith('queued-then-')&&claims===1)application={status:'execution-queued',executionGranted:false,message:'受控名额已满'};
  }
  if(operation==='execution-start')application={status:'execution-started'};
  if(operation==='claim-dispatch'){
   assert.deepEqual(event.result.parameters,parameters);
   if(outcome==='image-receipt-lost'){req.socket.destroy();return;}
   if(outcome==='rejected'){res.writeHead(409,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'受控权限被拒'}}));return;}
   application={status:'dispatch-authorized',dispatchGranted:true,attemptId:outcome==='wrong-attempt'?'another-attempt':context.attemptId,parameters};
  }
  if(operation==='image-call-unconfirmed'){
   assert.equal(event.result.attemptId,context.attemptId);assert.equal(event.result.executorId,executorId);
   status='unknown';application={status:'image-return-unconfirmed',dispatchGranted:false};
  }
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({requestId,targetThreadId,status,error:null,context,execution,application}));
 }));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const envelope={requestId,targetThreadId,context,executionContract:{protocol:'planning-execution-v1',maxConcurrency:2},callback:{url:origin+'/api/visual-codex/callback/'+requestId,token}};
 const path=join(root,'receipt.envelope.json'),source='LAYERSCENE_REQUEST_JSON\n'+JSON.stringify(envelope);
 await writeFile(path,source);const handoff={path,sha256:hash(source),requestId,targetThreadId};
 const instructions=currentSessionVisualExecutionInstructions(envelope,true,handoff);
 const code=instructions[instructions.indexOf('LAYERSCENE_VISUAL_CAPTURE_CODE')+1];assert.ok(code);assert.ok(!code.includes(token));
 let calls=0;const records=new Map(),reported=[],png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const tools={async exec_command({cmd}){
  const execute=promisify(execFile);
  try{const {stdout}=await execute(process.platform==='win32'?'powershell.exe':'/bin/sh',process.platform==='win32'?['-NoProfile','-NonInteractive','-Command',cmd]:['-c',cmd],{windowsHide:true});return {exit_code:0,output:stdout};}
  catch(error){return {exit_code:error.code,output:error.stderr};}
 },async image_gen__imagegen(input){
  calls++;assert.deepEqual(JSON.parse(JSON.stringify(input)),parameters);
  if(outcome==='tool-throws')throw Error('受控图片工具返回断开');
  if(outcome==='tool-malformed')return {image_url:'data:image/png;base64,'+png.toString('base64')};
  return {image_url:'data:image/png;base64,'+png.toString('base64'),output_hint:`Generated images are saved to ${directory} as ${join(directory,'mock.png')} by default.\n`};
 }};
 const execute=()=>runInNewContext(`(async()=>{${code}\n})()`,{tools,load:key=>records.get(key),store:(key,value)=>records.set(key,value),text:r=>reported.push(r),generatedImage:()=>{},
  visualExecutionInput:{executorId,capacity:1,evidence:"已核对的受控 Way '标识'"}});
 await execute();
 const expected=outcome==='reservation-receipt-lost'?['connection','execution-claim']:
  outcome==='queued-then-denied'?['connection','execution-claim','execution-claim']:
  outcome==='queued-still-full'?['connection',...Array(4).fill('execution-claim')]:
  ['connection',...(outcome==='queued-then-available'?['execution-claim']:[]),'execution-claim','execution-start','claim-dispatch',
   ...(outcome.startsWith('tool-')?['connection','image-call-unconfirmed']:[])];
 assert.deepEqual(operations,expected);
 assert.equal(calls,['null-success','queued-then-available','tool-throws','tool-malformed'].includes(outcome)?1:0);
 assert.equal(JSON.stringify(reported).includes(token),false);
 if(outcome==='rejected')assert.match(JSON.stringify(reported),/受控权限被拒/);
 if(outcome==='queued-then-denied')assert.match(JSON.stringify(reported),/受控原检查不允许继续/);
 if(outcome.endsWith('receipt-lost')||outcome==='wrong-attempt')assert.match(JSON.stringify(reported),/unknown/);
 if(outcome==='queued-still-full')assert.equal(reported.at(-1).status,'queued');
 if(outcome==='tool-throws')assert.equal(reported.at(-1).status,'unknown');
 if(outcome==='tool-malformed')assert.equal(reported.at(-1).status,'save-pending');
 if(outcome.startsWith('tool-'))assert.equal(reported.at(-1).acknowledged,true);
 if(outcome!=='queued-still-full')await assert.rejects(execute(),/本次调用已开始|原回执/);
 assert.deepEqual(operations,expected);
});

test('保存阻塞时保留同次完整返回，明确字段后补存，拒绝覆盖不同结果',async t=>{
 const root=await mkdtemp(join(tmpdir(),'test-visual-return-recovery-'));
 const directory=join(root,'visual-drafts','capture-2');await mkdir(directory,{recursive:true});
 const parametersSha256=await freezeParameters(directory,{prompt:'冻结参数',transparent_background:false});
 const {stagingPath}=run('prepare',directory,parametersSha256);
 t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(dirname(stagingPath),{recursive:true,force:true});});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const value={actual:png.toString('base64'),alternate:png.toString('base64')};
 const raw=Buffer.from(JSON.stringify(value));
 await writeFile(stagingPath,raw,{flag:'wx'});
 assert.throws(()=>run('save',directory,stagingPath),/指定唯一 PNG 字段/);
 const rawResultPath=join(directory,'raw-result.json');
 assert.deepEqual(await readFile(rawResultPath),raw);
 await assert.rejects(readFile(join(directory,'original.png')),{code:'ENOENT'});
 const receipt=run('save',directory,stagingPath,'/actual','base64');
 assert.deepEqual(await readFile(receipt.pngPath),png);
 assert.deepEqual(run('save',directory,rawResultPath,'/actual','base64'),receipt);
 const changed=run('prepare',directory,parametersSha256);
 t.after(()=>rm(dirname(changed.stagingPath),{recursive:true,force:true}));
 await writeFile(changed.stagingPath,JSON.stringify({...value,late:true}),{flag:'wx'});
 assert.throws(()=>run('save',directory,changed.stagingPath,'/actual','base64'),/拒绝覆盖/);
 assert.deepEqual(await readFile(rawResultPath),raw);
 assert.deepEqual(await readFile(receipt.pngPath),png);
});

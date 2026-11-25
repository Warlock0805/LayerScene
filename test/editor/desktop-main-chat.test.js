import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDesktopMainChat} from '../../src/editor/desktop-main-chat.js';

for(const projectId of ['target-project','target-legacy-id'])test('自动创建沿正式MCP包装使用独立核验的继承caller及本机项目标识 '+projectId,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-main-desktop-'));t.after(()=>rm(root,{recursive:true,force:true}));const serverPath=join(root,'official-wrapper-peer.mjs'),log=join(root,'calls.jsonl'),caller='00000000-0000-0000-0000-000000000151',target='00000000-0000-0000-0000-000000000152';
 await writeFile(serverPath,`import {createInterface} from 'node:readline';import {appendFile} from 'node:fs/promises';for await(const line of createInterface({input:process.stdin})){const r=JSON.parse(line);await appendFile(${JSON.stringify(log)},JSON.stringify(r)+'\\n');if(r.id===undefined)continue;let result;if(r.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'controlled desktop wrapper',version:'1'}};else if(r.method==='tools/list')result={tools:[{name:'list_projects',inputSchema:{type:'object'}},{name:'create_thread',inputSchema:{type:'object'}}]};else if(r.params.name==='list_projects')result={content:[{type:'text',text:JSON.stringify({projects:[{projectId:'target-project',hostId:'local',projectKind:'local',label:'目标项目',path:'E:/Target'}]})}]};else result={content:[{type:'text',text:JSON.stringify({threadId:${JSON.stringify(target)},hostId:'local'})}]};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,result})+'\\n');}`);
 const create=createDesktopMainChat({codexHome:root,desktopPipe:'controlled-inherited-pipe',callerThreadId:caller,nodePath:process.execPath,serverPath,verifyCaller:async({threadId})=>threadId===caller?{host:'local',threadId:caller,projectId:'caller-project',archived:false}:null,
  readProjectCatalog:async()=>({projects:[{projectId:'target-legacy-id',aliases:['target-project'],hostId:'local',projectKind:'local'}]})});
 const result=await create({operationId:'first-main',projectId,title:'工程主聊天',prompt:'仅零图片身份准备'});assert.equal(result.threadId,target);assert.equal(result.hostId,'local');assert.equal(result.caller.threadId,caller);assert.equal(JSON.parse(result.rawResult.content[0].text).threadId,target);
 const calls=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse),creation=calls.find(r=>r.params?.name==='create_thread');assert.deepEqual(calls.filter(r=>r.method==='tools/call').map(r=>r.params.name),['list_projects','create_thread']);assert.deepEqual(creation.params._meta,{'openai/threadId':caller});assert.deepEqual(creation.params.arguments.target,{type:'project',projectId:'target-project',environment:{type:'local'}});assert.equal(creation.params.arguments.model,undefined);assert.equal(calls.some(r=>r.params?._meta?.turnId||r.params?._meta?.callId),false);
});

test('继承调用者缺失归属或身份不一致时在启动桌面包装前拒绝，业务输入不能替代caller',async()=>{
 const caller='00000000-0000-0000-0000-000000000151';for(const proof of [null,{host:'local',threadId:'another-thread',archived:false},{host:'remote',threadId:caller,archived:false},{host:'local',threadId:caller,archived:true}]){const create=createDesktopMainChat({codexHome:process.cwd(),desktopPipe:'controlled-inherited-pipe',callerThreadId:caller,serverPath:join(process.cwd(),'missing-peer.mjs'),verifyCaller:async()=>proof});await assert.rejects(()=>create({projectId:'target',title:'主聊天',prompt:'只准备',callerThreadId:'another-thread'}),error=>error.delivery==='rejected'&&/调用者.*原生核验/.test(error.message));}
 assert.equal(createDesktopMainChat({desktopPipe:'controlled',verifyCaller:async()=>null}),undefined);
});

test('创建已进入正式工具后保留原JSON-RPC拒绝返回，供同一创建操作核对',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-main-error-'));t.after(()=>rm(root,{recursive:true,force:true}));const serverPath=join(root,'controlled-wrapper.mjs'),caller='00000000-0000-0000-0000-000000000151';
 await writeFile(serverPath,`import {createInterface} from 'node:readline';for await(const line of createInterface({input:process.stdin})){const r=JSON.parse(line);if(r.id===undefined)continue;const result=r.method==='initialize'?{}:r.method==='tools/list'?{tools:[{name:'list_projects'},{name:'create_thread'}]}:{content:[{type:'text',text:JSON.stringify({projects:[{projectId:'target',hostId:'local',projectKind:'local'}]})}]};process.stdout.write(JSON.stringify(r.params?.name==='create_thread'?{jsonrpc:'2.0',id:r.id,error:{code:-32000,message:'原工具拒绝',data:{reason:'approval-required',originalOperation:'native-one'}}}:{jsonrpc:'2.0',id:r.id,result})+'\\n');}`);
 const create=createDesktopMainChat({codexHome:root,desktopPipe:'controlled-inherited-pipe',callerThreadId:caller,nodePath:process.execPath,serverPath,verifyCaller:async()=>({host:'local',threadId:caller,archived:false})});const result=await create({projectId:'target',title:'主聊天',prompt:'仅准备'});assert.equal(result.threadId,undefined);assert.deepEqual(result.rawResult.error,{code:-32000,message:'原工具拒绝',data:{reason:'approval-required',originalOperation:'native-one'}});assert.equal(result.caller.threadId,caller);
});

test('新建聊天只在原生核对确认无归属时调用正式桌面移动工具',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-main-move-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const serverPath=join(root,'desktop.mjs'),log=join(root,'moves.jsonl'),caller='caller',threadId='created-thread';
 await writeFile(serverPath,`import {createInterface} from 'node:readline';
 import {appendFile} from 'node:fs/promises';
 for await(const line of createInterface({input:process.stdin})){
  const r=JSON.parse(line);if(r.id===undefined)continue;
  if(r.params.name==='move_thread_to_project')await appendFile(${JSON.stringify(log)},JSON.stringify(r.params)+'\\n');
  const result=r.method==='tools/list'?{tools:[{name:'list_projects'},{name:'move_thread_to_project'}]}:
   {content:[{type:'text',text:JSON.stringify({projects:[{projectId:'native-project',hostId:'local',projectKind:'local'}]})}]};
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,result})+'\\n');
 }`);
 let status='unassigned';
 const create=createDesktopMainChat({codexHome:root,desktopPipe:'controlled',callerThreadId:caller,serverPath,nodePath:process.execPath,
  verifyCaller:async()=>({host:'local',threadId:caller,archived:false}),
  readProjectCatalog:async()=>({projects:[{projectId:'legacy-project',aliases:['native-project'],hostId:'local',projectKind:'local'}]}),
  async inspectThreadProject(input){assert.deepEqual(input,{threadId,projectId:'legacy-project'});return status;}});
 const input={threadId,projectId:'legacy-project'};
 await create.moveCreatedThread(input);
 status='matched';await create.moveCreatedThread(input);
 status='other-project';await assert.rejects(create.moveCreatedThread(input),/归属已变化/);
 const moves=(await readFile(log,'utf8')).trim().split('\n').map(JSON.parse);
 assert.deepEqual(moves,[{name:'move_thread_to_project',arguments:{threadId,hostId:'local',projectId:'native-project'},_meta:{'openai/threadId':caller}}]);
});

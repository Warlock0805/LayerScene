import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const html=await readFile(new URL('../../plugins/layerscene/entry.html',import.meta.url),'utf8');
const target={projectId:'project-1',pageId:'page-1',instanceId:'text-1',targetThreadId:'thread-1',hostIdentity:'unverified',role:'component-production',textSubmissionAllowed:true,projectName:'隔离工程',pageName:'确认页',revision:7,localEntry:'http://127.0.0.1:4325/',page:{width:720,height:1280},target:{content:'原文字',x:24,y:24,width:240,height:80,style:{fontSize:32}}};

function panel({workflow=false}={}){
 const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>{
  const attributes=html.slice(m.index,html.indexOf('>',m.index));
  return [m[1],{id:m[1],style:{},value:'',textContent:'',clientWidth:480,hidden:/\bhidden\b/.test(attributes),disabled:/\bdisabled\b/.test(attributes)}];
 }));
 const messages=[],timers=new Map(),listeners=new Map();let timerId=0;
 const parent={postMessage(message){messages.push(message);}},window={parent,addEventListener(name,fn){listeners.set(name,fn);}};
 const context=vm.createContext({window,document:{getElementById:id=>nodes.get(id)},crypto:{randomUUID:()=> 'request-1'},setTimeout(fn){const id=++timerId;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id)});
 const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 vm.runInContext(workflow?script.replace('const workflowMode=false;','const workflowMode=true;'):script,context);
 const receive=message=>listeners.get('message')({source:parent,data:message});
 const notify=value=>receive({method:'ui/notifications/tool-result',params:{structuredContent:value}});
 const reply=(message,value)=>receive({jsonrpc:'2.0',id:message.id,result:value});
 const deny=message=>receive({jsonrpc:'2.0',id:message.id,error:{code:-32000,message:'Policy violation'}});
 const click=id=>{assert.ok(nodes.has(id),`面板应包含 ${id}`);assert.equal(nodes.get(id).disabled,false,`${id} 应可操作`);return nodes.get(id).onclick();};
 return {nodes,messages,timers,notify,reply,deny,click};
}

test('已有素材面板承载冻结任务并保留原设计请求，查询后方可明确开始组件装配',async()=>{
 const p=panel({workflow:true});
 p.reply(p.messages[0],{hostCapabilities:{openLinks:{}}});await Promise.resolve();
 const frozen={mode:'existing-assets',projectId:'project-1',pageId:'page-1',targetThreadId:'main-thread',operationId:'reward-test',projectName:'受控工程',page:{name:'奖励确认弹窗',width:640,height:480},revision:12,maxCalls:0,workflowSubmissionAllowed:true,bindingVerified:true,members:[{name:'弹窗底板',versionId:'png-1'},{name:'按钮底板',versionId:'png-2'}],texts:[{content:'领取奖励'},{content:'金币 +100'},{content:'确认'}],design:{status:'not_started'},production:{status:'not_started'}};
 const read=p.click('read');
 assert.equal(p.messages.at(-1).params.name,'layerscene_read_workflow');
 p.reply(p.messages.at(-1),{structuredContent:frozen});await read;
 assert.equal(p.nodes.get('workflow-panel').hidden,false);
 assert.equal(p.nodes.get('text-panel').hidden,true);
 assert.match(p.nodes.get('workflow-inputs').textContent,/弹窗底板[\s\S]*金币 \+100/);
 assert.equal(p.nodes.get('workflow-assembly').disabled,true);
 const start=p.click('workflow-design'),request=p.messages.at(-1);
 assert.equal(request.params.name,'layerscene_start_design');
 assert.deepEqual(JSON.parse(JSON.stringify(request.params.arguments)),{confirmed:true});
 p.reply(request,{structuredContent:{...frozen,design:{status:'queued',requestId:'original-design'}}});await start;
 assert.match(p.nodes.get('workflow-progress').textContent,/original-design/);
 assert.equal(p.nodes.get('workflow-design').disabled,true);
 const refresh=p.click('read');
 assert.equal(p.messages.at(-1).params.name,'layerscene_read_workflow');
 p.reply(p.messages.at(-1),{structuredContent:{...frozen,design:{status:'completed',requestId:'original-design',advice:'原布局建议已回流'}}});await refresh;
 assert.match(p.nodes.get('workflow-progress').textContent,/原布局建议已回流/);
 const assembly=p.click('workflow-assembly');
 assert.equal(p.messages.at(-1).params.name,'layerscene_start_assembly');
 p.reply(p.messages.at(-1),{structuredContent:{...frozen,design:{status:'completed',requestId:'original-design',advice:'原布局建议已回流'},production:{status:'partial',closeout:{status:'queued',requestId:'original-closeout'}}}});await assembly;
 assert.match(p.nodes.get('workflow-progress').textContent,/original-closeout/);
 assert.equal(p.nodes.get('workflow-assembly').disabled,true);
 const assembled={...frozen,design:{status:'completed',requestId:'original-design',advice:'原布局建议已回流'},production:{status:'awaiting_layout_review',reviewReady:true,closeout:{requestId:'original-closeout',requestStatus:'completed'}}};
 const afterRestart=p.click('read');
 p.reply(p.messages.at(-1),{structuredContent:assembled});await afterRestart;
 assert.equal(p.nodes.get('workflow-assembly').textContent,'继续整屏审核');
 const resume=p.click('workflow-assembly');
 assert.equal(p.messages.at(-1).params.name,'layerscene_start_assembly');
 p.reply(p.messages.at(-1),{structuredContent:{...assembled,production:{status:'awaiting_layout_review',reviewReady:false,closeout:{requestId:'original-review',requestStatus:'queued'}}}});await resume;
 assert.match(p.nodes.get('workflow-progress').textContent,/original-review/);
 assert.equal(p.nodes.get('workflow-assembly').disabled,true);
});

test('完整编辑器入口经宿主请求打开固定本机地址',async()=>{
 const p=panel();
 p.reply(p.messages[0],{hostCapabilities:{openLinks:{}}});await Promise.resolve();
 p.notify({...target,localEntry:'http://127.0.0.1:4326/other'});
 const opening=p.click('editor-link'),request=p.messages.at(-1);
 assert.equal(request.method,'ui/open-link');
 assert.deepEqual(JSON.parse(JSON.stringify(request.params)),{url:'http://127.0.0.1:4325/'});
 assert.equal(p.nodes.get('editor-link').disabled,true);
 p.reply(request,{});await opening;
 assert.match(p.nodes.get('editor-navigation').textContent,/宿主已处理打开请求/);
 assert.equal(p.nodes.get('editor-link').disabled,false);
});

test('宿主未提供链接能力时显示固定地址供手动打开',async()=>{
 const p=panel();
 p.reply(p.messages[0],{hostCapabilities:{}});await Promise.resolve();
 p.notify({...target,localEntry:'https://other.example/'});
 await p.click('editor-link');
 assert.match(p.nodes.get('editor-navigation').textContent,/当前宿主未提供打开链接/);
 assert.equal(p.nodes.get('editor-fallback').hidden,false);
 assert.equal(p.nodes.get('editor-address').textContent,'http://127.0.0.1:4325/');
 assert.equal(p.messages.filter(message=>message.method==='ui/open-link').length,0);
});

test('初始化期间点击打开完整编辑器，宿主就绪后提示再次点击',async()=>{
 const p=panel();
 const initialize=p.messages[0];
 await p.click('editor-link');
 assert.match(p.nodes.get('editor-navigation').textContent,/能力待核对/);
 p.reply(initialize,{hostCapabilities:{openLinks:{}}});await Promise.resolve();
 assert.match(p.nodes.get('editor-navigation').textContent,/请再次点击“打开完整编辑器”/);
 assert.equal(p.messages.filter(message=>message.method==='ui/open-link').length,0);
 assert.equal(p.nodes.get('editor-fallback').hidden,false);
 assert.equal(p.nodes.get('editor-address').textContent,'http://127.0.0.1:4325/');
 const opening=p.click('editor-link'),request=p.messages.at(-1);
 assert.equal(request.method,'ui/open-link');
 p.reply(request,{});await opening;
 assert.match(p.nodes.get('editor-navigation').textContent,/宿主已处理打开请求/);
});

for(const [scenario,complete,expected] of [
 ['宿主不支持打开链接',(p,initialize)=>p.reply(initialize,{hostCapabilities:{}}),/当前宿主未提供打开链接/],
 ['宿主拒绝初始化',(p,initialize)=>p.deny(initialize),/宿主连接未成功/],
 ['宿主初始化超时',p=>[...p.timers.values()][0](),/宿主连接未成功/],
]){
 test(`初始化期间点击打开完整编辑器，${scenario}后提示手动打开`,async()=>{
  const p=panel();
  const initialize=p.messages[0];
  await p.click('editor-link');
  assert.match(p.nodes.get('editor-navigation').textContent,/能力待核对/);
  complete(p,initialize);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(p.nodes.get('editor-navigation').textContent,expected);
  assert.equal(p.nodes.get('editor-fallback').hidden,false);
  assert.equal(p.nodes.get('editor-address').textContent,'http://127.0.0.1:4325/');
  await p.click('editor-link');
  assert.match(p.nodes.get('editor-navigation').textContent,expected);
  assert.equal(p.messages.filter(message=>message.method==='ui/open-link').length,0);
  assert.equal(p.messages.filter(message=>message.method==='ui/initialize').length,1);
 });
}

test('宿主拒绝打开完整编辑器后显示手动入口',async()=>{
 const p=panel();
 p.reply(p.messages[0],{hostCapabilities:{openLinks:{}}});await Promise.resolve();
 for(const respond of [p.deny,request=>p.reply(request,{isError:true})]){
  const before=p.messages.length;
  const opening=p.click('editor-link');
  respond(p.messages.at(-1));await opening;
  assert.match(p.nodes.get('editor-navigation').textContent,/宿主未打开完整编辑器/);
  assert.equal(p.nodes.get('editor-fallback').hidden,false);
  assert.equal(p.nodes.get('editor-link').disabled,false);
  assert.equal(p.messages.length,before+1);
 }
});

test('宿主未确认打开结果时保留手动入口和待核对状态',async()=>{
 const p=panel();
 p.reply(p.messages[0],{hostCapabilities:{openLinks:{}}});await Promise.resolve();
 for(const respond of [request=>p.reply(request,undefined),()=>[...p.timers.values()].at(-1)()]){
  const before=p.messages.length;
  const opening=p.click('editor-link'),request=p.messages.at(-1);
  respond(request);await opening;
  const status=p.nodes.get('editor-navigation').textContent;
  assert.match(status,/打开结果待核对/);
  assert.equal(p.nodes.get('editor-fallback').hidden,false);
  assert.equal(p.nodes.get('editor-link').disabled,false);
  p.reply(request,{});
  assert.equal(p.nodes.get('editor-navigation').textContent,status);
  assert.equal(p.messages.length,before+1);
 }
});

test('插件面板按真实范围显示单文字提交，回流候选后保持原文字并提供本地返回入口',async()=>{
 const p=panel();p.notify(target);
 assert.equal(p.nodes.get('text-request')?.disabled,false);
 p.nodes.get('text-request').value='将原文字改为确认成功';
 const submitting=p.click('submit-text'),request=p.messages.at(-1);
 assert.equal(request.method,'tools/call');assert.equal(request.params.name,'layerscene_submit_text_edit');
 assert.equal(request.params.arguments.text,'将原文字改为确认成功');
 assert.equal(request.params.arguments.requestId,'plugin-text-request-1');
 assert.equal(p.nodes.get('submit-text').disabled,true);
 p.reply(request,{structuredContent:{...target,requestId:'plugin-text-request-1',status:'completed',response:'候选已返回',application:{status:'candidate',candidateId:'candidate-1'}}});await submitting;
 assert.match(p.nodes.get('request-state').textContent,/候选已返回/);
 assert.match(p.nodes.get('request-state').textContent,/candidate-1/);
 assert.equal(p.nodes.get('target').textContent,'原文字');
 assert.equal(p.nodes.get('editor-link').disabled,false);
 assert.equal(p.messages.filter(m=>m.method==='tools/call').length,1);
});

test('文字提交断连后仅查询同一原请求，忙碌排队与完成均不重复提交',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const submitting=p.click('submit-text');
 [...p.timers.values()].at(-1)();await submitting;
 assert.match(p.nodes.get('request-state').textContent,/结果待核对/);
 assert.doesNotMatch(p.nodes.get('request-state').textContent,/原执行状态：已完成|原执行状态：执行失败/);
 const query=p.click('check-request'),message=p.messages.at(-1);
 assert.equal(message.params.name,'layerscene_request_state');
 assert.deepEqual(JSON.parse(JSON.stringify(message.params.arguments)),{requestId:'plugin-text-request-1'});
 p.reply(message,{structuredContent:{...target,requestId:'plugin-text-request-1',status:'queued',response:'主聊天忙碌，等待接收'}});await query;
 assert.match(p.nodes.get('request-state').textContent,/主聊天忙碌/);
 assert.equal(p.nodes.get('submit-text').disabled,true);
 const querying=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:{...target,requestId:'plugin-text-request-1',status:'completed',application:{status:'candidate',candidateId:'candidate-1'}}});await querying;
 assert.match(p.nodes.get('request-state').textContent,/已完成/);
 assert.equal(p.messages.filter(m=>m.params?.name==='layerscene_submit_text_edit').length,1);
 assert.equal(p.nodes.get('text-request').value,'改成确认成功');
});

test('面板再次查询已采用候选时区分原执行回执与当前采用事实',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const receipt={...target,requestId:'plugin-text-request-1',status:'completed',response:'已完成文字候选',application:{status:'candidate',candidateId:'candidate-1',message:'候选已保存，请比较后明确采用。'}};
 const submitting=p.click('submit-text');p.reply(p.messages.at(-1),{structuredContent:receipt});await submitting;
 const querying=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:{...receipt,currentCandidate:{candidateId:'candidate-1',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',revision:9}}});await querying;
 const text=p.nodes.get('request-state').textContent;
 assert.match(text,/原执行状态：已完成/);assert.match(text,/当前候选状态：已采用/);assert.match(text,/采用时间：2026-11-10T10:00:00.000Z/);assert.match(text,/工程版本：9/);
 assert.doesNotMatch(text,/请比较后明确采用/);assert.equal(p.nodes.get('target').textContent,'原文字');
 assert.equal(p.messages.filter(m=>m.params?.name==='layerscene_submit_text_edit').length,1);
});

test('已确认回执在后续查询失败或超时时保留，仅当前采用状态待核对',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const receipt={...target,requestId:'plugin-text-request-1',status:'completed',response:'已完成文字候选',application:{status:'candidate',candidateId:'candidate-1'},currentCandidate:{candidateId:'candidate-1',status:'adopted',adoptedAt:'2026-11-10T10:00:00.000Z',revision:9}};
 const submitting=p.click('submit-text');p.reply(p.messages.at(-1),{structuredContent:receipt});await submitting;
 for(const failure of ['error','timeout','foreign']){
  const querying=p.click('check-request'),message=p.messages.at(-1);
  if(failure==='timeout')[...p.timers.values()].at(-1)();
  else p.reply(message,failure==='error'?{isError:true,content:[{type:'text',text:'工程连接失败'}]}:{structuredContent:{...receipt,instanceId:'another-text',status:'failed'}});
  await querying;
  const text=p.nodes.get('request-state').textContent;
  assert.match(text,/原执行状态：已完成/);assert.match(text,/已完成文字候选/);assert.match(text,/当前采用状态：待核对/);
  assert.doesNotMatch(text,/当前候选状态：已采用|采用时间：|工程版本：|原执行状态：执行失败/);
  if(failure==='timeout'){
   p.reply(message,{structuredContent:receipt});
   assert.equal(p.nodes.get('request-state').textContent,text,'迟到回包不能改变该次已超时查询的呈现');
  }
 }
 const recovered=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:receipt});await recovered;
 assert.match(p.nodes.get('request-state').textContent,/当前候选状态：已采用/);
 const failed=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:{...receipt,status:'failed',application:undefined,error:'原执行失败'}});await failed;
 const timeout=p.click('check-request');[...p.timers.values()].at(-1)();await timeout;
 assert.match(p.nodes.get('request-state').textContent,/原执行状态：执行失败/);
 assert.match(p.nodes.get('request-state').textContent,/原执行失败/);
 assert.doesNotMatch(p.nodes.get('request-state').textContent,/原执行状态：已完成|当前候选状态：已采用/);
 assert.equal(p.messages.filter(m=>m.params?.name==='layerscene_submit_text_edit').length,1);
});

test('面板按当前候选事实显示尚未采用、冲突或待核对，并保留原执行失败',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const receipt={...target,requestId:'plugin-text-request-1',status:'completed',application:{status:'candidate',candidateId:'candidate-1',message:'候选已保存，请比较后明确采用。'}};
 const submitting=p.click('submit-text');p.reply(p.messages.at(-1),{structuredContent:{...receipt,currentCandidate:{candidateId:'candidate-1',status:'candidate'}}});await submitting;
 assert.match(p.nodes.get('request-state').textContent,/当前候选状态：尚未采用/);
 for(const currentCandidate of [{candidateId:'candidate-1',status:'conflict'},{candidateId:'candidate-1',status:'unverified'},undefined,{candidateId:'another-candidate',status:'adopted'}]){
  const querying=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:{...receipt,currentCandidate}});await querying;
  const text=p.nodes.get('request-state').textContent;assert.match(text,/原执行状态：已完成/);
  assert.match(text,currentCandidate?.status==='conflict'?/当前候选状态：目标已变更/:/当前采用状态：待核对/);
  assert.doesNotMatch(text,/当前候选状态：已采用|请比较后明确采用/);
 }
 const querying=p.click('check-request');p.reply(p.messages.at(-1),{structuredContent:{...receipt,status:'failed',application:undefined,error:'原执行失败'}});await querying;
 assert.match(p.nodes.get('request-state').textContent,/原执行状态：执行失败/);assert.match(p.nodes.get('request-state').textContent,/原执行失败/);
 assert.equal(p.messages.filter(m=>m.params?.name==='layerscene_submit_text_edit').length,1);assert.equal(p.nodes.get('target').textContent,'原文字');
});

test('回流未形成候选时面板保留执行回执中的拒绝原因',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const submitting=p.click('submit-text');p.reply(p.messages.at(-1),{structuredContent:{...target,requestId:'plugin-text-request-1',status:'completed',application:{status:'rejected',message:'回写目标或输入版本不匹配'}}});await submitting;
 assert.match(p.nodes.get('request-state').textContent,/原执行状态：已完成/);assert.match(p.nodes.get('request-state').textContent,/执行回执：回写目标或输入版本不匹配/);
 assert.equal(p.messages.filter(m=>m.params?.name==='layerscene_submit_text_edit').length,1);
});

test('面板保留原请求并拒绝把其他文字目标的返回展示为完成',async()=>{
 const p=panel();p.notify(target);p.nodes.get('text-request').value='改成确认成功';
 const submitting=p.click('submit-text');p.reply(p.messages.at(-1),{structuredContent:{...target,instanceId:'another-text',requestId:'another-request',status:'completed'}});await submitting;
 assert.match(p.nodes.get('request-state').textContent,/结果待核对/);
 assert.doesNotMatch(p.nodes.get('request-state').textContent,/已完成/);
 assert.equal(p.nodes.get('check-request').disabled,false);
 assert.equal(p.nodes.get('target').textContent,'原文字');
});

test('未读取目标、只读范围及旧版未声明许可时，面板均不提交文字',async()=>{
 const p=panel();assert.equal(p.nodes.get('submit-text').disabled,true);
 assert.equal(p.nodes.get('editor-link').disabled,false);assert.equal(p.nodes.get('editor-link').hidden,false);
 for(const allowed of [false,undefined]){
  p.notify({...target,textSubmissionAllowed:allowed});
  assert.equal(p.nodes.get('text-request').disabled,true);assert.equal(p.nodes.get('submit-text').disabled,true);
  p.nodes.get('text-request').value='改成新文字';await p.nodes.get('submit-text').onclick();
  assert.equal(p.messages.filter(m=>m.method==='tools/call').length,0);
  assert.equal(p.nodes.get('editor-link').disabled,false);
 }
});

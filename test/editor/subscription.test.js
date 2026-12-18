import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';

async function fixture(t, options = {}) {
 const root = await mkdtemp(join(tmpdir(), 'layerscene-subscription-'));
 const remote = controlledSubscription(options);
 const servers = [];
 async function start(installation = 'private') {
  const {server,origin} = await startTestServer(()=>createEditorServer({
   root:join(root, 'projects'),
   subscriptionOptions:{...remote.options, now:options.now, privateDirectory:join(root, installation),
    fetchImpl:(input, init)=>options.blockedEndpoint&&String(input).endsWith('/'+options.blockedEndpoint)
     ?new Response('private body',{status:403}):options.tokenFailure && String(input).endsWith('/oauth/token')
     ?options.tokenFailure():remote.options.fetchImpl(input, init)}
  }));
  servers.push(server);
  const html = await (await fetch(origin)).text();
  const token = /name="editor-token" content="([^"]+)"/.exec(html)[1];
  async function api(path, body) {
   const response = await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
   assert.ok(response.ok, await response.clone().text());
   return response.json();
  }
  return {origin,api};
 }
 t.after(async()=>{
  for (const server of servers) {server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true});
 });
 return {start,remote,...await start()};
}

test('已有账号默认复用当前注册，明确添加才能新建，重开后可选择旧账号且不撤销',async t=>{
 const f=await fixture(t),url='/api/subscription/authorize',start=body=>f.api(url,body);
 const last=()=>f.remote.authorizations.at(-1).searchParams;
 await assert.rejects(start({}),/添加/);
 assert.equal(f.remote.authorizations.length,0);
 await start({addAccount:true});
 assert.equal(last().get('client_id'),'dynamic_agent_client');
 assert.equal((await f.remote.callback()).status,200);
 const first=(await f.api('/api/subscription')).account;
 await start({});
 assert.equal(last().get('client_id'),'oaiapp_controlled');
 assert.equal(last().has('agent_name_hint'),false);
 assert.equal((await f.remote.callback({clientId:'oaiapp_foreign'})).status,422);
 await assert.rejects(start({accountId:first.id,addAccount:true}),/添加/);
 await assert.rejects(start({accountId:'missing'}),/未找到/);
 await assert.rejects(start({addAccount:'true'}),/添加/);
 assert.equal(f.remote.authorizations.length,2);
 await start({addAccount:true});
 assert.equal(last().get('client_id'),'dynamic_agent_client');
 assert.equal((await f.remote.callback({clientId:'oaiapp_second',code:'wrong-account'})).status,200);
 const cold=await f.start();
 const second=await cold.api('/api/subscription');
 assert.equal(second.accounts.length,2);
 assert.notEqual(second.account.id,first.id);
 await cold.api(url,{});
 assert.equal(last().get('client_id'),'oaiapp_second');
 await cold.api('/api/subscription/cancel',{});
 await cold.api(url,{accountId:first.id});
 assert.equal(last().get('client_id'),'oaiapp_controlled');
 assert.equal((await f.remote.callback({clientId:null})).status,200);
 const end=await cold.api('/api/subscription');
 assert.deepEqual(end.account,first);
 assert.equal(end.accounts.length,2);
 assert.ok(f.remote.calls.every(url=>!url.endsWith('/revoke')));
});

test('新增账号回调失败跨重启复用已签发的注册，原账号续期与未完成的添加互不干扰',async t=>{
 const f=await fixture(t),url='/api/subscription/authorize',add={addAccount:true};
 const last=()=>f.remote.authorizations.at(-1).searchParams;
 await f.api(url,add);
 assert.equal((await f.remote.callback()).status,200);
 const first=(await f.api('/api/subscription')).account;
 await f.api(url,add);
 assert.equal((await f.remote.callback({clientId:'oaiapp_new',code:'wrong-nonce'})).status,422);
 const cold=await f.start();
 const before=await cold.api('/api/subscription');
 assert.deepEqual(before.account,first);
 assert.equal(before.accounts.length,1);
 assert.doesNotMatch(JSON.stringify(before),/oaiapp_new/);
 await cold.api(url,{});
 assert.equal(last().get('client_id'),'oaiapp_controlled');
 assert.equal((await f.remote.callback({clientId:null})).status,200);
 await cold.api(url,add);
 assert.equal(last().get('client_id'),'oaiapp_new');
 assert.equal(last().has('agent_name_hint'),false);
 assert.equal(last().has('id_token_hint'),false);
 assert.equal((await f.remote.callback({clientId:'oaiapp_unexpected'})).status,422);
 await cold.api(url,add);
 assert.equal(last().get('client_id'),'oaiapp_new');
 assert.equal((await f.remote.callback({clientId:null,code:'wrong-account'})).status,200);
 const end=await cold.api('/api/subscription');
 assert.equal(end.accounts.length,2);
 assert.equal(end.accounts[0].id,first.id);
 assert.equal(end.registrationPending,false);
 await cold.api(url,add);
 assert.equal(last().get('client_id'),'dynamic_agent_client');
});

test('订阅面板默认续授权，新增与重试分开显示，切换后定位新账号并可返回原账号',async t=>{
 const f=await fixture(t);
 await f.api('/api/subscription/authorize',{addAccount:true});
 assert.equal((await f.remote.callback()).status,200);
 const first=(await f.api('/api/subscription')).account;
 const page=await openEditorPage({origin:f.origin}),{$}=page;t.after(()=>page.dispose());
 await page.click('#subscription-settings-button');
 assert.match($('#subscription-authorize').textContent,/添加新账号/);
 assert.match($('#subscription-accounts').children[0].textContent,/当前.*已连接/);
 assert.equal($('#subscription-accounts').value,first.id);
 await page.click('#subscription-renew');
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'oaiapp_controlled');
 assert.equal($('#subscription-authorize').disabled,true);
 await page.click('#subscription-cancel');
 await page.click('#subscription-authorize');
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'dynamic_agent_client');
 assert.equal((await f.remote.callback({clientId:'oaiapp_second',code:'wrong-account'})).status,200);
 await page.advanceTimers(800);
 const second=(await f.api('/api/subscription')).account;
 assert.equal($('#subscription-accounts').value,second.id);
 assert.notEqual(second.id,first.id);
 $('#subscription-accounts').value=first.id;
 await page.click('#subscription-renew');
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'oaiapp_controlled');
 await page.click('#subscription-cancel');
 await page.click('#subscription-back');
 assert.equal($('#subscription-settings').hidden,true);
 assert.equal((await f.api('/api/subscription')).account.id,second.id);
});

test('误用添加新账号登录已有身份时保留原注册并提示重新授权，换另一身份可继续',async t=>{
 const f=await fixture(t),url='/api/subscription/authorize';
 await f.api(url,{addAccount:true});
 assert.equal((await f.remote.callback()).status,200);
 const original=await f.api('/api/subscription');
 await f.api(url,{addAccount:true});
 assert.equal((await f.remote.callback({clientId:'oaiapp_another'})).status,422);
 const state=await f.api('/api/subscription');
 assert.match(state.feedback,/已有账号.*重新授权/);
 assert.deepEqual(state.accounts,original.accounts);
 assert.deepEqual(state.account,original.account);
 assert.deepEqual(state.usage,original.usage);
 await f.api(url,{});
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'oaiapp_controlled');
 await f.api('/api/subscription/cancel',{});
 await f.api(url,{addAccount:true});
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'oaiapp_another');
 assert.equal((await f.remote.callback({clientId:null,code:'wrong-account'})).status,200);
 assert.equal((await f.api('/api/subscription')).accounts.length,2);
 assert.ok(f.remote.calls.every(url=>!url.endsWith('/revoke')));
});

test('在工程中完成授权、检查目录并返回，重开保留本机账号且工程备份隔离', async t=>{
 const f = await fixture(t);
 const project = await f.api('/api/projects',{name:'订阅隔离样本',width:128,height:128});
 const page = await openEditorPage({origin:f.origin,projectId:project.id});
 t.after(()=>page.dispose());
 if (!page.$('#project-onboarding').hidden) await page.click('#project-onboarding-later');

 await page.click('#subscription-settings-button');
 assert.match(page.$('#subscription-status').textContent,/尚未连接/);
 await page.click('#subscription-authorize');
 const initial = f.remote.authorizations.at(-1);
 assert.equal(initial.searchParams.get('client_id'),'dynamic_agent_client');
 assert.match(initial.searchParams.get('ext_agent_host_id'),/^urn:uuid:/);
 assert.equal(initial.searchParams.get('code_challenge_method'),'S256');
 const accepted=await f.remote.callback();
 assert.equal(accepted.status,200,await accepted.text());
 await page.advanceTimers(800);
 assert.equal(page.$('#subscription-check').hidden,false);
 await page.click('#subscription-check');
 assert.match(page.$('#subscription-status').textContent,/已连接/);
 assert.deepEqual(page.$('#subscription-analysis-model').children.map(option=>option.textContent),['受控模型']);
 assert.match(page.$('#subscription-usage').textContent,/限额.*额外积分.*ChatGPT 用量设置/);
 await page.click('#subscription-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(page.$('#project-title').textContent,'订阅隔离样本');

 const archive = await f.api('/api/projects/'+project.id+'/backup',{});
 const reopened = await f.start();
 await reopened.api('/api/projects/'+project.id+'/open',{});
 const state = await reopened.api('/api/subscription');
 assert.equal(state.status,'connected');
 assert.deepEqual(state.analysis,{ready:true,code:null});
 assert.equal(state.usage.remaining,null);
 assert.equal(state.models.items[0].id,'test-model');
 const other = await f.start('other-private');
 const copy = await other.api('/api/project-import',{archive});
 assert.ok(copy.id ?? copy.project.id);
 assert.equal((await other.api('/api/subscription')).status,'unconfigured');
 assert.doesNotMatch(JSON.stringify(archive),/controlled-access|controlled-refresh|owner@example\.test|oaiapp_controlled/);
 assert.doesNotMatch(JSON.stringify(state),/controlled-access|controlled-refresh|oaiapp_controlled/);
});

test('在叠境核对 Codex 邮箱时区分一致、不一致和未连接，不改动账号授权', async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#subscription-settings-button');
 const input=page.$('#subscription-codex-email'),result=page.$('#subscription-account-comparison');
 assert.match(result?.textContent??'',/未自动核验/);
 input.value='owner@example.test';await page.click('#subscription-compare-account');
 assert.match(result.textContent,/订阅尚未连接/);

 await page.click('#subscription-authorize');assert.equal((await f.remote.callback()).status,200);await page.advanceTimers(800);
 const before=await f.api('/api/subscription'),networkCalls=f.remote.calls.length;
 input.value='other@example.test';await page.click('#subscription-compare-account');
 assert.match(result.textContent,/邮箱不一致/);
 input.value=' OWNER@example.test ';input.oninput();assert.match(result.textContent,/未自动核验/);
 await page.click('#subscription-compare-account');assert.match(result.textContent,/邮箱一致.*不代表/);
 assert.deepEqual((await f.api('/api/subscription')).account,before.account);
 assert.equal(f.remote.calls.length,networkCalls);assert.equal(f.remote.authorizations.length,1);
 await page.click('#subscription-back');await page.click('#subscription-settings-button');
 assert.equal(input.value,'');assert.match(result.textContent,/未自动核验/);
});

test('取消、回调错配和账号错配保持原授权，缺少用量权限有独立反馈', async t=>{
 const f = await fixture(t);
 const page = await openEditorPage({origin:f.origin});
 t.after(()=>page.dispose());
 if (!page.$('#project-onboarding').hidden) await page.click('#project-onboarding-later');
 await page.click('#subscription-settings-button');
 await page.click('#subscription-authorize');

 const rejected = await f.remote.callback({state:'another-attempt'});
 assert.equal(rejected.status,400);
 assert.equal(f.remote.calls.length,0);
 const cancelled = await f.remote.callback({error:'access_denied'});
 assert.equal(cancelled.status,200);
 await page.advanceTimers(800);
 assert.match(page.$('#subscription-feedback').textContent,/已取消.*拒绝授予权限/);
 assert.equal(f.remote.calls.length,0);

 await page.click('#subscription-authorize');
 assert.equal((await f.remote.callback({code:'wrong-nonce'})).status,422);
 await page.advanceTimers(800);
 assert.match(page.$('#subscription-feedback').textContent,/无法验证.*账号身份/);
 assert.equal((await f.api('/api/subscription')).status,'unconfigured');

 await page.click('#subscription-authorize');
 assert.equal((await f.remote.callback({code:'identity-only'})).status,200);
 await page.advanceTimers(800);
 const identity = await f.api('/api/subscription');
 assert.equal(identity.status,'identity-only');
 assert.match(page.$('#subscription-status').textContent,/身份已验证.*缺少订阅调用权限/);
 assert.equal(page.$('#subscription-check').hidden,true);

 await page.click('#subscription-renew');
 const returning = f.remote.authorizations.at(-1).searchParams;
 assert.equal(returning.get('client_id'),'oaiapp_controlled');
 assert.equal(returning.get('prompt'),'consent');
 assert.equal(returning.get('ext_agent_host_id'),f.remote.authorizations[0].searchParams.get('ext_agent_host_id'));
 assert.equal((await f.remote.callback({code:'wrong-account',clientId:null})).status,422);
 await page.advanceTimers(800);
 assert.match(page.$('#subscription-feedback').textContent,/身份与所选账号不一致/);
 assert.deepEqual((await f.api('/api/subscription')).account,identity.account);
 assert.equal((await f.remote.callback()).status,400);

 await page.click('#subscription-back');
 assert.equal(page.$('#subscription-settings').hidden,true);
 assert.equal(page.document.activeElement.id,'subscription-settings-button');
});

test('授权回调接受轻微时差，仍拒绝过期、过早和错误的一次性标识',async t=>{
 let offset=-9000;
 const f=await fixture(t,{now:()=>Date.now()+offset});
 const page=await openEditorPage({origin:f.origin});
 t.after(()=>page.dispose());
 await page.click('#subscription-settings-button');
 await page.click('#subscription-authorize');
 const accepted=await f.remote.callback();
 assert.equal(accepted.status,200,await accepted.text());
 await page.advanceTimers(800);
 await page.click('#subscription-check');
 const original=await f.api('/api/subscription');
 assert.equal(original.analysis.ready,true);
 for(const [seconds,code,reason] of [[-9,'wrong-nonce',/本次授权/],[-90,'accepted',/系统时间/],[3700,'accepted',/已过期/]]){
  offset=seconds*1000;
  await page.click('#subscription-renew');
  const rejected=await f.remote.callback({code,clientId:null});
  assert.equal(rejected.status,422);
  assert.match(await rejected.text(),reason);
  await page.advanceTimers(800);
  assert.match(page.$('#subscription-feedback').textContent,reason);
  assert.deepEqual((await f.api('/api/subscription')).account,original.account);
 }
});

test('读取登录配置或验签公钥被拒绝时提示网络环节并保护隐私',async t=>{
 for(const [endpoint,reason] of [['openid-configuration',/登录配置/],['jwks',/验签公钥/]]){
  const f=await fixture(t,{blockedEndpoint:endpoint});
  await f.api('/api/subscription/authorize',{addAccount:true});
  const rejected=await f.remote.callback();
  assert.equal(rejected.status,503);
  const message=await rejected.text();
  assert.match(message,reason);
  assert.match(message,/HTTP 403/);
  assert.doesNotMatch(message,/private body|controlled-subject|owner@example/);
  assert.equal((await f.api('/api/subscription')).account,null);
 }
});

test('授权码交换失败后展示安全诊断，保留工程且不再次交换原授权码',async t=>{
 let exchanges=0;
 const f=await fixture(t,{tokenFailure:()=>{
  exchanges++;
  if(exchanges===1)return Response.json({error:'invalid_request',error_description:'private upstream detail'},{
   status:400,headers:{'x-request-id':'req_0123456789abcdef0123456789abcdef'}});
  return Response.json({error:{code:'private-provider-error',message:'private upstream detail'}},{
   status:502,headers:{'x-request-id':'Bearer confidential'}});
 }});
 const project=await f.api('/api/projects',{name:'授权回调失败样本',width:128,height:128});
 const page=await openEditorPage({origin:f.origin,projectId:project.id});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#subscription-settings-button');
 await page.click('#subscription-authorize');

 const first=await f.remote.callback({code:'private-first-code'});
 assert.equal(first.status,503);
 const firstMessage=await first.text();
 assert.match(firstMessage,/HTTP 400.*invalid_request.*req_0123456789abcdef0123456789abcdef/);
 assert.doesNotMatch(firstMessage,/private upstream detail|private-first-code|oaiapp_controlled/);
 await page.advanceTimers(800);
 assert.match(page.$('#subscription-feedback').textContent,/HTTP 400.*invalid_request/);
 const state=await f.api('/api/subscription');
 assert.equal(state.pending,false);
 assert.equal(state.account,null);
 assert.equal(state.analysis.ready,false);
 assert.equal((await f.remote.callback({code:'private-first-code'})).status,400);
 assert.equal(exchanges,1);
 assert.equal(state.registrationPending,true);
 assert.match(page.$('#subscription-authorize').textContent,/继续添加/);
 await page.click('#subscription-authorize');
 assert.equal(f.remote.authorizations.at(-1).searchParams.get('client_id'),'oaiapp_controlled');
 const second=await f.remote.callback({code:'private-second-code',clientId:null});
 assert.equal(second.status,503);
 const secondMessage=await second.text();
 assert.match(secondMessage,/HTTP 502/);
 assert.doesNotMatch(secondMessage,/private|confidential|oaiapp_controlled/);
 await page.advanceTimers(800);
 assert.match(page.$('#subscription-feedback').textContent,/HTTP 502/);
 assert.equal(exchanges,2);
 await page.click('#subscription-back');
 assert.equal(page.$('#project-title').textContent,'授权回调失败样本');
});

test('授权服务的非 JSON 403 仅公开 HTTP 状态和安全请求编号',async t=>{
 const requestId='req_abcdef0123456789abcdef0123456789';
 const f=await fixture(t,{tokenFailure:()=>new Response('<html>private gateway details</html>',{
  status:403,headers:{'content-type':'text/html','x-request-id':requestId}
 })});
 await f.api('/api/subscription/authorize',{addAccount:true});
 const callback=await f.remote.callback({code:'private-authorization-code'});
 assert.equal(callback.status,503);
 const state=await f.api('/api/subscription');
 for(const message of [await callback.text(),state.feedback]){
  assert.match(message,new RegExp('HTTP 403.*'+requestId));
  assert.doesNotMatch(message,/private gateway|private-authorization-code|oaiapp_controlled/);
 }
 assert.equal(state.status,'unconfigured');
 assert.equal(state.pending,false);
});

test('明确检查过期订阅时保留工程并显示重新授权入口',async t=>{
 const f=await fixture(t);
 const project=await f.api('/api/projects',{name:'授权续期样本',width:128,height:128});
 await f.api('/api/subscription/authorize',{addAccount:true});
 assert.equal((await f.remote.callback({code:'expires'})).status,200);
 const page=await openEditorPage({origin:f.origin,projectId:project.id});
 t.after(()=>page.dispose());
 if (!page.$('#project-onboarding').hidden) await page.click('#project-onboarding-later');
 await page.click('#subscription-settings-button');
 await page.click('#subscription-check');
 assert.match(page.$('#subscription-status').textContent,/已失效.*重新授权/);
 assert.equal(page.$('#subscription-renew').hidden,false);
 assert.equal(f.remote.calls.filter(url=>url.endsWith('/oauth/token')).length,2);
 assert.equal(f.remote.calls.filter(url=>url.endsWith('/models')).length,0);
 const reopened=await f.start();
 assert.equal((await reopened.api('/api/subscription')).status,'expired');
 await page.click('#subscription-back');
 assert.equal(page.$('#project-title').textContent,'授权续期样本');
});

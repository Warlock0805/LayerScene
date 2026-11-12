import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';

async function fixture(t, options) {
 const root = await mkdtemp(join(tmpdir(), 'layerscene-subscription-'));
 const remote = controlledSubscription(options);
 const servers = [];
 async function start(installation = 'private') {
  const {server,origin} = await startTestServer(()=>createEditorServer({
   root:join(root, 'projects'),
   subscriptionOptions:{...remote.options, privateDirectory:join(root, installation)}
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

test('在工程中完成授权、检查目录并返回，重开保留本机账号且工程备份隔离', async t=>{
 const f = await fixture(t, {planOnly:false});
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
 assert.match(page.$('#subscription-models').textContent,/受控模型/);
 assert.doesNotMatch(page.$('#subscription-models').textContent,/隐藏模型/);
 assert.match(page.$('#subscription-usage').textContent,/无法确认.*额外积分/);
 await page.click('#subscription-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(page.$('#project-title').textContent,'订阅隔离样本');

 const archive = await f.api('/api/projects/'+project.id+'/backup',{});
 const reopened = await f.start();
 await reopened.api('/api/projects/'+project.id+'/open',{});
 const state = await reopened.api('/api/subscription');
 assert.equal(state.status,'connected');
 assert.equal(state.analysis.code,'subscription-plan-only-unverified');
 assert.equal(state.usage.remaining,null);
 assert.equal(state.models.items[0].id,'test-model');
 const other = await f.start('other-private');
 const copy = await other.api('/api/project-import',{archive});
 assert.ok(copy.id ?? copy.project.id);
 assert.equal((await other.api('/api/subscription')).status,'unconfigured');
 assert.doesNotMatch(JSON.stringify(archive),/controlled-access|controlled-refresh|owner@example\.test|oaiapp_controlled/);
 assert.doesNotMatch(JSON.stringify(state),/controlled-access|controlled-refresh|oaiapp_controlled/);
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

test('明确检查过期订阅时保留工程并显示重新授权入口',async t=>{
 const f=await fixture(t);
 const project=await f.api('/api/projects',{name:'授权续期样本',width:128,height:128});
 await f.api('/api/subscription/authorize',{});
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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createEditorServer } from '../../src/editor/server.js';
import { openCodexPanel } from '../../test-support/codex-page.js';
import { until } from '../../test-support/bridge-page.js';

const threadId = '01a18b5e-80fa-7bb1-8a3f-2d5ebe268797';
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-codex-'));
  const envelopes = [];
  const server = createEditorServer({ root, codex: { threadId, timeoutMs: 50, transport: { name: '受控外部队列', async submit(value) { envelopes.push(value); return {}; } } } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const html = await (await fetch(origin)).text(), token = html.match(/name="editor-token" content="([^"]+)"/)[1];
  const call = async (path, body, extra = {}) => {
    const response = await fetch(origin + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-LayerScene-Token': token, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, value: await response.json() };
  };
  const binding = (await call('/api/codex/binding')).value;
  const p = (await call('/api/projects', { name: 'Codex 编辑', width: 720, height: 960 })).value;
  const project = (await call(`/api/projects/${p.id}/text`, { name: '标题', content: '购买' })).value;
  const submit = async (id = 'edit-1', target = project, index = 0) => call('/api/codex/requests', { requestId: id, targetThreadId: threadId, text: '把文案改为立即购买', context: { projectId: target.id, pageId: target.pages[0].id, instanceId: target.pages[0].instances[index].id, inputRevision: target.revision, targetSnapshot: target.pages[0].instances[index] } }, { 'X-LayerScene-Session': binding.sessionToken });
  const complete = async (envelope, changes = { content: '立即购买' }, override = {}) => call(`/api/codex/callback/${envelope.requestId}`, { requestId: envelope.requestId, targetThreadId: threadId, status: 'completed', response: '已修改标题', source: { host: 'controlled', interface: 'test external queue', responseId: envelope.requestId }, result: { projectId: envelope.context.projectId, pageId: envelope.context.pageId, instanceId: envelope.context.instanceId, inputRevision: envelope.context.inputRevision, targetVersion: envelope.context.targetVersion, commands: [{ type: 'updateText', changes }], ...override } }, { Authorization: `Bearer ${envelope.callback.token}` });
  const adopt=async result=>call(`/api/projects/${project.id}/adopt-candidate`,{candidateId:result.value.application.candidateId});
  return { root, server, call, submit, complete, adopt, envelopes, project, binding, origin, token };
}

test('选中文字提交到绑定聊天，受控回写更新同一工程并可保存重开，重复回写只应用一次', async t => {
  const f = await fixture(t);
  const request = await f.submit();
  assert.equal(request.status, 202);
  await new Promise(resolve => setImmediate(resolve));
  const envelope = f.envelopes[0];
  assert.equal(envelope.context.targetSnapshot.content, '购买');
  assert.equal(envelope.context.project.name, 'Codex 编辑');
  assert.equal(envelope.context.detailTarget.kind,'layer');
  assert.equal(envelope.context.detailTarget.instanceId,f.project.pages[0].instances[0].id);
  assert.deepEqual(envelope.context.detailTarget.bounds,{x:24,y:24,width:240,height:80,rotation:0});
  assert.deepEqual(envelope.context.detailTarget.preserveOutside,{content:true,layout:true,style:true});
  const result = await f.complete(envelope);
  assert.equal(result.status, 200);
  assert.equal(result.value.application.status, 'candidate');
  assert.equal(result.value.application.candidate.detailTarget.instanceScope,'selected-instance');
  assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.pages[0].instances[0].content,'购买');
  await f.adopt(result);
  const duplicate = await f.complete(envelope);
  assert.equal(duplicate.value.application.candidateId,result.value.application.candidateId);
  assert.equal((await f.adopt(duplicate)).value.revision,(await f.call(`/api/projects/${f.project.id}`)).value.revision);
  await f.call(`/api/projects/${f.project.id}/save`, {});
  const reopened = (await f.call(`/api/projects/${f.project.id}/open`, {})).value;
  assert.equal(reopened.pages[0].instances[0].content, '立即购买');
});

test('选中图片的局部制作审阅自动冻结对象、素材版本和外围边界，保存重开保持原绑定',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 let p=(await f.call(base+'/import',{name:'领取按钮',png:png.toString('base64')})).value;const layer=p.pages[0].instances[1],text=p.pages[0].instances[0];
 const proposal=await f.call(base+'/revision-proposal',{pageId:p.pages[0].id,instanceId:layer.id,requirements:'只加厚按钮边框',maxCalls:1,stopCondition:'本件合格即停止，未知停止核对'});assert.equal(proposal.status,200);
 assert.equal(proposal.value.detailTarget.instanceId,layer.id);assert.equal(proposal.value.detailTarget.sourceVersionId,layer.versionId);assert.equal(proposal.value.detailTarget.instanceScope,'selected-instance');assert.deepEqual(proposal.value.detailTarget.bounds,{x:0,y:0,width:160,height:96,rotation:0});
 const approved=await f.call(base+'/approve-revision',{proposalId:proposal.value.id,digest:proposal.value.digest,actor:'user',evidence:'受控测试明确确认新增范围'});assert.equal(approved.status,200);assert.equal(approved.value.detailTarget.instanceId,layer.id);
 p=(await f.call(base+'/open',{})).value;assert.equal(p.componentGeneration.revisionProposals[0].detailTarget.sourceVersionId,layer.versionId);assert.equal(p.pages[0].instances[1].versionId,layer.versionId);assert.deepEqual(p.pages[0].instances[0],text);assert.equal(f.envelopes.length,0);
});

test('编辑器面板重复点击只派发一次，断连刷新保留目标与原文字，恢复后只查询并显示迟到结果', async t => {
  const f = await fixture(t), selection = { value: { project: f.project, page: f.project.pages[0], instance: f.project.pages[0].instances[0] } };
  const page = await openCodexPanel(t, { ...f, selection });
  await until(() => !page.elements.get('codex-submit').disabled);
  await Promise.all([page.submit('把购买改为立即购买'), page.submit('把购买改为立即购买')]);
  assert.equal(f.envelopes.length, 1);
  page.network.offline = true;
  await until(() => page.elements.get('codex-status').textContent.includes('连接查询失败'));
  page.close();
  page.network.offline = false;
  const reopened = await openCodexPanel(t, { ...f, selection, storage: page.storage, network: page.network });
  assert.equal(reopened.elements.get('codex-instruction').value, '把购买改为立即购买');
  const result=await f.complete(f.envelopes[0]);
  await until(() => reopened.elements.has(`adopt-${result.value.application.candidateId}`));
  await reopened.click(`preview-${result.value.application.candidateId}`);
  assert.equal(reopened.previews.at(-1).preview.content,'立即购买');
  assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.pages[0].instances[0].content,'购买');
  await reopened.click(`adopt-${result.value.application.candidateId}`);
  await until(() => reopened.elements.get('codex-status').textContent.includes('已采用'));
  await until(() => reopened.received.length > 0);
  assert.equal(reopened.received.at(-1).pages[0].instances[0].content, '立即购买');
  assert.equal(page.network.posts, 1);
  reopened.click('codex-new');
  assert.equal(reopened.elements.get('codex-submit').disabled, false);
});

test('编辑器面板明确展示提交前目标过期的拒绝原因，并保留新建请求入口', async t => {
  const f = await fixture(t), selection = { value: { project: f.project, page: f.project.pages[0], instance: f.project.pages[0].instances[0] } };
  const page = await openCodexPanel(t, { ...f, selection });
  await until(() => !page.elements.get('codex-submit').disabled);
  await f.call(`/api/projects/${f.project.id}/text/${selection.value.instance.id}`, { content: '另一次手动编辑' });
  await page.submit('修改旧目标');
  assert.match(page.elements.get('codex-status').textContent, /请求失败/);
  assert.match(page.elements.get('codex-status').textContent, /目标已经变化/);
  assert.equal(f.envelopes.length, 0);
  page.click('codex-new');
  assert.equal(page.elements.get('codex-submit').disabled, false);
});

test('结果待核实后切换其他工程，合法迟到结果仍只修改原工程；图片布局保留原素材', async t => {
  const f = await fixture(t);
  const png = await readFile(new URL('../fixtures/panel.png', import.meta.url));
  const imageProject = (await f.call(`/api/projects/${f.project.id}/import`, { name: '按钮底板', png: png.toString('base64') })).value;
  await f.submit('image-edit', imageProject, 1); await new Promise(resolve => setImmediate(resolve));
  const envelope = f.envelopes[0];
  assert.equal(envelope.context.assetVersion.width, 160);
  const other = (await f.call('/api/projects', { name: '另一个工程', width: 1280, height: 720 })).value;
  await new Promise(resolve => setTimeout(resolve, 80));
  const pending = await f.call('/api/codex/requests/image-edit', undefined, { 'X-LayerScene-Session': f.binding.sessionToken });
  assert.equal(pending.value.status, 'unknown');
  const applied = await f.complete(envelope, {}, { commands: [{ type: 'transform', changes: { x: 120, y: 250, width: 320, height: 192, rotation: 15 } }] });
  assert.equal(applied.value.application.status, 'candidate');
  applied.value.application.project=(await f.adopt(applied)).value;
  assert.equal(applied.value.application.project.pages[0].instances[1].x, 120);
  assert.equal(applied.value.application.project.pages[0].instances[1].versionId, imageProject.versions[0].id);
  assert.equal((await f.call(`/api/projects/${other.id}`)).value.pages[0].instances.length, 0);
  assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.editorDirty, false);
});

test('错误回写目标、非法结果及错误凭据保护当前工程，并允许明确新请求恢复', async t => {
  const f = await fixture(t);
  for (const [index, override] of [{ instanceId: threadId }, { commands: [{ type: 'transform', changes: { width: -3 } }] }, { commands: [{ type: 'execute', changes: { code: 'unsafe' } }] }].entries()) {
    await f.submit(`invalid-${index}`); await new Promise(resolve => setImmediate(resolve));
    const result = await f.complete(f.envelopes[index], {}, override);
    assert.equal(result.value.application.status, 'rejected');
    assert.equal((await f.call(`/api/projects/${f.project.id}`)).value.pages[0].instances[0].content, '购买');
  }
  await f.submit('recover'); await new Promise(resolve => setImmediate(resolve));
  const forged = await f.call('/api/codex/callback/recover', { requestId: 'recover', targetThreadId: threadId, status: 'running' }, { Authorization: 'Bearer wrong' });
  assert.equal(forged.status, 403);
  const success=await f.complete(f.envelopes[3]);assert.equal(success.value.application.status,'candidate');await f.adopt(success);
});

test('目标修改后恢复原值仍保留候选，期间新增的其他对象不阻塞原目标回写', async t => {
  const f = await fixture(t);
  await f.submit(); await new Promise(resolve => setImmediate(resolve));
  const path = `/api/projects/${f.project.id}`;
  await f.call(`${path}/text/${f.project.pages[0].instances[0].id}`, { content: '手动编辑' });
  await f.call(`${path}/text/${f.project.pages[0].instances[0].id}`, { content: '购买' });
  const conflict = await f.complete(f.envelopes[0]);
  assert.equal(conflict.value.application.status, 'conflict');
  assert.equal(conflict.value.application.candidate.command.changes.content, '立即购买');
  const current = (await f.call(`/api/projects/${f.project.id}`)).value;
  await f.submit('edit-2', current); await new Promise(resolve => setImmediate(resolve));
  await f.call(`${path}/text`, { name: '其他对象', content: '不会阻塞' });
  const applied = await f.complete(f.envelopes[1]);
  assert.equal(applied.value.application.status, 'candidate');
  applied.value.application.project=(await f.adopt(applied)).value;
  assert.equal(applied.value.application.project.pages[0].instances[1].content, '不会阻塞');
});

test('组锁定、显隐与组移动经撤销恢复后仍保护组员，非目标组员文案编辑不阻塞', async t => {
  const f = await fixture(t), path = `/api/projects/${f.project.id}`;
  const second = (await f.call(`${path}/text`, { name: '组员', content: '保留' })).value;
  const grouped = await f.call(`${path}/layers`, { action: 'group', ids: second.pages[0].instances.map(value => value.id) });
  assert.equal(grouped.status, 200);
  const groupId = grouped.value.pages[0].groups[0].id;
  for (const [index, action] of ['lock', 'visibility', 'move'].entries()) {
    const before = (await f.call(path)).value;
    await f.submit(`group-${index}`, before); await new Promise(resolve => setImmediate(resolve));
    if (action === 'move') await f.call(`${path}/transform`, { instanceId: groupId, changes: { x: 200, y: 300 } });
    else await f.call(`${path}/layers`, { action, ids: [groupId], ...(action === 'lock' ? { locked: true } : { visible: false }) });
    if (action === 'lock') {
      const refused = await f.call(`${path}/text/${before.pages[0].instances[0].id}`, { content: '不得绕过锁' });
      assert.equal(refused.status, 400);
    }
    await f.call(`${path}/undo`, {});
    assert.equal((await f.complete(f.envelopes[index])).value.application.status, 'conflict');
  }
  const before = (await f.call(path)).value;
  await f.submit('group-unrelated', before); await new Promise(resolve => setImmediate(resolve));
  await f.call(`${path}/text/${before.pages[0].instances[1].id}`, { content: '另一成员更新' });
  const success=await f.complete(f.envelopes[3]);assert.equal(success.value.application.status,'candidate');await f.adopt(success);
  const undone = (await f.call(`${path}/undo`, {})).value;
  assert.equal(undone.pages[0].instances[0].content, '购买');
  assert.equal(undone.pages[0].instances[1].content, '另一成员更新');
});

test('处理期间撤销删除原目标时拒绝回写，原工程仍可添加新对象并恢复编辑', async t => {
  const f = await fixture(t), path = `/api/projects/${f.project.id}`;
  await f.submit(); await new Promise(resolve => setImmediate(resolve));
  const removed = await f.call(`${path}/undo`, {});
  assert.equal(removed.status, 200);
  const result = await f.complete(f.envelopes[0]);
  assert.equal(result.value.application.status, 'conflict');
  assert.match(result.value.application.message, /目标已不存在/);
  const restored = (await f.call(`${path}/text`, { content: '新对象' })).value;
  assert.equal(restored.pages[0].instances.length, 1);
  assert.equal(restored.pages[0].instances[0].content, '新对象');
});

test('服务重启后已完成候选从持久请求恢复，面板保持候选提示且只读查询不重发',async t=>{
 const f=await fixture(t),selection={value:{project:f.project,page:f.project.pages[0],instance:f.project.pages[0].instances[0]}},page=await openCodexPanel(t,{...f,selection});
 await until(()=>!page.elements.get('codex-submit').disabled);await page.submit('改为领取');const completed=await f.complete(f.envelopes[0]);await until(()=>page.elements.get('codex-status').textContent.includes('候选已保存'));page.close();
 const restarted=createEditorServer({root:f.root,codex:{threadId,transport:{async submit(value){f.envelopes.push(value);return {};}}}});restarted.listen(0,'127.0.0.1');await once(restarted,'listening');
 t.after(async()=>{restarted.closeAllConnections();await new Promise(r=>restarted.close(r));});
 const origin=`http://127.0.0.1:${restarted.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],binding=await(await fetch(origin+'/api/codex/binding')).json();
 const queried=await fetch(origin+'/api/codex/requests/'+f.envelopes[0].requestId,{headers:{'X-LayerScene-Session':binding.sessionToken}});assert.equal(queried.status,200);const persisted=await queried.json();assert.equal(persisted.status,'completed');assert.equal(persisted.application.candidateId,completed.value.application.candidateId);assert.equal('token' in persisted,false);
 const reopened=await openCodexPanel(t,{origin,token,selection,storage:page.storage});await until(()=>reopened.elements.get('codex-status').textContent.includes('候选已保存'));
 await new Promise(r=>setTimeout(r,80));assert.doesNotMatch(reopened.elements.get('codex-status').textContent,/连接查询失败/);assert.equal(f.envelopes.length,1);
 // 没有标签页存储的新入口，也能从工程持久记录查看原结果。
 await fetch(origin+`/api/projects/${f.project.id}/open`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:'{}'});
 const fresh=await openCodexPanel(t,{origin,token,selection});await until(()=>fresh.elements.get('codex-status').textContent.includes('候选已保存'));assert.equal(fresh.elements.get('codex-instruction').value,'改为领取');assert.equal(f.envelopes.length,1);
});

test('服务重启后持久排队请求显示待核实，轮询不回退排队且不重新派发',async t=>{
 const f=await fixture(t);await f.submit('queued-before-restart');await until(()=>f.envelopes.length===1);await new Promise(r=>setTimeout(r,10));
 const restarted=createEditorServer({root:f.root,codex:{threadId,transport:{async submit(value){f.envelopes.push(value);return {};}}}});restarted.listen(0,'127.0.0.1');await once(restarted,'listening');t.after(async()=>{restarted.closeAllConnections();await new Promise(r=>restarted.close(r));});
 const origin=`http://127.0.0.1:${restarted.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],binding=await(await fetch(origin+'/api/codex/binding')).json();
 const response=await fetch(origin+'/api/codex/requests/queued-before-restart',{headers:{'X-LayerScene-Session':binding.sessionToken}}),record=await response.json();assert.equal(record.status,'unknown');assert.match(record.error,/服务已重新启动/);
 await fetch(origin+`/api/projects/${f.project.id}/open`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:'{}'});
 const selection={value:{project:f.project,page:f.project.pages[0],instance:f.project.pages[0].instances[0]}},page=await openCodexPanel(t,{origin,token,selection});await until(()=>page.elements.get('codex-status').textContent.includes('待核实'));
 await new Promise(r=>setTimeout(r,80));assert.match(page.elements.get('codex-status').textContent,/待核实/);assert.doesNotMatch(page.elements.get('codex-status').textContent,/等待聊天执行/);assert.equal(f.envelopes.length,1);
});

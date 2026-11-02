import {startTestServer} from '../../test-support/test-server.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';

test('网页工程入口要求本机来源与凭据，并完成PNG原图与布局保存重开', async()=>{
 const root=await mkdtemp(join(tmpdir(),'layerscene-http-'));
 const {server}=await startTestServer(()=>createEditorServer({root}));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  const page=await fetch(base);const html=await page.text();assert.match(html,/创建并打开/);
  const token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  assert.equal((await fetch(`${base}/api/projects`)).status,403);
  const send=(path,body,extra={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...extra},body:JSON.stringify(body)});
  assert.equal((await send('/api/projects',{name:'坏来源',width:720,height:1280},{Origin:'https://untrusted.example'})).status,403);
  assert.equal((await send('/api/projects/../../invalid/open',{})).status,404);
  const created=await send('/api/projects',{name:'HTTP工程',width:1280,height:720});assert.equal(created.status,201);const p=await created.json();
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  const imported=await (await send(`/api/projects/${p.id}/import`,{name:'蓝色面板',png:png.toString('base64')})).json();
  assert.equal(imported.versions[0].width,160);
  const original=await fetch(`${base}/api/projects/${p.id}/assets/${imported.versions[0].id}`,{headers:{Cookie:page.headers.get('set-cookie').split(';')[0]}});
  assert.equal(original.status,200);assert.deepEqual(Buffer.from(await original.arrayBuffer()),png);
  const layer=imported.pages[0].instances[0];
  await send(`/api/projects/${p.id}/transform`,{instanceId:layer.id,changes:{x:44,y:64,width:240,height:144,rotation:15}});
  assert.equal((await send(`/api/projects/${p.id}/save`,{})).status,200);
  const reopened=await (await send(`/api/projects/${p.id}/open`,{})).json();
  assert.deepEqual(reopened.pages[0].instances[0],{...layer,x:44,y:64,width:240,height:144,rotation:15});
  const invalid=await send(`/api/projects/${p.id}/import`,{name:'坏图',png:Buffer.from('bad').toString('base64')});assert.equal(invalid.status,400);assert.match((await invalid.json()).error,/素材无效/);
  assert.equal((await send(`/api/projects/${p.id}/save`,{})).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});}
});

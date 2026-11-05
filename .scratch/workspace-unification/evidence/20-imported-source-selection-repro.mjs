import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../../src/editor/server.js';
import {startTestServer} from '../../../test-support/test-server.js';
import {openEditorPage} from '../../../test-support/editor-page.js';

test('导入界面原图可直接点击选中并显示当前对象',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-source-selection-')),live=await startTestServer(()=>createEditorServer({root}));
 t.after(async()=>{live.server.closeAllConnections();await new Promise(r=>live.server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:25});});
 const html=await(await fetch(live.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{const r=await fetch(live.origin+path,{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body)}),value=await r.json();assert.equal(r.ok,true,value.error);return value;};
 const p=await call('/api/projects',{name:'导入图选择复现',width:160,height:96}),base='/api/projects/'+p.id,png=await readFile(new URL('../../../test/fixtures/panel.png',import.meta.url));
 const started=await call(base+'/image-import-batches',{operationId:'select-imported',sourceKind:'folder',entries:[{id:'source',name:'奖励.png',relativePath:'界面/奖励.png',size:png.length}]}),result=await call(base+'/image-import-items',{batchId:started.batch.id,itemId:'source',base64:png.toString('base64')});
 const page=await openEditorPage({origin:live.origin,projectId:p.id});t.after(()=>page.dispose());await page.$('#page-list').children.find(n=>n.dataset.pageId===result.item.pageId).onclick();await page.idle();assert.ok(page.$('#page-source-preview'));await page.click('#page-source-preview');assert.match(page.$('#workspace-context').textContent,/已选 1 个对象/);
});

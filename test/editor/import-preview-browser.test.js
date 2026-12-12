import {crc32} from 'node:zlib';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';

async function editor(t){
 const root=await mkdtemp(join(tmpdir(),'ls-source-preview-')),data=join(root,'projects'),service=new ProjectService(data);
 const {id}=await service.create({name:'界面导入',width:720,height:960});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:data,service}));
 const browser=await openIsolatedEdge(t,root);
 t.after(async()=>{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 if(!browser)return;
 const {call,wait,evaluate}=browser;
 await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:origin+'?canvas=00000000-0000-0000-0000-000000000003&projectId='+id});
 await wait('document.querySelector("#project-title")?.textContent==="界面导入"');
 const click=async selector=>{
  await wait(`document.querySelector('${selector}')?.getClientRects().length && !document.querySelector('${selector}').disabled`);
  await evaluate(`document.querySelector('${selector}').click()`);
 };
 const select=async(files,selector='#batch-import-files')=>{
  const {root:{nodeId}}=await call('DOM.getDocument');
  const control=await call('DOM.querySelector',{nodeId,selector});
  await call('DOM.setFileInputFiles',{nodeId:control.nodeId,files});
 };
 await click('#project-more-toggle');await click('#project-restyle-button');
 await wait('document.querySelector("#batch-import-folder-dialog").open');
 return {root,click,select,wait,evaluate,reopen:()=>new ProjectService(data).open(id)};
}

test('本机选图前核对同图共用关系，业务状态分开建页，取消后可返回，重新打开能核对原图',browserTestOptions,async t=>{
 const w=await editor(t);if(!w)return;
 const {root,select,click,wait,evaluate,reopen}=w;
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=['奖励.png','领取.png','领取副本.png'].map(name=>join(root,name));
 for(const path of files)await writeFile(path,bytes);
 await select(files);
 await wait("document.querySelector('#batch-import-choices').innerText.includes('拟与同批来源共用界面')");
 const state=async(index,value)=>evaluate(`(()=>{
  const field=document.querySelectorAll('#batch-import-choices input[type=text]')[${index}];
  field.value='${value}';field.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 await state(0,'可领取');await state(1,'已领取');await state(2,'已领取');
 const preview=await evaluate("document.querySelector('#batch-import-choices').innerText");
 assert.equal(preview.match(/拟新建界面/g).length,2);
 assert.match(preview,/拟与同批来源共用界面 · 领取.png/);
 await click('#batch-import-back');
 assert.equal((await reopen()).pages.length,1);
 await click('#project-more-toggle');await click('#project-restyle-button');
 await click('#batch-import-only');
 await wait("document.querySelector('#batch-import-status').innerText.includes('2 项成功')");
 const saved=await reopen(),items=saved.imageImport.batches[0].items;
 assert.deepEqual(saved.pages.slice(1).map(page=>page.businessState),['可领取','已领取']);
 assert.equal(items[2].duplicateOf.pageId,items[1].pageId);
 assert.deepEqual(await readFile(files[1]),bytes);
 await select([files[0]]);
 await wait("document.querySelector('#batch-import-choices').innerText.includes('拟新建界面')");
 await state(0,'已领取');
 assert.match(await evaluate("document.querySelector('#batch-import-choices').innerText"),/拟复用界面 · 领取/);
});

test('合法大图合计超过传输上限时逐张落盘，超限文件只重试该项并保留真实来源', {...browserTestOptions,timeout:180000},async t=>{
 const w=await editor(t);if(!w)return;
 const {root,click,select,wait,evaluate,reopen}=w;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const largePng=size=>{
  const extra=Buffer.alloc(size-png.length,1);
  extra.writeUInt32BE(extra.length-12);extra.write('raNd',4);
  extra.writeUInt32BE(crc32(extra.subarray(4,-4)),extra.length-4);
  return Buffer.concat([png.subarray(0,-12),extra,png.subarray(-12)]);
 };
 const mb=1024*1024,files=['界面甲.png','过大.png','界面乙.png'].map(name=>join(root,name));
 for(const [index,size] of [25*mb,25*mb+1,12*mb].entries())await writeFile(files[index],largePng(size));
 await select(files);
 await wait("document.querySelector('#batch-import-choices').innerText.includes('上传图片上限为 25 MB')",600);
 await click('#batch-import-only');
 await wait("document.querySelector('#batch-import-status').innerText.includes('2 项成功')",1800);
 const before=(await reopen()).imageImport.batches[0];
 assert.deepEqual(before.items.map(item=>item.status),['imported','failed','imported']);
 assert.match(before.items[1].error,/25 MB/);
 assert.deepEqual(before.items.map(item=>item.source?.size),[25*mb,undefined,12*mb]);
 const retry=join(root,'修正.png');await writeFile(retry,png);
 await select([retry],'#batch-import-retry-'+before.items[1].id);
 await wait("document.querySelector('#batch-import-status').innerText.includes('3 项成功')",600);
 const saved=await reopen(),after=saved.imageImport.batches[0];
 assert.equal(saved.pages.length,4);
 for(const index of [0,2])assert.deepEqual(after.items[index],before.items[index]);
 assert.equal(after.items[1].source.name,'修正.png');
 assert.equal(after.input.entries[1].name,'过大.png');
 assert.match(await evaluate("document.querySelector('#batch-import-overview').innerText"),/修正.png/);
});

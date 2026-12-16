import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

test('宽窄窗口从分支展开完整标识并复制，定位来源后返回原位置',browserTestOptions,async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ls-card-edge-'));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(profile,'projects')}));
 let edge;
 t.after(async()=>{
  await edge?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 edge=await openIsolatedEdge(t,profile);
 if(!edge)return;
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  assert.ok(response.ok,await response.clone().text());
  return response.json();
 };
 const {id:projectId,pages:[{id:pageId}]}=await call('/api/projects',{name:'分支追溯',width:160,height:90});
 const base='/api/projects/'+projectId;
 await call(base+'/onboarding',{deferred:true});
 const name='奖励弹窗原图与节日主题配色方向第三次确认.png',png=solidPng(160,90,80);
 const {referenceId}=await call(base+'/references',{pageId,name,role:'structure',png:png.toString('base64'),canvasAction:'append'});
 const version=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+referenceId+'/versions/'+referenceId;
 const {layout}=await call(version+'/layers');
 const {node}=await call(version+'/branch',{operationId:randomUUID(),layers:layout.layers});
 const edits=base+'/pages/'+pageId+'/image-edits',requestId=randomUUID(),attemptId=randomUUID();
 const sha256=createHash('sha256').update(png).digest('hex');
 await call(edits,{nodeId:referenceId,versionId:referenceId,requestId,sha256,instructions:'节日配色',callLimit:1});
 await call(edits+'/'+requestId+'/begin',{attemptId});
 const resultPath=join(profile,'节日配色.png');
 await writeFile(resultPath,solidPng(160,90,145));
 const {attempts}=await call(edits+'/'+requestId+'/sync',{attemptId,status:'completed',resultPath});
 const candidate=attempts[0].result.nodeId;
 const by=id=>'document.getElementById("image-version-'+id+'")';
 async function press(id,prefix='image-version-'){
  const point=await edge.evaluate(`(()=>{
   const el=document.getElementById('${prefix+id}');
   el.scrollIntoView({block:'center'});
   const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
   const hit=document.elementFromPoint(x,y);
   return el.contains(hit)?{x,y}:{width:innerWidth,box:r.toJSON(),hit:hit?.outerHTML.slice(0,200),body:document.body.innerText.slice(-650)};
  })()`);
  assert.ok('x' in point,'可触达 '+id+' '+JSON.stringify(point));
  for(const type of ['mousePressed','mouseReleased'])await edge.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
 }
 for(const width of [1380,420]){
  await edge.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
  const address=new URL(origin);
  address.search=new URLSearchParams({projectId,pageId,view:'versions',...(width<600?{canvas:randomUUID()}:{})});
  await edge.call('Page.navigate',{url:address.href});
  await edge.wait(`location.href.includes('${projectId}')&&${by('node-'+node.id)}?.getClientRects().length`);
  // 隔离系统剪贴板，验证实际写入的文本。
  await edge.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:text=>window.copied=text}});true");
  await press('fit');
  for(const [id,color,type] of [[referenceId,'rgb(96, 165, 250)','当前原图'],[candidate,'rgb(251, 191, 36)','整图候选'],[node.id,'rgb(52, 211, 153)','分层稿']]){
   const card=by('node-'+id);
   assert.equal(await edge.evaluate(`getComputedStyle(${card}).borderTopColor`),color);
   assert.equal(await edge.evaluate(`${card}.innerText.includes('${type}')`),true);
   assert.equal(await edge.evaluate(`getComputedStyle(${card}.querySelector('img')).objectFit`),'contain');
  }
  await press('node-'+node.id);
  assert.equal(await edge.evaluate(`${by('node-'+node.id)}.title`),node.name);
  const view=await edge.evaluate(`${by('nodes')}.style.transform`);
  await edge.wait(`${by('component-observation')}?.getClientRects().length&&${by('compare-start')}?.getClientRects().length`);
  assert.match(await edge.evaluate("document.querySelector('.image-version-dimensions').innerText"),/设计尺寸 160 × 90 像素\s+保存尺寸 160 × 90 像素/);
  assert.ok(await edge.evaluate(`${by('export-design')}?.getClientRects().length`));
  await press('version-toggle');
  await edge.wait(`${by('copy-version')}?.getClientRects().length&&${by('copy-hash')}?.getClientRects().length`);
  assert.equal(await edge.evaluate(`${by('version-info')}.innerText.includes('${node.versionId}')`),true);
  assert.equal(await edge.evaluate(`${by('version-info')}.innerText.includes('${sha256}')`),true);
  await press('copy-version');
  assert.equal(await edge.evaluate('window.copied'),node.versionId);
  await edge.evaluate("navigator.clipboard.writeText=()=>Promise.reject(new Error('拒绝剪贴板访问'));true");
  await press('copy-node');
  assert.equal(await edge.evaluate(`${by('version-info')}.querySelector('input')?.value`),node.id);
  await press('locate-source');
  assert.equal(await edge.evaluate(`${by('node-'+referenceId)}.getAttribute('aria-pressed')`),'true');
  const task=by('edit-task-'+requestId);
  await edge.wait(`${task}?.getClientRects().length`);
  await edge.evaluate(`${task}.querySelector('summary').click()`);
  await press('edit-read-'+requestId);
  await edge.wait(`${task}.innerText.includes('查看冻结底图')&&${task}.innerText.includes('原返回 PNG')`);
  await press('tasks');
  await edge.wait(`document.getElementById('task-recovery-list')?.innerText.includes('${requestId}')`);
  assert.equal(await edge.evaluate("document.getElementById('task-recovery-scope').value"),'node');
  // 从节点的工程任务核对跨工程占用，取消后仍留在原筛选。
  await edge.evaluate(`(()=>{
   const request=window.fetch;
   window.fetch=async(path,args)=>String(path).endsWith('/image-coordination/occupancy')?
    Response.json({limit:2,available:1,releases:[],occupied:[{projectName:'其他工程',pageName:'签到',id:'visual-'+ 'c'.repeat(58),
      state:'unknown',startedAt:'2026-11-26T06:00:00Z',reason:'回执超时，原主聊天缺失',releaseKey:'test'}]}):request(path,args);
  })()`);
  await press('toggle','task-occupancy-');
  await edge.wait("document.querySelector('.occupancy-review')?.getClientRects().length");
  await edge.evaluate("document.querySelector('.occupancy-review').click()");
  await edge.wait("document.activeElement.id==='task-occupancy-reason'");
  assert.ok(await edge.evaluate("document.getElementById('task-occupancy').scrollWidth<=document.getElementById('task-occupancy').clientWidth"));
  await press('confirm','task-occupancy-');
  await edge.wait("document.querySelector('#task-occupancy [role=alert]').textContent.includes('请填写')");
  for(const type of ['rawKeyDown','keyUp'])await edge.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
  await edge.wait("document.activeElement.matches('.occupancy-review')");
  assert.equal(await edge.evaluate("document.getElementById('task-recovery-scope').value"),'node');
  await press('toggle','task-occupancy-');
  const original=await edge.evaluate(`document.getElementById('task-recovery-open-${requestId}').href`);
  assert.equal(new URL(original).searchParams.get('imageEdit'),requestId);
  await edge.evaluate("document.getElementById('task-recovery-back').click()");
  await edge.wait(`document.activeElement===${by('tasks')}`);
  assert.equal(await edge.evaluate(`${task}.open`),true);
  await press('return-branch');
  assert.equal(await edge.evaluate(`${by('nodes')}.style.transform`),view);
  assert.equal(await edge.evaluate(`${by('version-info')}.hidden`),false);
  assert.equal(await edge.evaluate(`${by('detail')}.scrollWidth<=${by('detail')}.clientWidth`),true);
  await press('detail-close');
  assert.equal(await edge.evaluate(`${by('detail')}.hidden`),true);

  const version=id=>press(id,'canvas-version-');
  const escape=async()=>{
   const key={key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};
   for(const type of ['rawKeyDown','keyUp'])await edge.call('Input.dispatchKeyEvent',{type,...key});
  };
  await version('more');
  await edge.wait("document.getElementById('canvas-version-history').getClientRects().length");
  assert.equal(await edge.evaluate(`(()=>{
   const bounds=document.getElementById('canvas-version-list').getBoundingClientRect();
   return bounds.width===innerWidth&&bounds.height===innerHeight;
  })()`),true);
  await version('history');
  await edge.wait(`document.getElementById('canvas-version-pick-${candidate}')?.getClientRects().length`);
  await version('pick-'+candidate);
  await version('review-history');
  await edge.wait(`document.getElementById('project-screen-review-note-${candidate}')&&
   [...document.querySelectorAll('#project-screen-review img')].every(image=>image.naturalWidth===160)`);
  await escape();
  await edge.wait("document.activeElement.id==='canvas-version-review-history'");
  assert.equal(await edge.evaluate("document.querySelector('#canvas-version-list [aria-current=true]').id"),'canvas-version-pick-'+candidate);
  await escape();
  await edge.wait("document.activeElement.id==='canvas-version-more'");
  assert.equal(await edge.evaluate(`${by('nodes')}.style.transform`),view);
  await edge.evaluate(`(()=>{
   const request=window.fetch,gate=new Promise(resolve=>window.loadGraph=resolve);
   window.fetch=async(...args)=>{
    const response=await request(...args);
    if(String(args[0]).endsWith('/image-version-canvas'))await gate;
    return response;
   };
  })()`);
  await version('more');
  assert.equal(await edge.evaluate("document.getElementById('canvas-version-restoration').getClientRects().length"),0,'读取本轮版本时不提供上次的操作');
  await edge.evaluate('window.loadGraph()');
  await edge.wait("document.getElementById('canvas-version-restoration').getClientRects().length");
  await version('restoration');
  await edge.wait(`document.getElementById('canvas-version-restoration').getAttribute('aria-pressed')==='true'&&
   document.getElementById('canvas-version-pick-${node.versionId}')?.getAttribute('aria-current')==='true'&&
   document.querySelector('#canvas-version-image img')?.naturalWidth===160`);
  await version('locate-node');
  await edge.wait(`${by('node-'+node.id)}.getAttribute('aria-pressed')==='true'&&!${by('detail')}.hidden`);
 }
});

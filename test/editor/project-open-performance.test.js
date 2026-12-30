import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {cpus,tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {projectDeliveryId,deliveryReceiptRoot} from '../../src/editor/project-delivery-record.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';

const sha=value=>createHash('sha256').update(value).digest('hex');
const perf={skip:process.env.LAYERSCENE_OPEN_PERF!=='1'?'设置 LAYERSCENE_OPEN_PERF=1 运行隔离 Edge 对照':false,timeout:180000};
async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'ls-project-open-')),projects=join(root,'projects');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:projects,codex:{routing:false,
  threadId:randomUUID(),transport:{async submit(){throw new Error('仅使用本机素材');}}}}));
 let edge;
 t.after(async()=>{
  await edge?.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok)assert.fail(path+': '+await response.text());
  return response.json();
 };
 const size={width:320,height:180};
 const {id:projectId,pages:[{id:pageId}]}=await call('/api/projects',{name:'多界面图版',...size});
 const base='/api/projects/'+projectId,png=solidPng(size.width,size.height,43);
 await call(base+'/onboarding',{deferred:true});
 const upload=(pageId,i,bytes)=>call(base+'/references',{pageId,name:'原图'+i+'.png',role:'structure',
  png:bytes.toString('base64'),canvasAction:'append'});
 const {referenceId}=await upload(pageId,1,png);
 const route=base+'/pages/'+pageId+'/image-version-canvas/nodes/'+referenceId+'/versions/'+referenceId;
 const address=origin+'/?'+new URLSearchParams({projectId,pageId});
 const browser=async()=>{
  edge=await openIsolatedEdge(t,root);
  if(!edge)return;
  await edge.call('Emulation.setDeviceMetricsOverride',{width:1440,height:920,deviceScaleFactor:1,mobile:false});
  return edge;
 };
 // 合成临时存档，仅测回执索引读取。包体核验由正式交付测试覆盖。
 async function receipt(id,i){
  const planDigest=sha('plan'+i),deliveryId=projectDeliveryId(projectId,'preview',planDigest,[id]);
  const directory=join(root,'叠境工程交付-'+deliveryId);
  const pack=name=>({directory:join(directory,name),path:name+'/manifest.json',sha256:sha(name)});
  const record={schemaVersion:1,kind:'layerscene-project-delivery',projectId,mode:'preview',planDigest,deliveryId,directory,
   formal:false,createdAt:new Date(1700000000000+i).toISOString(),pageNames:{[id]:'界面'},excluded:[],
   pages:[{itemId:id,versionId:randomUUID(),reviewDigest:sha('review'),confirmationId:null}],
   art:pack('美术交付'),program:pack('程序交付')};
  const dir=join(projects,projectId,deliveryReceiptRoot);
  await mkdir(dir,{recursive:true});await writeFile(join(dir,deliveryId+'.json'),JSON.stringify(record));
  return deliveryId;
 }
 return {server,base,projectId,pageId,route,referenceId,png,address,browser,receipt,call,upload,size};
}

const by=id=>'document.getElementById("'+id+'")';
async function interact(edge,id){
 const card=by('image-version-node-'+id),surface=by('image-version-nodes');
 await edge.wait(card+'?.getClientRects().length');
 const before=await edge.evaluate(surface+'.style.transform');
 const point=await edge.evaluate(`(()=>{
  const viewport=document.getElementById('image-version-viewport'),r=viewport.getBoundingClientRect();
  for(let y=r.top+15;y<r.bottom-30;y+=30)for(let x=r.left+15;x<r.right-50;x+=30){
   const node=document.elementFromPoint(x,y);
   if(node===viewport||node===${surface})return {x,y};
  }
 })()`);
 assert.ok(point,'画布可平移');
 await edge.call('Input.dispatchMouseEvent',{...point,type:'mousePressed',button:'left',buttons:1,clickCount:1});
 for(const type of ['mouseMoved','mouseReleased'])await edge.call('Input.dispatchMouseEvent',
  {type,x:point.x+30,y:point.y+20,button:'left',buttons:type==='mouseMoved'?1:0});
 assert.notEqual(await edge.evaluate(surface+'.style.transform'),before);
 await edge.evaluate(card+'.click()');
 await edge.wait(card+'.getAttribute("aria-pressed")==="true"&&'+by('image-version-edit-whole')+'?.getClientRects().length');
 return Math.round(await edge.evaluate('performance.now()'));
}

test('多界面工程冷开与重开可选中、平移并展开详情，空闲期间轻量核对变化',perf,async t=>{
 const {server,base,pageId,route,referenceId,address,browser,receipt,call,upload,size}=await setup(t);
 let hits=0;
 server.on('request',(req,res)=>{
  if(req.url.endsWith('.js'))res.once('finish',()=>{if(res.statusCode===304)hits++;});
 });
 for(let i=2;i<=24;i++){
  const {pages}=await call(base+'/pages',{operationId:randomUUID(),name:'界面'+i,...size});
  await upload(pages.at(-1).id,i,solidPng(size.width,size.height,i+50));
 }
 const {layout}=await call(route+'/layers');
 for(let i=0;i<10;i++)await call(route+'/branch',{operationId:randomUUID(),layers:layout.layers});
 for(let i=0;i<48;i++)await receipt(pageId,i);
 assert.equal((await call(base+'/delivery/receipts?pageId='+pageId+'&summary=1')).receipts.length,48);
 const edge=await browser();
 if(!edge)return;
 t.diagnostic(JSON.stringify({browser:(await edge.call('Browser.getVersion')).product,cpu:cpus()[0].model}));
 const timings=[];
 for(let round=0;round<2;round++){
  for(const cold of [true,false]){
   if(cold)await edge.call('Network.clearBrowserCache');
   hits=0;
   const url=address+'&canvas='+randomUUID();
   await edge.call('Page.navigate',{url});
   await edge.wait('location.href==='+JSON.stringify(url));
   const ready=await interact(edge,referenceId);
   await delay(850);
   const start=await edge.evaluate('performance.now()');
   await delay(5000);
   const data=await edge.evaluate(`(()=>{
    const resources=performance.getEntriesByType('resource');
    const idle=resources.filter(e=>e.startTime>=${start}&&e.startTime<${start+5000}&&new URL(e.name).pathname.startsWith('/api/'));
    const scripts=resources.filter(e=>e.name.endsWith('.js'));
    return {scripts:scripts.length,cached:scripts.filter(e=>!e.transferSize).length,idle:idle.length,
     idleMs:Math.round(idle.reduce((sum,e)=>sum+e.duration,0)),reads:idle.map(e=>new URL(e.name).pathname.split('/').at(-1))};
   })()`);
   timings.push({round,cold,ready,hits,...data});t.diagnostic(JSON.stringify(timings.at(-1)));
  }
 }
 for(const timing of timings){
  assert.ok(timing.idle>0&&timing.idle<=3,'空闲 5 秒应持续检查且最多三次请求');
  if(!timing.cold)assert.ok(timing.hits+timing.cached>0,'重开时命中脚本缓存');
 }
});

test('从工程任务按需加载组件批次，网络恢复后可重试并返回原图版',perf,async t=>{
 const {address,referenceId,browser}=await setup(t),edge=await browser();
 if(!edge)return;
 const {call,evaluate,wait}=edge;
 const click=id=>evaluate(by(id)+'.click()');
 const block=urls=>call('Network.setBlockedURLs',{urls});
 await call('Network.enable');
 await block(['*canvas-component-batches.js*']);
 await call('Page.navigate',{url:address});
 await interact(edge,referenceId);
 const view=await evaluate(by('image-version-nodes')+'.style.transform');
 assert.equal(await evaluate("performance.getEntriesByType('resource').some(e=>e.name.endsWith('canvas-skill-results.js'))"),false);
 await click('task-recovery-button');
 const open='canvas-component-batches-button';
 await wait(by(open)+'?.getClientRects().length');
 await click(open);
 await wait(by('notice')+'.innerText.includes("重试")');
 await block([]);
 await click(open);
 const list=by('canvas-component-batch-items');
 await wait(list+'.innerText.includes("组件分析")');
 await click('canvas-component-batches-close');
 await click(open);
 await wait(list+'.innerText.includes("组件分析")');
 await click('canvas-component-batches-close');
 assert.equal(await evaluate(by('image-version-nodes')+'.style.transform'),view);
 assert.equal(await evaluate(by('image-version-node-'+referenceId)+'.getAttribute("aria-pressed")'),'true');
});

test('再次访问时可复用内容一致的编辑器脚本，工程与令牌仍按请求读取',async t=>{
 const {address,base}=await setup(t);
 const script=new URL('/app.js',address),response=await fetch(script),etag=response.headers.get('etag');
 assert.ok(etag);
 assert.ok((await response.text()).length>0);
 const hit=await fetch(script,{headers:{'if-none-match':etag}});
 assert.equal(hit.status,304);
 const changed=await fetch(script,{headers:{'if-none-match':'"old"'}});
 assert.equal(changed.status,200);
 assert.equal((await fetch(address)).headers.get('cache-control'),'no-store');
 assert.equal((await fetch(new URL(base,address))).headers.get('cache-control'),'no-store');
});

test('指定组件批次直达独立于工程列表，工具重试后仍指向原批次和界面',perf,async t=>{
 const {address,projectId,pageId,referenceId,browser,call}=await setup(t),edge=await browser();
 if(!edge)return;
 const batchId=randomUUID();
 const {items:members}=await call('/api/canvas/component-batches/prepare',{projectId,batchId,selections:[{pageId}]});
 const url=address+'&canvas='+randomUUID()+'&canvasComponentBatch='+batchId;
 const block=urls=>edge.call('Network.setBlockedURLs',{urls});
 const click=id=>edge.evaluate(by(id)+'.click()');
 await edge.call('Network.enable');
 await block(['*/api/projects?includeDeleted=1','*canvas-component-batches.js*']);
 await edge.call('Page.navigate',{url});
 await edge.wait(by('image-version-node-'+referenceId)+'?.getClientRects().length');
 const retry="[...document.querySelectorAll('#notice button')].find(button=>button.innerText==='重试')";
 await edge.wait(retry+'?.getClientRects().length');
 await block(['*/api/projects?includeDeleted=1']);
 await edge.evaluate(retry+'.click()');
 const target=by('canvas-component-batch-page-'+members[0].id);
 await edge.wait(target+'?.getClientRects().length');
 assert.equal(await edge.evaluate("new URL(location.href).searchParams.get('canvasComponentBatch')"),batchId);
 await click('canvas-component-batches-close');
 await interact(edge,referenceId);
 assert.equal(await edge.evaluate("new URL(location.href).searchParams.get('pageId')"),pageId);
 await edge.call('Page.navigate',{url});
 await edge.wait(target+'?.getClientRects().length');
 await click('canvas-component-batches-close');
});

test('另一窗口的改图进度、采用和交付变化可见，切换界面与重连保留正确输入',perf,async t=>{
 const {address,referenceId,route,pageId,png,base,browser,call,receipt,size}=await setup(t),edge=await browser();
 if(!edge)return;
 const {pages}=await call(base+'/pages',{name:'其他界面',operationId:randomUUID(),...size});
 const otherPage=pages.at(-1).id;
 await call(base+'/references',{pageId:otherPage,name:'另一张原图.png',role:'structure',
  png:solidPng(320,180,55).toString('base64'),canvasAction:'append'});
 const {evaluate,wait}=edge,click=id=>evaluate(by(id)+'.click()');
 await edge.call('Page.navigate',{url:address});
 await interact(edge,referenceId);
 await click('image-version-edit-whole');
 const field=by('image-version-edit-instructions');
 await wait(field+'?.getClientRects().length');
 await evaluate(field+'.focus();'+field+'.value="保留的要求";'+field+'.dispatchEvent(new Event("input",{bubbles:true})); true');
 await evaluate('window.other=window.open("about:blank"); !!window.other');
 await edge.call('Page.bringToFront');
 const change=async(path,body)=>{
  const result=await evaluate(`other.fetch(${JSON.stringify(path)},{method:"POST",body:${JSON.stringify(JSON.stringify(body))},
    headers:{"content-type":"application/json","x-layerscene-token":document.querySelector('[name=editor-token]').content}})
    .then(async res=>res.ok?true:res.text())`);
  assert.equal(result,true);
 };
 const edits=base+'/pages/'+pageId+'/image-edits',requestId=randomUUID(),attemptId=randomUUID();
 const task=by('image-version-edit-task-'+requestId),latency={};
 const check=async(name,expression)=>{
  const start=performance.now();await wait(expression);
  latency[name]=Math.round(performance.now()-start);
  assert.equal(await evaluate(field+'?.value'),'保留的要求');
 };
 await change(edits,{requestId,nodeId:referenceId,versionId:referenceId,sha256:sha(png),instructions:'另一窗口的任务',callLimit:1});
 await check('queued',task+'?.textContent.includes("等待 Codex 接续")');
 await change(edits+'/'+requestId+'/begin',{attemptId});
 await check('running',task+'?.textContent.includes("制作中")');
 await change(edits+'/'+requestId+'/sync',{attemptId,status:'failed',reason:'受控失败'});
 await check('failed',task+'?.textContent.includes("受控失败")');
 await change(route+'/adopt',{});
 await check('adopted',by('image-version-node-'+referenceId)+'.innerText.includes("已采用")');
 await edge.call('Network.enable');
 await edge.call('Network.setBlockedURLs',{urls:['*/api/projects/*']});
 await delay(2800);
 const id=await receipt(pageId,1);
 await edge.call('Network.setBlockedURLs',{urls:[]});
 await click('canvas-version-more');
 await check('reconnected',by('canvas-version-delivery')+'?.hidden===false');
 await click('canvas-version-delivery');
 await wait('!'+by('canvas-delivery-receipts')+'.hidden');
 await click('canvas-delivery-receipts');
 await wait(by('project-delivery-result')+'.textContent.includes("'+id+'")');
 await click('project-delivery-close');
 t.diagnostic(JSON.stringify({latency}));
 await evaluate('other.close()');
 await click('canvas-version-list-close');
 await evaluate(`document.querySelector('#page-list [data-page-id="${otherPage}"]').click()`);
 await wait('location.href.includes("'+otherPage+'")&&'+by('editor')+'?.hidden===false');
 await click('canvas-version-more');
 await wait(by('canvas-version-delivery')+'?.hidden===true');
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {browserTestOptions,delay,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {adoptionFixtureList,legacyReceipt,prepareImageVersionAdoption,prepareAdoptionRestoration} from '../../test-support/image-version-restoration-fixture.js';
import {pngCoverage,pngSize,samplePng} from '../../src/editor/png.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const exec=promisify(execFile);
const pluginEntry=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
async function canvasTool(config,args,name='layerscene_project_delivery'){
 const child=spawn(process.execPath,[pluginEntry,'--canvas-config',config],{stdio:['pipe','pipe','pipe'],
  windowsHide:true,signal:AbortSignal.timeout(20000)});
 let stdout='',stderr='';
 child.stdout.on('data',part=>stdout+=part);
 child.stderr.on('data',part=>stderr+=part);
 const closed=once(child,'close');
 child.stdin.end(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
  params:{name,arguments:args}})+'\n');
 const [status]=await closed;
 assert.equal(status,0,stderr);
 const {result,error}=JSON.parse(stdout);
 assert.equal(error,undefined,JSON.stringify(error));
 assert.equal(result.isError,undefined,result.content[0].text);
 return result.structuredContent;
}
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n'+
 '| C01 | 设置图标 | 包含方形底板，排除相邻文字。 | 透明PNG | settings-icon |\n'+
 '| C02 | 返回图标 | 包含箭头底板，排除箭头文字。 | 透明PNG | return-icon |\n'+
 '| C03 | 确认图标 | 包含确认底板，排除确认文字。 | 透明PNG | confirm-icon |\n';
const positions=['C01','C02','C03'].map((componentId,index)=>({componentId,referenceBBox:[index*10,4,index*10+8,17],
 evidence:'受控夹具中独立标定的图标位置',status:'observed',observationMethod:'actual-image-review'}));

async function fixture(t,files){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-component-assets-')));
 const openedDirectories=[];
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),
  openDirectory:path=>openedDirectories.push(path),componentProductionSkillDirectory:process.env.LAYERSCENE_COMPONENT_SKILL}));
 let browser;
 t.after(async()=>{if(browser){await browser.close();await delay(300);}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const token=(await(await fetch(`${origin}/batch-workbench`)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const api=async(route,input)=>{
  const result=await fetch(`${origin}${route}`,{method:input===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
   body:input===undefined?undefined:JSON.stringify(input)});
  const value=result.headers.get('content-type')?.startsWith('image/')?Buffer.from(await result.arrayBuffer()):await result.json();
  return {status:result.status,value};
 };
 const ok=async(route,input)=>{const result=await api(route,input);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;};
 const filePath=join(root,'设置.png'),listPath=join(root,'设置(组件列表).md');
 if(!files)await Promise.all([writeFile(filePath,solidPng(80,60)),writeFile(listPath,list)]);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:(files??[filePath]).map(filePath=>({filePath})),workingDirectory:root});
 const resume=`/api/batch-workbench/${batch.id}/resume`,production=`/api/batch-workbench/${batch.id}/production`;
 async function register(item,listPath,evidence,observations){
  const value=await ok(resume,{action:'register',kind:'list',itemId:item.id,filePath:listPath,evidence,observations,
   ...(observations?{sha256:sha(await readFile(listPath)),sourceSha256:item.version.sha256}:{})});
  return value.entries.find(entry=>entry.itemId===item.id);
 }
 async function approve(entry,intent,componentIds,callLimit,endAt){
  const result=await ok(resume,{action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:entry.basis.sha256,
   reviewVersion:entry.review.version,componentIds,intent,callLimit,...(intent==='production'?{attemptPolicy:'stop-on-first-failure',endAt}:{})});
  return result.entries.find(item=>item.id===entry.id);
 }
 return {root,origin,batch,api,ok,resume,production,filePath,listPath,register,approve,openedDirectories,
  async openBrowser(){return browser=await openIsolatedEdge(t,root);}};
}

test('从尺寸预览选页正式交付，独立重开美术包并仅凭程序包逐像素复现三画幅',browserTestOptions,async t=>{
 const f=await fixture(t),b=await f.openBrowser();
 if(!b)return;
 const list=adoptionFixtureList+'| C02 | 经验填充 | 按 100% 满条制作，排除底槽和文字 | 透明PNG | level-fill |\n';
 const track={componentId:'C01',z:0,referenceBBox:[4,3,34,25],repeatBoxes:[[44,3,74,25]],includes:'连续边框',excludes:'数字',
  evidence:'核对底板和填充位置',status:'observed',observationMethod:'actual-image-review',instanceDetails:[
   {z:0,placementId:'A'},{z:1,placementId:'B',controlId:'locked',presentation:{grayscale:1},interactable:true,
    condition:'未解锁',actionHint:'查看条件',restoreWhen:'达到等级'}]};
 const fill={...track,componentId:'C02',z:3,referenceBBox:[6,8,30,12],repeatBoxes:[[46,8,70,12]],
  fill:{track:'sign-in-panel',ends:'直角',texture:'纯色',basis:'两处满条内沿完整可辨'},
  instanceDetails:[{z:3,placementId:'C',progress:{value:1,direction:'left-to-right',visibleBBox:[6,8,30,12]}},
   {z:4,placementId:'D',progress:{value:.5,direction:'left-to-right',visibleBBox:[46,8,58,12]},
    presentation:{grayscale:1},controlId:'claimed',interactable:false,condition:'已领取',restoreWhen:'次日'}]};
 const target=await prepareImageVersionAdoption({...f,directory:f.root,list,observations:[track,fill],textBox:[4,34,74,54]});
 const {projectPath,route,pageId,url}=target;
 const parts={};
 for(const [id,color,w,h] of [['C01','blue',30,22],['C02','green',24,4]]){
  parts[id]=Buffer.from(await b.evaluate(`(()=>{
   const c=document.createElement('canvas');c.width=${w};c.height=${h};
   const ctx=c.getContext('2d');ctx.fillStyle='${color}';ctx.fillRect(0,0,c.width,c.height);
   return c.toDataURL().split(',')[1];
  })()`),'base64');
 }
 await legacyReceipt({...f,projectId:target.projectId,pageId},{...target.target,listSha256:sha(list),sourceSha256:sha(target.sourceBytes)},parts,true);
 const endpoint='/api/canvas/component-restoration';
 const {restoration}=await f.ok(endpoint+'/state?'+new URLSearchParams(target.target));
 const {versionId}=restoration;
 assert.ok(versionId,JSON.stringify(restoration));
 const {nodeId}=await f.ok(endpoint+'/generate-node',{...target.target,nodeId:target.source.id,imageVersionId:target.source.versionId,
  versionId,revision:(await f.ok(projectPath)).revision});
 const node=(await f.ok(route)).nodes.find(item=>item.id===nodeId);
 await f.ok(route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const {pages:[,missing]}=await f.ok(projectPath+'/pages',{operationId:randomUUID(),name:'待还原界面',width:80,height:60});
 const field=id=>'document.getElementById('+JSON.stringify(id)+')';
 const click=async id=>{
  await b.wait(field(id)+'?.getClientRects().length>0&&!'+field(id)+'.disabled');
  await b.evaluate(field(id)+'.click()');
 };
 await b.call('Page.navigate',{url:url.href});
 await click('canvas-adaptation-recheck');
 await b.wait(field('adaptation-current-image')+'?.naturalWidth===80');
 assert.equal(await b.evaluate(`(()=>{const box=${field('project-adaptation')}.getBoundingClientRect();
  return box.width===innerWidth&&box.height===innerHeight;})()`),true);
 await click('project-adaptation-page-'+missing.id);
 await b.wait(`/暂无可预览/.test(${field('project-adaptation-status')}.textContent)`);
 await click('project-adaptation-page-'+pageId);
 await b.wait(field('project-restoration-confirm')+'?.disabled===false');
 assert.equal(await b.evaluate(field('project-restoration-version')+'.value'),node.versionId);
 const approved=new Map();
 for(const id of ['design','typical-1','typical-2']){
  await click('adaptation-viewport-'+id);
  const image=await b.evaluate(field('adaptation-current-image')+'.src');
  approved.set(id,Buffer.from(image.split(',')[1],'base64'));
 }
 await click('project-restoration-confirm');
 await b.wait(`/已确认还原与适配/.test(${field('project-restoration-review')}.innerText)`);
 for(const type of ['rawKeyDown','keyUp'])
  await b.call('Input.dispatchKeyEvent',{type,code:'Escape',key:'Escape',windowsVirtualKeyCode:27});
 await b.wait('document.activeElement.id==="canvas-adaptation-recheck"');
 await click('canvas-project-delivery-action');
 await b.wait(`${field('project-delivery-pages')}.children.length===2`);
 await b.evaluate(`(()=>{const dir=${field('project-delivery-directory')};dir.value=${JSON.stringify(f.root)};dir.oninput();})()`);
 assert.equal(await b.evaluate(field('project-delivery-submit')+'.disabled'),true);
 assert.match(await b.evaluate(field('project-delivery-pages')+'.innerText'),/待还原界面[\s\S]*尚未采用/);
 await b.evaluate(`(()=>{const mode=${field('project-delivery-mode')};mode.value='partial';mode.onchange();})()`);
 assert.match(await b.evaluate(field('project-delivery-summary')+'.innerText'),/纳入 1 页 · 未纳入 1 页/);
 await click('project-delivery-submit');
 await b.wait(`/正式双包已生成/.test(${field('project-delivery-status')}.innerText)`);
 const {receipts:[sent]}=await f.ok(projectPath+'/delivery/receipts?pageId='+pageId);
 assert.deepEqual(sent.pages.map(page=>page.itemId),[pageId]);
 assert.equal(sent.pages[0].versionId,node.versionId);
 assert.deepEqual(sent.excluded.map(page=>page.itemId),[missing.id]);
 const art=join(f.root,'美术收件'),program=join(f.root,'程序收件');
 await cp(sent.art.directory,art,{recursive:true});
 await cp(sent.program.directory,program,{recursive:true});
 const read=async(root,file)=>JSON.parse(await readFile(join(root,file),'utf8'));
 const {pages:[page]}=await read(art,'manifest.json');
 const archive=await read(art,page.projectPath);
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(f.root,'美术工程库')}));
 try{
  const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const post=async(path,body={})=>{
   const res=await fetch(origin+path,{method:'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
   const value=await res.json();assert.ok(res.ok,JSON.stringify(value));return value;
  };
  const {project}=await post('/api/project-import',{archive});
  const [picture,locked,text]=project.pages[0].instances,edit='/api/projects/'+project.id;
  assert.ok(project.requiredFeatures?.includes('instance-grayscale-v1'));
  assert.deepEqual([locked.presentation.grayscale,locked.interactable],[1,true]);
  await post(edit+'/transform',{pageId,instanceId:picture.id,changes:{x:17}});
  await post(edit+'/text/'+text.id,{pageId,content:'签到成功'});
  await post(edit+'/save');
  await b.call('Page.navigate',{url:origin+'?'+new URLSearchParams({projectId:project.id,pageId,view:'layers'})});
  const row=`document.querySelector('#layer-list button[data-id="${locked.id}"]')`;
  await b.wait(row+'?.getClientRects().length');
  await b.evaluate(row+'.click()');
  const form=field('properties-form');
  assert.deepEqual(await b.evaluate(`[${form}.elements.grayscale?.value,${form}.elements.interactable?.value]`),['1','true']);
  await b.evaluate(`(()=>{const form=${form};form.elements.grayscale.value='0';form.elements.interactable.value='false';
   form.querySelector('button').click();})()`);
  await b.wait(field('notice')+'.textContent.includes("布局已更新")');
  await click('save-button');
  await b.wait(field('notice')+'.textContent.includes("工程已保存")');
  const [moved,unlocked,changed,,claimed]=(await post(edit+'/open')).pages[0].instances;
  assert.deepEqual([moved.x,changed.content],[17,'签到成功']);
  assert.deepEqual([unlocked.presentation.grayscale,unlocked.interactable,claimed.presentation.grayscale],[0,false,1]);
  assert.equal(moved.presentation,undefined);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}

 await b.call('Page.navigate',{url:'about:blank'});
 await b.wait('location.href==="about:blank"');
 const {pages,files,guide}=await read(program,'manifest.json');
 const instructions=await readFile(join(program,guide),'utf8');
 for(const expected of ['组件状态与资源复用','共用资源','可点击','不可点击','查看条件','次日','待核对',node.versionId])
  assert.ok(instructions.includes(expected),expected);
 for(const file of files){
  const bytes=await readFile(join(program,file.path));
  assert.equal(bytes.length,file.bytes);assert.equal(sha(bytes),file.sha256);
 }
 assert.equal(pages.length,1);
 for(const page of pages){
  const directory=join(program,page.directory),layout=await read(program,page.layout.path);
  const adaptation=await read(program,page.adaptation.path);
  assert.equal(layout.assets.length,2);
  const [base,locked,text,full,half]=layout.layers;
  assert.deepEqual(layout.layers.map(l=>l.placementId??l.type),['A','B','text','C','D']);
  assert.equal(base.asset,locked.asset);assert.equal(full.asset,half.asset);
  assert.equal(text.content,'每日签到');
  assert.deepEqual(half.clip,{x:0,y:0,width:12,height:4});
  assert.deepEqual(layout.controls.map(c=>[c.layerIds,c.interactable]),[[[locked.id],true],[[half.id],false]]);
  assert.equal(sha(await readFile(join(directory,base.asset))),sha(parts.C01));
  assert.equal(sha(await readFile(join(directory,full.asset))),sha(parts.C02));
  assert.equal(adaptation.versionId,node.versionId);
  assert.equal(adaptation.id,sent.pages[0].confirmationId);
  assert.equal(layout.verification.versionId,adaptation.versionId);
  assert.deepEqual(adaptation.viewports.map(view=>view.id),[...approved.keys()]);
  for(const view of adaptation.viewports){
   // 独立收件端仅用包内素材、图层和各画幅的显示框绘制该页。
   const layers=[];
   for(const layer of layout.layers.filter(layer=>layer.effectiveVisible)){
    const {x,y,width,height,scale}=view.layers.find(position=>position.instanceId===layer.id);
    let box='position:absolute;left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+height+'px;overflow:hidden;';
    if(layer.presentation?.grayscale)box+='filter:grayscale('+layer.presentation.grayscale+');';
    if(layer.clip){
     const {x:left,y:top,width:w,height:h}=layer.clip;
     box+='clip-path:inset('+[top*scale,width-(left+w)*scale,height-(top+h)*scale,left*scale].map(x=>x+'px').join(' ')+');';
    }
    if(layer.type==='image'){
     const png=await readFile(join(directory,layer.asset));
     assert.equal(sha(png),layout.assets.find(asset=>asset.versionId===layer.versionId).sha256);
     layers.push(`<img style="${box}" src="data:image/png;base64,${png.toString('base64')}" />`);
    }else{
     assert.equal(layer.content,'每日签到');
     const {color,fontFamily,fontWeight,fontSize,lineHeight,textAlign}=layer.style;
     const font=`font:${fontWeight} ${fontSize*scale}px/${lineHeight} ${fontFamily};color:${color};text-align:${textAlign};`;
     layers.push(`<div style="${box}${font}overflow-wrap:anywhere;white-space:pre-wrap">${layer.content}</div>`);
    }
   }
   const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${view.width}" height="${view.height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${layers.join('')}</div></foreignObject></svg>`;
   const pixels=await b.evaluate(`(async()=>{
    const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(${JSON.stringify(svg)});await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
    canvas.getContext('2d').drawImage(img,0,0);return canvas.toDataURL().split(',')[1];
   })()`);
   const preview=adaptation.previews.find(item=>item.viewportId===view.id);
   assert.equal(sha(await readFile(join(directory,preview.path))),sha(approved.get(view.id)));
   assert.equal(sha(Buffer.from(pixels,'base64')),sha(approved.get(view.id)),view.id);
   const evidence=process.env.LAYERSCENE_TEST_RECONSTRUCTION_EVIDENCE;
   if(evidence){
    await mkdir(evidence,{recursive:true});
    await writeFile(join(evidence,view.id+'.png'),Buffer.from(pixels,'base64'));
   }
  }
 }
});

test('正式回执逐包核对交付文件与原确认版次',async t=>{
 const f=await fixture(t),directory=f.root;
 const target=await prepareImageVersionAdoption({...f,directory});
 const {projectId,pageId,projectPath,route}=target;
 const {node}=await prepareAdoptionRestoration(f.ok,target,directory);
 await f.ok(route+'/nodes/'+node.id+'/versions/'+node.versionId+'/adopt',{});
 const config=join(directory,'delivery-plugin.json'),address=new URL(f.origin);
 address.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId});
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const chatDelivery=(action,args={})=>canvasTool(config,{action,canvasUrl:address.href,...args});
 const restoration=projectPath+'/pages/'+pageId+'/restoration',delivery=projectPath+'/delivery';
 async function ship(versionId){
  const base=restoration+'/versions/'+versionId;
  const {viewports,reviewDigest}=await f.ok(base+'/adaptation'),previews=[];
  for(const {id,width,height} of viewports)previews.push(await f.ok(restoration+'/adaptation/preview',{
   versionId,reviewDigest,viewportId:id,png:solidPng(width,height,91).toString('base64')}));
  const {layout}=await f.ok(base);
  const fonts=layout.layers.filter(layer=>layer.type==='text').map(layer=>({
   instanceId:layer.id,fontFamily:layer.style.fontFamily,available:true}));
  await f.ok(restoration+'/adaptation/confirm',{versionId,reviewDigest,previews,fonts});
  const {scope}=await chatDelivery('prepare',{mode:'all'});
  const deliveryRequest={...scope,directory,formalOnly:true};
  return {scope,deliveryRequest,shipment:await f.ok(delivery,deliveryRequest)};
 }
 const {scope,shipment,deliveryRequest}=await ship(node.versionId);
 const receiptUrl=delivery+'/receipts/'+shipment.deliveryId;
 const fullReceipt=await f.ok(receiptUrl);
 await t.test('交付目录离线或总清单版次错配时显示历史定稿，恢复原目录和清单后重新核验',async()=>{
  const path=join(shipment.directory,'manifest.json'),bytes=await readFile(path);
  const offline=shipment.directory+'-offline';
  await rename(shipment.directory,offline);
  try{
   const moved=await f.ok(receiptUrl);
   assert.equal(moved.availability,'moved');
   assert.match(moved.issue,/恢复.*核对/);
   assert.deepEqual(moved.pages,scope.selected);
  }finally{await rename(offline,shipment.directory);}
  const changed=JSON.parse(bytes);
  changed.pages[0].versionId=randomUUID();
  await writeFile(path,JSON.stringify(changed));
  try{
   const mismatch=await f.ok(receiptUrl);
   assert.equal(mismatch.availability,'needs-review');
   assert.match(mismatch.issue,/签到.*版次.*核对/);
   assert.equal(mismatch.formal,true);
   assert.deepEqual(mismatch.pages,scope.selected);
  }finally{await writeFile(path,bytes);}
  assert.equal((await f.ok(receiptUrl)).availability,'available');
 });
 await t.test('缺少程序预览时原回执保留，打开、聊天查询和复用均提示受影响界面，恢复后重新可用',async()=>{
  const preview=fullReceipt.program.files.find(file=>file.path.endsWith('/preview-design.png'));
  const path=join(shipment.program.directory,preview.path),original=await readFile(path);
  await rm(path);
  try{
   const affected=await f.ok(receiptUrl);
   assert.equal(affected.availability,'needs-review');
   assert.equal(affected.formal,true);
   assert.deepEqual(affected.pages,shipment.pages);
   assert.match(affected.issue,/程序包.*缺失/);
   assert.ok(affected.issue.includes('签到')&&affected.issue.includes(preview.path),affected.issue);
   assert.equal((await f.ok(delivery+'/receipts?pageId='+pageId)).receipts[0].issue,affected.issue);
   const {receipts:[summary]}=await f.ok(delivery+'/receipts?pageId='+pageId+'&summary=1');
   assert.equal(summary.formal,true);
   assert.notEqual(summary.availability,'available','历史摘要不能代表外部文件当前可用');
   assert.equal((await f.api(delivery,deliveryRequest)).status,409);
   assert.equal((await f.api(delivery+'/open',{deliveryId:shipment.deliveryId,package:'program'})).status,409);
   for(const result of [await chatDelivery('state',{deliveryId:shipment.deliveryId}),
    await chatDelivery('submit',{scope,directory,confirmed:true})]){
    assert.equal(result.status,'pending');
    assert.equal(result.receipt.issue,affected.issue);
   }
  }finally{await writeFile(path,original);}
  assert.equal((await f.ok(receiptUrl)).availability,'available');
  assert.equal((await chatDelivery('state',{deliveryId:shipment.deliveryId})).status,'completed');
 });
 await t.test('美术素材同长度替换可定位，回执保留交付事实并在文件恢复后允许复查',async()=>{
  const asset=fullReceipt.art.files.find(file=>file.path.includes('/assets/'));
  const path=join(shipment.art.directory,asset.path),original=await readFile(path);
  const corrupt=Buffer.from(original);corrupt[20]^=1;
  await writeFile(path,corrupt);
  try{
   const affected=await f.ok(receiptUrl);
   assert.equal(affected.availability,'needs-review');
   assert.match(affected.issue,/美术包.*签到.*内容摘要/);
   assert.ok(affected.issue.includes(asset.path));
   const chat=await chatDelivery('state',{deliveryId:shipment.deliveryId});
   const editor=await openEditorPage({origin:chat.url,projectId});
   t.after(()=>editor.dispose());
   const result=editor.$('#project-delivery-result');
   await editor.waitFor(()=>result.querySelector('h3'),'交付回执');
   assert.match(result.querySelector('h3').textContent,/正式双包/);
   assert.equal(result.querySelector('p').textContent,affected.issue);
   assert.ok(result.querySelector('.delivery-package-actions').children[0].disabled);
   await editor.click('#project-delivery-close');
   assert.equal(editor.document.activeElement.id,'canvas-version-more');
  }finally{await writeFile(path,original);}
  assert.equal((await f.ok(receiptUrl)).availability,'available');
 });
 await t.test('恢复副本按原交付版次核对两包，识别混入的新版布局并保留新版交付',async()=>{
  const archive=await f.ok(projectPath+'/backup',{});
  const imported=await f.api('/api/project-import',{archive});
  assert.equal(imported.status,201);
  const copy=imported.value.project.id,copyUrl=receiptUrl.replace(projectId,copy);
  const restored=await f.ok(copyUrl);
  assert.equal(restored.availability,'available');
  assert.equal(restored.sourceProjectId,projectId);
  assert.equal(restored.projectId,copy);
  assert.deepEqual(restored.pages,scope.selected);
  for(const key of ['program','art'])assert.deepEqual(restored[key].files,fullReceipt[key].files);
  const version=route+'/nodes/'+node.id+'/versions/'+node.versionId;
  const {layout}=await f.ok(version+'/layers');
  layout.layers.find(layer=>layer.type==='text').content='新版签到';
  const {node:newer}=await f.ok(version+'/save',{operationId:randomUUID(),layers:layout.layers});
  await f.ok(route+'/nodes/'+newer.id+'/versions/'+newer.versionId+'/adopt',{});
  const {shipment:latest}=await ship(newer.versionId);
  const file=fullReceipt.program.files.find(file=>file.path.endsWith('/layout.json'));
  const path=join(shipment.program.directory,file.path),original=await readFile(path);
  await writeFile(path,await readFile(join(latest.program.directory,file.path)));
  try{
   for(const url of [receiptUrl,copyUrl]){
    const affected=await f.ok(url);
    assert.equal(affected.availability,'needs-review');
    assert.match(affected.issue,/程序包.*签到.*layout.json.*(变化|摘要)/);
    assert.deepEqual(affected.pages,scope.selected);
   }
   assert.equal((await f.ok(delivery+'/receipts/'+latest.deliveryId)).availability,'available');
  }finally{await writeFile(path,original);}
  assert.equal((await f.ok(copyUrl)).availability,'available');
 });
 await t.test('旧交付清单缺少画幅预览的核验依据时保留原回执并说明补救路径',async()=>{
  const archive=await f.ok(projectPath+'/backup',{});
  const path=join(shipment.directory,'manifest.json'),programPath=join(shipment.directory,shipment.program.path);
  const manifestBytes=await readFile(path),programBytes=await readFile(programPath);
  const manifest=JSON.parse(manifestBytes),program=JSON.parse(programBytes);
  program.files=program.files.filter(file=>!file.path.endsWith('/preview-design.png'));
  const legacy=JSON.stringify(program);
  manifest.program.sha256=sha(legacy);
  const file=archive.files.find(entry=>entry.path==='.project-deliveries/'+shipment.deliveryId+'.json');
  const record=JSON.parse(Buffer.from(file.base64,'base64'));
  record.program.sha256=manifest.program.sha256;
  const bytes=Buffer.from(JSON.stringify(record));
  Object.assign(file,{base64:bytes.toString('base64'),sha256:sha(bytes),size:bytes.length});
  delete archive.digest;archive.digest=sha(JSON.stringify(archive));
  const imported=await f.api('/api/project-import',{archive});
  assert.equal(imported.status,201);
  const copyUrl=receiptUrl.replace(projectId,imported.value.project.id);
  await writeFile(path,JSON.stringify(manifest));
  await writeFile(programPath,legacy);
  try{
   const affected=await f.ok(copyUrl);
   assert.equal(affected.availability,'needs-review');
   assert.equal(affected.formal,true);
   assert.match(affected.issue,/程序包.*签到.*preview-design.png.*清单.*核对/);
  }finally{
   await writeFile(path,manifestBytes);
   await writeFile(programPath,programBytes);
  }
 });
});

test('聊天读取原工程待交付页，明确部分范围后逐页显示未就绪原因',async t=>{
 const f=await fixture(t);
 const {value:project}=await f.api('/api/projects',{name:'交付核对',width:100,height:80});
 const [page]=project.pages;
 const address=new URL(f.origin);address.search=new URLSearchParams({canvas:randomUUID(),projectId:project.id,pageId:page.id});
 const config=join(f.root,'delivery-plugin.json');
 await writeFile(config,JSON.stringify({mode:'canvas',origin:f.origin}));
 const pending=await canvasTool(config,{action:'prepare',canvasUrl:address.href,mode:'partial',pageIds:[page.id]});
 assert.equal(pending.status,'pending');
 assert.equal(pending.originalPageUrl,address.href);
 assert.equal(pending.items[0].itemId,page.id);
 assert.match(pending.items[0].issues.join(''),/尚未采用可编辑还原稿/);
 assert.equal(pending.scope,undefined);
 const missingId=randomUUID();
 const missing=await canvasTool(config,{action:'prepare',canvasUrl:address.href,mode:'partial',pageIds:[page.id,missingId]});
 assert.deepEqual(missing.missingPageIds,[missingId]);
 assert.equal(missing.scope,undefined);
});
test('只有制作确认可领取，同一确认的重复点击只形成一个冻结请求',async t=>{
 const f=await fixture(t);
 let entry=await f.register(f.batch.items[0],f.listPath,undefined,positions);
 entry=await f.approve(entry,'list-only',['C01'],0);
 const ref=()=>({listEntryId:entry.id,approvalId:entry.review.approval.id});
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 const native=()=>({kind:'component-production',...ref()});
 assert.equal((await f.api(`${f.production}/dispatch`,ref())).status,409);
 assert.equal((await f.api(`${chat}/claim`,native())).status,409);
 const missing=await f.api(f.resume,{action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,
  sourceSha256:entry.basis.sha256,reviewVersion:entry.review.version,componentIds:['C01'],intent:'reuse',callLimit:0});
 assert.equal(missing.status,409);
 assert.equal((await f.ok(f.resume)).entries[0].review.approval.id,ref().approvalId);
 entry=await f.approve(entry,'production',['C02','C03'],1);
 const [one,two]=await Promise.all([f.ok(`${f.production}/dispatch`,ref()),f.ok(`${f.production}/dispatch`,ref())]);
 assert.deepEqual(one.dispatch,two.dispatch);
 const hostAttempts=await Promise.all([f.ok(`${chat}/claim`,native()),f.ok(`${chat}/claim`,native())]);
 assert.equal(hostAttempts.filter(value=>value.dispatch).length,1);
 const {requestId,authorization}=hostAttempts.find(value=>value.dispatch).dispatch;
 await f.ok(`${chat}/receipt`,{requestId,authorization,stage:'started'});
 const config=join(f.root,'plugin.json');
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const arguments_={batchId:f.batch.id,action:'claim',...ref()};
 const mcp=exec(process.execPath,[pluginEntry,'--canvas-config',config,'--call',
  JSON.stringify({name:'layerscene_batch_component_assets',arguments:arguments_})]).then(({stdout})=>JSON.parse(stdout));
 const claims=await Promise.all([f.ok(`${f.production}/claim`,ref()),mcp]);
 assert.equal(claims.filter(result=>result.mayStart).length,1);
 assert.deepEqual(claims[0].scope.componentIds,['C02','C03']);
 assert.equal(claims[0].scope.callLimit,1);
 assert.equal((await f.api(`${chat}/receipt`,{requestId,authorization,stage:'completed'})).status,409);
 const [page]=(await f.ok(f.production)).pages;
 assert.equal(page.listEntryId,entry.id);
 assert.deepEqual(page.members.map(({id,status})=>[id,status]),[['C01','out-of-scope'],['C02','queued'],['C03','queued']]);
 assert.equal(sha(await readFile(f.listPath)),entry.artifact.sha256);
});

test('成组授权使用同一原契约和真实预留额度，未知结果重开后仍须沿原请求核对',async t=>{
 const f=await fixture(t);
 let entry=await f.register(f.batch.items[0],f.listPath,undefined,positions);
 entry=await f.approve(entry,'production',['C02','C03'],2);
 const ref={listEntryId:entry.id,approvalId:entry.review.approval.id};
 const operate=(action,input={})=>f.ok(`${f.production}/${action}`,{...ref,...input});
 await operate('dispatch');
 const {request}=await operate('claim');
 const specs=['C02','C03'].map(componentId=>({componentId,effectsKind:'none',
  visualSpec:{subject:'夹具用实心矩形图标',geometry:'连续四边闭合的矩形边缘',appearance:'浅色不透明主体',
   details:'夹具原始区域内无独立图形',exclusions:'无相邻文字或装饰',completion:'保留可见矩形区域',effects:'无阴影或外发光'},
  fallback:{background:'black',reason:'受控夹具浅色边缘在黑底清晰'}}));
 await operate('initialize',{specs});
 const contract=JSON.parse(await readFile(join(request.outputDirectory,'two-stage-contract.json'),'utf8'));
 assert.equal(contract.confirmation_receipt.confirmation_id,ref.approvalId);
 assert.equal(contract.call_limit,2);
 assert.equal(contract.infrastructure_failure_limit,5);
 assert.deepEqual(contract.rows.map(row=>row['组件英文名']),['return-icon','confirm-icon']);
 assert.deepEqual(contract.component_identities.C01.bbox,[10,4,18,17]);
 const first=await operate('advance');
 assert.equal(first.step.boundary,'generate');
 assert.equal(first.step.componentId,'C02');
 assert.equal(first.step.prepared.frozen_input.tool_options.transparent_background,true);
 const second=await operate('advance');
 assert.equal(second.step.boundary,'reconcile');
 const [page]=(await f.ok(f.production)).pages;
 assert.equal(page.originalCalls.reserved,1);
 assert.equal(page.originalCalls.actual,null);
 assert.equal(page.members.find(row=>row.id==='C02').status,'in-flight');
 assert.equal(page.members.find(row=>row.id==='C02').stages[0].attemptId,first.step.prepared.attempt_id);
 assert.equal(page.members.find(row=>row.id==='C01').status,'out-of-scope');
 const png=Buffer.from(solidPng(22,12,[85,120,150,255]));
 const resultObj={image_url:'data:image/png;base64,'+png.toString('base64')};
 const raw=join(request.inputDirectory,'returns','controlled-return.json');
 await writeFile(raw,JSON.stringify(resultObj));
 const attempt={component_id:'C02',phase:'direct',attempt_id:first.step.prepared.attempt_id};
 const deferred=await operate('defer-infrastructure',{arguments:{...attempt,kind:'connection_error',observed_error:'connection failed'}});
 assert.equal(deferred.step.consecutive_infrastructure_failures,1);
 assert.equal(deferred.step.next_action,'prepare_stage');
 assert.equal(deferred.step.circuit_open,false);
 const [skipped]=(await f.ok(f.production)).pages;
 assert.equal(skipped.members.find(row=>row.id==='C02').status,'unverified');
 assert.equal(skipped.originalCalls.consecutiveInfrastructureFailures,1);
 await operate('accept',{arguments:{...attempt,result_json_path:raw,expected_result_fingerprint:sha(JSON.stringify(resultObj)),
  expected_image_sha256:sha(png),forwarded:true}});
 await operate('reject',{arguments:{...attempt,candidate_sha256:sha(png),reason:'受控检查发现实心边框缺口',
  review:{content_status:'fail',details:'受控测试只验证实际原账本驳回事务'}}});
 assert.equal((await operate('advance')).step.boundary,'first-failure');
 const [stopped]=(await f.ok(f.production)).pages;
 assert.equal(stopped.originalCalls.reserved,1);
 assert.equal(stopped.originalCalls.consecutiveInfrastructureFailures,0);
 assert.equal(stopped.members.find(row=>row.id==='C02').status,'failed');
 assert.equal(stopped.members.find(row=>row.id==='C03').status,'missing');
});

async function completeControlledBatch(f,entry,productionIds){
 const approval={listEntryId:entry.id,approvalId:entry.review.approval.id};
 const operate=(action,input={})=>f.ok(`${f.production}/${action}`,{...approval,...input});
 await operate('dispatch');
 const {request}=await operate('claim');
 const fields=['subject','geometry','appearance','details','exclusions','completion','effects'];
 await operate('initialize',{specs:productionIds.map(componentId=>({componentId,effectsKind:'none',
  visualSpec:Object.fromEntries(fields.map(key=>[key,'受控夹具观察 · '+key])),
  fallback:{background:'black',reason:'用于受控夹具的底色'}}))});
 const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;
 const contract=JSON.parse(await readFile(join(request.outputDirectory,'two-stage-contract.json'),'utf8'));
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 for(const [index,componentId] of productionIds.entries()){
  const {step}=await operate('advance');
  assert.equal(step.componentId,componentId);
  const original={image_url:'data:image/png;base64,'+png.toString('base64')};
  const raw=join(request.inputDirectory,'returns',componentId+'.json');
  await writeFile(raw,JSON.stringify(original));
  const attempt={component_id:componentId,phase:'direct',attempt_id:step.prepared.attempt_id};
  await operate('accept',{arguments:{...attempt,result_json_path:raw,expected_result_fingerprint:sha(JSON.stringify(original)),
   expected_image_sha256:sha(png),forwarded:true}});
  const identity=contract.component_identities[`C0${index+1}`];
  const checks=keys=>Object.fromEntries(keys.map(key=>[key,{status:'pass',observed:'受控夹具只验原账本回接'}]));
  await operate('commit',{arguments:{...attempt,review_note:{schema:'single-component-review-v1',
   identity_review:{status:'pass',reviewer:'受控回归夹具',candidate_sha256:sha(png),identity_sha256:sha(JSON.stringify(normalize(identity))),
    checks:checks(fields),transparency:checks(['light_background','dark_background','holes_edges'])},
   output:{mode:'透明PNG',status:'pass',details:'受控夹具透明边缘'}}}});
 }
 return png;
}

test('批量旧条登记内沿时保留端点疑问，供还原时区分待核对范围',async t=>{
 const f=await fixture(t);
 await writeFile(f.listPath,list.replace('设置图标','经验填充').replace('方形底板','100% 满条').replace('settings-icon','level-fill'));
 const observation={...positions[0],referenceBBox:[5,6,26,16],fillBounds:[5,6,75,16],question:'右端被遮挡，内沿尚未核实'};
 const entry=await f.register(f.batch.items[0],f.listPath,undefined,[observation]);
 assert.equal(entry.review.observations[0].question,observation.question);
});

test('批量旧条仅将按满条规格审核的显式范围用于还原与导出',async t=>{
 const f=await fixture(t),item=f.batch.items[0],layout='/api/batch-workbench/'+f.batch.id+'/layout';
 const rows=list.slice(0,list.indexOf('| C01'))+
  '| C01 | 经验槽 | 包含双排底槽，排除填充。 | 透明PNG | level-track |\n'+
  '| C02 | 经验填充 | 包含左侧红色亮段，排除底槽。 | 透明PNG | level-fill |\n'+
  '| C03 | 血量填充 | 包含 100% 满条，排除底槽。 | 透明PNG | health-fill |\n';
 await writeFile(f.listPath,rows);
 const examples=[
  {...positions[0],referenceBBox:[2,4,78,27],z:0},
  {...positions[1],referenceBBox:[5,6,26,15],z:1},
  {...positions[2],referenceBBox:[54,16,75,25],fillBounds:[5,16,75,25],z:2}];
 const registered=await f.register(item,f.listPath,undefined,examples);
 const ids=['C01','C02','C03'],entry=await f.approve(registered,'production',ids,3,'layout');
 await completeControlledBatch(f,entry,ids);
 const {members}=(await f.ok(f.production)).pages[0];
 await f.ok(f.production+'/review',{listEntryId:entry.id,decisions:members.map(member=>({componentId:member.id,
  artifactId:member.artifacts.find(a=>a.kind==='qualified').id,verdict:'adopt',note:'受控样本核对不同制作范围'}))});
 const [page]=(await f.ok(layout)).pages,route='/api/projects/'+page.projectId;
 const snapshot=await f.ok(layout+'/'+page.itemId+'/versions/'+page.currentVersionId);
 const check=layers=>{
  const [,short,full]=layers;
  assert.deepEqual([short.x,short.y,short.width,short.height],[5,6,21,9]);
  assert.equal(short.clip,undefined);
  assert.deepEqual([full.x,full.y,full.width,full.height],[5,16,70,9]);
  assert.deepEqual(full.clip,{x:49,y:0,width:21,height:9});
  return [short,full];
 };
 check(snapshot.layout.layers);
 const {revision}=await f.ok(route+'/open',{});
 const prepared=await f.ok(route+'/prepare-export',{pageId:page.pageId,revision});
 const result=await f.ok(route+'/finish-export',{exportId:prepared.id,png:(await readFile(f.filePath)).toString('base64'),fonts:[],includeOriginals:true});
 const file=path=>f.ok(route+'/exports/'+result.id+'/'+path);
 const [short,full]=check((await file('layout.json')).layers);
 for(const [layer,width] of [[short,21],[full,70]]){
  const design=await file(layer.asset);
  assert.deepEqual(pngSize(design),{width,height:9});
  assert.ok(samplePng(design,width,9).some((value,index)=>index%4===3&&value>0));
 }
});

test('批量共用实例跟随各自层序和尺寸，保存单次调整后可重开原稿',async t=>{
 const f=await fixture(t),item=f.batch.items[0],layout='/api/batch-workbench/'+f.batch.id+'/layout';
 const examples=[
  {...positions[0],z:1,repeatBoxes:[[39,4,51,18]],instanceDetails:[{z:1},{z:4}]},
  {...positions[1],z:3,referenceBBox:[40,6,50,16],repeatBoxes:[]},
  {...positions[2],z:2,instanceDetails:[{owner:'settings-icon',ownerInstance:0}],referenceBBox:[6,2,11,7]}];
 const registered=await f.register(item,f.listPath,undefined,examples);
 assert.deepEqual(registered.review.observations[0].instanceDetails,examples[0].instanceDetails);
 const ids=examples.map(item=>item.componentId);
 const entry=await f.approve(registered,'production',ids,3,'layout');
 await completeControlledBatch(f,entry,ids);
 const {members}=(await f.ok(f.production)).pages[0];
 assert.equal(members.length,3);
 await f.ok(f.production+'/review',{listEntryId:entry.id,decisions:members.map(member=>({componentId:member.id,
  artifactId:member.artifacts.find(a=>a.kind==='qualified').id,verdict:'adopt',note:'受控用例采用同一 PNG 的独立成员'}))});
 const [page]=(await f.ok(layout)).pages,route='/api/projects/'+page.projectId;
 const load=versionId=>f.ok(layout+'/'+page.itemId+'/versions/'+versionId);
 const snapshot=await load(page.currentVersionId);
 const layers=snapshot.layout.layers;
 assert.deepEqual(layers.map(l=>[l.restorationMember.id,l.x,l.width,l.effectiveVisible]),
  [['C01',0,8,true],['C03',6,5,true],['C02',40,10,true],['C01',39,12,true]]);
 assert.equal(layers[0].versionId,layers[3].versionId);
 assert.notEqual(layers[0].versionId,layers[1].versionId);
 assert.equal(layers[1].restorationMember.owner,'settings-icon');
 assert.equal(layers[1].restorationMember.ownerInstance,0);
 assert.equal(snapshot.assets.length,3);
 await f.ok(route+'/open',{});
 await f.ok(route+'/transform',{pageId:page.pageId,instanceId:layers[3].id,changes:{x:57}});
 const saved=await f.ok(route+'/save',{});
 const next=await f.ok(layout+'/save',{itemId:page.itemId,projectId:page.projectId,pageId:page.pageId,revision:saved.revision});
 const current=await load(next.pages[0].currentVersionId);
 assert.deepEqual(current.layout.layers.map(l=>l.x),[0,6,40,57]);
 assert.deepEqual(current.layout.layers.map(l=>l.versionId),layers.map(l=>l.versionId));
 assert.deepEqual((await load(page.currentVersionId)).layout.layers,layers);
});

test('工程画布成组冻结原审核 PNG，原生确认后按原字节完成一次零额复用',async t=>{
 const f=await fixture(t),item=f.batch.items[0];
 let entry=await f.register(item,f.listPath,undefined,positions);
 const componentIds=['C02','C03'],productionIds=['C01',...componentIds];
 entry=await f.approve(entry,'production',productionIds,3);
 const png=await completeControlledBatch(f,entry,productionIds);
 const canvas=await f.ok('/api/canvas/single-image',{operationId:randomUUID(),filePath:f.filePath,createProject:true});
 const {projectId,pageId}=canvas,observation='/api/canvas/component-observation';
 const prepared=await f.ok(observation+'/prepare',{projectId,pageId});
 const ordinaryTexts=[
  {content:'正在载入',classification:'fixed',purpose:'进度提示',referenceBBox:[4,32,33,42],evidence:'夹具文字观察',z:3,
   style:{fontFamily:'serif',fontSize:12,color:'#a45124',textAlign:'center',fontWeight:700}},
  {content:'37%',classification:'variable',purpose:'载入进度动态值',referenceBBox:[40,32,62,42],evidence:'夹具数值观察',z:4,
   style:{fontFamily:'monospace',fontSize:14,color:'#174526',textAlign:'right',fontWeight:900}}
 ];
 const overlapping=[{...positions[0],z:1},{...positions[1],referenceBBox:[2,4,18,17],instanceDetails:[{presentation:{grayscale:1},interactable:true}]},{...positions[2],z:2}];
 const {revisionId}=await f.ok(observation+'/publish',{target:prepared.target,listPath:f.listPath,listSha256:sha(list),
  observations:overlapping.map(box=>({...box,includes:'图标底板',excludes:'相邻图标'})),ordinaryTexts});
 const legacy=`/api/batch-workbench/${f.batch.id}/project-canvas-reuse`;
 const {target:{sourceVersionId}}=prepared;
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId});
 const editor=await openEditorPage({origin:url.href});t.after(()=>editor.dispose());
 await editor.click('#canvas-component-observations');
 const beforeReuse=await f.ok(f.production);
 const approvedPng=beforeReuse.pages[0].members.map(member=>member.artifacts.find(asset=>asset.kind==='qualified'));
 const unselected=editor.$('#canvas-observation-member-C01');unselected.checked=false;unselected.onchange();
 const intent=editor.$('#canvas-observation-intent');intent.value='reuse';await intent.onchange();
 assert.match(editor.$('#canvas-observation-scope').textContent,/C02 返回图标.*C03 确认图标.*新增生图 0 次/);
 assert.equal(editor.$('#canvas-observation-confirm').disabled,false,editor.$('#canvas-observation-confirm-status').textContent);
 const selectedPng=editor.$('#canvas-observation-reuse-versions');
 assert.ok(selectedPng&&!selectedPng.hidden,'复用前可展开核对选中成员的具体 PNG 版本');
 assert.deepEqual(selectedPng.querySelectorAll('code').map(node=>node.textContent),approvedPng.slice(1).map(asset=>asset.id));
 const {choices:[basis]}=await f.ok(observation+'/reuse-choices?'+new URLSearchParams({projectId,pageId,sourceVersionId,componentRevision:revisionId}));
 const stale=await f.api(observation+'/confirm',{projectId,pageId,sourceVersionId,componentRevision:revisionId,
  sourceSha256:prepared.source.sha256,listSha256:sha(list),observationVersion:(await f.ok(observation+'/prepare',{projectId,pageId})).list.observationVersion,
  componentIds,intent:'reuse',callLimit:0,reuse:{...basis,assets:basis.assets.map(asset=>asset.componentId==='C02'?{...asset,artifactId:approvedPng[2].id}:asset)}});
 assert.equal(stale.status,409);
 assert.match(stale.value.error,/审核 PNG 已变化/);
 assert.deepEqual((await f.ok(observation+'/prepare',{projectId,pageId})).list.approvals,[]);
 await editor.click('#canvas-observation-confirm');
 const {list:updated}=await f.ok(observation+'/prepare',{projectId,pageId});
 const [frozen]=updated.approvals;
 assert.ok(frozen,editor.$('#canvas-observation-confirm-status').textContent);
 const {reuseId}=frozen;
 assert.ok(reuseId,editor.$('#canvas-observation-confirm-status').textContent);
 assert.deepEqual(frozen.componentIds,componentIds);
 assert.equal(frozen.callLimit,0);
 assert.equal(frozen.listEntryId,revisionId);
 assert.equal(frozen.assets.find(a=>a.componentId==='C02').artifactId,approvedPng[1].id);
 assert.equal(frozen.assets.find(a=>a.componentId==='C02').sha256,sha(png));
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 assert.equal((await f.ok(chat)).requests.length,0);
 const oldClientScope={projectId,pageId},scope={...oldClientScope,reuseId};
 const oldClientUrl=legacy+'?'+new URLSearchParams(oldClientScope);
 const view=await f.ok(legacy+'?'+new URLSearchParams(scope));
 assert.deepEqual(view.assets.map(({componentId,sha256})=>[componentId,sha256]),componentIds.map(id=>[id,sha(png)]));
 assert.equal(view.target.revisionId,revisionId);
 assert.equal(editor.$('#canvas-observation-reuse').hidden,false);
 await editor.click('#canvas-observation-reuse');
 assert.equal(editor.$('#project-canvas-reuse').parentElement,editor.$('#canvas-observation-reuse-area'));
 assert.equal(editor.$('#canvas-component-review').open,true);
 const pendingView=editor.$('#project-canvas-reuse-results');
 assert.match(pendingView.children[0].textContent,/C02 返回图标.*C03 确认图标.*新增生图 0 次.*待确认/);
 assert.ok(pendingView.querySelectorAll('code').some(node=>node.textContent.includes(sha(png))));
 assert.ok(pendingView.querySelectorAll('code').some(node=>node.textContent.includes(sha(list))));
 assert.ok(pendingView.querySelectorAll('code').some(node=>node.textContent.includes(prepared.source.sha256)));
 const copy=pendingView.querySelectorAll('button').find(button=>button.textContent==='复制打开指令');
 await copy.onclick();
 const instruction=pendingView.querySelector('input').value;
 assert.ok(instruction.includes(reuseId));
 assert.equal(new URL(instruction.split(' ')[2]).searchParams.get('componentRevision'),revisionId);
 await editor.click('#project-canvas-reuse-close');
 assert.equal(editor.document.activeElement.id,'canvas-observation-reuse');
 assert.ok(editor.$('#canvas-observation-reuse-area').hidden);
 assert.ok(!editor.$('#canvas-component-review').contains(editor.$('#project-canvas-reuse')));
 const config=join(f.root,'project-reuse-plugin.json');
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const {stdout}=await exec(process.execPath,[pluginEntry,'--canvas-config',config,'--call',JSON.stringify({
  name:'layerscene_open_project_canvas_reuse',arguments:{canvasUrl:url.href,batchId:f.batch.id,reuseId}
 })],{windowsHide:true});
 assert.deepEqual(JSON.parse(stdout).projectReuse,view);
 assert.deepEqual(await f.ok(oldClientUrl),view);
 assert.equal((await f.api(legacy+'/confirm',{...scope,reuseId:randomUUID()})).status,404);
 assert.equal((await f.api(legacy+'/confirm',{...scope,pageId:randomUUID()})).status,404);
 const results=await Promise.all([f.ok(legacy+'/confirm',oldClientScope),f.ok(legacy+'/confirm',oldClientScope)]);
 assert.equal(results.filter(result=>result.dispatch).length,1);
 const issued=results.find(result=>result.dispatch);
 const {requestId,authorization}=issued.dispatch;
 await f.ok(chat+'/receipt',{requestId,authorization,stage:'started'});
 const adoption=await f.ok(f.production+'/claim',{listEntryId:entry.id,approvalId:issued.receipt.approvalId,requestId,authorization});
 assert.deepEqual(adoption.reused.map(({sha256})=>sha256),[sha(png),sha(png)]);
 await f.ok(chat+'/receipt',{requestId,authorization,stage:'completed'});
 const reopened=await f.ok(legacy+'?'+new URLSearchParams(scope));
 assert.equal(reopened.receipt.status,'completed');
 assert.equal(reopened.callLimit,0);
 assert.deepEqual(reopened.receipt.evidence.assetSha256,[sha(png),sha(png)]);
 assert.deepEqual(await f.ok(oldClientUrl),reopened);
 const afterReuse=await f.ok(f.production);
 assert.deepEqual(afterReuse.requests.filter(item=>item.scope.intent==='production'),beforeReuse.requests);
 assert.equal(reopened.receipt.evidence.kind,'reused-component-png');
 assert.deepEqual(afterReuse.pages[0].members.map(member=>member.stages),beforeReuse.pages[0].members.map(member=>member.stages));
 assert.deepEqual(afterReuse.pages[0].members.map(member=>member.artifacts.find(asset=>asset.kind==='qualified').id),
  approvedPng.map(asset=>asset.id));
 const secondCanvas=new URL(url);secondCanvas.searchParams.set('canvas',randomUUID());
 const newEditor=await openEditorPage({origin:secondCanvas.href});
 t.after(()=>newEditor.dispose());
 await newEditor.click('#task-recovery-button');
 const receiptLink=newEditor.$('#task-recovery-reuse-'+requestId);
 assert.ok(receiptLink,'另一画布能从当前界面的任务记录打开同一复用回执');
 await newEditor.click('#task-recovery-reuse-'+requestId);
 const receiptText=newEditor.$('#project-canvas-reuse-results').children[0].textContent;
 assert.ok(receiptText.includes(requestId));
 assert.match(receiptText,/新增生图 0 次.*已复用/);
 await newEditor.click('#project-canvas-reuse-close');
 await newEditor.click('#canvas-component-observations');
 await newEditor.click('#canvas-observation-reuse');
 assert.equal(newEditor.$('#project-canvas-reuse-results').children[0].textContent,receiptText);
 await newEditor.click('#project-canvas-reuse-refresh');
 assert.equal(newEditor.$('#project-canvas-reuse-results').children[0].textContent,receiptText);
 assert.equal((await f.ok(chat)).requests.length,1);
 const target={projectId,pageId,sourceVersionId,componentRevision:revisionId};
 const restoration='/api/canvas/component-restoration',reviewUrl=restoration+'/state?'+new URLSearchParams(target);
 const {members}=await f.ok(reviewUrl);
 assert.equal(members.find(member=>member.id==='C01').status,'reviewed');
 for(const id of componentIds){
  const member=members.find(member=>member.id===id);
  assert.equal(member.status,'adopted');
  assert.equal(member.adopted.requestId,requestId);
  assert.equal(member.adopted.sha256,sha(png));
  assert.deepEqual(await f.ok(member.adopted.imageUrl),png);
 }
 assert.match((await f.ok(reviewUrl)).restoration.issues.find(issue=>issue.componentId==='C01').reason,/复用/);
 await editor.click('#canvas-production-refresh');
 const pngCard=editor.$('#canvas-observation-row-C02');
 assert.equal(pngCard.querySelector('.canvas-production-status').textContent,'已审核 · 本页已采用');
 assert.ok(pngCard.querySelector('.canvas-asset-original img')||pngCard.querySelector('.canvas-asset-original')?.querySelector('img'));
 const backdrop=editor.$('#canvas-component-backdrop');
 backdrop.value='light';backdrop.onchange();
 assert.equal(editor.$('#canvas-component-review').dataset.backdrop,'light');

 const remaining=await f.ok(observation+'/prepare',target);
 const {choices:[choice]}=await f.ok(observation+'/reuse-choices?'+new URLSearchParams(target));
 await f.ok(observation+'/confirm',{...target,sourceSha256:remaining.source.sha256,
  listSha256:remaining.list.listSha256,observationVersion:remaining.list.observationVersion,
  componentIds:['C01'],intent:'reuse',reuse:choice,callLimit:0});
 const {list:{approvals}}=await f.ok(observation+'/prepare',target);
 const secondScope={...scope,reuseId:approvals.at(-1).reuseId};
 assert.equal((await f.api(oldClientUrl)).status,409);
 const ambiguous=await f.api(legacy+'/confirm',oldClientScope);
 assert.equal(ambiguous.status,409);
 assert.match(ambiguous.value.error,/多个.*范围/);
 assert.equal((await f.ok(chat)).requests.length,1);
 const originalRegistration=await f.ok(legacy,{projectId,pageId,sourceVersionId,listEntryId:entry.id,componentIds:['C02']});
 assert.deepEqual((await f.ok(oldClientUrl)).assets,originalRegistration.assets);
 assert.equal((await f.ok(oldClientUrl)).reuseId,undefined);
 const second=await f.ok(legacy+'/confirm',secondScope);
 const {requestId:secondRequestId,authorization:secondAuthorization}=second.dispatch;
 const secondReceipt={requestId:secondRequestId,authorization:secondAuthorization};
 await f.ok(chat+'/receipt',{...secondReceipt,stage:'started'});
 await f.ok(f.production+'/claim',{...secondReceipt,listEntryId:entry.id,approvalId:second.receipt.approvalId});
 await f.ok(chat+'/receipt',{...secondReceipt,stage:'completed'});
 const pending=await f.ok(reviewUrl);
 assert.equal(pending.restoration.status,'missing');
 assert.match(pending.restoration.issues.find(issue=>issue.componentId==='C02')?.reason??'',/层序待核对/);
 await editor.click('#canvas-observation-select-C02');
 editor.$('#canvas-observation-layer-order').value='0';
 await editor.click('#canvas-observation-save-position');
 const {restoration:proposal}=await f.ok(reviewUrl);
 assert.equal(proposal.status,'ready');
 const projectPath='/api/projects/'+projectId,original=await f.ok(projectPath);
 const input={...target,revision:original.revision,versionId:proposal.versionId};
 await editor.click('#canvas-production-refresh');
 assert.equal(editor.$('#canvas-restoration-generate').hidden,false);
 await Promise.all([editor.click('#canvas-restoration-generate'),f.ok(restoration+'/generate',input)]);
 assert.equal(editor.$('#canvas-component-review').hidden,true);
 assert.equal(editor.$('#canvas-version').textContent,'分层还原稿');
 assert.equal(editor.$('#canvas-edit-toggle').hidden,false);
 assert.equal(editor.document.activeElement.id,'canvas-edit-toggle');
 await editor.click('#canvas-edit-toggle');
 assert.equal(editor.$('#canvas-layer-tools').hidden,false);
 assert.equal(editor.$('#layer-properties').hidden,false);
 await editor.click('#canvas-edit-return');
 assert.equal(editor.$('#canvas-version').textContent,'分层还原稿');
 assert.equal(editor.document.activeElement.id,'canvas-edit-toggle');
 const generated=await f.ok(projectPath);
 const replayed=await f.ok(restoration+'/generate',input);
 assert.equal(generated.revision,replayed.project.revision);
 const generatedPage=generated.pages.find(page=>page.id===pageId);
 assert.deepEqual(generatedPage.instances.map(layer=>[layer.name,layer.type,layer.role,layer.x]),[
  ['返回图标','image',undefined,2],['设置图标','image',undefined,0],['确认图标','image',undefined,20],
  ['正在载入','text','ordinary',4],['37%','text','value',40]
 ]);
 assert.deepEqual(replayed.project.pages.find(page=>page.id===pageId).instances,generatedPage.instances);
 const imageLayers=generatedPage.instances.filter(layer=>layer.type==='image');
 assert.equal(imageLayers[0].presentation.grayscale,1);
 assert.equal(imageLayers[0].interactable,true);
 assert.equal(new Set(imageLayers.map(layer=>layer.componentId)).size,3);
 assert.equal(new Set(imageLayers.map(layer=>layer.versionId)).size,3);
 assert.equal((await f.ok(reviewUrl)).restoration.versions.length,1);
 const savedComponent=await f.ok(projectPath+'/assets/'+generatedPage.instances[0].versionId);
 assert.deepEqual(pngCoverage(savedComponent),{width:144,height:80,alphaBounds:[0,0,144,80]});
 assert.ok(imageLayers.every(layer=>Number.isInteger(layer.width)&&Number.isInteger(layer.height)));
 const projectReview=projectPath+'/pages/'+pageId+'/restoration';
 const {currentVersionId}=await f.ok(projectReview);
 const generatedReview=await f.ok(projectReview+'/versions/'+currentVersionId);
 assert.equal(generatedReview.version.generated.id,proposal.versionId);
 assert.deepEqual(generatedReview.version.missing,[]);
 assert.deepEqual(generatedReview.layout.layers.filter(layer=>layer.type==='image').map(layer=>
  [layer.restorationMember.key,layer.componentDefinition.englishName]),[
   ['return-icon','return-icon'],['settings-icon','settings-icon'],['confirm-icon','confirm-icon']
  ]);
 const artCandidate=await f.ok(projectReview+'/art-revisions',{versionId:currentVersionId,instanceId:imageLayers[0].id,
  fileName:'返回图标改稿.png',png:solidPng(16,12,19).toString('base64')});
 assert.deepEqual(artCandidate.references.map(reference=>reference.instanceId),[imageLayers[0].id]);
 assert.deepEqual(generatedReview.layout.layers.filter(layer=>layer.type==='text').map(layer=>[layer.content,layer.role]),
  [['正在载入','ordinary'],['37%','value']]);
 assert.deepEqual(generatedReview.layout.layers.filter(layer=>layer.type==='text').map(layer=>
  [layer.z,layer.style.fontFamily,layer.style.fontSize,layer.style.color,layer.style.textAlign,layer.style.fontWeight]),[
  [3,'serif',12,'#a45124','center',700],[4,'monospace',14,'#174526','right',900]
 ]);
 assert.deepEqual(await f.ok(generatedReview.assets[0].url),savedComponent);
 const adaptation=await f.ok(projectReview+'/versions/'+currentVersionId+'/adaptation'),previews=[];
 for(const view of adaptation.viewports)previews.push(await f.ok(projectReview+'/adaptation/preview',{
  versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,viewportId:view.id,
  png:solidPng(view.width,view.height,12).toString('base64')}));
 const fonts=generatedReview.layout.layers.filter(layer=>layer.type==='text').map(({id,style:{fontFamily}})=>({
  instanceId:id,fontFamily,available:true}));
 const confirmInput={versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,previews};
 const confirmation=await f.ok(projectReview+'/adaptation/confirm',confirmInput);
 const delivery=projectPath+'/delivery',plan=await f.ok(delivery),directory=join(f.root,'工程正式交付');
 await mkdir(directory);
 const deliveryRequest={directory,mode:'all',formalOnly:true,planDigest:plan.planDigest,selected:[{
  itemId:pageId,versionId:currentVersionId,reviewDigest:adaptation.reviewDigest,confirmationId:confirmation.id}]};
 const address=new URL(f.origin);address.search=new URLSearchParams({canvas:randomUUID(),projectId,pageId});
 const deliveryConfig=join(f.root,'delivery-plugin.json');
 await writeFile(deliveryConfig,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const chatDelivery=(action,args={})=>canvasTool(deliveryConfig,{action,canvasUrl:address.href,...args});
 const pendingScope=await chatDelivery('prepare');
 assert.equal(pendingScope.status,'pending');
 assert.equal(pendingScope.items[0].name,generatedPage.name);
 assert.equal(pendingScope.originalPageUrl,address.href);
 const pendingFont=await chatDelivery('prepare',{mode:'all'});
 assert.equal(pendingFont.status,'pending');
 assert.match(pendingFont.items[0].issues.join(''),/字体/);
 assert.equal(pendingFont.scope,undefined);
 assert.equal((await f.ok(projectReview+'/adaptation/confirm',{...confirmInput,fonts})).id,confirmation.id);
 const preparedDelivery=await chatDelivery('prepare',{mode:'all'});
 assert.equal(preparedDelivery.status,'ready');
 assert.equal(preparedDelivery.scope.planDigest,plan.planDigest);
 assert.deepEqual(preparedDelivery.scope.selected,deliveryRequest.selected);
 await t.test('原工程签发的交付范围沿用同一聊天交付编号',async()=>{
  const {mode,planDigest,selected}=preparedDelivery.scope;
  const scope=await f.ok(delivery+'/scope',{mode,planDigest,selected});
  assert.deepEqual(scope,preparedDelivery.scope);
  const plain=await chatDelivery('prepare',{mode:'all',includeProject:false});
  assert.equal(plain.scope.includeProject,false);
  assert.notEqual(plain.scope.deliveryId,scope.deliveryId);
 });
 const liveReceiptPage=await openEditorPage({origin:address.href,projectId});
 t.after(()=>liveReceiptPage.dispose());
 await liveReceiptPage.waitFor(()=>!liveReceiptPage.$('#canvas-project-delivery-actions').hidden,'交付前画布已核对');
 assert.equal(liveReceiptPage.$('#canvas-delivery-receipts').hidden,true);
 await liveReceiptPage.click('#fit-button');
 const beforeChat=(await f.ok(projectPath)).revision;
 const shipped=await chatDelivery('submit',{scope:preparedDelivery.scope,directory,confirmed:true});
 assert.equal(shipped.status,'completed');
 assert.equal(shipped.deliveryId,preparedDelivery.scope.deliveryId);
 await t.test('已打开的原页收到聊天交付回执，并保持焦点和工程版本',async()=>{
  await liveReceiptPage.poll();
  assert.equal(liveReceiptPage.document.activeElement?.id,'fit-button');
  assert.equal((await f.ok(projectPath)).revision,beforeChat);
  await liveReceiptPage.click('#canvas-version-more');
  await liveReceiptPage.click('#canvas-version-delivery');
  assert.equal(liveReceiptPage.$('#canvas-delivery-receipts').hidden,false);
  await liveReceiptPage.click('#canvas-delivery-receipts');
  assert.match(liveReceiptPage.$('#project-delivery-result').querySelector('h3').textContent,new RegExp(shipped.deliveryId));
 });
 const shipment=await f.ok(delivery,deliveryRequest);
 assert.equal(shipment.deliveryId,shipped.deliveryId);
 assert.equal(shipment.art.sha256,shipped.receipt.art.sha256);
 assert.equal(shipment.program.sha256,shipped.receipt.program.sha256);
 assert.deepEqual((await chatDelivery('state',{deliveryId:shipped.deliveryId})).receipt,shipped.receipt);
 const fromAnotherChat=new URL(address);
 fromAnotherChat.searchParams.set('canvas',randomUUID());
 const repeated=await canvasTool(deliveryConfig,{action:'submit',canvasUrl:fromAnotherChat.href,
  directory:f.root,scope:preparedDelivery.scope,confirmed:true});
 assert.deepEqual(repeated.receipt,shipped.receipt);
 const reviewFromReceipt=await canvasTool(deliveryConfig,{canvasUrl:shipped.url,screenReview:true},'layerscene_canvas_context');
 const reviewAddress=new URL(reviewFromReceipt.screenReviewUrl);
 assert.equal(reviewAddress.searchParams.get('pageId'),pageId);
 assert.equal(reviewAddress.searchParams.has('deliveryReceipt'),false);
 assert.equal(reviewAddress.searchParams.get('screenReview'),'1');
 assert.deepEqual(await f.ok(delivery,{...deliveryRequest,directory:f.root}),shipment);
 const {receipts:[reopenedReceipt]}=await f.ok(delivery+'/receipts?pageId='+pageId);
 assert.equal(reopenedReceipt.deliveryId,shipment.deliveryId);
 assert.equal(reopenedReceipt.formal,true);
 assert.equal(reopenedReceipt.pages[0].confirmationId,confirmation.id);
 const fullReceipt=await f.ok(delivery+'/receipts/'+shipment.deliveryId);
 assert.equal(fullReceipt.art.sha256,shipment.art.sha256);
 assert.equal(fullReceipt.program.sha256,shipment.program.sha256);
 assert.ok(fullReceipt.art.files.some(file=>file.path.endsWith('/project.layerscene.json')));
 assert.ok(fullReceipt.program.files.some(file=>file.path.endsWith('/adaptation.json')));
 await t.test('备份和恢复副本保全正式回执及清单摘要，原目录的双包单独核对',async()=>{
  const archive=await f.ok(projectPath+'/backup',{});
  const receiptPath='.project-deliveries/'+shipment.deliveryId+'.json';
  assert.ok(archive.files.some(file=>file.path===receiptPath),'完整备份保留原交付回执');
  assert.ok(!archive.files.some(file=>file.aliases.includes(join(shipment.directory,'manifest.json'))),'外部交付文件需单独保全');
  const forged=structuredClone(archive),record=forged.files.find(file=>file.path===receiptPath);
  const wrongOwner={...JSON.parse(Buffer.from(record.base64,'base64')),projectId:randomUUID()};
  const wrongBytes=Buffer.from(JSON.stringify(wrongOwner));
  Object.assign(record,{base64:wrongBytes.toString('base64'),sha256:sha(wrongBytes),size:wrongBytes.length});
  delete forged.digest;forged.digest=sha(JSON.stringify(forged));
  const rejected=await f.api('/api/project-import',{archive:forged});
  assert.equal(rejected.status,400);
  assert.match(rejected.value.error,/交付回执的原工程/);
  const {status,value}=await f.api('/api/project-import',{archive});
  assert.equal(status,201,JSON.stringify(value));
  const copy='/api/projects/'+value.project.id+'/delivery';
  const {receipts}=await f.ok(copy+'/receipts?pageId='+pageId);
  const [restored]=receipts;
  assert.equal(restored.projectId,value.project.id);
  assert.equal(restored.sourceProjectId,projectId);
  assert.equal(restored.deliveryId,shipment.deliveryId);
  assert.equal(restored.availability,'available');
  assert.deepEqual(restored.pages,shipment.pages);
  assert.deepEqual([restored.art.sha256,restored.program.sha256],[shipment.art.sha256,shipment.program.sha256]);
  const details=await f.ok(copy+'/receipts/'+shipment.deliveryId);
  assert.deepEqual(details.art.files,fullReceipt.art.files);
  assert.deepEqual(details.program.files,fullReceipt.program.files);
  assert.deepEqual(await f.ok(copy+'/open',{deliveryId:restored.deliveryId,package:'directory'}),{directory:shipment.directory});
  assert.equal(f.openedDirectories.pop(),shipment.directory);
  const {origin,server}=await startTestServer(()=>createEditorServer({root:join(f.root,'projects')}));
  try{
   const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
   const response=await fetch(origin+copy+'/receipts/'+shipment.deliveryId,{headers:{'X-LayerScene-Token':token}});
   const reopened=await response.json();
   assert.equal(response.status,200,JSON.stringify(reopened));
   assert.deepEqual(reopened,details);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 });
 const originalPage=await openEditorPage({origin:shipped.url,projectId});
 t.after(()=>originalPage.dispose());
 await originalPage.waitFor(()=>!originalPage.$('#canvas-project-delivery-actions').hidden,'正式双包当前步骤');
 assert.equal(originalPage.$('#canvas-adaptation-recheck').hidden,false);
 await originalPage.waitFor(()=>originalPage.$('#project-delivery-result').querySelector('h3'),'原页交付回执直达');
 assert.equal(originalPage.$('#project-delivery').open,true);
 assert.equal(originalPage.$('#project-delivery-title').textContent,'当前界面交付回执');
 assert.match(originalPage.$('#project-delivery-result').querySelector('h3').textContent,new RegExp(shipment.deliveryId));
 const actions=originalPage.$('#project-delivery-result').querySelector('.delivery-package-actions').children;
 for(const action of actions)await action.onclick();
 assert.deepEqual(f.openedDirectories,[shipment.art.directory,shipment.program.directory,shipment.shared.directory,shipment.directory]);
 await originalPage.click('#project-delivery-close');
 assert.equal(originalPage.document.activeElement,originalPage.$('#canvas-version-more'));
 await originalPage.click('#canvas-version-more');
 await originalPage.click('#canvas-version-delivery');
 assert.equal(sha(await f.ok(originalPage.$('#canvas-version-image').querySelector('img').src)),previews.find(view=>view.viewportId==='design').sha256);
 await originalPage.click('#canvas-version-list-close');
 const moved=join(f.root,'独立收件目录');
 await cp(shipment.directory,moved,{recursive:true});
 const readJson=async(path)=>JSON.parse(await readFile(join(moved,path),'utf8'));
 const art=await readJson(shipment.art.path),program=await readJson(shipment.program.path);
 assert.equal(art.mode,'all');
 assert.equal(program.mode,'all');
 assert.deepEqual(art.excluded,[]);
 assert.equal(art.pages[0].versionId,program.pages[0].versionId);
 assert.equal(art.pages[0].confirmation.id,program.pages[0].confirmationId);
 const artRoot=join(moved,'美术交付'),programRoot=join(moved,'程序交付');
 const programLayout=JSON.parse(await readFile(join(programRoot,program.pages[0].layout.path),'utf8'));
 assert.deepEqual(programLayout.layers.filter(layer=>layer.type==='image').map(layer=>
  [layer.restorationMember.key,layer.componentDefinition.englishName]),[
   ['return-icon','return-icon'],['settings-icon','settings-icon'],['confirm-icon','confirm-icon']
  ]);
 const artPage=JSON.parse(await readFile(join(artRoot,art.pages[0].manifest.path),'utf8'));
 const artPageRoot=join(artRoot,art.pages[0].directory);
 assert.equal(await readFile(join(artPageRoot,artPage.list.path),'utf8'),list);
 for(const [root,files] of [[artPageRoot,artPage.files],[programRoot,program.files]])
  for(const {path,sha256} of files)assert.equal(sha(await readFile(join(root,path))),sha256);
 const {project:editable}=await f.api('/api/project-import',{archive:JSON.parse(
  await readFile(join(artRoot,art.pages[0].projectPath),'utf8'))}).then(({status,value})=>{assert.equal(status,201);return value;});
 const edit='/api/projects/'+editable.id,[picture,,,ordinary,dynamic]=editable.pages[0].instances;
 await f.ok(edit+'/transform',{pageId,instanceId:picture.id,changes:{x:12}});
 await f.ok(edit+'/text/'+ordinary.id,{pageId,content:'载入中的界面'});
 await f.ok(edit+'/text/'+dynamic.id,{pageId,content:'64%'});
 await f.ok(edit+'/save',{});
 const reopenedPage=(await f.ok(edit+'/open',{})).pages[0];
 assert.deepEqual([reopenedPage.instances[0].x,reopenedPage.instances[3].content,reopenedPage.instances[4].content],
  [12,'载入中的界面','64%']);
 const partialBefore=await chatDelivery('prepare',{mode:'partial',pageIds:[pageId]});
 assert.equal(partialBefore.status,'ready');
 const withExtra=await f.ok(projectPath+'/pages',{operationId:randomUUID(),name:'新增待完成页',width:144,height:80});
 const extraId=withExtra.pages.at(-1).id;
 const unready=await chatDelivery('prepare',{mode:'partial',pageIds:[pageId,extraId]});
 assert.equal(unready.status,'pending');
 assert.equal(unready.items.find(item=>item.itemId===extraId).included,true);
 assert.equal(unready.scope,undefined);
 const staleScope=await chatDelivery('submit',{scope:partialBefore.scope,directory,confirmed:true});
 assert.equal(staleScope.status,'pending');
 assert.match(staleScope.message,/已变化/);
 assert.equal((await chatDelivery('state',{deliveryId:partialBefore.scope.deliveryId})).status,'unknown');
 const partialNow=await chatDelivery('prepare',{mode:'partial',pageIds:[pageId]});
 assert.equal(partialNow.status,'ready');
 assert.deepEqual(partialNow.items.map(({itemId,included})=>[itemId,included]),[[pageId,true],[extraId,false]]);
 const manual=await f.ok(restoration+'/select',{...input,revision:withExtra.revision,versionId:'manual'});
 assert.deepEqual(manual.project.pages.find(page=>page.id===pageId).instances,original.pages.find(page=>page.id===pageId).instances);
 const reselection=await f.ok(restoration+'/select',{...input,revision:manual.project.revision});
 assert.deepEqual(reselection.project.pages.find(page=>page.id===pageId).instances,generatedPage.instances);
 const storage=new Map();
 const reviewedEditor=await openEditorPage({origin:address.href,projectId,storage});
 t.after(()=>reviewedEditor.dispose());
 await reviewedEditor.click('#canvas-edit-toggle');
 await reviewedEditor.click('.instance[data-id="'+imageLayers[0].id+'"]');
 const properties=reviewedEditor.$('#properties-form');
 properties.elements.x.value='7';
 properties.elements.width.value='11.6';
 await properties.onsubmit({target:properties,preventDefault(){}});
 const ordinaryId=generatedPage.instances.find(layer=>layer.role==='ordinary').id;
 await reviewedEditor.click('.instance[data-id="'+ordinaryId+'"]');
 const text=reviewedEditor.$('#text-form');
 text.elements.content.value='准备进入战斗';
 await text.onsubmit({target:text,preventDefault(){}});
 await reviewedEditor.waitFor(()=>/未保存的编辑/.test(reviewedEditor.$('#canvas-layout-review-message').textContent),'原页提示保存后复核');
 await reviewedEditor.click('#save-button');
 await reviewedEditor.waitFor(()=>!reviewedEditor.$('#canvas-layout-review').hidden&&
  /布局、素材或适配依据已变化/.test(reviewedEditor.$('#canvas-layout-review-message').textContent),'保存后显示当前版次待复核');
 const savedReview=await f.ok(projectReview);
 assert.notEqual(savedReview.currentVersionId,currentVersionId);
 assert.equal(savedReview.needsSave,false);
 assert.equal(savedReview.adaptation.status,'needs-review');
 await f.ok(projectPath+'/open',{});
 const reopenedEditor=await openEditorPage({origin:address.href,projectId,storage});
 t.after(()=>reopenedEditor.dispose());
 assert.equal(reopenedEditor.$('#image-version-canvas').hidden,false);
 await reopenedEditor.click('#canvas-edit-toggle');
 assert.equal(reopenedEditor.$('#canvas-version').textContent,'分层还原稿');
 assert.equal(reopenedEditor.$('#canvas-layer-tools').hidden,false);
 assert.equal(reopenedEditor.$('#layer-properties').hidden,false);
 assert.match(reopenedEditor.$('.instance[data-id="'+ordinaryId+'"]').className,/\bselected\b/);
 const reopenedImage=reopenedEditor.$('.instance[data-id="'+imageLayers[0].id+'"]');
 assert.equal(reopenedImage.style.left,'7px');
 assert.equal(reopenedImage.style.width,'12px');
 assert.equal(reopenedEditor.$('#text-form').elements.content.value,'准备进入战斗');
 const originalConfirmation=await f.ok(legacy+'/confirm',oldClientScope);
 assert.ok(originalConfirmation.dispatch);
 assert.deepEqual(originalConfirmation.assets.map(asset=>asset.componentId),['C02']);
});

const archive=process.env.LAYERSCENE_TEST_COMPONENT_ARCHIVE;
async function checkRestoredButton(root,asset,bytes){
 const original=join(archive,'settings-confirm切图','settings-save-button.png');
 assert.equal(sha(await readFile(original)),'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 assert.equal(sha(bytes),asset.sha256);
 assert.deepEqual([asset.width,asset.height],[2102,562]);
 const restored=join(root,'restored-button.png');
 await writeFile(restored,bytes);
 // 独立解码，核对连通边缘与透明度 1 的散点，逐像素比对保留区域。
 await exec(process.env.LAYERSCENE_PYTHON??'python',['-B','-c',`
import sys
from PIL import Image
original, restored = (Image.open(path).convert('RGBA') for path in sys.argv[1:])
alpha = original.getchannel('A')
assert alpha.getbbox() == (34, 2, 2142, 708)
assert alpha.point([0, 0] + [255] * 254).getbbox() == (39, 87, 2127, 639)
for band in ((0, 0, 2164, 83), (0, 645, 2164, 726), (2136, 83, 2164, 645)):
    assert alpha.crop(band).getextrema()[1] == 1
assert restored.size == (2102, 562)
assert restored.tobytes() == original.crop((34, 83, 2136, 645)).tobytes()
`,original,restored]);
}
test('美术交付从真实批次导出确认页和待补稿，独立打开后可以保存图层与文字', {
 skip:!archive||process.env.LAYERSCENE_TEST_ART_DELIVERY_BROWSER!=='1',
},async t=>{
 const names=['settings-confirm','settings'],f=await fixture(t,names.map(name=>join(archive,name+'.png')));
 const directory=join(f.root,'交付'),destination=join(f.root,'独立交付'),consumerRoot=join(f.root,'独立工程库');
 await mkdir(directory);
 const layout=`/api/batch-workbench/${f.batch.id}/layout`;
 for(const name of names){
  const item=f.batch.items.find(value=>value.sources[0].path===join(archive,name+'.png'));
  const entry=await f.register(item,join(archive,name+'(组件列表).md'),
   {outputDirectory:join(archive,name+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
  const confirmed=await f.approve(entry,'production',entry.rows.map(row=>row.id),1,'layout');
  await f.ok(f.production+'/dispatch',{listEntryId:confirmed.id,approvalId:confirmed.review.approval.id});
 }
 const [first]= (await f.ok(f.production)).pages,[member]=first.members;
 const asset=member.artifacts.find(candidate=>candidate.kind==='qualified');
 await f.ok(f.production+'/review',{listEntryId:first.listEntryId,decisions:[{componentId:member.id,artifactId:asset.id,
  verdict:'adopt',note:'实际对照保存按钮底板后采用。'}]});
 const ready=(await f.ok(layout)).pages.find(page=>page.itemId===first.itemId),project=`/api/projects/${ready.projectId}`;
 const snapshot=await f.ok(`${layout}/${ready.itemId}/versions/${ready.currentVersionId}`);
 const bitmap=snapshot.layout.layers[0];
 await f.ok(project+'/open',{});
 const withText=await f.ok(project+'/text',{pageId:ready.pageId,name:'保存说明',content:'保存设置',role:'ordinary'});
 const text=withText.pages[0].instances.at(-1);
 const edited=await f.ok(project+'/text/'+text.id,{pageId:ready.pageId,style:{fontFamily:'serif',fontSize:26,color:'#00ff00'}});
 async function confirm(saved){
  const next=(await f.ok(layout+'/save',{itemId:ready.itemId,projectId:ready.projectId,pageId:ready.pageId,revision:saved.revision}))
   .pages.find(page=>page.itemId===ready.itemId);
  await f.ok(layout+'/confirm',{selected:[{itemId:ready.itemId,versionId:next.currentVersionId}]});
  return next.currentVersionId;
 }
 const confirmedVersion=await confirm(edited);
 const b=await f.openBrowser();if(!b)return;
 await b.call('Page.navigate',{url:`${f.origin}/batch-workbench?batchId=${f.batch.id}`});
 await b.wait("!document.querySelector('#batch-detail')?.hidden");
 await b.evaluate("document.querySelector('#batch-art-delivery summary').click()");
 await b.wait("document.querySelector('#batch-art-pages').innerText.includes('已确认')");
 assert.equal(await b.evaluate("document.querySelector('#batch-art-submit').disabled"),true,'整批等待缺件页');
 async function deliver(mode){
  await b.evaluate(`(()=>{const mode=document.querySelector('#batch-art-mode');mode.value=${JSON.stringify(mode)};mode.dispatchEvent(new Event('change'));
   if(mode.value!=='all')document.querySelector('#batch-art-pages input').click();document.querySelector('#batch-art-directory').value=${JSON.stringify(directory)};
   document.querySelector('#batch-art-submit').click();})()`);
  await b.wait("!!document.querySelector('#batch-art-result input')");
  const folder=await b.evaluate("document.querySelector('#batch-art-result input').value");
  return {folder,manifest:JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'))};
 }
 const formal=await deliver('partial'),[formalPage]=formal.manifest.pages;
 assert.equal(formal.manifest.mode,'partial');
 assert.equal(formalPage.versionId,confirmedVersion);
 assert.ok(formalPage.confirmation?.confirmedAt);
 assert.equal(formal.manifest.excluded.length,1);
 assert.equal(formal.manifest.excluded[0].name,'settings.png');
 assert.match(formal.manifest.excluded[0].issues.join(' '),/返回按钮底板.*透空环/);
 const one=join(formal.folder,formalPage.directory),manifest=JSON.parse(await readFile(join(one,'manifest.json'),'utf8'));
 assert.ok(manifest.list.path.includes('(组件列表).md'));
 assert.deepEqual(await readFile(join(one,manifest.list.path)),await readFile(join(archive,'settings-confirm(组件列表).md')));
 assert.deepEqual(await readFile(join(one,manifest.comparison.path)),await readFile(join(archive,'settings-confirm.png')));
 assert.equal(manifest.assets[0].provenance.attemptId,asset.attemptId);
 await checkRestoredButton(f.root,manifest.assets[0],await readFile(join(one,manifest.assets[0].path)));
 assert.equal(manifest.fonts[0].fontFamily,'serif');
 assert.equal(manifest.fonts[0].available,true);
 for(const file of manifest.files)assert.equal(await readFile(join(one,file.path)).then(sha),file.sha256);
 const pixels=png=>b.evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${png.toString('base64')}';await img.decode();
  const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
  const alpha=(x,y)=>ctx.getImageData(x,y,1,1).data[3];let green=0;const data=ctx.getImageData(20,20,110,60).data;
  for(let i=0;i<data.length;i+=4)if(data[i]===0&&data[i+1]>=200&&data[i+2]===0&&data[i+3]>0)green++;
  return {width:img.width,height:img.height,original:alpha(400,207),moved:alpha(90,182),green};})()`);
 const previousPreview=await readFile(join(one,'preview.png')),firstPixels=await pixels(previousPreview);
 assert.deepEqual([firstPixels.width,firstPixels.height],[640,360]);
 assert.ok(firstPixels.original>0&&firstPixels.moved===0&&firstPixels.green>0,JSON.stringify(firstPixels));
 const draft=await deliver('draft');
 assert.equal(draft.manifest.mode,'draft');
 assert.equal(draft.manifest.pages[0].name,'settings.png');
 assert.match(draft.manifest.pages[0].issues.join(' '),/返回按钮底板.*透空环/);
 const revision=await f.ok(project+'/transform',{instanceId:bitmap.id,pageId:ready.pageId,changes:{x:18,y:160}});
 const successor=await confirm(revision);
 await b.evaluate("document.querySelector('#batch-art-refresh').click()");
 await b.wait(`document.querySelector('#batch-art-pages').innerText.includes('${successor}')`);
 const newer=await deliver('partial');
 const newerPixels=await pixels(await readFile(join(newer.folder,newer.manifest.pages[0].directory,'preview.png')));
 assert.notEqual(newer.folder,formal.folder);
 assert.equal(newer.manifest.pages[0].versionId,successor);
 assert.ok(newerPixels.original===0&&newerPixels.moved>0&&newerPixels.green>0,JSON.stringify(newerPixels));
 assert.deepEqual(await readFile(join(one,'preview.png')),previousPreview);
 await cp(formal.folder,destination,{recursive:true});
 const {origin:consumer,server}=await startTestServer(()=>createEditorServer({root:consumerRoot}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 await b.call('Page.navigate',{url:consumer});
 await b.wait("!!document.querySelector('#backup-button')?.onclick");
 await b.evaluate("document.querySelector('#backup-button').click()");
 await b.wait("!document.querySelector('#portable-home').hidden");
 const {root:doc}=await b.call('DOM.getDocument');
 const {nodeId}=await b.call('DOM.querySelector',{nodeId:doc.nodeId,selector:'#project-archive-file'});
 await b.call('DOM.setFileInputFiles',{nodeId,files:[join(destination,formalPage.projectPath)]});
 await b.wait("document.querySelector('#art-delivery-compare')?.hidden===false");
 await b.evaluate("document.querySelector('#art-delivery-compare').click()");
 await b.wait("document.querySelector('#art-delivery-dialog').open&&document.querySelector('#art-delivery-reference').naturalWidth===640");
 await b.evaluate("document.querySelector('#art-delivery-dialog button').click()");
 await b.wait("!document.querySelector('#art-delivery-dialog').open");
 const imageSelector=`.instance[data-id="${bitmap.id}"]`,textSelector=`.instance[data-id="${text.id}"]`;
 async function editLayers(){
  await b.wait("document.querySelector('#canvas-edit-toggle')?.getClientRects().length");
  await b.evaluate("document.querySelector('#canvas-edit-toggle').click()");
  await b.wait(`document.querySelector('#project-layer-editor').open&&document.querySelector(${JSON.stringify(imageSelector)})?.getClientRects().length`);
 }
 await editLayers();
 await b.evaluate(`(()=>{document.querySelector(${JSON.stringify(imageSelector)}).click();const f=document.querySelector('#properties-form');
  f.elements.x.value='135';f.elements.y.value='108';f.requestSubmit();})()`);
 await b.wait("document.querySelector('#notice').textContent.includes('布局已更新')");
 await b.evaluate(`(()=>{document.querySelector(${JSON.stringify(textSelector)}).click();const f=document.querySelector('#text-form');
  f.elements.content.value='保存修改';f.requestSubmit();})()`);
 await b.wait("document.querySelector('#notice').textContent.includes('文字已更新')");
 await b.evaluate("document.querySelector('#save-button').click()");
 await b.wait("document.querySelector('#save-state').textContent.includes('已保存')");
 const imported=await b.evaluate("localStorage.getItem('layerscene-last-project')");
 const previous=await b.evaluate('performance.timeOrigin');
 await b.evaluate('location.reload()');
 await b.wait(`performance.timeOrigin!==${previous}`);
 await editLayers();
 await b.wait(`document.querySelector(${JSON.stringify(textSelector)})?.textContent.includes('保存修改')`);
 const saved=JSON.parse(await readFile(join(consumerRoot,imported,'project.json'),'utf8'));
 assert.equal(saved.artDelivery.versionId,confirmedVersion);
 assert.equal(saved.pages[0].instances.find(layer=>layer.id===bitmap.id).x,135);
 assert.equal(saved.pages[0].instances.find(layer=>layer.id===text.id).content,'保存修改');
 assert.equal(await readFile(join(consumerRoot,imported,manifest.assets[0].path)).then(sha),manifest.assets[0].sha256);
 const sole=await fixture(t,[join(archive,names[0]+'.png')]),[soleItem]=sole.batch.items;
 const soleEntry=await sole.register(soleItem,join(archive,names[0]+'(组件列表).md'),
  {outputDirectory:join(archive,names[0]+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
 const soleConfirmation=await sole.approve(soleEntry,'production',soleEntry.rows.map(row=>row.id),1,'layout');
 await sole.ok(sole.production+'/dispatch',{listEntryId:soleEntry.id,approvalId:soleConfirmation.review.approval.id});
 const [soleProduction]=(await sole.ok(sole.production)).pages,[soleMember]=soleProduction.members;
 const soleAsset=soleMember.artifacts.find(candidate=>candidate.kind==='qualified'&&candidate.sha256===asset.sha256);
 await sole.ok(sole.production+'/review',{listEntryId:soleEntry.id,decisions:[{componentId:soleMember.id,artifactId:soleAsset.id,
  verdict:'adopt',note:'确认原件适用于本页。'}]});
 const soleLayout=`/api/batch-workbench/${sole.batch.id}/layout`,[solePage]=(await sole.ok(soleLayout)).pages;
 await sole.ok(soleLayout+'/confirm',{selected:[{itemId:solePage.itemId,versionId:solePage.currentVersionId}]});
 await b.call('Page.navigate',{url:`${sole.origin}/batch-workbench?batchId=${sole.batch.id}`});
 await b.wait("!document.querySelector('#batch-detail')?.hidden&&!!document.querySelector('#batch-art-delivery')?.ontoggle");
 await b.evaluate("document.querySelector('#batch-art-delivery summary').click()");
 await b.wait("document.querySelector('#batch-art-submit')?.disabled===false");
 assert.equal(await b.evaluate("document.querySelector('#batch-art-mode').value"),'all');
 const whole=await deliver('all');
 assert.equal(whole.manifest.mode,'all');
 assert.deepEqual(whole.manifest.excluded,[]);
 assert.equal(whole.manifest.pages[0].versionId,solePage.currentVersionId);
 const evidence=process.env.LAYERSCENE_TEST_ART_DELIVERY_EVIDENCE;
 if(evidence){
  await mkdir(evidence,{recursive:true});
  await cp(destination,join(evidence,'已确认交付'),{recursive:true});
  await cp(draft.folder,join(evidence,'待补稿'),{recursive:true});
  await cp(newer.folder,join(evidence,'更新后的交付'),{recursive:true});
  await cp(whole.folder,join(evidence,'整批交付'),{recursive:true});
  await cp(join(consumerRoot,imported),join(evidence,'独立编辑保存工程'),{recursive:true});
  await writeFile(join(evidence,'核验.json'),JSON.stringify({confirmedVersion,successor,firstPixels,newerPixels,
   originalPngSha256:manifest.assets[0].sha256,artifactDigest:manifest.project.digest},null,2));
 }
});

test('正式原 PNG 按页生成独立还原稿，另一页保留具体缺件', {skip:!archive}, async t=>{
 const names=['settings-confirm','settings'];
 const f=await fixture(t,names.map(name=>join(archive,name+'.png')));
 const layout=`/api/batch-workbench/${f.batch.id}/layout`;
 const entries=[];
 for(const name of names){
  const item=f.batch.items.find(value=>value.sources[0].path===join(archive,name+'.png'));
  const entry=await f.register(item,join(archive,name+'(组件列表).md'),
   {outputDirectory:join(archive,name+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
  const confirmed=await f.approve(entry,'production',entry.rows.map(row=>row.id),1,'layout');
  await f.ok(f.production+'/dispatch',{listEntryId:confirmed.id,approvalId:confirmed.review.approval.id});
  entries.push(confirmed);
 }
 const [available,missing]=(await f.ok(f.production)).pages;
 assert.equal(available.listEntryId,entries[0].id);
 assert.equal(missing.listEntryId,entries[1].id);
 const [member]=available.members;
 const asset=member.artifacts.find(item=>item.kind==='qualified');
 const before=(await f.ok(layout)).pages.find(page=>page.itemId===available.itemId);
 assert.equal(before.status,'partial');
 await f.ok(f.production+'/review',{listEntryId:available.listEntryId,decisions:[{componentId:member.id,artifactId:asset.id,
  verdict:'adopt',note:'对照源图采用原保存按钮。'}]});
 const {pages}=await f.ok(layout);
 const ready=pages.find(page=>page.itemId===available.itemId),partial=pages.find(page=>page.itemId===missing.itemId);
 assert.equal(ready.status,'ready');
 assert.equal(partial.status,'partial');
 assert.ok(partial.missing.some(issue=>issue.componentId===missing.members[0].id));
 const snapshot=await f.ok(`${layout}/${ready.itemId}/versions/${ready.currentVersionId}`);
 assert.equal(snapshot.layout.layers.length,1);
 assert.equal(snapshot.layout.layers[0].name,member.name);
 await checkRestoredButton(f.root,snapshot.assets[0],await f.ok(snapshot.assets[0].url));
 let browser;
 if(process.env.LAYERSCENE_TEST_LAYOUT_BROWSER==='1'){
  browser=await f.openBrowser();
  await browser?.call('Page.navigate',{url:`${f.origin}/batch-workbench?batchId=${f.batch.id}`});
  await browser?.wait(`document.querySelector('#batch-layout-image')?.naturalWidth===640`);
  const pixel=await browser?.evaluate(`(()=>{const img=document.querySelector('#batch-layout-image');const c=document.createElement('canvas');
   c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
   return [...ctx.getImageData(400,207,1,1).data,...ctx.getImageData(10,10,1,1).data];})()`);
  if(browser)assert.ok(pixel[3]>0&&pixel[7]===0,JSON.stringify(pixel));
  await browser?.evaluate(`document.querySelector('#batch-layout-source').click()`);
  await browser?.wait(`document.querySelector('#batch-layout-image')?.src.endsWith('/source')&&document.querySelector('#batch-layout-image').complete`);
  await browser?.evaluate(`document.querySelector('#batch-layout-edit').click()`);
  await browser?.wait(`!document.querySelector('#batch-layout-return')?.hidden&&document.querySelector('#save-button')?.disabled===false`);
 }
 const {projectId,pageId}=ready;
 const projectRoute=`/api/projects/${projectId}`;
 await f.ok(projectRoute+'/open',{});
 const bitmap=snapshot.layout.layers[0];
 await f.ok(projectRoute+'/transform',{instanceId:bitmap.id,pageId,changes:{x:18.25,y:28.5}});
 const withText=await f.ok(projectRoute+'/text',{pageId,name:'校对文字',content:'保存设置',role:'ordinary'});
 const textId=withText.pages[0].instances.at(-1).id;
 await f.ok(projectRoute+'/transform',{instanceId:textId,pageId,changes:{x:37,y:42}});
 const edited=await f.ok(projectRoute+'/text/'+textId,{pageId,content:'保存选项',style:{fontSize:26,color:'#f8c62a'}});
 let updated;
 if(browser){
  await browser.evaluate(`location.reload()`);
  await browser.wait(`!document.querySelector('#batch-layout-return')?.hidden&&document.querySelector('#save-button')?.disabled===false`);
  await browser.evaluate(`document.querySelector('#save-button').click()`);
  await browser.wait(`document.querySelector('#notice').textContent.includes('还原版本已保存')`);
  await browser.evaluate(`document.querySelector('#batch-layout-return').click()`);
  await browser.wait(`location.hash==='#batch-layout'&&document.querySelector('#batch-layout-image')?.naturalWidth===640`);
  const pixel=await browser.evaluate(`(()=>{const img=document.querySelector('#batch-layout-image');const c=document.createElement('canvas');
   c.width=640;c.height=360;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
   return [...ctx.getImageData(70,46,1,1).data,...ctx.getImageData(400,207,1,1).data];})()`);
  assert.ok(pixel[3]>0&&pixel[7]===0,JSON.stringify(pixel));
  updated=await f.ok(layout);
 }else updated=await f.ok(layout+'/save',{itemId:ready.itemId,projectId,pageId,revision:edited.revision});
 const saved=updated.pages.find(page=>page.itemId===ready.itemId);
 assert.notEqual(saved.currentVersionId,ready.currentVersionId);
 const restored=await f.ok(projectRoute+'/open',{});
 assert.deepEqual(restored.pages[0].instances.map(({id,x,y})=>({id,x,y})),
  [{id:bitmap.id,x:18.25,y:28.5},{id:textId,x:37,y:42}]);
 const current=await f.ok(`${layout}/${ready.itemId}/versions/${saved.currentVersionId}`);
 assert.deepEqual(current.layout.layers.map(({type,z})=>({type,z})),[{type:'image',z:0},{type:'text',z:1}]);
 assert.equal(current.layout.layers[1].content,'保存选项');
 assert.equal(current.layout.layers[1].style.color,'#f8c62a');
 const previous=await f.ok(`${layout}/${ready.itemId}/versions/${ready.currentVersionId}`);
 assert.deepEqual(previous.layout.layers,snapshot.layout.layers);
 const verified=await f.ok(layout+'/confirm',{selected:[{itemId:ready.itemId,versionId:saved.currentVersionId}]});
 assert.equal(verified.pages.find(page=>page.itemId===ready.itemId).confirmedVersionId,saved.currentVersionId);
 const originalRecord=join(f.root,'projects',projectId,'project.json');
 const originalDigest=await readFile(originalRecord).then(sha);
 const old=await f.ok(layout+'/project-pages',{projectId});
 const attached=await f.ok(layout+'/attach',{itemId:partial.itemId,sourceProjectId:projectId,sourcePageId:pageId,sha256:old.sha256});
 const copy=attached.pages.find(page=>page.itemId===partial.itemId);
 assert.notEqual(copy.projectId,projectId);
 const copyRoute=`/api/projects/${copy.projectId}`;
 await f.ok(copyRoute+'/open',{});
 const changed=await f.ok(copyRoute+'/transform',{instanceId:textId,pageId,changes:{x:177,y:79}});
 const newVersion=await f.ok(layout+'/save',{itemId:copy.itemId,projectId:copy.projectId,pageId,revision:changed.revision});
 assert.notEqual(newVersion.pages.find(page=>page.itemId===copy.itemId).currentVersionId,copy.currentVersionId);
 assert.equal(await readFile(originalRecord).then(sha),originalDigest);
 assert.equal((await f.ok(projectRoute+'/open',{})).pages[0].instances.at(-1).x,37);
 await f.ok(f.resume,{action:'save-observation',entryId:available.listEntryId,sha256:available.list.sha256,
  sourceSha256:available.source.sha256,reviewVersion:entries[0].review.version,componentId:member.id,
  referenceBBox:[330,185,481,228],evidence:'实图核对后向右收一像素以排除左边界。'});
 const revised=(await f.ok(layout)).pages.find(page=>page.itemId===ready.itemId);
 assert.equal(revised.status,'needs-review');
 assert.deepEqual(revised.impacts.map(({componentId,instanceId})=>({componentId,instanceId})),[{componentId:member.id,instanceId:bitmap.id}]);
 assert.equal(revised.confirmedVersionId,saved.currentVersionId);
 assert.equal((await f.ok(`${layout}/${ready.itemId}/versions/${saved.currentVersionId}`)).layout.layers[1].x,37);
 const newVisualPath=join(archive,'settings.png');
 const registered=await f.ok(f.resume,{action:'register',kind:'visual',itemId:available.itemId,filePath:newVisualPath});
 const newVisual=registered.entries.find(entry=>entry.kind==='visual'&&entry.itemId===available.itemId);
 assert.notEqual(newVisual.artifact.sha256,available.source.sha256);
 await f.ok(f.resume,{action:'confirm',entryId:newVisual.id,sha256:newVisual.artifact.sha256,sourceSha256:available.source.sha256,
  evidence:'核对实际设置页图版，本次选择新版本校对原保存按钮与布局。'});
 const comparison=(await f.ok(layout)).pages;
 assert.equal(comparison.find(page=>page.itemId===copy.itemId).currentVersionId,
  newVersion.pages.find(page=>page.itemId===copy.itemId).currentVersionId);
 const changedVisual=comparison.find(page=>page.itemId===ready.itemId);
 assert.ok(changedVisual.impacts.some(issue=>issue.instanceId===bitmap.id));
 assert.ok(changedVisual.impacts.every(issue=>issue.instanceId!==textId),'人工文字保持原位和可编辑状态');
 assert.equal(changedVisual.confirmedVersionId,saved.currentVersionId);
 const confirmedSnapshot=await f.ok(`${layout}/${ready.itemId}/versions/${saved.currentVersionId}`);
 assert.equal(sha(await f.ok(confirmedSnapshot.source.url)),available.source.sha256);
});

test('实物旧成果保留正式 PNG 原字节、原审核归属和失败候选，采用可重开', {skip:!archive}, async t=>{
 const sourceNames=['settings-confirm','settings'];
 const f=await fixture(t,sourceNames.map(name=>join(archive,name+'.png')));
 const entryByName=new Map();
 for(const name of sourceNames){
  const item=f.batch.items.find(value=>value.sources[0].path===join(archive,name+'.png'));
  const entry=await f.register(item,join(archive,name+'(组件列表).md'),
   {outputDirectory:join(archive,name+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
  assert.equal(entry.status,'confirmed',JSON.stringify(entry));
  entryByName.set(name,entry);
 }
 const {pages}=await f.ok(f.production);
 const page=pages.find(value=>value.listEntryId===entryByName.get('settings-confirm').id);
 const [member]=page.members;
 assert.equal(member.status,'pending-review');
 const formal=member.artifacts.find(item=>item.kind==='qualified');
 assert.equal(formal.attemptId,'8af9f7295bc24de7ad964cbd5b65c617');
 assert.equal(formal.sha256,'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 const bytes=await f.ok(formal.imageUrl);
 assert.equal(sha(bytes),formal.sha256);
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20),bytes[25]],[2164,726,6]);
 const modules=['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style',
  'batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench'];
 const open=()=>openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}&resumeEntryId=${page.listEntryId}`,modules});
 const reviewPage=await open();
 t.after(()=>reviewPage.dispose());
 await reviewPage.click('#batch-component-C01');
 assert.match(reviewPage.$('#batch-component-png-surface').className,/preview-light/);
 assert.equal(reviewPage.$('#batch-component-png-surface').querySelector('img').src,formal.imageUrl);
 await reviewPage.click('#batch-component-dark');
 assert.match(reviewPage.$('#batch-component-png-surface').className,/preview-dark/);
 reviewPage.$('#batch-component-review-note').value='对照保存确认页源图，蓝色主体完整且外围透明。';
 await reviewPage.click('#batch-component-adopt');
 await reviewPage.waitFor(()=>reviewPage.$('#batch-component-C01')?.textContent.includes('已通过'),'审核采用回到对应清单成员');
 const reopened=(await f.ok(f.production)).pages.find(value=>value.listEntryId===page.listEntryId);
 assert.equal(reopened.requiredReady,true);
 assert.equal(reopened.members[0].adopted.sha256,formal.sha256);
 assert.equal(reopened.members[0].adopted.recordPath,formal.recordPath);
 const reopenedPanel=await open();
 t.after(()=>reopenedPanel.dispose());
 await reopenedPanel.waitFor(()=>reopenedPanel.$('#batch-component-C01')?.textContent.includes('已通过'),'画布重开后恢复已通过状态');
 await reopenedPanel.click('#batch-resume-back');
 assert.equal(reopenedPanel.$('#batch-resume-inspector').hidden,true);
 const failed=pages.find(value=>value.listEntryId===entryByName.get('settings').id).members[0];
 assert.equal(failed.status,'failed');
 const candidate=failed.artifacts.find(item=>item.kind==='rejected');
 assert.equal(sha(await f.ok(candidate.imageUrl)),'251b7a3c23344339d94e11c6faa9c177044196c4cac1cd4cfb2d77661bcb7842');
 assert.ok(candidate.reason&&candidate.recordPath&&candidate.attemptId);
 const wrong=await f.api(f.production+'/review',{listEntryId:page.listEntryId,decisions:[{componentId:member.id,artifactId:candidate.id,
  verdict:'adopt',note:'跨页错误引用，受控测试。'}]});
 assert.equal(wrong.status,409);
 const confirmed=await f.approve(entryByName.get('settings-confirm'),'production',['C01'],1);
 const reference={listEntryId:confirmed.id,approvalId:confirmed.review.approval.id};
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 await f.ok(f.production+'/dispatch',reference);
 const {dispatch}=await f.ok(chat+'/claim',{kind:'component-production',...reference});
 const receipt={requestId:dispatch.requestId,authorization:dispatch.authorization};
 await f.ok(chat+'/receipt',{...receipt,stage:'started'});
 const reused=await f.ok(f.production+'/claim',reference);
 assert.equal(reused.reusable[0].sha256,formal.sha256);
 const saved=await f.ok(chat+'/receipt',{...receipt,stage:'completed'});
 assert.equal(saved.requests[0].status,'completed');
});

test('已有合格 PNG 可零额度确认并回接一次，冻结原文件和回执可重开', {skip:!archive}, async t=>{
 const name='settings-confirm',source=join(archive,name+'.png');
 const f=await fixture(t,[source]);
 const originalList=join(archive,name+'(组件列表).md');
 const entry=await f.register(f.batch.items[0],originalList,
  {outputDirectory:join(archive,name+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
 const before=(await f.ok(f.production)).pages[0],original=before.members[0].artifacts.find(asset=>asset.kind==='qualified');
 assert.equal(before.members[0].reusable,true);
 const confirmInput={action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:entry.basis.sha256,
  reviewVersion:entry.review.version,componentIds:['C01'],intent:'reuse',callLimit:0,endAt:'components'};
 assert.equal((await f.api(f.resume,{...confirmInput,callLimit:1})).status,409);
 const approved=(await f.ok(f.resume,confirmInput)).entries[0];
 const reference={listEntryId:entry.id,approvalId:approved.review.approval.id};
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 const native={kind:'component-production',...reference};
 assert.deepEqual(approved.review.approval.assets,[{componentId:'C01',artifactId:original.id,sha256:original.sha256}]);
 await f.ok(f.production+'/dispatch',reference);
 const clicks=await Promise.all([f.ok(chat+'/claim',native),f.ok(chat+'/claim',native)]);
 const submitted=clicks.filter(value=>value.dispatch);
 assert.equal(submitted.length,1);
 assert.match(submitted[0].dispatch.prompt,/调用额度为 0/);
 const {requestId,authorization}=submitted[0].dispatch,receipt={requestId,authorization};
 await f.ok(chat+'/receipt',{...receipt,stage:'started'});
 assert.equal((await f.api(chat+'/receipt',{...receipt,stage:'completed'})).status,409);
 const attempts=await Promise.all([f.ok(f.production+'/claim',reference),f.ok(f.production+'/claim',reference)]);
 assert.equal(attempts.filter(value=>value.mayStart).length,1);
 assert.equal(attempts[0].scope.callLimit,0);
 assert.equal(attempts[0].reused[0].sha256,original.sha256);
 assert.equal((await f.api(f.production+'/initialize',{...reference,specs:[]})).status,409);
 assert.equal((await f.api(f.production+'/advance',reference)).status,409);
 await f.ok(chat+'/receipt',{...receipt,stage:'completed'});
 await f.ok(chat+'/receipt',{...receipt,stage:'completed'});
 const modules=['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style',
  'batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench'];
 const open=()=>openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}&resumeEntryId=${entry.id}`,modules});
 const page=await open();
 t.after(()=>page.dispose());
 const intent=page.$('#batch-observation-intent');
 intent.value='production';intent.onchange();
 await page.waitFor(()=>page.$('#batch-observation-reuse-status')?.textContent.includes('新增生图 0 次'),'已审核 PNG 自动走零额度复用');
 assert.equal(page.$('#batch-observation-production-fields').hidden,true);
 assert.equal(page.$('#batch-observation-approve').textContent,'确认并继续');
 const reopened=await open();
 t.after(()=>reopened.dispose());
 await reopened.waitFor(()=>reopened.$('#batch-component-C01')?.textContent.includes('已通过'),'右侧重开恢复原审核组件');
 assert.deepEqual((await f.ok(chat)).requests.map(value=>[value.requestId,value.status]),[[requestId,'completed']]);
 const after=(await f.ok(f.production)).pages[0];
 assert.equal(after.execution.requestId,requestId);
 assert.equal(after.request.outputDirectory,undefined);
 assert.equal(after.originalCalls,null);
 assert.equal(after.members[0].decisions.length,1);
 assert.equal(after.members[0].adopted.sha256,original.sha256);
 assert.equal(sha(await readFile(originalList)),entry.artifact.sha256);
});

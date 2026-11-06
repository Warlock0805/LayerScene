import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const hash=b=>createHash('sha256').update(b).digest('hex'),confirmation=JSON.parse(await readFile(new URL('./zero-batch-confirmation.json',import.meta.url),'utf8'));
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function get(path){const r=await fetch(origin+'/api/projects/'+projectId+path,{headers:{'X-LayerScene-Token':token}});if(!r.ok)throw Error(r.status+' '+path);return r.json();}
const before=await get(''),first=await get('/continuous-state/'+pageId),second=await get('/continuous-state/'+pageId),after=await get('');
const page=after.pages.find(x=>x.id===pageId),images=page.instances.filter(x=>x.type==='image'),texts=page.instances.filter(x=>x.type==='text');
const expected=[['ecc29e7a-d658-4925-99b6-98f7ab12c7b8','795ca07ec8791079990f274cf27b19b7609b0774aa4d7174597b78fa8bb00656'],['ee73bb7d-361a-4816-b179-b950204f8807','05d3c915675da973c961dafe0025e6f1fbc2b5faf962ed1d35f0cb7d5a090bc9']],assets=[];
for(const [versionId,sha256]of expected){const r=await fetch(origin+'/api/projects/'+projectId+'/assets/'+versionId,{headers:{'X-LayerScene-Token':token}}),bytes=Buffer.from(await r.arrayBuffer());if(!r.ok||hash(bytes)!==sha256||images.filter(x=>x.versionId===versionId).length!==1)throw Error('原PNG或具体实例不符');assets.push({versionId,sha256,bytes:bytes.length,instanceId:images.find(x=>x.versionId===versionId).id});}
if(images.length!==2||texts.length!==2||!['宿主接入核验','继续编辑'].every(s=>texts.filter(x=>x.content===s).length===1))throw Error('实际两图两文字不符');
if(first.batch.id!==confirmation.batchId||second.batch.id!==first.batch.id)throw Error('原批次不符');
const counts=p=>({pageInstances:p.pages.find(x=>x.id===pageId).instances.length,versions:p.versions.length,tasks:p.componentGeneration?.tasks?.length??0,closeoutRequests:(p.sceneAssembly?.batches??[]).filter(b=>b.pageId===pageId).reduce((n,b)=>n+(b.closeout?.requests?.length??0),0)});
const originalsUnchanged=hash(JSON.stringify(after.pages.filter(x=>x.id!==pageId)))===confirmation.originalsSha256;
if(!originalsUnchanged||JSON.stringify(counts(before))!==JSON.stringify(counts(after)))throw Error('原页面或只读核对期间的数量变化');
const persisted=JSON.parse(await readFile('E:/LayerScene/.runtime/editor-projects/'+projectId+'/project.json','utf8'));
if(JSON.stringify(persisted.pages)!==JSON.stringify(after.pages))throw Error('磁盘与已重开页面不符');
const batch=after.sceneAssembly.batches.find(x=>x.id===confirmation.batchId);
if(batch.confirmation.authorization.maxCalls!==0||batch.members.some(x=>x.kind!=='qualified-version'))throw Error('零调用原范围不符');
const result={at:new Date().toISOString(),applicationVersion:'87e2bd2ade107e11676a28c955ba8f669161e251',projectId,pageId,batchId:batch.id,revision:after.revision,assets,texts:texts.map(x=>({instanceId:x.id,name:x.name,content:x.content,x:x.x,y:x.y,width:x.width,height:x.height,style:x.style})),images:images.map(x=>({instanceId:x.id,versionId:x.versionId,x:x.x,y:x.y,width:x.width,height:x.height})),originalsUnchanged,persistedPageMatches:true,readOnlyReconcileCounts:{before:counts(before),after:counts(after)},newProductionTasks:(after.componentGeneration?.tasks??[]).filter(x=>x.pageId===pageId).length,imageCalls:0,authorization:batch.confirmation.authorization,closeoutRequests:batch.closeout?.requests??[],assembly:{status:second.assembly.status,layout:second.assembly.layout,preservation:second.assembly.preservation,closeout:second.assembly.closeout},boundary:'证明真实双职责零图回流、正式画布保存和列表重开；整屏文字可读性需调整，不代表完整真实创作质量合格。'};
await writeFile(new URL('./zero-final-application-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({projectId,pageId,batchId:batch.id,revision:after.revision,images:images.length,texts:texts.map(x=>x.content),originalsUnchanged,persistedPageMatches:true,counts:counts(after),imageCalls:0,assembly:result.assembly},null,2));

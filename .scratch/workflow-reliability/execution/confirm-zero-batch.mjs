import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function call(path,body){const response=await fetch(origin+'/api/projects/'+projectId+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})}),value=await response.json();if(!response.ok)throw Error(JSON.stringify({status:response.status,error:value.error,reason:value.conversationWait?.reason}));return value;}
let s=await call('/continuous-state/'+pageId);const d=s.draft;
if(!d||!s.analysis.isCurrentDraft||d.basis.pageId!==pageId||d.rows.length!==2||d.rows.some((r,i)=>r.id!==['C01','C02'][i])||JSON.stringify(d.ordinaryTexts.map(t=>t.content))!==JSON.stringify(['宿主接入核验','继续编辑']))throw Error('等待实际原分析的两件两文字适用清单，不能代写');
if(s.batch)throw Error('批次已建立，请核对原批次，不重复确认');
const p=await call('');if(p.pages.find(x=>x.id===pageId)?.instances.length)throw Error('目标页已有内容，先核对原结果');
const originalsSha256=createHash('sha256').update(JSON.stringify(p.pages.filter(x=>x.id!==pageId))).digest('hex');
const versions=['ecc29e7a-d658-4925-99b6-98f7ab12c7b8','ee73bb7d-361a-4816-b179-b950204f8807'];
const assessments=['实际对照原透明PNG与结构参考：淡绿色水墨山形顶沿与竖向完整主框适合作为左栏技术展示，沿用原轮廓、绿色材质、空白固定内容及静态状态；保持原比例，不含新增普通文字。','实际对照原透明PNG与结构参考：横向金边水墨山水角色展示框适合作为右栏展示，沿用原轮廓、内置山水内容、暖金边缘、青绿材质及静态状态；保持原比例，两条新增普通文字位于框外独立承载。'];
for(let i=0;i<2;i++){s=await call('/continuous-state/'+pageId);const c=s.reuseCandidates.find(c=>c.versionId===versions[i]);if(!c)throw Error('原合格候选不可用');await call('/continuous-reuse',{pageId,listDigest:d.digest,pageDigest:s.pageDigest,componentId:d.rows[i].id,sourceComponentId:c.sourceComponentId,versionId:c.versionId,sha256:c.sha256,assessment:assessments[i]});}
s=await call('/continuous-state/'+pageId);if(s.scope.newComponentIds.length||s.scope.members.some(x=>x.kind!=='qualified-version'))throw Error('并非全复用，停止零图批次');
const body={pageId,listDigest:d.digest,componentIds:['C01','C02'],maxCalls:0,expectedPageDigest:s.pageDigest,expectedScope:{members:s.scope.members,blockedComponentIds:s.scope.blockedComponentIds,newComponentIds:s.scope.newComponentIds},productionReview:{coverage:'full',preservation:{layout:'仅640×480新技术页两框原比例与两条文字，按结构参考装配；恢复原两页保持。',text:'宿主接入核验、继续编辑逐字保留，各为独立可编辑文字层。',values:'保持现有工程原数值，本技术页没有新增数值。',overlay:'新技术页透明背景，原两页面蒙层保持原状态。',artwork:'只复用两件指定归档合格原PNG的具体版本和原字节，不调用图片。',changeArea:'只作用于新技术页本清单四个对象，原两页及旧预算保持。'},preservedLayerIds:[],textDependencies:d.ordinaryTexts.map((t,i)=>({textIndex:i,content:t.content,kind:'none'}))}};
const record={at:new Date().toISOString(),projectId,pageId,originalsSha256,imageCalls:0,confirmationSource:'开发主代理执行用户已批准的限定零生图批次；不是人类亲手点击',body,status:'submission-started'};
const output=new URL('./zero-batch-confirmation.json',import.meta.url);await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
const result=await call('/continuous-create',body);Object.assign(record,{status:'batch-created',batchId:result.batch.id,confirmation:result.batch.confirmation,state:result.state});await writeFile(output,JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify({projectId,pageId,batchId:result.batch.id,state:result.state?.status,imageCalls:0},null,2));

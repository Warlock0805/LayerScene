import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const output=new URL('./zero-analysis-start.json',import.meta.url);
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function call(path,body){const r=await fetch(origin+'/api/projects/'+projectId+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(v));return v;}
const p=await call('');if(p.pages.find(x=>x.id===pageId)?.instances.length!==0)throw Error('目标页已有内容，先核对原结果');
if(p.conversationBindings?.editing?.current?.threadId!=='01a1b06c-522e-75c0-8ecf-cc5be4408fdd')throw Error('组件职责不符');
const png=await readFile(new URL('./zero-layout-reference.png',import.meta.url));
if(createHash('sha256').update(png).digest('hex')!=='496df8c315c56f1a9d8c996ab7d468bf3b87646152d00506f9a9f28f79769688')throw Error('参考字节不符');
const record={at:new Date().toISOString(),projectId,pageId,applicationVersion:'d3d498a3b2414c7a0603d964e7af54c315f79e2b',status:'preparing-reference',imageCalls:0};
await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
const uploaded=await call('/references',{name:'宿主接入核验 · 两框与独立文字结构参考.png',role:'structure',pageId,png:png.toString('base64')});
const ref=uploaded.referencePlanning.references.find(x=>x.sha256==='496df8c315c56f1a9d8c996ab7d468bf3b87646152d00506f9a9f28f79769688');if(!ref)throw Error('上传参考未返回');
record.referenceId=ref.id;record.referenceSha256=ref.sha256;record.status='reference-saved';await writeFile(output,JSON.stringify(record,null,2)+'\n');
const instructions='这是已确认的独立恢复工程零生图验收，仅目标新页640×480。实际查看本次结构参考，形成新页独立清单：只含C01主框、C02角色框，两条独立普通文字逐字为“宿主接入核验”“继续编辑”。两个框均复用本工程现有归档合格版本：C01 ecc29e7a-d658-4925-99b6-98f7ab12c7b8，C02 ee73bb7d-361a-4816-b179-b950204f8807，不生成、不修图、图片调用上限0。参考图由原PNG的代码原生布局组合得到；两框保原比例，背景透明，文字保持独立。新页是技术接入演示，不能把旧代表页14条文字或旧清单digest移入，原页及原素材不改。按实际可见内容记录两件边界及观察；不要把普通导入素材登记合格，也不要写画布层或自行回填完成状态。此原分析请求只回写实际新页清单，待正式全复用批次冻结后，由组件协调职责沿页级请求统一提交布局与文字，装配后再独立实际审核整屏。先按原信封callback协议返回分析，HTTP及平台审批独立生效，凭据不输出；遇拒绝保留原操作和结果停止受影响项，不要求逐件重复业务授权。';
const result=await call('/continuous-analysis',{pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id},instructions});
Object.assign(record,{status:'analysis-submitted',result});await writeFile(output,JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify(record,null,2));

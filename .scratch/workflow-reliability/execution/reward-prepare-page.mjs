import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3';
const hash=value=>createHash('sha256').update(value).digest('hex');
const output=new URL('./reward-run.json',import.meta.url);
const record={clientDate:'2026-11-07',startedAt:new Date().toISOString(),projectId,status:'preparing-input',authorization:{source:'用户在开发主聊天直接批准奖励确认弹窗样本，两件各最多2次、合计最多4次；复用原两个验收聊天完成制作、文字、装配、审核、保存、导出及独立恢复',members:[{id:'C01',name:'弹窗底板',maxCalls:2},{id:'C02',name:'确认按钮底板',maxCalls:2}],maxCalls:4,texts:['领取奖励','金币 +100','确认'],stopConditions:['单件合格','本件或总额耗尽','结果未知','平台拒绝','身份或界面版本改变','保留失败'],platformApproval:'独立生效'},events:[]};
const files=[['background','reward-confirmation-background.png','58aeb13d67e866e8af188b4a1dc1f13d49ac57418bd9272c5d7fbedf70841913'],['overlay','reward-confirmation-overlay.png','ba4dd656a249fe00613f398cc6e01c6d823b949e9695ee00322ce67256c5abff'],['reference','reward-confirmation-reference.png','841e400d741defc5896ccf2b4aecefa0b8a3e6cd5e593fce14c1200d855ac3a3']];
const inputs={};for(const [kind,name,sha256]of files){const bytes=await readFile(new URL('./'+name,import.meta.url));if(hash(bytes)!==sha256)throw Error('已批准输入字节改变：'+kind);inputs[kind]={name,sha256,bytes};}
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function api(path,body){const start=Date.now(),r=await fetch(origin+'/api/projects/'+projectId+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})}),v=await r.json();record.events.push({at:new Date().toISOString(),method:body===undefined?'GET':'POST',path,httpStatus:r.status,elapsedMs:Date.now()-start});if(!r.ok)throw Error(JSON.stringify({path,status:r.status,error:v.error}));return v;}
async function saveRecord(){await writeFile(output,JSON.stringify(record,null,2)+'\n');}
const before=await api('');
if(before.pages.some(p=>p.name==='奖励确认弹窗'))throw Error('已有同名页，先核对原操作，不重复创建');
if(before.conversationBindings?.editing?.current?.threadId!=='01a1b06c-522e-75c0-8ecf-cc5be4408fdd'||before.conversationBindings?.planning?.current?.threadId!=='01a1b06c-1215-7082-9442-44e015500196')throw Error('原职责绑定改变，先核对');
record.originalsSha256=hash(JSON.stringify(before.pages));record.originalPageIds=before.pages.map(p=>p.id);
await writeFile(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
await writeFile(new URL('./reward-original-pages.json',import.meta.url),JSON.stringify({projectId,revision:before.revision,pages:before.pages,sha256:record.originalsSha256},null,2)+'\n',{flag:'wx'});
try{
 let p=await api('/pages',{operationId:'reward-sample-20261107',name:'奖励确认弹窗',width:640,height:480});
 record.pageId=p.pageOperations.find(o=>o.operationId==='reward-sample-20261107').pageId;record.status='page-created';await saveRecord();
 record.baseline=[];
 for(const [kind,name]of [['background','游戏底图 · 保留'],['overlay','独立压暗蒙层 · 保留']]){
  record.status='importing-'+kind;await saveRecord();
  p=await api('/import',{pageId:record.pageId,name,png:inputs[kind].bytes.toString('base64')});
  const layer=p.pages.find(x=>x.id===record.pageId).instances.at(-1),version=p.versions.find(v=>v.id===layer.versionId);
  if(version.sha256!==inputs[kind].sha256||layer.width!==640||layer.height!==480)throw Error('基线导入不符');
  record.baseline.push({kind,instanceId:layer.id,componentId:layer.componentId,versionId:version.id,sha256:version.sha256});await saveRecord();
 }
 record.status='uploading-reference';await saveRecord();
 p=await api('/references',{name:'奖励确认弹窗 · 完整结构参考.png',role:'structure',pageId:record.pageId,png:inputs.reference.bytes.toString('base64')});
 const reference=p.referencePlanning.references.find(r=>r.source?.pageId===record.pageId&&r.sha256===inputs.reference.sha256);
 if(!reference)throw Error('实际结构参考未找到');record.referenceId=reference.id;record.referenceSha256=reference.sha256;
 await api('/save',{});p=await api('');
 if(hash(JSON.stringify(p.pages.filter(x=>x.id!==record.pageId)))!==record.originalsSha256)throw Error('原页内容改变，停止');
 record.status='baseline-ready';record.revision=p.revision;record.imageCalls=0;await saveRecord();
 await writeFile(new URL('./reward-baseline-project.json',import.meta.url),JSON.stringify({projectId,revision:p.revision,pages:p.pages,versions:p.versions,components:p.components},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({projectId,pageId:record.pageId,referenceId:record.referenceId,baseline:record.baseline,status:record.status,imageCalls:0},null,2));
}catch(error){record.status='preparation-blocked';record.error=error.message;await saveRecord();throw error;}

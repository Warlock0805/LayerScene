import {readFile,writeFile} from 'node:fs/promises';
import {localApi} from './local-api.mjs';
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',base=`/api/projects/${projectId}`;
const prior=JSON.parse(await readFile(new URL('../evidence/08-remaining-production-preflight.json',import.meta.url)));
const original=JSON.parse(await readFile(new URL('../evidence/03-real-create-input.json',import.meta.url)));
const {body:s,status}=await call(`${base}/continuous-state/${prior.states.amber.pageId}`);if(status!==200)throw Error('读取琥珀清单失败');
if(s.batch)throw Error('琥珀原批次已经存在，须核对原记录');
if(s.draft.digest!==prior.states.amber.draft.digest)throw Error('批准的清单已变化');
const input={pageId:s.pageId,listDigest:s.draft.digest,componentIds:['C01'],expectedPageDigest:s.pageDigest,
 productionReview:{...original.input.productionReview,textDependencies:s.ordinaryTexts.map((t,textIndex)=>({textIndex,content:t.content,kind:'none'}))},
 maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:4,phaseCallLimits:{direct:1,solid:1,alpha:2}}],
 route:'transparent-first-v3',actor:'user',purpose:'production',
 stopCondition:'依据已批准 sample-plan.md revision 1：amber/C01 direct最多1次，只有真实质量失败才solid最多1次，合格中间图才alpha最多2次，每次全新隔离；逐件最多4次。任一阶段合格即按路线停止；solid不合格停止，alpha失败不重做solid。未知、保存失败、归属不明不重生、不回补；连续两次基础设施超时停止整批新派发。原奖励工程及预算独立。'};
await writeFile(new URL('../evidence/08-amber-approved-create-input.json',import.meta.url),JSON.stringify({createdAt:new Date().toISOString(),method:'已批准范围的正式应用接口；浏览器操作单独取证',input},null,2),{flag:'wx'});
const r=await call(`${base}/continuous-create`,input);
const summary={observedAt:new Date().toISOString(),status:r.status,batch:r.body.batch,requestId:r.body.requestId,error:r.body.error};
await writeFile(new URL('../evidence/08-amber-real-create.json',import.meta.url),JSON.stringify(summary,null,2),{flag:'wx'});
console.log(JSON.stringify({status:r.status,batchId:r.body.batch?.id,error:r.body.error,members:r.body.batch?.members?.map(m=>({componentId:m.componentId,requestId:m.requestId,taskId:m.taskId}))}));
if(r.status!==200)process.exitCode=1;
const images=await call(`${base}/image-coordination`);
await writeFile(new URL('../evidence/08-remaining-image-packages.json',import.meta.url),JSON.stringify({observedAt:new Date().toISOString(),...images},null,2),{flag:'wx'});
console.log(JSON.stringify({images:images.body.images?.map(i=>({id:i.id,pageId:i.pageId,owner:i.owner,taskPackage:i.taskPackage,members:i.members}))},null,2));

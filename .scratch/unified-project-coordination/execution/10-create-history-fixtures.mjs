import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,isAbsolute,dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {ProjectService} from '../../../src/editor/project-service.js';
import {createReferencePlanning} from '../../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../../src/editor/component-generation.js';
import {componentExecutionHooks} from '../../../src/editor/component-execution.js';
import {portableHooks} from '../../../src/editor/portable-project.js';
import {fixtureProductionReview} from '../../../test-support/production-review.js';

// 仅建立全新随机身份的隔离工程与其私有夹具记录；不读取或修改已有工程。
const args=process.argv.slice(2),option=key=>args[args.indexOf(key)+1];
const root=option('--root'),receiptPath=option('--receipt');
if(!args.includes('--root')||!args.includes('--receipt')||!isAbsolute(root??'')||!isAbsolute(receiptPath??''))throw new Error('用法：node 10-create-history-fixtures.mjs --root <实际工程根绝对路径> --receipt <独立回执绝对路径>');
const service=new ProjectService(resolve(root)),png=await readFile(new URL('../../../test/fixtures/panel.png',import.meta.url));
const receipt={schema:'historical-protection-fixtures-v1',createdAt:new Date().toISOString(),imageCalls:0,projects:[]};
for(const mode of ['eligible','unknown']){
 const p=await service.create({name:mode==='eligible'?'历史保护验收·未开始':'历史保护验收·未知执行',width:512,height:512}),id=p.id,pageId=p.pages[0].id,planning=createReferencePlanning(service);
 await service.importPng(id,{name:'可编辑历史素材',bytes:png});await service.addText(id,{content:'历史素材与文案'});
 await service.selectCodexProject(id,{actor:'user',host:'local',projectId:'isolated-history-'+id,name:'隔离历史工程归属'});
 let coordinator;
 for(const role of ['planning','editing']){
  const threadId=randomUUID();if(role==='editing')coordinator=threadId;
  await service.bindConversation(id,{actor:'user',role,operationId:'fixture-'+role,evidence:'受控历史夹具归属，不代表真实宿主身份',binding:{host:'local',projectId:'isolated-history-'+id,threadId,title:role==='planning'?'历史设计聊天':'历史制作聊天'}});
 }
 const uploaded=await planning.upload(id,{name:'历史结构参考.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({requestId:randomUUID(),text:'隔离历史夹具分析，不调用模型',context:{projectId:id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:id,pageId,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除普通文字',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'图标',description:'完整图标，排除其他图形',outputType:'透明PNG',englishName:'icon'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[],observations:['C01','C02'].map(componentId=>({componentId,sourceReferenceId:ref.id,sourceSha256:ref.sha256,referenceBBox:[0,0,80,48],includes:'完整主体',excludes:'其他内容',evidence:'受控夹具边界，不代表真实模型观察',observationMethod:'actual-image-review',status:'observed'}))}});
 const d=planning.state(id).draft;
 await planning.approve(id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}],stopCondition:'隔离历史夹具只核对状态，不调用图片；逐件合格即停',actor:'user',purpose:'production'});
 const approval=planning.state(id).approvals[0],batch=await service.createAssemblyBatch(id,{operationId:'fixture-original-batch',pageId,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d,{preservedLayerIds:service.current(id).pages[0].instances.map(n=>n.id)})},members:['C01','C02'].map(componentId=>({componentId,approvalId:approval.id,maxCalls:2}))});
 const hooks=portableHooks(service,componentExecutionHooks(service,createComponentGeneration(service,{adapter:async()=>{throw new Error('历史保护夹具禁止调用工作流');}}).hooks));
 const input={requestId:batch.members[0].requestId,text:'隔离历史夹具原请求',targetThreadId:coordinator,context:{projectId:id,pageId,batchId:batch.id,approvalId:approval.id,componentId:'C01',maxCalls:2}},record={...input,...await hooks.prepareRequest(input),status:'queued'};
 if(mode==='unknown'){record.status='unknown';record.error='隔离夹具：原执行状态未知，必须保留原请求';record.execution={state:'unknown',executorId:'fixture-unknown-owner'};record.context.status='unknown';}
 await hooks.onRecordChange(record);await hooks.saveRequest(record,randomUUID());
 service.current(id).sceneAssembly.batches[0].enabled=false;await service.save(id);
 const entry={mode,projectId:id,name:service.current(id).name,pageId,batchId:batch.id,requestId:record.requestId,taskId:record.context.id,approvalId:approval.id};
 if(mode==='eligible'){
  const archivePath=join(dirname(resolve(receiptPath)),'10-history-independent.layerscene.json');await mkdir(dirname(archivePath),{recursive:true});
  await writeFile(archivePath,JSON.stringify(await service.backupProject(id),null,2),{flag:'wx'});entry.backupPath=archivePath;
 }
 receipt.projects.push(entry);
}
await mkdir(dirname(resolve(receiptPath)),{recursive:true});await writeFile(resolve(receiptPath),JSON.stringify(receipt,null,2),{flag:'wx'});
console.log(JSON.stringify(receipt,null,2));

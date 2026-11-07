import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=new URL('./',import.meta.url),runFile=new URL('reward-run.json',base),run=JSON.parse(await readFile(runFile,'utf8'));
const origin='http://127.0.0.1:4325',html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
const save=async(name,value,exclusive=false)=>writeFile(new URL(name,base),JSON.stringify(value,null,2)+'\n',exclusive?{flag:'wx'}:{});
async function api(path,body){const r=await fetch(origin+'/api/projects/'+run.projectId+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),v=await r.json();if(!r.ok)throw Error(JSON.stringify({path,status:r.status,error:v.error,conversationWait:v.conversationWait}));return v;}
const mode=process.argv[2];
if(mode==='diagnose'){
 if(run.productionDiagnosticId)throw Error('已有原制作诊断，核对该记录');
 const s=await api('/continuous-state/'+run.pageId);if(!s.analysis?.isCurrentDraft)throw Error('原分析尚未回流');
 const result=await api('/conversations/diagnostics',{role:'editing',confirmed:true,context:{kind:'component-generation',projectId:run.projectId,pageId:run.pageId,referenceIds:[run.referenceId],workflow:s.draft.basis.workflow}});
 run.productionDiagnosticId=result.operation.operationId;await save('reward-production-diagnostic.json',{at:new Date().toISOString(),...result},true);await save('reward-run.json',run);console.log(JSON.stringify({id:run.productionDiagnosticId,state:result.operation.state}));
}else if(mode==='check-diagnostic'){
 const result=await api('/conversations/diagnostics/'+run.productionDiagnosticId);await save('reward-production-diagnostic-checked.json',{at:new Date().toISOString(),...result});console.log(JSON.stringify({id:run.productionDiagnosticId,state:result.operation.state,message:result.operation.message}));
}else if(mode==='confirm'){
 const s=await api('/continuous-state/'+run.pageId),d=s.draft;
 if(s.batch||run.batchId)throw Error('已有批次，核对原批次而非重新确认');
 if(!s.analysis?.isCurrentDraft||d.rows.length!==2||d.rows.some((r,i)=>r.id!==['C01','C02'][i]||r.outputType!=='透明PNG')||JSON.stringify(d.ordinaryTexts.map(x=>x.content))!==JSON.stringify(run.authorization.texts))throw Error('实际分析范围不符');
 if(JSON.stringify(s.scope.newComponentIds)!=='["C01","C02"]'||s.scope.blockedComponentIds.length)throw Error('新增范围不符');
 const diagnostic=await api('/conversations/diagnostics/'+run.productionDiagnosticId);if(diagnostic.operation.state!=='verified')throw Error('原制作诊断未通过');
 const p=await api(''),originalSha=createHash('sha256').update(JSON.stringify(p.pages.filter(x=>run.originalPageIds.includes(x.id)))).digest('hex');if(originalSha!==run.originalsSha256)throw Error('原页面已变化，停止本次确认');
 const page=p.pages.find(x=>x.id===run.pageId);if(page.instances.length!==2||run.baseline.some(b=>!page.instances.some(x=>x.id===b.instanceId&&x.versionId===b.versionId)))throw Error('基线保留层不符');
 const body={pageId:run.pageId,listDigest:d.digest,componentIds:['C01','C02'],actor:'user',purpose:'production',route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}],stopCondition:'单件合格即停；每件最多2次、总计最多4次；调用结果未知、平台拒绝、身份或界面版本变化、保留失败时停止对应新增调用，保全原结果，不转移旧额度。',expectedPageDigest:s.pageDigest,expectedScope:{members:s.scope.members,blockedComponentIds:s.scope.blockedComponentIds,newComponentIds:s.scope.newComponentIds},productionReview:{coverage:'full',preservation:{layout:'640×480；C01显示框x120,y80,w400,h300；C02显示框x220,y276,w200,h56；按实际PNG主体透明留白确定placement，两个保留层固定在最底部。',text:'三条独立文字领取奖励、金币 +100、确认；Microsoft YaHei 24px居中白色；文字框依次160,110,320,40；180,190,280,40；250,286,140,36。',values:'数值金币 +100逐字保留，属于独立可编辑文字，不进入图片。',overlay:'独立黑色Alpha128蒙层及游戏底图保持原始PNG字节、位置0,0、尺寸640×480、旋转0及底图在下蒙层在上的层级。',artwork:'两件透明PNG仅完整蓝色圆角底板青蓝边框顶部线、橙金圆角按钮底板浅金边框；保留原参考造型色彩和连续平面，排除普通文字、背景、蒙层与外围装饰。',changeArea:'新图层可见像素仅在[120,80,520,380)；区域外RGBA须与正式基线一致；原三页、旧素材与预算保持。'},preservedLayerIds:run.baseline.map(x=>x.instanceId),textDependencies:d.ordinaryTexts.map((t,i)=>({textIndex:i,content:t.content,kind:'component',componentId:i<2?'C01':'C02'}))}};
 const record={at:new Date().toISOString(),projectId:run.projectId,pageId:run.pageId,confirmationSource:'主代理执行用户已直接批准的两件新样本批次；不是人类亲手点击',status:'submission-started',body};await save('reward-batch-confirmation.json',record,true);
 const result=await api('/continuous-create',body);run.batchId=result.batch.id;run.status='batch-created';await save('reward-run.json',run);await save('reward-batch-confirmation.json',{...record,status:run.status,batchId:run.batchId,state:result.state});console.log(JSON.stringify({batchId:run.batchId,state:result.state},null,2));
}else if(mode==='state'){
 const s=await api('/continuous-state/'+run.pageId);await save('reward-current-state.json',s);console.log(JSON.stringify({analysis:s.analysis?.status,isCurrent:s.analysis?.isCurrentDraft,listDigest:s.draft?.digest,batchId:s.batch?.id,cards:s.cards.map(c=>({componentId:c.componentId,status:c.status,error:c.error,requestId:c.requestId,taskId:c.taskId})),assembly:s.assembly,productionReview:s.productionReview},null,2));
}else throw Error('模式为diagnose、check-diagnostic、confirm或state');

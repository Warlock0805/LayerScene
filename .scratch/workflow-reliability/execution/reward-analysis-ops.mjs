import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',runPath=new URL('./reward-run.json',import.meta.url),run=JSON.parse(await readFile(runPath,'utf8'));
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function api(path,body){const r=await fetch(origin+'/api/projects/'+run.projectId+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})}),v=await r.json();if(!r.ok)throw Error(JSON.stringify({path,status:r.status,error:v.error,conversationWait:v.conversationWait}));return v;}
const context={kind:'reference-analysis',projectId:run.projectId,pageId:run.pageId,referenceIds:[run.referenceId],visualBasis:{mode:'uploaded',referenceId:run.referenceId}};
const mode=process.argv[2];
if(mode==='diagnose'){
 if(run.analysisDiagnosticId)throw Error('已有原诊断，请核对，不重建');
 const v=await api('/conversations/diagnostics',{role:'editing',confirmed:true,context});run.analysisDiagnosticId=v.operation.operationId;
 await writeFile(new URL('./reward-analysis-diagnostic.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),...v},null,2)+'\n');
 await writeFile(runPath,JSON.stringify(run,null,2)+'\n');console.log(JSON.stringify({operationId:v.operation.operationId,state:v.operation.state,message:v.operation.message}));
}else if(mode==='check-diagnostic'){
 if(!run.analysisDiagnosticId)throw Error('没有原诊断');const v=await api('/conversations/diagnostics/'+run.analysisDiagnosticId);
 await writeFile(new URL('./reward-analysis-diagnostic-checked.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),...v},null,2)+'\n');console.log(JSON.stringify({operationId:v.operation.operationId,state:v.operation.state,message:v.operation.message}));
}else if(mode==='submit'){
 const p=await api('');if(run.analysisRequestId||p.continuousCreation?.analyses?.some(a=>a.pageId===run.pageId))throw Error('已有原分析，核对原请求，不重提');
 const diagnostic=await api('/conversations/diagnostics/'+run.analysisDiagnosticId);if(diagnostic.operation.state!=='verified')throw Error('原资料诊断尚未通过');
 const instructions='本请求只分析当前已批准的640×480奖励确认弹窗新页。实际查看所附结构参考，按准确轮廓形成五列清单：C01弹窗底板，显示框x120,y80,w400,h300，完整蓝色圆角底板、青蓝边框和顶部装饰线，排除“领取奖励”“金币 +100”“确认”、按钮、独立压暗蒙层和外围；C02确认按钮底板，显示框x220,y276,w200,h56，独立橙金圆角底板，排除全部普通文字与外围。两件输出透明PNG，英文名reward-panel、confirm-button。只有两件待制作美术，不添加成员。三条普通文字逐字为“领取奖励”“金币 +100”“确认”，独立可编辑文字层，分类fixed/variable/fixed；字体Microsoft YaHei 24px居中白色，T01 x160,y110,w320,h40，T02 x180,y190,w280,h40，T03 x250,y286,w140,h36；底板依赖分别C01、C01、C02。已有游戏底图和独立黑色Alpha128蒙层是正式保留层，不列为待制作成员，不修改原字节、尺寸、位置和层级。完整覆盖，布局/文字/数值/蒙层/范围外内容精确保留，变化只在[120,80,520,380)内。此分析阶段只实际观察并回写清单和两件边界，不执行图片调用、不写画布层、不代填审核状态；待正式一次批次确认冻结实际成员和额度后才由组件制作协调者统一派发、提交合格素材并连续完成文字与布局及实际整屏复核。后续已批准新额度为每件最多2次、总计最多4次，旧额度不转入；单件合格、未知、平台拒绝或限额均停止对应新调用。原三页、素材与旧任务保持。沿原信封协议回写，核验source.host为原生Codex hostId，不使用机器名；工作流指纹按实际manifest文件映射排序JSON摘要核对，身份和平台审批独立生效。';
 await writeFile(new URL('./reward-analysis-instructions.txt',import.meta.url),instructions+'\n',{flag:'wx'});
 const result=await api('/continuous-analysis',{pageId:run.pageId,referenceIds:[run.referenceId],visualBasis:context.visualBasis,instructions});
 run.analysisRequestId=result.request?.requestId??result.request?.id??result.requestId??result.state?.analysis?.requestId;
 run.status='analysis-submitted';await writeFile(new URL('./reward-analysis-submission.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),...result},null,2)+'\n',{flag:'wx'});await writeFile(runPath,JSON.stringify(run,null,2)+'\n');console.log(JSON.stringify({status:run.status,requestId:run.analysisRequestId,resultKeys:Object.keys(result)}));
}else throw Error('仅支持diagnose、check-diagnostic、submit');

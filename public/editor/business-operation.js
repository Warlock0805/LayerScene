// 业务阶段来自操作入口，不能由聊天角色或客户端能力标志代替。
export const componentAnalysisOperation=path=>path==='/api/planning-codex/requests'||/\/(?:continuous-analysis|(?:style|restyle)-page-analysis|batch-components\/analyze)$/.test(path);
export const continuousProductionOperation=path=>path.endsWith('/continuous-create');
export function selectedProductionScope(scope,ids){
 return {members:scope.members.filter(member=>ids.includes(member.componentId)),
  blockedComponentIds:scope.blockedComponentIds.filter(id=>ids.includes(id)),
  newComponentIds:scope.newComponentIds.filter(id=>ids.includes(id))};
}
export function allocateProductionBudgets(rows,ids,total){
 let remaining=total;
 return ids.map((componentId,index)=>{
  const cap=rows.find(row=>row.id===componentId)?.outputType==='单图'?4:6;
  const maxCalls=Math.min(cap,remaining-(ids.length-index-1));
  remaining-=maxCalls;
  return {componentId,maxCalls};
 });
}
export function businessOperationKind(path,input={}){
 if(componentAnalysisOperation(path))return /\/(?:style|restyle)-page-analysis$/.test(path)?'style-page-analysis':'reference-analysis';
 if(path==='/api/visual-codex/requests'||/\/batch-visual\/advance$/.test(path))return 'visual-draft';
 if(path==='/api/suite-codex/requests'||/\/suite-request$/.test(path))return 'suite-plan';
 return input.context?.kind??(path==='/api/codex/requests'?'editing':'component-generation');
}
export function preparationFeedback(preparation,submission,now=Date.now()){
 const diagnostic=preparation?.operation?.operation;
 const startedAt=diagnostic?.createdAt??Date.parse(preparation?.authorizedAt);
 if(now-startedAt>=30000){
  const waiting=diagnostic?.state==='pending-native'?'已收到主聊天回执，正在核对实际执行记录。':
   diagnostic?.claimedAt!==undefined?'主聊天已领取检查，正在等待检查回执。':'仍在等待主聊天的检查回执。可打开原主聊天查看进度。';
  return {delayed:true,message:`${waiting}需求已保存，${submission}尚未提交。`};
 }
 return {delayed:false,message:`正在检查主聊天。检查通过后会自动提交${submission}。`};
}
export function workflowPreflightDetails(error){
 const labels={identity:'聊天身份',messageDelivery:'消息投递',fileAccess:'工程文件访问',callback:'结果回写',imageRead:'图片读取',imageGeneration:'图片生成'};
 const wait=error.conversationWait,availability=error.preflight?.availability;
 const items=(error.preflight?.checks??[]).filter(check=>check.status!=='verified'&&check.ready!==true).map(check=>({
  label:check.name??labels[check.capability]??'连接检查',
  message:check.detail??check.message??(check.status==='unavailable'?'当前不可用':'尚未核验'),
  details:[...(check.files??[]).map(file=>file.path+(file.message?'：'+file.message:'')),...(check.action?[check.action]:[])]
 }));
 if(availability?.status&&availability.status!=='available')items.push({label:'主聊天可用性',message:availability.message,details:[]});
 const replace=['deleted','archived','moved'].includes(availability?.status),unbound=['project-binding-required','role-binding-required'].includes(wait?.reason);
 if(!items.length)items.push({message:unbound?'请绑定本工程的主聊天。':error.message,details:[]});
 return {items,binding:replace||unbound?{...wait,replace}:null};
}

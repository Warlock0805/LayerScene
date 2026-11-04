// 修正来源只投影已由原工作流成功登记的审核，不产生新的质量结论。
export function correctionFor(task, phase) {
 const phases=phase==='solid'?['direct','solid']:phase==='recovery'?['direct','solid','alpha','single','recovery']:[phase];
 const sources=(task.events??[]).filter(event=>!event.lateReturn&&event.input?.operation==='reject-reviewed'&&event.application?.authority&&!event.application.authority.error&&phases.includes(event.input.arguments?.phase)).map(event=>{
  const args=event.input.arguments;
  return {operationId:event.operationId,phase:args.phase,attemptId:args.attempt_id,candidateSha256:args.candidate_sha256,reason:args.reason,review:structuredClone(args.review)};
 });
 return sources.length?{correction:{targetPhase:phase,sources}}:{};
}

export function analysisResultIssue(request) {
 if(request?.status!=='completed')return '';
 const label={rejected:'分析结果未通过 · 需要修订',conflict:'分析结果待核对 · 当前修订已保留'}[request.application?.status];
 return label?label+(request.application.message?'：'+request.application.message:''):'';
}
export function analysisFeedback(request) {
 const labels={submitting:'正在提交分析，尚未确认排队',queued:'分析消息已排队，尚未收到开始处理回执',running:'聊天已回写正在分析',unknown:'分析等待超时或处理结果未知，未收到确定结果',closed:'已结束此次分析等待，历史记录保留',completed:'已收到分析回复',failed:'分析请求失败'};
 const e=request.execution;
 const execution=e?(e.queueReason?' · '+e.queueReason:'')+(e.reservedAt?' · 名额预留于 '+new Date(e.reservedAt).toLocaleString():'')+(e.startedAt?' · 实际开始于 '+new Date(e.startedAt).toLocaleString():'')+(e.endedAt?' · 执行结束于 '+new Date(e.endedAt).toLocaleString():''):'';
 const time=value=>value?new Date(value).toLocaleString():'';
 return (analysisResultIssue(request)||labels[request.status]||request.status)+(request.createdAt?' · 提交于 '+time(request.createdAt):'')+(request.updatedAt?' · 状态更新于 '+time(request.updatedAt):'')+execution+(request.status==='unknown'?'。请核对原聊天；若不再需要此次分析，可明确结束等待。不会自动重发。':request.status==='closed'?'。迟到结果不会自动应用；如需分析，请重新明确提交。':request.error?'。'+request.error:'');
}

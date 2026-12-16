// 只展示已落盘的任务投影。统计按需读取，不能触发制作或修改授权。
const progressPhases={direct:'透明优先',single:'单图',solid:'纯色中间图',alpha:'透明处理',recovery:'补救'};
const tokenRoles={main:'主对话',image:'图片执行者',alpha:'独立透明执行者'};
const known=value=>Number.isFinite(value)?value.toLocaleString('zh-CN'):'未知';
const spanTime=value=>Number.isFinite(value)?(value<60000?`${(value/1000).toFixed(1)} 秒`:`${Math.floor(value/60000)} 分 ${Math.floor(value/1000)%60} 秒`):'未知';
const percentage=value=>Number.isFinite(value)?(100*value).toFixed(1)+'%':'未知';
const progressNode=(tag,text,className)=>{
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(className)node.className=className;
 return node;
};

export function projectedCanvasProgress(run){
 const s=run.summary,skipped=new Set(s.blocked?.filter(i=>i.state==='blocked_infrastructure').map(i=>i.component_id));
 const blocked=new Set(s.blocked?.filter(i=>i.state!=='blocked_infrastructure').map(i=>i.component_id));
 let qualified=0,failed=0;
 for(const m of run.members){
  if(m.status==='qualified')qualified++;
  else if(!skipped.has(m.stageComponentId)&&(blocked.has(m.stageComponentId)||s.failed?.includes(m.stageComponentId)||
   ['failed_max_attempts','rejected_content'].includes(m.stages?.at(-1)?.status)))failed++;
 }
 const next=s.next&&run.members.find(m=>m.stageComponentId===s.next.component_id);
 return {id:run.requestId,label:`清单第 ${run.target.listVersion} 版 · ${run.members.length} 项 · ${run.requestId.slice(0,8)}`,
  total:run.members.length,qualified,failed,skipped:skipped.size,
  reserved:s.reserved_calls,limit:s.call_limit,receipts:s.call_evidence?.recorded_return_receipts,
  failures:s.consecutive_infrastructure_failures,threshold:s.infrastructure_failure_limit,
  current:next?[next.componentId,next.row?.name].filter(Boolean).join(' '):null,phase:s.next?.phase,
  paused:run.paused||s.circuit_open||s.stop_reason==='approved_call_limit',issue:run.authorityError,
  latest:run.latestQualified};
}

export function projectedBatchProgress(page){
 const calls=page.originalCalls;
 if(!calls)return null;
 const members=page.members.filter(m=>!page.approval?.componentIds||page.approval.componentIds.includes(m.id));
 const skipped=new Set(calls.skippedComponentIds),current=members.find(m=>m.id===calls.nextComponentId);
 const qualified=m=>m.artifacts.some(a=>a.kind==='qualified'&&(!page.request?.approvalId||a.requestId===page.request.approvalId)&&
  m.decisions.findLast(d=>d.artifactId===a.id)?.verdict!=='reject');
 return {id:page.request?.approvalId??page.listEntryId,label:page.name,total:members.length,
  qualified:members.filter(qualified).length,skipped:skipped.size,
  failed:members.filter(m=>!skipped.has(m.id)&&!qualified(m)&&m.status==='failed').length,
  reserved:calls.reserved,limit:calls.limit,receipts:calls.receipts,
  failures:calls.consecutiveInfrastructureFailures,threshold:calls.infrastructureFailureLimit,
  current:current?`${current.id} ${current.name}`:null,phase:calls.nextPhase,
  paused:!!calls.stopReason,issue:page.issues?.[0],latest:calls.latestQualified};
}

function usageTable(headers,rows){
 const table=progressNode('table');
 const tr=progressNode('tr');
 for(const text of headers)tr.append(progressNode('th',text));
 const head=progressNode('thead'),body=progressNode('tbody');
 head.append(tr);
 for(const row of rows){
  const line=progressNode('tr');
  for(const item of row)line.append(progressNode('td',item));
  body.append(line);
 }
 table.append(head,body);
 return table;
}
function drawProductionUsage(parent,data){
 const {reserved,actual,actualLowerBound,receipts,unknown,qualified,firstPass,firstPassRate,durationMs,coverage,reason,components=[]}=data;
 const amount=actual==null&&actualLowerBound>0?'至少 '+known(actualLowerBound):known(actual);
 const average=coverage==='partial'?`已记录区间每件合格组件平均 ${known(data.tokens?.observedPerQualified)}`:
  `每件合格组件平均 ${known(data.tokens?.averagePerQualified)}`;
 const coverageLabel={complete:'已完整覆盖',partial:'部分覆盖',unknown:'缺少计量证据'}[coverage]??'未知';
 const row=(name,{tokens={},toolCalls})=>[name,known(toolCalls),known(tokens.input),known(tokens.cachedInput),
  known(tokens.uncachedInput),known(tokens.output),known(tokens.total)];
 parent.replaceChildren(
  progressNode('p',`预留 ${known(reserved)} 次 · 可证实调用 ${amount} 次 · 已收回执 ${known(receipts)} 次 · 结果未知 ${known(unknown)} 次`),
  progressNode('p',`合格 ${known(qualified)} 件 · 一次成功 ${known(firstPass)} 件（占已预留组件 ${percentage(firstPassRate)}） · 制作时间跨度 ${spanTime(durationMs)}`),
  progressNode('strong',`Token · ${coverageLabel} · ${average}`),
  usageTable(['执行者','工具次数','输入','其中缓存','未缓存','输出','合计'],[
   ...(data.roles??[]).map(r=>row(tokenRoles[r.role]??r.role,r)),row(coverage==='complete'?'全链路':'已记录',data)]),
  progressNode('p','制作时间跨度包含等待。缓存输入已计入输入总量。Token 为可归属的实测用量，订阅扣费以平台账单为准。'));
 if(reason)parent.append(progressNode('p',reason));
 if(components.length){
  const detail=progressNode('details');
  detail.append(progressNode('summary','按组件查看'),
   usageTable(['组件','预留','回执','未知','合格','一次成功','时间跨度'],components.map(m=>[
    m.componentId,known(m.reserved),known(m.receipts),known(m.unknown),m.qualified==null?'未知':m.qualified?'是':'否',
    m.firstPass==null?'未知':m.firstPass?'是':'否',spanTime(m.durationMs)])));
  parent.append(detail);
 }
}

export function createComponentProgress(root,fetchUsage){
 root.classList.add('component-progress');
 root.hidden=true;
 const selector=progressNode('select'),state=progressNode('strong'),counts=progressNode('p'),budget=progressNode('p');
 selector.setAttribute('aria-label','查看制作任务');
 const overview=progressNode('div',null,'component-progress-overview');
 const text=progressNode('div'),latest=progressNode('a',null,'component-progress-latest');
 latest.target='_blank';latest.rel='noopener';
 const usage=progressNode('details',null,'component-usage'),body=progressNode('div'),retry=progressNode('button','更新统计');
 retry.type='button';
 usage.append(progressNode('summary','查看制作消耗'),retry,body);
 text.append(selector,state,counts,budget);
 overview.append(text,latest);
 root.append(overview,usage);
 let tasks=[],selected,stamp='',sequence=0,optionsKey='',imageKey='';
 async function refresh(){
  const task=selected,turn=++sequence;
  if(!task||!usage.open)return;
  retry.disabled=true;
  try{
   const data=await fetchUsage(task.id);
   if(turn===sequence&&root.isConnected)drawProductionUsage(body,data);
  }catch{
   if(turn===sequence)body.textContent='暂时无法读取统计，可稍后重试。制作进度不受影响。';
  }finally{if(turn===sequence)retry.disabled=false;}
 }
 usage.ontoggle=()=>{if(usage.open)return refresh();};
 retry.onclick=refresh;
 function show(task){
  const changed=selected?.id!==task?.id;
  root.hidden=!task;
  selected=task;
  if(changed){
   ++sequence;
   if(!task)usage.open=false;
   body.replaceChildren();body.textContent='';retry.disabled=false;
  }
  if(!task){stamp='';imageKey='';latest.replaceChildren();return;}
  selector.value=task.id;
  const signature=JSON.stringify(task);
  if(signature===stamp)return;
  stamp=signature;
  const {qualified,total,failed,skipped,reserved,limit,receipts,threshold,failures,current,phase,issue}=task;
  const title=issue?'制作记录待核对':qualified===total?'全部合格':task.paused?'已停止新增派发':current?'当前组件':'等待核对';
  state.textContent=[title,!issue&&current,!issue&&progressPhases[phase]].filter(Boolean).join(' · ');
  counts.textContent=`${issue?'上次核验 · ':''}合格 ${qualified} / ${total} · 待制作 ${Math.max(0,total-qualified-failed-skipped)} · 失败 ${failed} · 暂跳过 ${skipped}`;
  budget.textContent=`已预留 ${known(reserved)} / ${known(limit)} · 收到回执 ${known(receipts)} · 剩余 ${known(limit-reserved)} 次`+
   (threshold?` · 连续异常 ${known(failures)} / ${threshold}`:'');
  const asset=!issue&&task.latest;
  latest.hidden=!asset;
  if(asset&&imageKey!==asset.imageUrl){
   imageKey=asset.imageUrl;
   const img=progressNode('img');
   img.alt=asset.name??asset.componentId;
   img.src=latest.href=asset.imageUrl;
   latest.replaceChildren(img,progressNode('span','最新合格 PNG · '+asset.componentId));
  }
  if(usage.open){
   if(changed)body.textContent='正在核对制作记录…';
   void refresh();
  }
 }
 selector.onchange=()=>show(tasks.find(task=>task.id===selector.value));
 return values=>{
  const followLatest=selected?.id===tasks[0]?.id;
  tasks=values;
  const key=JSON.stringify(tasks.map(task=>[task.id,task.label]));
  if(optionsKey!==key){
   optionsKey=key;
   selector.hidden=tasks.length<2;
   selector.replaceChildren(...tasks.map(task=>Object.assign(progressNode('option',task.label),{value:task.id})));
  }
  show(followLatest?tasks[0]:tasks.find(task=>task.id===selected?.id)??tasks[0]);
 };
}

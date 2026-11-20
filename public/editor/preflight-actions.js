export function mountPreflightActions({root,prefix,api,error,projectId,context,isCurrent,onReport,compact=false,hasBindingAction=()=>false,readyButton}){
 const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const host=el('div'),controls=el('div'),status=el('p'),instructions=el('pre');
 status.id=prefix+'-recovery-status';status.setAttribute('role','status');status.tabIndex=-1;
 instructions.id=prefix+'-renew-instructions';instructions.hidden=true;
 host.append(controls,status,instructions);root.append(host);
 const base=`/api/projects/${encodeURIComponent(projectId)}`;
 const draft=error.recoveryDraftId?base+'/pending-drafts/'+encodeURIComponent(error.recoveryDraftId):null;
 let report=error.preflight??{},wait=error.conversationWait,diagnostic=report.diagnostic,renewal,openOperationId,busy=false;
 if(diagnostic?.message&&!compact)status.textContent=diagnostic.message;
 const recheckContext=structuredClone(context??{});
 const currentContext=()=>({...recheckContext,role:wait?.role??recheckContext.role,pageId:wait?.pageId??recheckContext.pageId});
 const current=()=>host.isConnected&&isCurrent();
 const update=result=>{
  report=result.recovery??result;
  if(report.diagnostic)diagnostic=report.diagnostic;
  else if(diagnostic?.state==='verified'&&wait?.pageId!==report.conversationWait?.pageId)diagnostic=null;
  wait=report.conversationWait;
  if(renewal&&renewal.operationId!==report.renewal?.operationId){renewal=null;instructions.hidden=true;}
  onReport(report);
 };
 async function recheck(){
  const result=await api(draft?draft+'/preflight':base+'/conversations/preflight',draft?{}:currentContext());
  if(!current())return;
  update(result);
  status.textContent=compact?'':report.ready?'当前业务能力已核对通过。请在原功能继续。':'已核对当前业务能力，请按显示的原因处理。';
 }
 async function showDiagnostic(operation){
  if(!current()||!operation)return;
  diagnostic=operation;
  if(operation.state==='verified'){await recheck();if(current()&&!report.ready&&!compact)status.textContent='只读诊断已通过，仍有业务检查项待处理。';}
  else if(compact){onReport({...report,diagnostic:operation});status.textContent='';}
  else status.textContent=operation.message??'请核对本次只读诊断的原结果。';
 }
 function button(id,label,action){
  const node=el('button',label);node.id=prefix+'-'+id;node.type='button';node.disabled=busy;
  node.onclick=async()=>{
   if(busy||!current())return;
   busy=true;for(const control of controls.children)control.disabled=true;
   try{await action();}catch(error){if(current())status.textContent=error.message;}
   finally{
    busy=false;
    if(current()){
     const restoreFocus=document.activeElement===node;
     render();
     if(restoreFocus){
      const next=compact?(controls.children[0]??(report.ready?readyButton:null)):null;
      (controls.querySelector('#'+node.id)??next??status).focus();
     }
    }
   }
  };
  controls.append(node);
 }
 function render(){
  controls.replaceChildren();
  if(report.ready||compact&&hasBindingAction())return;
  const knownBlock=report.checks?.some(check=>['unavailable','denied','blocked'].includes(check.status));
  const startDiagnostic=report.canDiagnose&&!diagnostic&&(!compact||!knownBlock&&!report.renewal);
  const finished=compact?['verified','failed','blocked','expired','cancelled']:['verified'];
  const checkDiagnostic=diagnostic&&!finished.includes(diagnostic.state)&&/^probe-[a-f0-9]{64}$/.test(diagnostic.operationId);
  if(!compact||!startDiagnostic&&!checkDiagnostic&&!report.renewal&&!renewal)
   button('recheck',compact?'重新检查':'重新核对业务能力',recheck);
  if(startDiagnostic)button('diagnose',compact?'检查主聊天（0 次生图）':'运行只读诊断（0 次生图）',async()=>{
   const result=await api(draft?draft+'/diagnose':base+'/conversations/preflight',draft?{confirmed:true}:
    {...currentContext(),confirmed:true,recoveryAction:'diagnose'});
   if(current())await showDiagnostic(result.diagnostic);
  });
  if(checkDiagnostic&&(!compact||!report.renewal&&!renewal)){
   button('diagnostic-check',compact?'查看检查结果':'核对诊断结果',async()=>showDiagnostic((await api(base+'/conversations/diagnostics/'+diagnostic.operationId)).operation));
  }
  if(report.renewal&&!renewal)button('renew','续期当前聊天连接',async()=>{
   const target=report.renewal,result=await api(base+'/current-session/renew-begin',{confirmed:true,operationId:target.operationId});
   if(!current())return;
   renewal=target;openOperationId=crypto.randomUUID();
   instructions.textContent=`请在原工程主聊天执行以下核验指令：\n${JSON.stringify({tool:result.instructions.tool,arguments:result.instructions.arguments},null,2)}`;
   instructions.hidden=false;
   status.textContent='续期已准备。原主聊天完成文件核验后，点击「核验并保存连接续期」。';
  });
  if(renewal){
   button('open-chat','打开原主聊天',async()=>{
    const result=await api(base+'/conversations/open',{operationId:openOperationId,role:renewal.role,expectedThreadId:renewal.threadId,viaDesktopLink:true});
    if(current())status.textContent=result.operation?.message??'已核对原聊天打开操作。';
   });
   button('renew-complete','核验并保存连接续期',async()=>{
    await api(base+'/current-session/renew-complete',{confirmed:true,operationId:renewal.operationId,threadId:renewal.threadId});
    if(!current())return;
    renewal=null;instructions.hidden=true;await recheck();
   });
  }
 }
 if(draft||wait?.role||recheckContext.role)render();
 return host;
}

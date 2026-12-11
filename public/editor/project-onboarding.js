// 只在已发起操作需要准备聊天时提示。绑定与实际开始均在项目与聊天中确认。
export function initProjectOnboarding({getProject,getPage,isActive=()=>true,onBind,summary}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const dialog=el('dialog',null,'project-onboarding'),title=el('h2',null,'project-onboarding-title');
 const scope=el('p'),description=el('p','本次操作尚未开始。可仅准备身份后返回原功能，也可明确选择「准备主聊天并开始」接着执行本次已确认任务。');
 const status=el('p',null,'project-onboarding-status'),bind=el('button',null,'project-onboarding-bind');
 const back=el('button','返回原功能','project-onboarding-later'),actions=el('div');
 dialog.className='card modal-card';dialog.hidden=true;dialog.setAttribute('aria-labelledby',title.id);
 status.setAttribute('role','status');actions.className='modal-actions';
 bind.type=back.type='button';actions.append(back,bind);
 dialog.append(title,scope,description,status,actions);document.body.append(dialog);
 let context=null;

 function current(wait){
  return wait?.projectId===getProject()?.id&&(!wait?.pageId||wait.pageId===getPage()?.id)&&isActive();
 }

 function close(restore=true){
  if(!context)return;
  const {wait,focus}=context;
  context=null;dialog.close();dialog.hidden=true;
  if(restore&&current(wait)&&focus?.isConnected&&!focus.disabled)focus.focus();
 }

 back.onclick=()=>close();
 bind.onclick=()=>{
  const wait=context?.wait;
  if(!wait)return;
  close(false);
  if(current(wait))return onBind(wait);
 };
 dialog.oncancel=event=>{event.preventDefault();close();};

 return {
  updateBinding(id,value){
   if(id!==getProject()?.id||!isActive())return;
   summary.textContent=value.bindingStatus==='verified'?'已保存核验绑定':
    value.bindingStatus==='saved-unverified'?'已有绑定记录，真实身份及可用性待核对':
    value.bindingStatus==='unavailable'?'绑定状态待核对':'尚未准备本工程主聊天';
  },
  requireBinding(wait){
   if(!wait||!current(wait))return;
   close();
   context={wait,focus:document.activeElement};
   const projectRequired=wait.reason==='project-binding-required',editingRequired=wait.reason==='role-binding-required';
   title.textContent=projectRequired||editingRequired?'请先准备本工程主聊天':'请先核对 Codex 连接与主聊天';
   scope.textContent=getProject().name;
   status.textContent=projectRequired?'尚未准备本工程主聊天。原输入已保留。':
    editingRequired?'当前任务所需的主聊天职责尚未准备。原输入与预算已保留。':
    '当前连接或聊天尚未通过本次操作的检查。原输入与预算已保留。';
   bind.textContent=projectRequired||editingRequired?'准备或选择主聊天':'前往项目与聊天';
   dialog.hidden=false;dialog.showModal();bind.focus();
  },
  close
 };
}

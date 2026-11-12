export function initSubscriptionSettings({root,api}) {
 const element=(tag,text,id)=>{
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  if (id) node.id=id;
  return node;
 };
 const button=(label,id,action)=>{
  const node=element('button',label,id);
  node.type='button';
  node.onclick=action;
  return node;
 };
 const panel=element('section');
 panel.className='card modal-card';
 panel.style.maxHeight='85vh';
 panel.style.overflowY='auto';
 const status=element('p','','subscription-status');
 status.setAttribute('role','status');
 const feedback=element('p','','subscription-feedback');
 feedback.setAttribute('aria-live','polite');
 const usage=element('p','','subscription-usage');
 const models=element('p','','subscription-models');
 const manage=element('a','管理 ChatGPT 用量');
 manage.href='https://chatgpt.com/settings/usage';
 manage.target='_blank';
 manage.rel='noopener noreferrer';
 const accounts=element('select','','subscription-accounts');
 const accountLabel=element('label','本机账号');
 accountLabel.append(accounts);
 let generation=0,busy=false,timer,background,returnFocus,state;
 const back=button('返回原界面','subscription-back',close);
 const authorize=button('Continue with ChatGPT','subscription-authorize',()=>run('/authorize',{}));
 const renew=button('重新授权所选账号','subscription-renew',()=>run('/authorize',{accountId:accounts.value}));
 const cancel=button('取消授权','subscription-cancel',()=>run('/cancel',{}));
 const check=button('检查当前账号的模型目录','subscription-check',()=>run('/check',{}));
 const signOut=button('退出当前账号','subscription-sign-out',()=>run('/sign-out',{}));
 const actions=[authorize,renew,cancel,check,signOut];
 panel.append(element('h2','ChatGPT 订阅'),back,status,feedback,accountLabel,authorize,renew,cancel,check,signOut,models,
  element('p','分析使用个人 ChatGPT 订阅额度。额外积分和独立 API 计费需要单独选择。'),usage,manage);
 root.append(panel);

 function render(value) {
  state=value;
  status.textContent=[value.message,value.account?.label].filter(Boolean).join(' ');
  feedback.textContent=value.feedback??'';
  models.textContent=value.models.status==='listed'
   ?'该账号的模型目录：'+(value.models.items.map(item=>item.name).join('、')||'当前没有可选模型')+'。输入能力需通过实际调用验证。'
   :value.models.status==='unavailable'?'模型目录暂不可用。':'尚未检查模型目录。';
  const counts=value.usage.lastReported?.counts;
  const reported=counts?['input_tokens','output_tokens','total_tokens'].filter(key=>counts[key]!==undefined).map(key=>({
   input_tokens:'输入 '+counts[key],output_tokens:'输出 '+counts[key],total_tokens:'合计 '+counts[key]
  })[key]).join('、'):'';
  usage.textContent=value.usage.message+' 剩余订阅用量以 ChatGPT 为准。'+
   (value.usage.canTryOnce?' 核对用量后，可在工程对话明确提交一次新分析。':'')+(reported?' 最近一次收到的模型用量（token）：'+reported+'。':'');
  const previous=accounts.value;
  accounts.replaceChildren(...value.accounts.map((item,index)=>{
   const option=element('option',item.label+' · '+(index+1));
   option.value=item.id;
   return option;
  }));
  accounts.value=value.accounts.some(item=>item.id===previous)?previous:value.account?.id??'';
  refreshControls();
 }
 function refreshControls() {
  const pending=state?.pending===true;
  accountLabel.hidden=!state?.accounts.length;
  renew.hidden=accountLabel.hidden;
  cancel.hidden=!pending;
  check.hidden=!['connected','expired'].includes(state?.status);
  signOut.hidden=!state?.account || state.status==='signed-out';
  for (const action of actions) action.disabled=busy || (pending && action!==cancel);
  accounts.disabled=busy || pending;
 }
 function schedule() {
  clearTimeout(timer);
  if (!root.hidden && state?.pending) timer=setTimeout(()=>run(),800);
 }
 async function run(path='',body) {
  if (busy) return;
  const own=generation;
  busy=true;
  refreshControls();
  try {
   const value=await api('/api/subscription'+path,body);
   if (generation===own) render(value);
  } catch (error) {
   if (generation===own) feedback.textContent=error.message;
  } finally {
   if (generation===own) {
    busy=false;
    refreshControls();
    schedule();
   }
  }
 }
 function close() {
  generation++;
  busy=false;
  clearTimeout(timer);
  root.hidden=true;
  for (const [node,inert] of background??[]) node.inert=inert;
  background=null;
  returnFocus?.focus();
 }
 root.onkeydown=event=>{
  if (event.key==='Escape') {
   event.preventDefault();
   event.stopPropagation();
   close();
  } else if (event.key==='Tab') {
   const controls=[back,accounts,...actions,manage].filter(node=>!node.disabled&&!node.hidden&&!(node===accounts&&accountLabel.hidden));
   const index=controls.indexOf(document.activeElement);
   event.preventDefault();
   event.stopPropagation();
   const next=index<0?(event.shiftKey?controls.length-1:0):(index+(event.shiftKey?-1:1)+controls.length)%controls.length;
   controls[next]?.focus();
  }
 };
 return {async open() {
  if (!root.hidden) return;
  returnFocus=document.activeElement;
  background=[...document.body.children].filter(node=>node!==root).map(node=>[node,node.inert]);
  for (const [node] of background) node.inert=true;
  root.hidden=false;
  back.focus();
  await run();
 }};
}

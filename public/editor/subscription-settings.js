export const analysisEffortLabels={'':'服务默认',none:'关闭推理',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最高'};
const analysisPreferenceKey=accountId=>'layerscene-analysis-preference:'+accountId;
const emptyAnalysisOptions={accountId:null,models:[]};

export function bindSubscriptionAnalysisChoices({modelSelect,effortSelect,onChange}) {
 let options=emptyAnalysisOptions,preference,selection,disabled=false,rendered;
 function option(value,label) {
  return Object.assign(document.createElement('option'),{value,textContent:label});
 }
 function render() {
  const {accountId,models}=options;
  const selected=models.find(model=>model.id===preference?.model);
  const efforts=selected?.reasoningEfforts??[];
  selection={accountId,model:preference?(selected?.id??''):undefined,
   reasoningEffort:efforts.includes(preference?.reasoningEffort)?preference.reasoningEffort:''};
  const key=JSON.stringify([models,efforts,!!selected]);
  if(rendered!==key){
   rendered=key;
   modelSelect.replaceChildren(...(models.length===0?[option('','请检查订阅模型目录')]:
    [...(selected?[]:[option('','请重新选择可用模型')]),...models.map(model=>option(model.id,model.name))]));
   effortSelect.replaceChildren(...['',...efforts].map(effort=>option(effort,analysisEffortLabels[effort])));
  }
  modelSelect.value=selection.model??'';
  effortSelect.value=selection.reasoningEffort;
  modelSelect.disabled=disabled||!models.length;
  effortSelect.disabled=disabled||!efforts.length;
 }
 function setOptions(next=emptyAnalysisOptions) {
  if(options.accountId!==next.accountId)preference=null;
  options=next;
  if(options.accountId){
   try{
    const saved=JSON.parse(localStorage.getItem(analysisPreferenceKey(options.accountId)));
    if(typeof saved?.model==='string'&&saved.model)preference=saved;
   }catch{}
  }
  if(!preference&&options.models.length)preference={model:options.models[0].id,reasoningEffort:''};
  render();
 }
 function save(model,reasoningEffort) {
  if(!options.accountId||!options.models.some(item=>item.id===model))return;
  preference={model,reasoningEffort};
  try{localStorage.setItem(analysisPreferenceKey(options.accountId),JSON.stringify(preference));}catch{}
  render();
  onChange?.();
 }
 modelSelect.onchange=()=>save(modelSelect.value,'');
 effortSelect.onchange=()=>save(selection.model,effortSelect.value);
 window.addEventListener('storage',event=>{
  if(options.accountId&&event.key===analysisPreferenceKey(options.accountId)){
   setOptions(options);
   onChange?.();
  }
 });
 setOptions();
 return {setOptions,selection:()=>selection,setDisabled(value){disabled=value;render();}};
}

export function initSubscriptionSettings({root,api,onClose}) {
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
 const analysisOptions=element('fieldset','','subscription-analysis-options');
 analysisOptions.className='subscription-analysis-options';
 const modelSelect=element('select','','subscription-analysis-model'),effortSelect=element('select','','subscription-reasoning-effort');
 const modelLabel=element('label','分析模型'),effortLabel=element('label','推理强度');
 modelLabel.append(modelSelect);
 effortLabel.append(effortSelect);
 analysisOptions.append(element('legend','订阅分析设置'),modelLabel,effortLabel);
 const analysisChoices=bindSubscriptionAnalysisChoices({modelSelect,effortSelect});
 const manage=element('a','管理 ChatGPT 用量');
 manage.href='https://chatgpt.com/settings/usage';
 manage.target='_blank';
 manage.rel='noopener noreferrer';
 const accounts=element('select','','subscription-accounts');
 const accountLabel=element('label','本机账号');
 accountLabel.append(accounts);
 const codexEmail=element('input','','subscription-codex-email');
 codexEmail.type='email';codexEmail.autocomplete='off';codexEmail.spellcheck=false;codexEmail.maxLength=254;
 const codexEmailLabel=element('label','Codex 当前登录邮箱');codexEmailLabel.append(codexEmail);
 const initialComparison='未自动核验 Codex 登录身份。请在 Codex 中确认当前邮箱，此处仅在本页比较，不保存输入。';
 const comparison=element('p',initialComparison,'subscription-account-comparison');comparison.setAttribute('role','status');
 let generation=0,busy=false,timer,background,returnFocus,state,comparisonRevision=0;
 const back=button('返回原界面','subscription-back',close);
 const authorize=button('添加新账号','subscription-authorize',()=>run('/authorize',{addAccount:true}));
 const registrationHint=element('p','','subscription-registration-hint');
 const statusLabels={connected:'已连接',expired:'已过期','signed-out':'已退出','identity-only':'未授权订阅用量',ineligible:'订阅不可用'};
 const renew=button('重新授权所选账号','subscription-renew',()=>run('/authorize',{accountId:accounts.value}));
 const cancel=button('取消授权','subscription-cancel',()=>run('/cancel',{}));
 const check=button('检查当前账号的模型目录','subscription-check',()=>run('/check',{}));
 const signOut=button('退出当前账号','subscription-sign-out',()=>run('/sign-out',{}));
 const compare=button('检查绑定账号','subscription-compare-account',compareAccounts);
 const actions=[renew,authorize,cancel,check,signOut,compare];
 const accountCheck=element('section');accountCheck.append(element('h3','核对 Codex 账号'),codexEmailLabel,compare,comparison);
 panel.append(element('h2','ChatGPT 订阅'),back,status,feedback,accountLabel,renew,authorize,cancel,registrationHint,check,signOut,analysisOptions,
  accountCheck,element('p','分析使用你已授权的 ChatGPT 订阅连接。'),usage,manage);
 root.append(panel);
 const normalizeEmail=value=>String(value??'').trim().toLowerCase();
 const validEmail=value=>value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
 function resetComparison(){comparisonRevision++;comparison.textContent=initialComparison;}
 codexEmail.oninput=resetComparison;
 window.addEventListener('focus',()=>{if(root.hidden)return;codexEmail.value='';resetComparison();void run();});

 async function compareAccounts(){
  const email=normalizeEmail(codexEmail.value);
  if(!validEmail(email)){comparison.textContent='请填写你在 Codex 中看到的当前登录邮箱。';return;}
  await run('',undefined,value=>{
   if(normalizeEmail(codexEmail.value)!==email)return;
   const subscribedEmail=normalizeEmail(value.account?.label);
   if(!value.account||['unconfigured','signed-out'].includes(value.status))comparison.textContent='叠境订阅尚未连接。请在这里用你要用于分析的 ChatGPT 账号授权。';
   else if(!validEmail(subscribedEmail))comparison.textContent='当前订阅授权没有可比较的邮箱，无法判断是否一致。';
   else if(email!==subscribedEmail)comparison.textContent='邮箱不一致：你填写的 Codex 登录邮箱与叠境当前订阅邮箱不同。若要使用同一账号，请用目标账号重新授权叠境订阅。';
   else comparison.textContent='邮箱一致：你填写的邮箱与叠境当前订阅邮箱相同。这不代表已核验桌面会话身份或订阅权限。';
  },error=>{comparison.textContent='未能读取当前订阅，无法核对绑定账号。'+error.message;});
 }

 function render(value) {
  const selectedAccount=value.account?.id===state?.account?.id?accounts.value:value.account?.id;
  if(value.account?.id!==state?.account?.id||value.status!==state?.status)resetComparison();
  state=value;
  status.textContent=[value.message,value.account?.label].filter(Boolean).join(' ');
  feedback.textContent=value.feedback===value.message?'':value.feedback??'';
  analysisChoices.setOptions(value.analysisOptions);
  const counts=value.usage.lastReported?.counts;
  const reported=counts?['input_tokens','output_tokens','total_tokens'].filter(key=>counts[key]!==undefined).map(key=>({
   input_tokens:'输入 '+counts[key],output_tokens:'输出 '+counts[key],total_tokens:'合计 '+counts[key]
  })[key]).join('、'):'';
  usage.textContent=value.usage.message+' 剩余订阅用量以 ChatGPT 为准。'+
   (value.usage.canTryOnce?' 核对用量后，可在工程对话明确提交一次新分析。':'')+(reported?' 最近一次收到的模型用量（token）：'+reported+'。':'');
  authorize.textContent=value.registrationPending?'继续添加新账号':'添加新账号';
  renew.className=value.accounts.length?'primary':'';
  authorize.className=value.accounts.length?'':'primary';
  registrationHint.textContent=value.registrationPending?'上次添加尚未完成。继续添加会复用已取得的应用注册。':
   value.accounts.length?'登录已有账号或续期，请选择账号并重新授权。只有添加新账号才会申请新注册。':'首次连接请选择「添加新账号」，在浏览器中使用 ChatGPT 登录。';
  accounts.replaceChildren(...value.accounts.map((item,index)=>{
   const option=element('option',[item.label,index+1,item.id===value.account?.id?'当前':'',statusLabels[item.status]??'待核对'].filter(Boolean).join(' · '));
   option.value=item.id;
   return option;
  }));
  accounts.value=value.accounts.some(item=>item.id===selectedAccount)?selectedAccount:value.account?.id??value.accounts[0]?.id??'';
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
  codexEmail.disabled=busy || pending;
  analysisChoices.setDisabled(busy || pending);
 }
 function schedule() {
  clearTimeout(timer);
  if (!root.hidden && state?.pending) timer=setTimeout(()=>run(),800);
 }
 async function run(path='',body,afterRead,onError) {
  if (busy) return;
  const own=generation,comparisonAtStart=comparisonRevision;
  busy=true;
  refreshControls();
  try {
   const value=await api('/api/subscription'+path,body);
   if (generation===own){const current=comparisonAtStart===comparisonRevision;render(value);if(current)afterRead?.(value);}
  } catch (error) {
   if (generation===own){feedback.textContent=error.message;if(comparisonAtStart===comparisonRevision)onError?.(error);}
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
  codexEmail.value='';resetComparison();
  clearTimeout(timer);
  root.hidden=true;
  for (const [node,inert] of background??[]) node.inert=inert;
  background=null;
  returnFocus?.focus();
  onClose?.(state?.analysisOptions);
 }
 root.onkeydown=event=>{
  if (event.key==='Escape') {
   event.preventDefault();
   event.stopPropagation();
   close();
  } else if (event.key==='Tab') {
   const controls=[back,accounts,...actions.filter(action=>action!==compare),modelSelect,effortSelect,codexEmail,compare,manage].filter(node=>!node.disabled&&!node.hidden&&!(node===accounts&&accountLabel.hidden));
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
  accounts.value='';
  back.focus();
  await run();
 }};
}

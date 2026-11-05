// 工程开始提示只读取准备状态；实际绑定统一进入项目与聊天工作台。
export function initProjectOnboarding({api,getProject,getPage,isActive=()=>true,onBind,onMetadata=()=>{},summary}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const overlay=el('div',null,'project-onboarding'),card=el('section'),title=el('h2','开始工程创作','project-onboarding-title');
 const scope=el('p'),status=el('p',null,'project-onboarding-status'),bind=el('button','前往绑定项目','project-onboarding-bind'),later=el('button','稍后绑定，先本地编辑','project-onboarding-later'),retry=el('button','重新核对引导状态','project-onboarding-retry');
 overlay.className='resource-purge-overlay';overlay.hidden=true;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby',title.id);card.className='card';
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');for(const n of [bind,later,retry])n.type='button';
 card.append(title,scope,el('p','可先在本机查看、导入图片、手动编辑、保存及导出。使用Codex前，先绑定项目和规划聊天；界面编辑聊天在对应任务中按需准备。'),status,bind,later,retry);overlay.append(card);document.body.append(overlay);
 let context=null;
 const current=own=>own===context&&own.projectId===getProject()?.id&&own.pageId===getPage()?.id&&isActive();
 const visible=n=>{if(!n?.isConnected||n.disabled)return false;for(let p=n;p;p=p.parentElement)if(p.hidden||p.inert)return false;return true;};
 function close(restore=true){const own=context;if(!own)return;context=null;overlay.hidden=true;for(const [n,inert]of own.inert)n.inert=inert;if(restore&&own.projectId===getProject()?.id&&isActive())[own.focus===document.body?null:own.focus,document.querySelector('#conversation-button')].find(visible)?.focus();}
 function show(own){
  if(!current(own)||!overlay.hidden)return;
  own.focus=document.activeElement;own.inert=[...document.body.children].filter(n=>n!==overlay).map(n=>[n,n.inert]);for(const [n]of own.inert)n.inert=true;
  overlay.hidden=false;card.scrollTop=0;later.focus();
 }
 function paint(value){
  const label=value.bindingStatus==='verified'?'已保存核验绑定':value.bindingStatus==='saved-unverified'?'已有绑定记录，真实身份及可用性待核对':value.bindingStatus==='unavailable'?'绑定状态待核对':'尚未绑定Codex项目与规划聊天';
  summary.textContent=label+(value.deferred&&value.bindingStatus!=='verified'?' · 已选择先本地编辑，可从项目与聊天绑定。':'');
  status.textContent=label+'。'+(value.bindingStatus==='saved-unverified'?'请在项目与聊天核对原记录。':'绑定准备完成后返回工程，单独点击开始才执行任务。');
 }
 async function load(own){
  try{const value=await api(`/api/projects/${own.projectId}/onboarding`);if(!current(own))return;paint(value);if(value.shouldPrompt)show(own);else close(false);}
  catch(error){if(current(own)){status.textContent='引导状态核对失败：'+error.message+'。可重试核对或选择先本地编辑。';show(own);}}
 }
 later.onclick=async()=>{
  const own=context;if(!own||own.busy)return;own.busy=true;later.disabled=bind.disabled=retry.disabled=true;
  try{const value=await api(`/api/projects/${own.projectId}/onboarding`,{deferred:true});if(own.projectId===getProject()?.id&&isActive())onMetadata(value.projectMetadata);if(current(own)){paint(value);close();}}
  catch(error){if(current(own))status.textContent='稍后选择保存失败：'+error.message+'。原状态和输入保留，请重试。';}
  finally{own.busy=false;if(!context||context===own)later.disabled=bind.disabled=retry.disabled=false;}
 };
 bind.onclick=()=>{if(!context||context.busy)return;const own=context;close(false);if(own.projectId===getProject()?.id&&isActive())return onBind();};
 retry.onclick=()=>context&&!context.busy?load(context):undefined;
 document.addEventListener('keydown',event=>{
  if(overlay.hidden)return;
  if(event.key==='Escape'){event.preventDefault();void later.onclick();}
  if(event.key==='Tab'){const controls=[bind,later,retry].filter(n=>!n.disabled),i=controls.indexOf(document.activeElement);event.preventDefault();controls[(i+(event.shiftKey?-1:1)+controls.length)%controls.length]?.focus();}
 });
 return {updateBinding(id,value){if(id!==getProject()?.id||!isActive())return;paint({...value,deferred:getProject()?.onboarding?.deferred===true});if(value.bound)close(false);},async open(){close(false);const own={projectId:getProject()?.id,pageId:getPage()?.id,inert:[],busy:false};if(!own.projectId)return;context=own;later.disabled=bind.disabled=retry.disabled=false;summary.textContent='正在核对本工程的绑定准备状态…';scope.textContent=getProject().name;status.textContent='正在核对本工程的绑定准备状态…';await load(own);},close};
}

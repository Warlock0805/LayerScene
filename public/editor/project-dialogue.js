const statusLabels={
 queued:'已排队',running:'正在执行文字分析',saving:'正在保存分析结果',completed:'分析已保存',limited:'用量或速率受限',
 failed:'分析未完成',blocked:'等待订阅条件','save-failed':'分析结果保存失败',unknown:'原分析结果未知',interrupted:'派发前已中断'
};
const isActive=task=>task.status==='queued'||task.status==='running'||task.status==='saving';
const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});

function resultList(title,items) {
 const heading=element('h3',title),list=element('ul','');
 for(const item of items)list.append(element('li',item));
 return [heading,list];
}

export function initProjectDialogue({root,api,getProject,getPage,onBack}) {
 const find=id=>root.querySelector('#project-dialogue-'+id);
 const input=find('input'),submit=find('submit'),feedback=find('feedback'),history=find('history');
 const drafts=new Map();
 let scope=null,timer=null;
 function render(current,tasks) {
  const entries=tasks.map(task=>{
   const card=element('article','');
   card.className='project-dialogue-task';
   card.append(element('p',task.input.text),element('p',statusLabels[task.status]??task.status));
   if(task.message)card.append(element('p',task.message));
   if(task.context.pageDigest!==current.context.pageDigest){
    const source=element('p','分析目标：'+task.context.pageName+' · '+task.context.width+' × '+task.context.height);
    source.className='muted';
    card.append(source);
   }
   if(task.saveStatus!=='saved'&&task.response.status==='completed'&&task.validation.status==='valid'){
    card.append(element('p','模型已完成，结果已通过校验。'));
   }
   if(task.status==='unknown'&&task.usageStatus==='unknown')card.append(element('p','此请求的订阅用量待核对。'));
   if(task.result){
    card.append(...resultList('设计建议',task.result.advice));
    if(task.result.questions.length)card.append(...resultList('待澄清项',task.result.questions));
   }else if(task.response?.rawText){
    const details=element('details','');
    details.append(element('summary','查看已收到的原文'),element('pre',task.response.rawText));
    card.append(details);
   }
   if(task.canRecover){
    const recover=element('button','补存原返回');
    recover.id='project-dialogue-recover-'+task.id;
    recover.type='button';
    recover.onclick=async()=>{
     recover.disabled=true;
     try{await api(current.path+'/recover',{taskId:task.id});if(scope===current){feedback.textContent='';await refresh(current);}}
     catch(error){if(scope===current)feedback.textContent=error.message;}
     finally{recover.disabled=false;}
    };
    card.append(recover);
   }
   return card;
  });
  history.replaceChildren(...entries);
 }
 function updateButtons(current) {
  submit.disabled=!current?.context||current.submitting;
 }
 function poll(current) {
  clearTimeout(timer);
  timer=setTimeout(()=>refresh(current),800);
 }
 async function refresh(current) {
  try{
   const state=await api(current.path+'?pageId='+encodeURIComponent(current.pageId));
   if(scope!==current)return;
   current.context=state.context;
   find('context').textContent=state.context.projectName+' · '+state.context.pageName+' · '+state.context.width+' × '+state.context.height;
   render(current,state.tasks);
   if(state.tasks.some(isActive))poll(current);
  }catch(error){if(scope===current)feedback.textContent=error.message;}
  finally{if(scope===current)updateButtons(current);}
 }
 function saveDraft(current) {
  if(current&&!current.submitting)drafts.set(current.key,{text:input.value});
 }
 async function send(event) {
  event.preventDefault();
  const current=scope,text=input.value.trim();
  if(!current?.context||current.submitting)return;
  if(!text){input.focus();return;}
  const previous=drafts.get(current.key),operationId=previous?.text===text&&previous.operationId||crypto.randomUUID();
  drafts.set(current.key,{text,operationId});
  current.submitting=true;
  updateButtons(current);
  feedback.textContent='正在保存本轮要求…';
  clearTimeout(timer);
  try{
   await api(current.path,{operationId,pageId:current.pageId,expectedPageDigest:current.context.pageDigest,text});
   drafts.delete(current.key);
   if(scope!==current)return;
   input.value='';
   feedback.textContent='';
   await refresh(current);
  }catch(error){
   if(scope!==current)return;
   feedback.textContent=error.message;
   if(error.status===409)await refresh(current);
  }finally{current.submitting=false;if(scope===current)updateButtons(current);}
 }
 input.oninput=()=>saveDraft(scope);
 submit.onclick=send;
 find('form').onsubmit=send;
 find('back').onclick=()=>onBack();
 return {
  open(){
   const project=getProject(),page=getPage();
   if(!project||!page)return;
   scope={path:'/api/projects/'+project.id+'/project-dialogue',pageId:page.id,key:project.id+':'+page.id};
   input.value=drafts.get(scope.key)?.text??'';
   find('context').textContent=project.name+' · '+page.name;
   history.replaceChildren();
   feedback.textContent='';
   updateButtons(scope);
   return refresh(scope);
  },
  close(){
   clearTimeout(timer);
   scope=null;
  }
 };
}

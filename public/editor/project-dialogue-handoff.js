export function initDialogueHandoff({find,api,refresh,isCurrent}) {
 const panel=find('handoff'),summary=find('handoff-summary'),notes=find('handoff-notes'),chats=find('handoff-chats');
 const source=find('history-source'),text=find('history-text'),save=find('save-history'),form=find('history-form'),feedback=find('handoff-feedback');
 const node=(tag,content)=>Object.assign(document.createElement(tag),{textContent:content});
 const unknownOpening='旧聊天打开结果尚未确认，请在 Codex 核对所列聊天。';
 let current=null;
 function set(state,scope) {
  current=scope;
  const sections=state?.sections??[];
  const content=sections.map(section=>{
   const group=node('section',''),list=node('ul','');
   for(const item of section.items){
    const row=node('li',item.name+(item.source?' · 来源 '+item.source:''));
    if(item.text)row.append(node('pre',item.text));
    list.append(row);
   }
   group.append(node('h3',section.title),list);
   return group;
  });
  summary.replaceChildren(...content);
  notes.replaceChildren(...(state?.notes??[]).map(note=>{
   const row=node('li',note.source+' · '+note.createdAt);
   row.append(node('pre',note.text));
   return row;
  }));
  chats.replaceChildren(...(state?.chats??[]).map(chat=>{
   const row=node('li',chat.role+' · '+chat.title+' · '+(chat.codexProjectName??chat.codexProjectId)+' · 聊天 '+chat.threadId);
   const open=node('button','打开旧聊天'),check=node('button','核对原打开请求');
   open.type=check.type='button';
   open.id='project-dialogue-open-history-'+chat.key;
   check.id='project-dialogue-check-history-'+chat.key;
   const openingPath=scope.path+'/open-history-chat';
   const openingKey='layerscene-history-open:'+scope.path+'/'+chat.key;
   open.disabled=!!sessionStorage.getItem(openingKey);
   check.hidden=!open.disabled;
   if(open.disabled&&!feedback.textContent)feedback.textContent=unknownOpening;
   let checking=false;
   function showReceipt(operationId,message,confirmed){
    if(sessionStorage.getItem(openingKey)!==operationId)return;
    if(confirmed)sessionStorage.removeItem(openingKey);
    if(current?.path!==scope.path)return;
    feedback.textContent=message;
    const visibleOpen=chats.querySelector('#'+open.id),visibleCheck=chats.querySelector('#'+check.id);
    if(visibleOpen&&visibleCheck){
     visibleOpen.disabled=!confirmed;
     visibleCheck.hidden=confirmed;
     if(confirmed&&document.activeElement===visibleCheck)visibleOpen.focus();
    }
   }
   function applyReceipt(operationId,result){
    showReceipt(operationId,result?.operation?.message??unknownOpening,['completed','failed'].includes(result?.state));
   }
   open.onclick=async()=>{
    if(sessionStorage.getItem(openingKey))return;
    const operationId=crypto.randomUUID();
    sessionStorage.setItem(openingKey,operationId);
    open.disabled=true;
    check.hidden=false;
    try{
     applyReceipt(operationId,await api(openingPath,{operationId,key:chat.key}));
    }catch(error){
     const unconfirmed=!error.status||error.status>=500;
     showReceipt(operationId,unconfirmed?unknownOpening:error.message+' 可按所列项目和聊天标识在 Codex 查找。',!unconfirmed);
    }
   };
   check.onclick=async()=>{
    const operationId=sessionStorage.getItem(openingKey);
    if(!operationId||checking)return;
    checking=true;
    if(current?.path===scope.path)feedback.textContent='正在核对原打开请求…';
    try{
     const query='?operationId='+encodeURIComponent(operationId)+'&key='+encodeURIComponent(chat.key);
     applyReceipt(operationId,await api(openingPath+query));
    }catch{
     showReceipt(operationId,unknownOpening,false);
    }finally{
     checking=false;
    }
   };
   row.append(open,check);
   return row;
  }));
 }
 async function submit(event) {
  event.preventDefault();
  const scope=current;
  if(!scope||scope.savingHistory)return;
  if(!source.value.trim()||!text.value.trim()){feedback.textContent='请填写历史来源及核对后的内容。';return;}
  scope.savingHistory=true;
  save.disabled=true;
  try{
   await api(scope.path+'/history',{source:source.value,text:text.value});
   if(!isCurrent(scope))return;
   source.value=text.value='';
   feedback.textContent='补充历史已保存。可在本轮参考资料中选择使用。';
   await refresh(scope);
  }catch(error){if(isCurrent(scope))feedback.textContent=error.message;}
  finally{scope.savingHistory=false;if(isCurrent(scope))save.disabled=false;}
 }
 save.onclick=form.onsubmit=submit;
 return {set,clear(){current=null;panel.open=false;source.value=text.value=feedback.textContent='';save.disabled=false;set(null,null);}};
}

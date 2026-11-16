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
   const open=node('button','打开旧聊天');
   open.type='button';
   open.id='project-dialogue-open-history-'+chat.key;
   const openingKey='layerscene-history-open:'+scope.path+'/'+chat.key;
   open.disabled=!!sessionStorage.getItem(openingKey);
   if(open.disabled&&!feedback.textContent)feedback.textContent=unknownOpening;
   open.onclick=async()=>{
    if(sessionStorage.getItem(openingKey))return;
    const operationId=crypto.randomUUID();
    sessionStorage.setItem(openingKey,operationId);
    open.disabled=true;
    let unconfirmed=true;
    try{
     const result=await api(scope.path+'/open-history-chat',{operationId,key:chat.key});
     unconfirmed=!['completed','failed'].includes(result?.state);
     if(current?.path===scope.path)feedback.textContent=result?.operation?.message??unknownOpening;
    }catch(error){
     unconfirmed=!error.status||error.status>=500;
     if(current?.path===scope.path)feedback.textContent=unconfirmed?unknownOpening:error.message+' 可按所列项目和聊天标识在 Codex 查找。';
    }finally{
     if(!unconfirmed){
      sessionStorage.removeItem(openingKey);
      open.disabled=false;
      const next=current?.path===scope.path&&chats.querySelector('#'+open.id);
      if(next)next.disabled=false;
     }
    }
   };
   row.append(open);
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

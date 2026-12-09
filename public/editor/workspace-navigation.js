// 内部工具迁移时沿用稳定面板 ID，功能归属集中在此。
export const workspaceFunctions = [
 {id:'creation',label:'界面设计',button:'visual-button',panels:['visual-drafts','batch-visual-creation']},
 {id:'analysis',label:'组件分析',button:'reference-button',panels:['reference-planning']},
 {id:'production',label:'组件制作',button:'generation-button',panels:['component-generation','production-experience','batch-component-production']},
 {id:'style',label:'风格管理',button:'style-button',panels:['style-versions','suite-plan']},
 {id:'assets',label:'素材管理',button:'assets-button',panels:['assets-management']},
 {id:'tasks',label:'任务记录',button:'task-recovery-button',panels:['task-recovery']},
 {id:'batch-tasks',label:'批量任务',button:'batch-tasks-button',panels:['batch-task-management']}
];

export function projectMainConversation(state){
 const bindings=['planning','editing'].map(role=>state?.[role]?.current);
 if(!bindings.every(binding=>binding?.currentSession?.protocol==='current-session-open-v1'))return null;
 const [planning,editing]=bindings;
 if(!['host','projectId','threadId'].every(key=>planning[key]===editing[key]))return null;
 return {title:planning.title,summary:`工程主聊天：${planning.title} · 已保存绑定；业务开始前核验可用性`};
}

export function createWorkspaceNavigation({getContext,onChat}) {
 const $=selector=>document.querySelector(selector);
 let active=null,lastWorkspace='creation';
 function refresh(){
  const context=getContext();if(!context)return;
  const {project,page,source,selectedIds}=context;
  const main=projectMainConversation(project.conversationBindings);
  const chat=$('#workspace-chat');
  chat.hidden=lastWorkspace==='creation';
  chat.textContent=main?'工程主聊天':'组件制作聊天';
  chat.title=main?.summary??'';
  chat.onclick=()=>onChat?.('editing');
  $('#workspace-context').textContent=`${project.name} · ${page.name} · ${page.width} × ${page.height} 像素 · ${source?'当前原图：'+source.name:'尚未选择原图，可在主工作区选择'} · 已选 ${selectedIds.length} 个对象`;
  for(const entry of workspaceFunctions){
   const current=active===entry.id;
   $('#'+entry.button).setAttribute('aria-expanded',String(current));
   $('#'+entry.button).setAttribute('aria-current',String(current));
   $('#'+entry.id+'-tools').hidden=!current;
  }
 }
 const buttons=['visual-button','generation-button'].map(id=>$('#'+id));
 $('#workflow-navigation').onkeydown=event=>{
  const index=buttons.indexOf(document.activeElement);if(index<0)return;
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:['ArrowDown','ArrowRight'].includes(event.key)?(index+1)%buttons.length:['ArrowUp','ArrowLeft'].includes(event.key)?(index+buttons.length-1)%buttons.length:null;
  if(next===null)return;event.preventDefault();buttons[next].focus();
 };
 return {show(panelId,functionId){active=workspaceFunctions.find(entry=>entry.id===functionId)?.id??workspaceFunctions.find(entry=>entry.panels.includes(panelId))?.id??null;if(active==='creation')lastWorkspace='creation';else if(['analysis','production'].includes(active))lastWorkspace='production';refresh();},close(){active=null;refresh();},buttonFor(panelId){const entry=panelId==='batch-component-production'?workspaceFunctions.find(entry=>entry.id===active):workspaceFunctions.find(entry=>entry.panels.includes(panelId));return entry?$('#'+entry.button):null;},refresh};
}

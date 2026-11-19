import {randomUUID} from 'node:crypto';
import {digest} from './reference-planning.js';
import {pageDraft, stylePageDraft, visualPageState} from './page-state.js';

const records=value=>Array.isArray(value)?value:[];
const clean=value=>typeof value==='string'?value.trim():'';

export function dialogueHistoryNotes(project) {
 return records(project.projectDialogue?.historyNotes);
}

export function dialogueHandoff(project,pageId) {
 const page=project.pages.find(page=>page.id===pageId);
 const visual=visualPageState(project,pageId),input=visual.input;
 const scope=project.suitePlanning?.scope;
 const draft=stylePageDraft(project,pageId)??pageDraft(project,pageId);
 const styles=[...records(project.styleLibrary?.versions),...records(project.savedStyles?.styles)];
 const analyses=records(project.referencePlanning?.requests).filter(task=>task.context?.pageId===pageId);
 const components=new Map(project.components.map(component=>[component.id,component.name]));
 const sections=[];
 const add=(title,items)=>{if(items.length)sections.push({title,items});};
 add('已保存需求',[
  ...(input?[{name:page.name,source:input.digest,text:[input.functions,input.visualRequirements,input.creationControls?.instructions,input.creationControls?.layoutRequirements].filter(Boolean).join('\n')}]:[]),
  ...analyses.filter(task=>clean(task.context.instructions)).map(task=>({name:'组件分析要求',source:task.requestId,text:task.context.instructions})),
  ...(scope?.description?[{name:'整套 UI 范围',source:scope.digest,text:scope.description}]:[])
 ]);
 add('已保存风格',styles.map(style=>({name:style.name,source:style.id,text:Object.values(style.rules??{}).filter(value=>typeof value==='string').join('\n')})));
 add('组件清单',draft?[{name:'清单版本 '+draft.version,source:draft.digest,text:draft.rows.map(row=>row.id+' '+row.name+' · '+row.outputType+'\n'+row.description).join('\n')}]:[]);
 add('素材与参考',[
  ...records(project.referencePlanning?.references).filter(ref=>!ref.deletedAt&&(!ref.source?.pageId||ref.source.pageId===pageId)).map(ref=>({name:ref.name,source:ref.id,text:ref.file+' · SHA-256 '+ref.sha256})),
  ...project.versions.filter(version=>!version.deletedAt).map(version=>({name:components.get(version.componentId)??'组件版本',source:version.id,text:version.width+' × '+version.height+' · SHA-256 '+version.sha256}))
 ]);
 const tasks=[
  ...records(project.componentGeneration?.tasks).filter(task=>task.pageId===pageId).map(task=>({name:task.row?.name??task.componentId??'组件制作',source:task.requestId??task.id,text:task.status})),
  ...analyses.map(task=>({name:'组件分析',source:task.requestId,text:task.status})),
  ...visual.attempts.map(task=>({name:'整体视觉稿',source:task.requestId??task.id,text:task.status}))
 ];
 add('旧任务记录',tasks);
 return {sections,chats:dialogueHistoryChats(project),notes:dialogueHistoryNotes(project)};
}

function historySlots(source,role){
 return [source[role],...(role==='editing'?records(source.interfaces).map(item=>item.editing):[])];
}

export function dialogueHistoryChats(project) {
 const state=project.conversationBindings;
 const sources=[{...state,projectId:project.id},...records(state?.sources)];
 const chats=new Map();
 for(const source of sources){
  const historical=records(source.projectHistory);
  const snapshots=[source,...historical.toReversed()];
  for(const snapshot of snapshots)for(const role of ['planning','editing']){
   const legacyRole=role==='planning'?'界面设计':'组件制作';
   for(const slot of historySlots(snapshot,role))for(const binding of [slot?.current,...records(slot?.history)]){
    if(!binding?.id||!binding.threadId||!binding.host||!binding.projectId)continue;
    const key=digest([binding.host,binding.projectId,binding.threadId]);
    if(chats.has(key))continue;
    const matchesProject=project=>project?.host===binding.host&&project.projectId===binding.projectId;
    const original=historical.find(item=>matchesProject(item.codexProject)&&historySlots(item,role)
     .some(slot=>slot?.current?.id===binding.id||records(slot?.history).some(entry=>entry.id===binding.id)));
    const originalProject=original?.codexProject??(matchesProject(source.codexProject)?source.codexProject:null);
    chats.set(key,{key,role:legacyRole,title:binding.title,host:binding.host,threadId:binding.threadId,
     codexProjectId:binding.projectId,codexProjectName:originalProject?.name,sourceProjectId:source.projectId});
   }
  }
 }
 return [...chats.values()];
}

export function saveDialogueHistoryNote(service,id,body) {
 const source=clean(body?.source),text=clean(body?.text);
 if(!source||source.length>500||!text||text.length>8000)throw service.editError('请填写历史来源（500 字以内）及核对后的内容（8000 字以内）。');
 return service.candidateOperation(id,async()=>{
  const project=service.current(id),notes=dialogueHistoryNotes(project);
  const previous=notes.find(note=>note.source===source&&note.text===text);
  if(previous)return {note:structuredClone(previous)};
  const note={id:randomUUID(),source,text,sourceProjectId:id,createdAt:new Date().toISOString()};
  await service.save(id,{projectDialogue:{...project.projectDialogue,historyNotes:[...notes,note]}});
  return {note:structuredClone(note)};
 });
}

import {digest} from './reference-planning.js';
import {currentInterfaceVersionId, pageSourceImage} from './page-state.js';
import {sourceReader} from './saved-styles.js';
import {dialogueHistoryNotes} from './project-dialogue-history.js';

const kinds=new Set(['page','style','component','history']);
const identifier=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value);
export const maxDialogueReferences=20;

export function dialoguePageVersion(project,pageId) {
 const source=pageSourceImage(project,pageId);
 const reference=source?.kind==='reference'?project.referencePlanning?.references.find(item=>item.id===source.id):null;
 if(reference?.source?.kind==='page-source')return reference.source.candidateId??reference.id;
 return currentInterfaceVersionId(project,pageId)??reference?.source?.candidateId??source?.id??null;
}

export function dialoguePageContent(project,page,interfaceId) {
 const layers=page.instances.slice(0,80).map(layer=>{
  const layout={name:layer.name,x:layer.x,y:layer.y,width:layer.width,height:layer.height,rotation:layer.rotation};
  return layer.type==='text'?{...layout,text:layer.content.slice(0,1000)}:{...layout,componentId:layer.componentId,versionId:layer.versionId};
 });
 return {interfaceId,interfaceVersionId:dialoguePageVersion(project,page.id),pageDigest:digest(page),width:page.width,height:page.height,layers,
  omittedLayerCount:page.instances.length-layers.length};
}

function referenceOptions(project,target) {
 const {id:projectId,name:projectName}=project;
 const local=target?.projectId===projectId;
 const targetPage=local?project.pages.find(page=>page.id===target.pageId):null;
 const used=new Set(targetPage?.instances.map(layer=>layer.versionId).filter(Boolean));
 const interfaces=project.conversationBindings?.interfaces??[];
 const option=(kind,id,name,content,preferred=false)=>{
  const snapshot={projectId,projectName,kind,id,name,content};
  return {...snapshot,digest:digest(snapshot),selectedByDefault:local&&preferred};
 };
 const pages=project.pages.filter(page=>page.id!==targetPage?.id).map(page=>{
  const interfaceId=interfaces.find(item=>item.pageIds.includes(page.id))?.id??null;
  const content=dialoguePageContent(project,page,interfaceId);
  const related=!!interfaceId&&interfaceId===target?.interfaceId||page.instances.some(layer=>used.has(layer.versionId));
  return option('page',page.id,page.name,content,related);
 });
 const library=project.styleLibrary,formal=(library?.versions??[]).filter(style=>style?.status==='formal');
 const saved=(project.savedStyles?.styles??[]).filter(style=>style?.status==='saved');
 const preferredStyle=library?.pageBindings?.[targetPage?.id]??library?.selectedVersionId??formal.at(-1)?.id??saved.at(-1)?.id;
 const styles=[...formal,...saved].filter(style=>style.rules&&typeof style.digest==='string').map(style=>{
  const rules=Object.fromEntries(['palette','shape','material','effects'].filter(key=>typeof style.rules[key]==='string').map(key=>[key,style.rules[key].slice(0,4000)]));
  const visualReferences=(style.references??[]).map(({id,name,width,height,sha256})=>({id,name,width,height,sha256}));
  return option('style',style.id,style.name,{number:style.number,status:style.status,styleDigest:style.digest,rules,visualReferences},style.id===preferredStyle);
 });
 const components=new Map(project.components.map(component=>[component.id,component]));
 const versions=project.versions.flatMap(version=>{
  const component=components.get(version.componentId);
  if(!component||component.deletedAt||version.deletedAt)return [];
  const artworkText=component.textTreatment?.kind==='artwork'?component.textTreatment.content?.slice(0,1000):undefined;
  return [option('component',version.id,component.name,{
   componentId:component.id,width:version.width,height:version.height,sha256:version.sha256,
   ...(artworkText?{artworkText}:{})
  },used.has(version.id))];
 });
 const notes=dialogueHistoryNotes(project).map(note=>option('history',note.id,note.source,{
  text:note.text,sourceProjectId:note.sourceProjectId,createdAt:note.createdAt
 }));
 const references=[...pages,...styles,...versions,...notes];
 let defaults=0;
 for(const option of references)if(option.selectedByDefault&&++defaults>maxDialogueReferences)option.selectedByDefault=false;
 return references;
}

export function localDialogueReferences(project,target) {
 return referenceOptions(project,target);
}

export function normalizeDialogueSelections(service,value) {
 if(!Array.isArray(value)||value.length>maxDialogueReferences)throw service.editError('每轮请选择至多 20 项参考资料。');
 const seen=new Set();
 return value.map(item=>{
  if(!identifier(item?.projectId)||!kinds.has(item.kind)||!identifier(item.id)||!/^[0-9a-f]{64}$/.test(item.digest))throw service.editError('请选择可核对版本的工程参考资料。');
  const {projectId,kind,id,digest}=item,key=[projectId,kind,id].join('/');
  if(seen.has(key))throw service.editError('每项参考资料只需选择一次。');
  seen.add(key);
  return {projectId,kind,id,digest};
 });
}

export async function externalDialogueReferences(service,id,sourceProjectId) {
 service.current(id);
 if(!identifier(sourceProjectId)||sourceProjectId===id)throw service.editError('请选择另一个可读取的来源工程。');
 try{
  const {reader}=await sourceReader(service,id,sourceProjectId);
  return referenceOptions(reader.current());
 }catch{
  throw service.editError('来源工程不可读取，请重新选择或恢复后再核对。',409);
 }
}

export async function freezeDialogueReferences(service,project,target,selections) {
 if(!selections.length)return [];
 const options=new Map([[project.id,referenceOptions(project,target)]]);
 const references=[];
 for(const selection of selections){
  if(!options.has(selection.projectId))options.set(selection.projectId,await externalDialogueReferences(service,project.id,selection.projectId));
  const match=options.get(selection.projectId).find(item=>item.kind===selection.kind&&item.id===selection.id&&item.digest===selection.digest);
  if(!match)throw service.editError('所选参考资料已变化或无法读取，请重新核对后提交。',409);
  const {selectedByDefault,...snapshot}=match;
  references.push(snapshot);
 }
 if(Buffer.byteLength(JSON.stringify(references))>128*1024)throw service.editError('所选参考资料内容较多，请减少本轮参考范围。');
 return references;
}

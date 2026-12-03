import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {stableId} from './batch-workbench-layout.js';
import {sourceVersions} from './canvas-component-observation.js';
import {validId} from './canvas-sources.js';
import {latestPageSourceReference} from './page-state.js';

export function createProjectStyleSample(service,workbench){
 const error=(message,status=400)=>service.editError(message,status);

 function pagesWithSources(project){
  return project.pages.flatMap(page=>{
   const original=latestPageSourceReference(project,page.id),{sources}=sourceVersions(project,page.id);
   const source=sources.find(source=>source.kind==='original'&&source.id===original?.id)??sources.find(source=>source.kind==='original');
   return source?[{pageId:page.id,name:page.name,businessState:page.businessState??null,
    sourceVersionId:source.id,sourceSha256:source.sha256,sourceFile:source.file}]:[];
  });
 }

 async function read(projectId,pageId){
  if(!validId(pageId))throw error('请从工程画布选择代表界面。');
  const project=await service.readCanvasProject(projectId);
  service.pageFor(project,pageId);
  const pages=pagesWithSources(project).map(({sourceFile,...page})=>page),scopes=[];
  for await(const {record} of workbench.registeredBatches()){
   const scope=record?.projectStyleSample;
   if(scope?.projectId===projectId&&scope.pages.some(page=>page.pageId===pageId)){
    const reference=record.sampleStyle?.references.at(-1);
    scopes.push({id:record.id,pages:scope.pages,updatedAt:record.updatedAt,
     ...(reference?{reference:{pageId:scope.pages.find(page=>page.itemId===reference.source.itemId)?.pageId,
      sha256:reference.image.sha256,confirmedAt:reference.confirmedAt}}:{})});
   }
  }
  return {pages,scopes:scopes.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id))};
 }

 async function create(projectId,input){
  const {pageIds,...other}=input??{};
  if(Object.keys(other).length||!Array.isArray(pageIds)||!pageIds.length||pageIds.length>500||
   pageIds.some(id=>!validId(id))||new Set(pageIds).size!==pageIds.length)
   throw error('请选择本工程中带原图的界面范围。');
  const project=await service.readCanvasProject(projectId),usable=pagesWithSources(project);
  const selected=[...pageIds].sort().map(id=>usable.find(page=>page.pageId===id));
  if(selected.some(page=>!page))throw error('所选界面缺少原图或已移出工程，请重新选择。',409);
  if(new Set(selected.map(page=>JSON.stringify([page.sourceSha256,page.businessState]))).size!==selected.length)
   throw error('所选界面含相同原图和业务状态，请选择其中一个界面。',409);
  const directory=service.directory(projectId);
  const id=stableId('project-style-sample',projectId,selected.map(({pageId,sourceVersionId,sourceSha256,businessState})=>[pageId,sourceVersionId,sourceSha256,businessState]));
  await workbench.create({operationId:id,workingDirectory:directory,files:selected.map(page=>({
   filePath:join(directory,page.sourceFile),...(page.businessState?{businessState:page.businessState}:{})}))});
  return workbench.updateWorkflow(id,record=>{
   if(record.projectStyleSample){
    if(record.projectStyleSample.projectId!==projectId||!isDeepStrictEqual(record.projectStyleSample.pages.map(page=>page.pageId),[...pageIds].sort()))
     throw error('已有批次关联到另一工程范围。',409);
    return false;
   }
   const pages=selected.map(({sourceFile,...page})=>{
    const item=record.items.find(item=>item.version.sha256===page.sourceSha256&&item.businessState===page.businessState);
    if(!item)throw error('所选工程原图已变化，请重新核对范围。',409);
    item.name=page.name;
    return {...page,itemId:item.id};
   });
   record.name=`${project.name} · 风格样图`;
   record.projectStyleSample={projectId,pages};
   return true;
  });
 }

 return {read,create};
}

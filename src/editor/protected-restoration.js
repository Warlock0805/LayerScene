import {stableId} from './batch-workbench-layout.js';
import {isDeepStrictEqual} from 'node:util';
import {preferredBytes} from './preferred-version.js';

export function protectedBindings(project,page,target,list,edits){
 const choices=page.canvasLayoutVersions,active=choices?.restorations?.[choices.current];
 const projectLayout=active?.sourceVersionId===target.sourceVersionId;
 const template=list.inheritance?.options?.manual&&list.inheritance.options.assets&&list.inheritance.layout;
 const {saved,baseline}=edits??{};
 const layers=saved?.layout.layers??(projectLayout?page.instances:template?.layers)??[];
 const assets=saved?[...saved.assets,...(saved.revisionHistory??[])]:projectLayout?project.versions:template?.assets??[];
 const byId=new Map(assets.map(v=>[v.versionId??v.id,v]));
 const guards=[],retained=new Map();
 for(const layer of layers){
  const version=byId.get(layer.versionId);
  const row=list.rows.find(r=>r.englishName===layer.restorationMember?.key);
  if(!version?.protected||version.origin!=='manual-revision'||!row||layer.componentId!==version.componentId)continue;
  const projectAsset=!saved&&projectLayout;
  const recorded=(saved?.restoration?.generated??(projectAsset?active:null))?.assets.find(a=>a.componentId===layer.restorationMember.id);
  guards.push({layer,version,projectAsset,recorded});
  const previous=layer.componentDefinition??version.artRevision.componentDefinition;
  if(!isDeepStrictEqual({...previous,id:row.id},row))continue;
  const before=baseline?.layers.find(l=>l.id===layer.id);
  const asset=byId.get(before?.versionId??version.parentVersionId);
  if(asset){
   const versionId=asset.versionId??asset.id;
   retained.set(row.englishName,{versionId,componentId:asset.componentId,sha256:asset.sha256,projectAsset,
    kind:'saved',artifactId:versionId,requestId:recorded?.requestId??versionId});
  }
 }
 return {guards,retained};
}

// 工程还原稿和继承模板没有节点编辑快照，按实际位置标识重新绑定。
export async function applyProtectedBindings(service,plan,result,error){
 const {project,guards,useIncoming}=plan;
 const {assets,layout}=result;
 for(const {layer,version,projectAsset} of guards){
  if(useIncoming?.has(layer.id))continue;
  const members=layout.instances.filter(l=>l.restorationMember?.key===layer.restorationMember.key);
  const matches=members.filter(l=>layer.placementId?l.placementId===layer.placementId:
   members.length===1||isDeepStrictEqual(l.canvasPlacement?.referenceBBox,layer.canvasPlacement?.referenceBBox));
  if(matches.length!==1)throw error('「'+layer.name+'」手修位置已变化，请核对实例匹配。');
  const [next]=matches;
  const versionId=layer.versionId;
  next.versionId=versionId;
  next.componentId=layer.componentId;
  if(assets.some(a=>a.versionId===versionId))continue;
  const bytes=projectAsset?await preferredBytes(service,project,version):await plan.readAsset(version.sha256);
  const {id,originalFile,createdAt,...meta}=version;
  assets.push({...meta,versionId,bytes});
 }
 const used=new Set(layout.instances.map(l=>l.versionId));
 result.assets=assets.filter(a=>used.has(a.versionId));
 return result;
}

// 被保护的实例保留自己的绑定。新回执可另存为分支，只有明确替换才改变下一次打开的选择。
export function resolveProtectedRestoration(plan,input,versions,error){
 const {restoration,selected,project,edited,guards=[]}=plan;
 // 删除记录使用当时成稿的最终标识。新旧两套基础编号沿用同一组人工选择。
 function retain(base){
  if(edited)base=stableId('保留分层调整',base,edited.id,edited.versionId);
  if(guards.length&&!plan.edits)base=stableId('保留手修',base,
   guards.map(({layer})=>[layer.placementId??layer.restorationMember,layer.versionId]));
  return base;
 }
 plan.legacyId=retain(plan.legacyId);
 restoration.versionId=retain(restoration.versionId);
 if(edited)restoration.retainedVersionId=edited.versionId;
 restoration.status=restoration.versions.some(v=>v.id===restoration.versionId)?'generated':'ready';
 const conflicts=[];
 for(const {layer,version,recorded,projectAsset} of guards){
  const item=selected.find(s=>s.row.englishName===layer.restorationMember?.key);
  if(!item||[version.sha256,version.artRevision.replacesSha256,recorded?.sha256].includes(item.sha256))continue;
  conflicts.push({instanceId:layer.id,name:layer.name,placementId:layer.placementId,componentId:item.row.id,
   versionId:layer.versionId,sha256:version.sha256,incomingSha256:item.sha256,requestId:item.requestId,
   previousUrl:'/api/projects/'+project.id+(projectAsset?'/assets/'+layer.versionId:'/image-version-canvas/assets/'+version.sha256+'.png'),
   incomingUrl:item.local?.imageUrl??item.imageUrl});
 }
 if(!conflicts.length)return;
 const keep=restoration.versionId;
 const choices=id=>({branch:stableId(id,'手修对比分支'),replace:stableId(id,'明确替换手修')});
 const {branch,replace}=choices(keep);
 const replaced=versions.some(v=>v.id===replace);
 const decision=input.manualDecision??(replaced?'replace':'keep');
 if(!['keep','replace','branch'].includes(decision))throw error('请选择保留手修、另存分支或明确替换。');
 if(!replaced)Object.assign(restoration,{manualConflicts:conflicts,resolutions:{keep,branch,replace}});
 if(decision==='keep')return;
 const incoming=new Set(conflicts.map(c=>c.instanceId));
 plan.useIncoming=incoming;
 plan.manualDecision=decision;
 plan.legacyId=choices(plan.legacyId)[decision];
 restoration.versionId=decision==='branch'?branch:replace;
 restoration.status=versions.some(v=>v.id===restoration.versionId)?'generated':'ready';
}

import {isDeepStrictEqual as same} from 'node:util';
import {layersOnCanvas} from './canvas-assembly.js';
import {layerStackUnits,removeDegenerateGroups} from '../../public/editor/layer-organization.js';
import {validateLayerOrganization} from './layer-operations.js';

// 图层 ID 仅用于对照同一次生成的初稿和保存稿。跨修订先找同一成员，再核对原图位置。
function identity(layer){
 const member=layer.restorationMember;
 if(member)return JSON.stringify(['image',member.key,member.owner??null]);
 if(layer.restorationText)return JSON.stringify(['text',layer.content]);
 return JSON.stringify(['extra',layer.id]);
}

const box=layer=>layer.canvasPlacement?.referenceBBox??layer.restorationText?.referenceBBox;
function matchLayers(original,fresh,current,reordered,error){
 const matches=new Map();
 const previous=Map.groupBy(original,identity),updated=Map.groupBy(fresh,identity);
 for(const [key,oldLayers] of previous){
  const candidates=updated.get(key);
  if(!candidates)continue;
  if(oldLayers.length===1&&candidates.length===1&&!oldLayers[0].placementId){
   matches.set(oldLayers[0].id,candidates[0]);
   continue;
  }
  // 序号随观察顺序变化。只有两侧都唯一的观察框才可用于重放删除和换图。
  const location=layer=>JSON.stringify(box(layer));
  const oldBoxes=Map.groupBy(oldLayers,location),newBoxes=Map.groupBy(candidates,location);
  for(const before of oldLayers){
   if(before.placementId){
    const next=candidates.find(l=>l.placementId===before.placementId);
    if(next)matches.set(before.id,next);
    continue;
   }
   const k=location(before),hits=newBoxes.get(k);
   if(k&&hits?.length===1&&oldBoxes.get(k).length===1)matches.set(before.id,hits[0]);
  }
  if(candidates.length===oldLayers.filter(layer=>matches.has(layer.id)).length)continue;
  for(const before of oldLayers){
   if(matches.has(before.id))continue;
   const saved=current.get(before.id);
   if(!saved||reordered||saved.groupId||[...layoutFields,'versionId','componentId','style','content','role','manualTextRole'].some(k=>!same(saved[k],before[k])))
    throw error(`「${before.name}」的共用位置已变化，请核对原图观察框和手动调整后再还原。`);
  }
 }
 return matches;
}

const layoutFields=['name','x','y','width','height','rotation','visible','locked','groupId','clip','progress','presentation','interactable'];
function applyFields(next,before,edited,fields){
 for(const key of fields){
  if(same(before[key],edited[key]))continue;
  if(edited[key]===undefined)delete next[key];
  else next[key]=structuredClone(edited[key]);
 }
}

function applyChanges(next,before,edited,retainVersion){
 applyFields(next,before,edited,layoutFields);
 if(next.type==='text'){
  applyFields(next,before,edited,['content','role']);
  if(edited.manualTextRole||before.role!==edited.role){
   next.role=edited.role;
   next.manualTextRole=true;
  }
  applyFields(next.style,before.style,edited.style,new Set([...Object.keys(before.style),...Object.keys(edited.style)]));
  if(before.style.color!==edited.style.color&&!edited.style.gradient)delete next.style.gradient;
 }else if(retainVersion){
  next.versionId=edited.versionId;
  next.componentId=edited.componentId;
 }
}

function restoreOrder(fresh,edited,prior,byId){
 const order=edited.flatMap(layer=>{
  if(prior.has(layer.id))return byId.has(layer.id)?[byId.get(layer.id)]:[];
  const {z,effectiveLocked,effectiveVisible,...copy}=layer;
  return [copy];
 });
 const matched=new Set(byId.values());
 // 新增组件放在新稿中相邻的下一层之前。若该层在手动组内，则放到整组之前。
 const pending=new Map();
 let additions=[];
 for(const layer of fresh){
  if(!matched.has(layer))additions.push(layer);
  else if(additions.length){pending.set(layer,additions);additions=[];}
 }
 return layerStackUnits(order).flatMap(({layers})=>[...layers.flatMap(layer=>pending.get(layer)??[]),...layers]).concat(additions);
}

// 保留用户改动过的字段，其他字段继续采用当前的观察、素材和装配算法。
export async function preserveRestorationEdits(result,baseline,saved,readAsset,error=message=>new Error(message),useIncoming){
 const {layout}=result;
 const original=layersOnCanvas(layout,baseline,baseline.layers);
 const edited=layersOnCanvas(layout,saved.layout,saved.layout.layers);
 const prior=new Map(original.map(layer=>[layer.id,layer]));
 const current=new Map(edited.map(layer=>[layer.id,layer]));
 const reordered=!same(original.filter(layer=>current.has(layer.id)).map(layer=>layer.id),
  edited.filter(layer=>prior.has(layer.id)).map(layer=>layer.id));
 const matches=matchLayers(original,layout.instances,current,reordered,error);
 const previous=new Map(saved.assets.map(asset=>[asset.versionId,asset]));
 const byId=new Map(),removed=new Set();
 for(const before of original){
  const next=matches.get(before.id);
  if(!next)continue;
  const change=current.get(before.id);
  if(!change){removed.add(next);continue;}
  const manuallyBound=previous.get(change.versionId)?.protected||before.versionId!==change.versionId||before.componentId!==change.componentId;
  applyChanges(next,before,change,manuallyBound&&!useIncoming?.has(before.id));
  byId.set(before.id,next);
 }
 const added=edited.filter(layer=>!prior.has(layer.id));
 layout.instances=layout.instances.filter(layer=>!removed.has(layer));
 if(added.length||reordered||saved.layout.groups?.length||!same(baseline.groups,saved.layout.groups)){
  layout.instances=restoreOrder(layout.instances,edited,prior,byId);
  layout.groups=structuredClone(saved.layout.groups??[]);
 }
 removeDegenerateGroups(layout,{preserveState:true});
 if(layout.instances.length>2000||layout.groups?.length>1000)throw error('保留手动调整后超出 2000 层或 1000 个分组，请精简后再还原。');
 validateLayerOrganization(layout,function(message){return error(message);});
 const assets=new Map(result.assets.map(asset=>[asset.versionId,asset]));
 const used=new Map();
 for(const layer of layout.instances){
  if(layer.type!=='image')continue;
  const asset=assets.get(layer.versionId)??previous.get(layer.versionId);
  if(!asset||asset.componentId!==layer.componentId)throw error('找不到手动图层的对应素材，请核对保存稿。');
  if(used.has(layer.versionId))continue;
  used.set(layer.versionId,asset.bytes?asset:{...asset,bytes:await readAsset(asset.sha256)});
 }
 result.assets=[...used.values()];
 if(result.assets.some(a=>a.protected))result.revisionHistory=(saved.revisionHistory??[]).filter(a=>!used.has(a.versionId));
 return result;
}

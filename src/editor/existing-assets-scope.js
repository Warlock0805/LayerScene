import { isDeepStrictEqual } from 'node:util';
import { pageDraft, belongsToCurrentVersion } from './page-state.js';

export function matchesExistingAssetsLayout(page,batch,assembly){
 const {retained,images,texts}=batch.confirmation.existingAssets.layout;
 const same=(layer,item)=>!!layer&&['x','y','width','height','rotation'].every(k=>(layer[k]??(k==='rotation'?0:undefined))===item.placement[k]);
 return page.instances.length===retained.length+images.length+texts.length&&
  images.every(item=>{
   const layer=page.instances[item.z],member=assembly.members.find(m=>m.componentId===item.componentId);
   return layer?.type==='image'&&member&&layer.id===member.instanceId&&layer.versionId===member.versionId&&same(layer,item);
  })&&texts.every(item=>{
   const layer=page.instances[item.z],text=assembly.texts[item.textIndex];
   return layer?.type==='text'&&text&&layer.id===text.instanceId&&layer.content===text.content&&layer.role===item.role&&same(layer,item)&&isDeepStrictEqual(layer.style,item.style);
  });
}

export function assertExistingAssetsScope(service,project,page,frozen,{start=false}={}){
 const fail=()=>{throw service.editError('已有素材的当前清单、参考、原素材或冻结画布已变化，请核对原范围',409);};
 const {operationId,listDigest,reference,members,layout,texts}=frozen??{};
 const draft=pageDraft(project,page.id),source=project.referencePlanning?.references?.find(r=>r.id===reference?.id&&!r.deletedAt);
 if(typeof operationId!=='string'||!/^[-\w]{1,100}$/.test(operationId)||!source||source.sha256!==reference.sha256||draft?.digest!==listDigest||
  !draft||draft.basis.visualBasis?.referenceId!==source.id||!belongsToCurrentVersion(project,page.id,draft.basis)||
  !Array.isArray(members)||members.length!==2||new Set(members.map(m=>m?.componentId)).size!==2||draft.rows.length!==2||
  !members.every(m=>m&&draft.rows.some(r=>r.id===m.componentId)&&project.versions.some(v=>v.id===m.versionId&&v.componentId===m.sourceComponentId&&v.sha256===m.sha256))||
  !Array.isArray(texts)||texts.length!==3||draft.ordinaryTexts?.length!==3||
  !texts.every((t,i)=>t?.content===draft.ordinaryTexts[i].content&&t.classification===draft.ordinaryTexts[i].classification&&['fixed','variable'].includes(t.classification)))fail();
 if(!layout||page.width!==layout.width||page.height!==layout.height||!Array.isArray(layout.retained)||layout.retained.length!==2||
  !Array.isArray(layout.images)||layout.images.length!==2||!members.every(m=>layout.images.some(i=>i?.componentId===m.componentId))||
  !Array.isArray(layout.texts)||layout.texts.length!==3||!layout.texts.every((t,i)=>t?.textIndex===i&&t.role===(texts[i].classification==='variable'?'value':'ordinary'))||
  ![...layout.retained,...layout.images,...layout.texts].every(i=>Number.isInteger(i?.z)&&i.z>=0&&i.z<7&&['x','y','width','height','rotation'].every(k=>Number.isFinite(i.placement?.[k])))||
  new Set([...layout.retained,...layout.images,...layout.texts].map(i=>i.z)).size!==7||
  page.groups?.length||page.instances.some(l=>l.groupId||l.clip||l.visible===false)||
  !layout.retained.every((m,i)=>{
   const l=page.instances[i];
   return m?.z===i&&l?.id===m.instanceId&&l.type==='image'&&l.versionId===m.versionId&&project.versions.some(v=>v.id===m.versionId&&v.sha256===m.sha256)&&
    ['x','y','width','height','rotation'].every(k=>Number.isFinite(m.placement?.[k])&&(l[k]??(k==='rotation'?0:undefined))===m.placement[k]);
  })||start&&page.instances.length!==2)fail();
 return draft;
}

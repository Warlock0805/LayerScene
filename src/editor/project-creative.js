import {currentImageAdoption} from './page-state.js';
import {rulesFor,styleProfile} from './creative-policy.js';
import {pngSize} from './png.js';
import {validId} from './canvas-sources.js';
import {digest} from './reference-planning.js';
import {readStyleImage,verifyStyleRecord} from './saved-styles.js';

export function effectiveProjectStyle(project,pageId){
 return project.projectStyles?.overrides?.[pageId]??project.projectStyles?.default;
}

export function componentStyleId(project,pageId){
 const style=effectiveProjectStyle(project,pageId);
 return style?.digest??style?.id??null;
}

export function isStyleBaseline(project,pageId){
 const style=effectiveProjectStyle(project,pageId);
 return style?.baselineId===pageId||!!style?.references.some(r=>r.source?.projectId===project.id&&r.source.pageId===pageId);
}

export function createProjectCreative(service,restoration){
 const fail=(message,status=409)=>{throw service.editError(message,status);};
 async function bind(id,{styleId,expectedDigest,pageId,revision,baselineId,shared}){
  return service.protectHistoryDuring(id,async()=>{
   service.checkEditorRevision(id,revision);
   const project=service.current(id),settings=structuredClone(project.projectStyles??{default:null,overrides:{}});
   if(pageId)service.pageFor(project,pageId);
   if(baselineId)service.pageFor(project,baselineId);
   let style=null;
   if(styleId!==null){
    const snapshot=await service.globalStyles.freeze(styleId,id);
    if(snapshot.libraryDigest!==expectedDigest)fail('全局风格已变化，请重新核对版本。');
    const {digest:original,...details}=snapshot;
    if(shared!==undefined&&(typeof shared!=='string'||shared.length>4000))fail('请核对共用组件规范。',400);
    const source=details.source;
    const base=baselineId??(source?.projectId===id&&project.pages.some(p=>p.id===source.pageId)?source.pageId:null);
    const body={...details,projectDefault:true,baselineId:base,shared:shared?.trim()||source?.shared||'复用已确认的同类组件，保持按钮、底座、角标、文字效果和交互状态一致。'};
    style={...body,digest:digest(body)};
   }
   if(!pageId){
    settings.default=style;
    settings.profile=await styleProfile(service,project,style);
    settings.production??=rulesFor(service,{firstReview:'batch'});
   }
   else if(style)settings.overrides[pageId]=style;
   else delete settings.overrides[pageId];
   return service.save(id,{projectStyles:settings},revision);
  });
 }
 async function image(id,{pageId,referenceId,version}){
  const style=effectiveProjectStyle(service.current(id),pageId);
  if(!style||style.digest!==version)fail('工程风格已变化，请重新核对。');
  verifyStyleRecord(service,style);
  const ref=style.references.find(item=>item.id===referenceId);
  if(!ref)fail('风格参考图不存在。',404);
  return readStyleImage(service,id,ref);
 }
 async function layered(id,input){
  const {pageId,versionId,operationId,name}=input;
  const project=service.current(id),page=service.pageFor(project,pageId),adoption=currentImageAdoption(page,true);
  if(!validId(operationId)||adoption?.kind!=='layered'||adoption.versionId!==versionId)fail('请重新选择当前采用的分层稿。');
  const validate=()=>{
   if(service.current(id)!==project||currentImageAdoption(service.pageFor(project,pageId),true)?.versionId!==versionId)
    fail('采用版已变化，请重新合成。');
  };
  const snapshot=await restoration.snapshot(id,pageId,versionId);
  if(snapshot.version.missing.length)fail('请先补齐分层稿缺失的素材。');
  const bytes=Buffer.from(input.png??'','base64');
  let size;try{size=pngSize(bytes);}catch{fail('合成图不是有效的 PNG。',400);}
  if(size.width!==snapshot.layout.width||size.height!==snapshot.layout.height)fail('合成图与采用版设计尺寸不一致。');
  const source={projectId:id,projectName:project.name,pageId,pageName:page.name,interfaceVersionId:versionId,
   nodeId:adoption.nodeId,sourceSha256:digest(bytes),componentSource:adoption.componentSource,kind:'layered'};
  const reference={name:page.name.slice(0,100)+' · 分层稿',source,bytes};
  if(input.styleId)return service.globalStyles.appendLayered(input,reference,validate);
  const rules={palette:'沿用主参考的配色与信息对比',shape:'依据参考图的按钮比例、底座、图标和边框造型',
   material:'保持参考图的表面纹理与边缘材质',effects:'对齐实际字形、描边、光圈、角标与选中状态'};
  return service.globalStyles.create(project,{operationId,name,rules,source},async()=>({source,sources:[reference],validate}));
 }
 async function rules(id,{revision,rules}){
  return service.protectHistoryDuring(id,async()=>{
   service.checkEditorRevision(id,revision);
   const project=service.current(id),settings=structuredClone(project.projectStyles??{default:null,overrides:{}});
   settings.production=rulesFor(service,rules);
   if(settings.production.direction){
    const history=settings.directionHistory??=[];
    const direction={...settings.production.direction};
    delete direction.version;
    if(digest(direction)!==history.at(-1)?.digest)history.push({version:history.length+1,digest:digest(direction),direction,at:new Date().toISOString()});
    settings.production.direction={...direction,version:history.length};
   }
   settings.profile=await styleProfile(service,project,settings.default);
   return service.save(id,{projectStyles:settings},revision);
  });
 }
 return {bind,image,layered,rules};
}

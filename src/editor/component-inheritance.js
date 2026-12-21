import {legacyFull,reviewedLocal} from './restoration-details.js';
import {legacyBars,applyBarChanges} from './legacy-bars.js';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {stableId} from './batch-workbench-layout.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {storeLayeredAsset} from './image-version-layered.js';
import {decodeImportImage} from './import-image-decode.js';
import {mapping,mapBox,compareComponents} from './component-differences.js';
import {validId} from './canvas-sources.js';
import {excludedMembers} from './canvas-recognition.js';
import {preferredBytes,preferredVersion} from './preferred-version.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pos=(list,id)=>list?.observations.find(o=>o.componentId===id)??list?.annotations?.find(o=>o.componentId===id);
const heritage=(list,key)=>list?.inheritance?.items.find(o=>o.key===key);
const geometry=box=>box&&[box[0],box[1],box[2]-box[0],box[3]-box[1]];
const refOf=({id,sha256,width,height})=>({id,sha256,width,height});
export const inheritedUrl=(id,sha)=>'/api/projects/'+id+'/image-version-canvas/assets/'+sha+'.png';

export function createComponentInheritance(service,observations,production,restoration,layered,batches){
 const error=(message,status=409)=>service.editError(message,status);
 async function context(input){
  const {projectId,pageId,sourceVersionId}=input;
  if(![projectId,pageId,sourceVersionId].every(validId))throw error('请选择同一界面的来源和目标图版。',400);
  const project=await service.readCanvasProject(projectId),page=service.pageFor(project,pageId);
  const canvas={width:page.width,height:page.height},graph=imageVersionCanvas(project,pageId);
  const node=graph.nodes.find(n=>n.id===sourceVersionId);
  if(!node)throw error('目标图版已变化，请返回画布重新选择。');
  const target=await observations.prepare({projectId,pageId,sourceVersionId});
  const pending=project.canvasComponentLists?.find(l=>l.id===target.list?.id)?.pendingBoundary?.revision?.members?.inheritance;
  if(target.list&&(target.list.archived||target.listFileStatus!=='verified'&&!pending))throw error('目标清单只读或文件已变化，请核对后再继承。');
  return {project,page,canvas,graph,node,target,pending};
 }
 function ancestors(graph,node){
  const result=[];
  for(let p=node?.parent;p&&!result.includes(p.nodeId);p=graph.nodes.find(n=>n.id===p.nodeId)?.parent)result.push(p.nodeId);
  return result;
 }
 async function choices(input){
  const {project,page,graph,node,target}=await context(input);
  const chain=ancestors(graph,node);
  const sources=[];
  for(const n of graph.nodes){
   if(n.id===node.id)continue;
   const lists=(project.canvasComponentLists??[]).filter(l=>l.pageId===page.id&&l.sourceVersionId===n.id&&l.sourceSha256===n.preview.sha256)
    .map(l=>({id:l.id,version:l.version,count:l.rows.length})).reverse();
   if(!lists.length)continue;
   const rank=chain.indexOf(n.id);
   sources.push({id:n.id,name:n.name,lists,rank:rank<0?Infinity:rank});
  }
  const layouts=[],seen=new Set();
  const versions=await Promise.all(graph.nodes.filter(n=>n.kind==='layered').map(n=>layered.savedVersions(project,page,n)));
  for(const item of [...graph.nodes.toReversed(),...(page.imageVersionCanvas?.adoptions??[]).toReversed(),...versions.flat()]){
   const nodeId=item.nodeId??item.id,versionId=item.versionId;
   const n=graph.nodes.find(v=>v.id===nodeId);
   if(!n||n.kind!=='layered'||!validId(versionId)||seen.has(versionId))continue;
   seen.add(versionId);
   layouts.push({nodeId,versionId,name:n.name,parents:ancestors(graph,n),revisionId:n.componentRestoration?.revisionId,current:versionId===n.versionId});
  }
  return {sources:sources.sort((a,b)=>a.rank-b.rank),layouts,target:target.source,targetRevision:target.list?.id??null};
 }
 async function pixels(projectId,pageId,sourceVersionId){
  const {bytes,mime}=await observations.image({projectId,pageId,sourceVersionId});
  return mime==='image/png'?bytes:(await decodeImportImage(service,bytes,mime.split('/').at(-1))).png;
 }
 async function preview(input,commit=false,review){
  const {projectId,pageId,fromId,fromRevision,layoutId}=input;
  const {project,page,canvas,graph,node,target,pending}=await context(input);
  const save=inherited=>observations.changeMembers({projectId,pageId,sourceVersionId:node.id,sourceSha256:target.source.sha256,
   componentRevision:target.list?.id,listSha256:target.list?.listSha256,observationVersion:target.list?.observationVersion,operation:'inherit'},production.validateList,inherited);
  if(commit&&pending?.key&&pending.key===hash([input.digest,input.decisions]))return save({inheritance:pending});
  const revision=project.revision;
  const options=Object.fromEntries(['list','manual','assets','layout','auto'].map(k=>[k,input.options?.[k]!==false]));
  if(!validId(fromId)||!validId(fromRevision)||!review&&fromId===node.id||!graph.nodes.some(n=>n.id===fromId))
   throw error('请选择本界面的另一张图版及其清单。',400);
  if(!options.list&&!target.list)throw error('目标尚无清单，请勾选继承组件清单。');
  const original={projectId,pageId,sourceVersionId:fromId,componentRevision:fromRevision};
  const inspected=await restoration.inspect(original,{history:true});
  const {source,list,listFileStatus}=inspected.prepared;
  if(listFileStatus!=='verified'||source.removed)throw error('来源清单摘要或源图不可用，请核对历史依据。');
  const history=project.canvasComponentLists.filter(l=>l.pageId===pageId&&l.sourceVersionId===source.id&&l.sourceSha256===source.sha256&&l.version<=list.version);
  const first=history[0],baseline=options.manual?list:first;
  const basis=options.list?baseline:target.list;
  // 重新继承及仅采用早期观察时，仍沿用两份清单已明确删除的成员。
  const excluded=[...excludedMembers(target.list,project),...(options.list?excludedMembers(list,project):[])];
  const omitted=new Set(excluded.map(row=>row.englishName));
  let snapshot,layoutChoice;
  if(layoutId&&(options.layout||options.assets)){
   const available=await choices(input);
   layoutChoice=available.layouts.find(l=>l.versionId===layoutId);
   if(!layoutChoice)throw error('来源分层稿已有变化，请重新选择。');
   snapshot=await layered.layers({projectId,pageId,nodeId:layoutChoice.nodeId,versionId:layoutId},{design:true});
  }
  const template=options.layout&&snapshot?structuredClone(snapshot.layout):null;
  const {runs}=options.assets?await production.state(original,{includeHistory:true}):{runs:[]};
  const priorChecks=new Map();
  // 仅沿同一张源图的连续修订追溯。编号可能重排，必须同时核对组件定义、观察和原交付依据。
  async function qualified(row){
   const key=row.englishName,link=heritage(list,key),observation=pos(list,row.id);
   for(let i=history.length-1;i>=0;i--){
    const revision=history[i],previous=revision.rows.find(r=>r.englishName===key);
    if(!previous||!isDeepStrictEqual({...previous,id:row.id},row))break;
    const before=pos(revision,previous.id);
    if(revision.id!==list.id&&(heritage(revision,key)?.uid!==link?.uid||
      !['referenceBBox','includes','excludes'].every(k=>isDeepStrictEqual(before?.[k],observation?.[k]))))break;
    const run=runs.findLast(r=>r.target.revisionId===revision.id&&r.target.sourceSha256===source.sha256&&
     r.target.listSha256===revision.listSha256&&!r.authorityError&&r.members.some(m=>m.componentId===previous.id&&m.status==='qualified'));
    const member=run?.members.find(m=>m.componentId===previous.id);
    if(review&&member){
     const approval=revision.approvals?.find(a=>a.id===run.target.approvalId);
     const bound=approval?.members.find(m=>m.row.id===previous.id)?.observation;
     if(run.target.projectId!==projectId||run.target.pageId!==pageId||run.target.listVersion!==revision.version||
       !run.target.componentIds.includes(previous.id)||!isDeepStrictEqual(member.row,previous)||
       run.target.approvalId&&(!bound||!isDeepStrictEqual(bound.row,previous)||
       !['referenceBBox','includes','excludes','fill'].every(k=>isDeepStrictEqual(bound[k],before?.[k]))))return {conflict:true};
    }
    const delivered=member?.artifacts.find(a=>a.kind==='qualified');
    if(!delivered)continue;
    if(revision.id!==list.id){
     if(!priorChecks.has(revision.id))priorChecks.set(revision.id,observations.inspect({...original,componentRevision:revision.id}));
     const verified=await priorChecks.get(revision.id);
     if(verified.listFileStatus!=='verified'||verified.list.listSha256!==revision.listSha256)continue;
    }
    return {run,delivered,revisionId:revision.id,sourceComponentId:previous.id};
   }
   return {};
  }
  const readers=new Map(),checked=new Map(),items=[];
  const oldMap=mapping(canvas,source),newMap=mapping(canvas,target.source);
  const regions=[];
  // 连续局部重绘共用同一底图坐标，遇到整图修改则重新比较全图。
  const visited=new Set();
  for(let current=node;current.id!==source.id;){
   const link=current.imageVersionEdit,parent=graph.nodes.find(n=>n.id===current.parent?.nodeId);
   const rectangles=link?.regions??(link?.region?[link.region]:[]);
   if(!rectangles.length||!parent||visited.has(current.id)||parent.preview.width!==source.width||parent.preview.height!==source.height){
    regions.length=0;break;
   }
   visited.add(current.id);regions.push(...rectangles);current=parent;
  }
  const imageLayers=snapshot?.layout.layers.filter(l=>l.type==='image')??[];
  const byKey=l=>l.restorationMember?.key??l.componentDefinition?.englishName;
  const attachments=new Map();
  for(const row of basis.rows){
   const key=row.englishName;
   if(omitted.has(key))continue;
   const old=list.rows.find(r=>r.englishName===key);
   const initial=first.rows.find(r=>r.englishName===key),item=old&&pos(list,old.id);
   const origin=old&&heritage(list,key),initialBox=initial&&pos(first,initial.id);
   const prior=options.manual?item:initialBox,observed=pos(basis,row.id);
   const box=oldMap.toDesign(prior?.referenceBBox),targetBox=options.list?mapBox(prior?.referenceBBox,canvas,source,target.source):observed?.referenceBBox;
   const uid=origin?.uid??stableId('component',pageId,source.id,history.findLast(l=>!l.rows.some(r=>r.englishName===key))?.id??first.id,key);
   const matches=imageLayers.filter(l=>byKey(l)===key&&!l.restorationMember?.instance);
   const legacy=matches.length?[]:imageLayers.filter(l=>!byKey(l)&&l.name===row.name);
   const layer=matches.length===1?matches[0]:legacy.length===1?legacy[0]:null;
   if(layer){
    attachments.set(layer.id,key);
    for(const extra of imageLayers)if(byKey(extra)===key&&extra.restorationMember?.instance&&extra.versionId===layer.versionId)
     attachments.set(extra.id,key);
   }
   const ambiguous=matches.length>1||legacy.length>0||!old||!prior||!!layer&&(
    !layoutChoice.parents.includes(source.id)||!!layer.inheritedComponent?.uid&&!!origin&&layer.inheritedComponent.uid!==origin.uid);
   const manual=!initial||!isDeepStrictEqual({...initial,id:undefined},{...old,id:undefined})||
    !isDeepStrictEqual(item?.referenceBBox,initialBox?.referenceBBox)||item?.z!==initialBox?.z||!!origin?.manual;
   const data={key,uid,id:row.id,name:row.name,sourceComponentId:old?.id,box,targetBox,layerId:layer?.id,manual,ambiguous,kind:'review'};
   const member=inspected.members.find(m=>m.id===old?.id);
   const priority={manual:4,adopted:3,qualified:2,saved:1};
   const register=(asset,read)=>{
    if(priority[data.asset?.kind]>priority[asset.kind])return;
    data.asset=asset;readers.set(uid,read);
   };
   if(options.assets&&old){
    const {run,delivered,revisionId,sourceComponentId,conflict}=await qualified(old);
    if(conflict)data.conflict=true;
    const approved=member?.origin.filter(o=>['adopted','pending-review'].includes(o.status)).flatMap(o=>o.artifacts.filter(a=>a.kind==='qualified'&&a.decision?.verdict!=='reject').map(a=>({o,a}))).at(-1);
    if(approved&&!review){
     const {o,a}=approved;
     register({kind:o.status==='adopted'?'adopted':'qualified',sha256:a.sha256,imageUrl:a.imageUrl,artifactId:a.id,batchId:o.batchId,listEntryId:o.listEntryId},
      ()=>batches.image(o.batchId,{listEntryId:o.listEntryId,artifactId:a.id}));
    }
    if(origin?.asset&&['reuse','layout'].includes(origin.action)){
     register({...origin.asset,imageUrl:inheritedUrl(projectId,origin.asset.sha256)},()=>layered.asset(projectId,origin.asset.sha256));
    }
    if(delivered){
     register({kind:'qualified',sha256:delivered.sha256,imageUrl:delivered.imageUrl,requestId:run.requestId,artifactId:delivered.id,revisionId,sourceComponentId},
      review&&!list.inheritance?.barReview?.keys.includes(key)?()=>production.image({requestId:run.requestId,artifactId:delivered.id}):
      async()=> (await production.delivery({...original,revisionId,requestId:run.requestId,artifactId:delivered.id},checked)).readBytes());
    }
    if(member?.status==='adopted'){
     const {sha256,imageUrl,artifactId,requestId}=member.adopted;
     register({kind:'adopted',sha256,imageUrl,artifactId,requestId},()=>restoration.image({...original,sha256}));
    }
    if(!review&&options.manual){
     const componentId=data.asset?.componentId??stableId(projectId,'canvas-component',pageId,source.id,key);
     const standard=preferredVersion(project,pageId,{componentId,purpose:key,color:observed?.palette?.target?.toUpperCase()});
     if(standard){
      register({kind:'manual',sha256:standard.sha256,versionId:standard.id,componentId,
       imageUrl:'/api/projects/'+projectId+'/assets/'+standard.id},()=>preferredBytes(service,project,standard));
      data.manual=true;
     }
    }
    const saved=layer&&snapshot.assets.find(a=>a.versionId===layer.versionId);
    if(saved&&options.manual){
     const recorded=snapshot.restoration?.generated?.assets?.find(a=>a.componentId===layer.restorationMember?.id);
     const manualAsset=layer.inheritedComponent?.asset?.kind==='manual'||!recorded||stableId(layer.componentId,snapshot.restoration.generated.revisionId,recorded.artifactId,recorded.sha256,
      ...(recorded.sha256===saved.sha256?[]:[saved.sha256]))!==saved.versionId;
     if(!manualAsset&&data.asset?.sha256===recorded.sha256&&data.asset.artifactId===recorded.artifactId)
      Object.assign(data.asset,{versionId:saved.versionId,componentId:saved.componentId,assetSha256:saved.sha256});
     if(manualAsset||!data.asset){
      register({kind:manualAsset?'manual':'saved',sha256:saved.sha256,imageUrl:saved.url,versionId:saved.versionId,componentId:saved.componentId},()=>layered.asset(projectId,saved.sha256));
      data.manual=true;
     }
    }
   }
   if(review&&item?.fillBounds){
    const qualified=member?.status==='adopted'?reviewedLocal(member.adopted,row.id,list.listSha256):
     ['qualified','adopted'].includes(data.asset?.kind);
    data.full=legacyFull({...item,row,qualified});
   }
   items.push(data);
  }
  const layout=template&&{width:template.width,height:template.height,groups:template.groups,layers:template.layers,
   assets:snapshot.assets.map(({url,...meta})=>meta)};
  if(layout){
   for(const layer of layout.layers)if(attachments.has(layer.id))layer.inheritedKey=attachments.get(layer.id);
   // 只有冻结清单与原还原记录均能核对时，才将整组缺席视为人工删除。
   const {list:frozen,generated}=snapshot.restoration??{};
   if(frozen?.id&&generated?.revisionId===frozen.id&&Array.isArray(frozen.rows)&&Array.isArray(generated.assets)){
    const placed=new Set(generated.assets.map(asset=>asset.componentId));
    const present=new Set(imageLayers.map(byKey));
    const removed=frozen.rows.filter(row=>placed.has(row.id)&&!present.has(row.englishName)).map(row=>row.englishName);
    if(removed.length)layout.removedMembers=removed;
   }
  }
  if(review){
   const links=[],copies=[];
   for(const item of items){
    const prior=heritage(list,item.key);
    const link=prior?{...prior}:{uid:item.uid,key:item.key,sourceComponentId:item.id,kind:'unchanged',
     manual:item.manual,referenceBBox:pos(list,item.id)?.referenceBBox,action:'missing'};
    if(item.layerId){
     link.layerId=item.layerId;
     delete link.previousBarBox;
    }
    if(item.asset){
     try{
      const bytes=await readers.get(item.uid)();
      if(createHash('sha256').update(bytes).digest('hex')!==item.asset.sha256)throw error('素材摘要不符');
      if(review.changes){
       const {sha256,versionId,componentId}=item.asset;
       copies.push(async()=>storeLayeredAsset(service,projectId,await readers.get(item.uid)(),
        versionId??stableId(item.uid,sha256),componentId??item.uid,sha256));
      }
      const {imageUrl,...asset}=item.asset;
      link.asset=asset;
      if(!prior||asset.kind==='manual'||asset.kind==='adopted'||
        asset.kind==='qualified'&&list.inheritance?.barReview?.keys.includes(item.key))link.action='reuse';
     }catch(cause){
      if(review.changes)throw error(item.id+' 素材待核对，'+cause.message);
      item.conflict=true;
     }
    }
    if(item.ambiguous||item.conflict){
     link.action='review';delete link.asset;
    }
    links.push(link);
   }
   const inherited={projectId,source:refOf(source),sourceRevision:list.id,listSha256:list.listSha256,
    observationVersion:list.observationVersion,options,excluded:[],...list.inheritance,initial:false,items:links};
   if(template){
    inherited.layoutChoice=layoutChoice;
    inherited.layout=layout;
   }
   return {items,inherited,revision,copies};
  }
  const diff=options.auto?compareComponents({canvas,source,target:target.source,from:await pixels(projectId,pageId,source.id),
   to:await pixels(projectId,pageId,node.id),items,regions}):{areas:[],clusters:[],changed:null};
  for(const item of items){
   if(item.ambiguous)item.kind='review';
   if(item.nextBox)item.adjusted=newMap.toSource(item.nextBox);
   item.action=item.kind==='review'?'review':item.kind==='removed'?'remove':item.kind==='appearance'?'generate':
    !item.asset?'missing':item.nextBox?'layout':'reuse';
  }
  for(const box of diff.clusters){
   if(items.length>=200||box[2]-box[0]<4||box[3]-box[1]<4)continue;
   const uid=stableId(node.id,'change',box);
   const key='change-'+uid.slice(0,12);
   if(omitted.has(key))continue;
   items.push({uid,key,name:'疑似新增组件 '+(items.length+1),box,targetBox:newMap.toSource(box),kind:'added',action:'review',suggestion:true});
  }
  const emptyReason=!items.length&&omitted.size?'已排除删除过的组件，当前没有可继承的成员。请选择其他来源清单。':null;
  if(commit&&emptyReason)throw error(emptyReason);
  const data={...(emptyReason?{emptyReason}:{}),canvas,source:refOf(source),target:refOf(target.source),fromRevision,listSha256:list.listSha256,
   observationVersion:list.observationVersion,targetRevision:target.list?.id??null,targetObservationVersion:target.list?.observationVersion,
   layoutId:layoutChoice?.versionId,options,items,diff,revision};
  const digest=hash(data);
  if(!commit)return {...data,digest};
  if(input.digest!==digest||!Array.isArray(input.decisions)||input.decisions.length!==items.length)
   throw error('图版、清单、素材或核对范围已变化，请重新核对差异。');
  const rows=[],observationsOut=[],annotations=[],links=[],ids=new Map();
  for(const [i,item] of items.entries()){
   const decision=input.decisions[i],action=decision?.action;
   if(decision?.uid!==item.uid||!['reuse','layout','generate','missing','review','remove'].includes(action)||
    (['reuse','layout'].includes(action)&&!item.asset)||action==='layout'&&!item.adjusted)
    throw error('请核对组件处理方式。',400);
   if(action==='remove')continue;
   const row=basis.rows.find(r=>r.id===item.id);
   const id='C'+String(rows.length+1).padStart(2,'0');
   rows.push(row?{...row,id}:{id,name:item.name,englishName:item.key,description:'待核对新增内容',outputType:'透明PNG'});
   if(row)ids.set(row.id,id);
   const old=row&&pos(basis,row.id),referenceBBox=(action==='layout'||action==='missing'&&item.adjusted)?item.adjusted:item.targetBox;
   if(referenceBBox){
    const value={...old,referenceBBox,componentId:id,sourceReferenceId:node.id,sourceSha256:target.source.sha256};
    if(options.list){
     const map=box=>mapBox(box,canvas,source,target.source);
     if(old?.repeatBoxes)value.repeatBoxes=old.repeatBoxes.map(map).filter(Boolean);
     if(old?.fillBounds){
      const full=map(old.fillBounds);
      if(full)value.fillBounds=full.map((v,i)=>i<2?Math.min(v,referenceBBox[i]):Math.max(v,referenceBBox[i]));
     }
    }
    if(old?.status==='observed')observationsOut.push(value);
    else annotations.push({...value,status:'pending',includes:old?.includes??'',excludes:old?.excludes??''});
   }
   let asset;
   if(item.asset&&action!=='missing'){
    const bytes=await readers.get(item.uid)();
    const {imageUrl,...info}=item.asset;
    const stored=await storeLayeredAsset(service,projectId,bytes,info.versionId??stableId(item.uid,info.sha256),info.componentId??item.uid,info.sha256);
    asset={...info,width:stored.width,height:stored.height};
   }
   const before=geometry(item.box),after=geometry(item.nextBox);
   links.push({uid:item.uid,key:item.key,sourceComponentId:item.sourceComponentId,kind:item.kind,action,asset,
    ...(old?.repeatBoxes?.length?{repeatBoxes:old.repeatBoxes.map(box=>options.list?mapBox(box,canvas,source,target.source):box)}:{}),
    manual:item.manual||action!==item.action,layerId:item.layerId,referenceBBox,adjustment:(action==='layout'||action==='missing')&&after?after.map((v,i)=>v-before[i]):null});
  }
  const transform=text=>text.referenceBBox&&options.list?{...text,referenceBBox:mapBox(text.referenceBBox,canvas,source,target.source)}:text;
  const inheritance={projectId,key:hash([digest,input.decisions]),source:refOf(source),sourceRevision:list.id,listSha256:list.listSha256,
   observationVersion:list.observationVersion,options,items:links,initial:!target.list,layoutChoice,
   layout,excluded:items.filter(i=>!links.some(l=>l.uid===i.uid)).map(i=>({uid:i.uid,key:i.key,kind:i.kind}))};
  if(revision!==project.revision)throw error('工程已有新修改，请重新核对。');
  const inherited={projectRevision:revision,inheritance,rows,observations:observationsOut,annotations,
   ...(excluded.length?{excluded:[...new Map(excluded.map(row=>[row.englishName,row])).values()]}:{}),
   ordinaryTexts:basis.ordinaryTexts.map(transform),artworkTexts:basis.artworkTexts.filter(t=>ids.has(t.componentId)).map(t=>({...transform(t),componentId:ids.get(t.componentId)}))};
  return save(inherited);
 }
 async function reviewBars(input){
  const {target:{source,list}}=await context(input);
  if(!list||list.id!==input.componentRevision||list.listSha256!==input.listSha256||
    source.sha256!==input.sourceSha256||list.observationVersion!==input.observationVersion)
   throw error('图版、清单或观察版本已变化，请返回当前修订重新核对。');
  const {projectId,pageId,sourceVersionId,changes}=input;
  const candidates=legacyBars(list);
  if(changes!==undefined&&(!Array.isArray(changes)||!changes.length||changes.length>candidates.length))
   throw error('请勾选需要修正的填充组件。');
  if(!candidates.length)return {items:[]};
  const {layouts}=await choices(input);
  const layout=layouts.find(l=>l.current&&l.revisionId===list.id&&l.parents.includes(source.id));
  const {items:materials,inherited,revision,copies}=await preview({projectId,pageId,sourceVersionId,fromId:source.id,
   fromRevision:list.id,layoutId:layout?.versionId,options:{auto:false}},false,{changes});
  const items=candidates.map(item=>{
   const material=materials.find(m=>m.id===item.id);
   const link=inherited.items.find(m=>m.key===item.key);
   const conflict=material.conflict||material.ambiguous;
   const manual=link.asset?.kind==='manual';
   return {...item,manual:link.manual||manual,asset:material.asset,
    ...(conflict||manual?{status:'blocked',reason:manual?'保留人工替换，请在原分层稿核对':'成员或素材依据冲突，请核对原记录'}:
     (material.full||item.status==='full')&&link.asset&&['reuse','layout'].includes(link.action)?{status:'reuse',reason:'已有满条可复用'}:{})};
  });
  const digest=hash([source.sha256,list.id,list.listSha256,list.observationVersion,inherited,items]);
  if(!changes)return {items,digest};
  if(input.digest!==digest)throw error('素材、布局或观察依据已变化，请重新核对。');
  const key=hash([digest,changes]);
  const next=applyBarChanges(list,items,changes,inherited,key,error);
  for(const copy of copies)await copy();
  return observations.changeMembers({projectId,pageId,sourceVersionId,componentRevision:list.id,sourceSha256:source.sha256,
   listSha256:list.listSha256,observationVersion:list.observationVersion,operation:'review-bars'},production.validateList,
   {...next,projectRevision:revision});
 }
 return {choices,reviewBars,preview:input=>preview(input),apply:input=>preview(input,true)};
}

import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,mkdtemp,open,writeFile,rm,lstat,realpath,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {imageLimit,textLimit,validId} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';
import {pngSize} from './png.js';
import {validateObservations} from './component-observations.js';
import {componentMarkdown,readRows} from './component-list-file.js';
import {describePageLayout} from './page-export.js';
import {addedLayerFeatures,layerCapabilities} from './project-features.js';
import {writeLayeredImageVersionSnapshot} from './image-version-layered.js';
import {listIdentity} from './component-list-evidence.js';
import {defaultImageVersionTextStyle} from '../../public/editor/text-renderer.js';
import {validateLayerOrganization} from './layer-operations.js';

// 依次存放去重后的图片与清单原字节，尾部是压缩索引、索引摘要、长度和格式标识。
// 文件中只记录内容摘要，不接受归档内提供的落盘路径。
const magic=Buffer.from('LayerScene/1'),footerSize=36+magic.length;
const maxIndex=32*1024*1024,maxFile=4*1024**3;
function capacity(fail){
 let expanded=0,pageBytes=0;
 return {begin(){pageBytes=0;},add(n){
  expanded+=n;pageBytes+=n;
  if(expanded>maxFile||pageBytes>512*1024**2||n>imageLimit)fail();
 }};
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const pick=(obj,keys)=>Object.fromEntries(keys.split(' ').filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
// 跨机只携带画布编辑所需的数据，不携带嵌套的本机路径、账号和执行记录。
function portable(key,value){
 return /^(?:__proto__|prototype|constructor|history|revisionHistory|requestId|taskId|batchId|approvalId|workflow|authorization|account|budget|conversationId|grant|token|credential|secret|password|apiKey|sourceDirectory|root|directory|file|path)$|(?:Path|Directory|File)$/.test(key)?undefined:value;
}
const layerKeys='id name type x y width height rotation visible locked groupId versionId componentId content style role artworkText progress clip imageFit trimFrame crop presentation interactable placementId controlId condition actionHint restoreWhen restorationMember restorationRank restorationText componentDefinition outputType edgeIncludes';
const listKeys='observations ordinaryTexts artworkTexts';
// 旧分层快照只有五列清单。为接收方补入同一张采用整图上保留的原始观察，
// 只使用原清单的确切修订。人工移动后的图层坐标属于分层稿。
export function sharedBoardObservations(project,page,version){
 const {list,source}=version;
 if(!page.wholeVersionId||page.wholeVersionId!==source?.versionId||page.wholeSha256!==source.sha256||
    !list||Array.isArray(list.observations))return;
 const revision=project.canvasComponentLists?.findLast(item=>item.pageId===page.itemId&&
  item.sourceVersionId===page.wholeVersionId&&item.sourceSha256===page.wholeSha256&&
  item.id===(list.id??version.listEntryId)&&item.listSha256===list.sha256&&item.version===(list.version??version.listVersion)&&
  (list.observationVersion==null||list.observationVersion===(item.observationVersion??0)));
 if(!revision?.observations?.length)return;
 return {observations:revision.observations,observationVersion:revision.observationVersion??0};
}
function sharedList(list){
 const result=pick(list,listKeys);
 result.observations=(result.observations??[]).map(({pageId,inputDigest,sourceReferenceId,sourceSha256,version,...item})=>item);
 return result;
}
// 共用项原来指向同批次的另一页。单页交付时把该页已核实的定义、实例和素材一并转为本页成员。
function standaloneList(service,list,bytes,expected,instances=[]){
 const definition=sharedList(list),ids=new Map();
 const shared=list.seriesReview?.filter(item=>item.kind==='shared'&&item.definition&&item.source?.sourceSha256);
 if(!shared?.length)return {definition,bytes,expected,ids};
 if(sha(bytes)!==expected)throw service.editError('叠境工程清单与采用版不一致。',409);
 const rows=readRows(service,bytes);
 if(rows.length+shared.length>200)throw service.editError('本页含共用项超过 200 个组件，请核对清单后再交付叠境工程。',409);
 for(const item of shared){
  const id='C'+String(rows.length+1).padStart(2,'0');
  ids.set(item.componentId,id);
  rows.push({...item.definition,id});
 }
 const positions=definition.observations.filter(item=>!ids.has(item.componentId));
 for(const item of shared){
  const {componentId}=item;
  const observed=definition.observations.find(o=>o.componentId===componentId)??item;
  const position=pick(observed,'referenceBBox repeatBoxes instanceDetails z includes excludes evidence question');
  if(!position.includes||!position.excludes||!position.evidence)throw service.editError('请核对共用组件的观察依据。',409);
  positions.push({...position,componentId:ids.get(componentId),status:'observed',observationMethod:'actual-image-review'});
 }
 definition.observations=positions;
 definition.artworkTexts=definition.artworkTexts?.map(item=>({...item,componentId:ids.get(item.componentId)??item.componentId}));
 for(const layer of instances){
  for(const field of ['componentDefinition','restorationMember']){
   const id=ids.get(layer[field]?.id);
   if(id)layer[field]={...layer[field],id};
  }
 }
 const standalone=Buffer.from(componentMarkdown(rows));
 if(standalone.length>textLimit)throw service.editError('叠境工程组件清单超出文件容量。',413);
 readRows(service,standalone);
 return {definition,bytes:standalone,ids};
}
const cleanLayer=layer=>({...pick(layer,layerKeys),rotation:layer.rotation??0,
 ...(layer.type==='text'?{role:layer.role??'ordinary'}:{})});
function edgeAlignment(asset){
 if(asset.qualityRule!=='edge-trim'||!asset.edgeCrop)return {};
 return {qualityRule:'edge-trim',...pick(asset,'width height'),
  edgeCrop:pick(asset.edgeCrop,'left top sourceWidth sourceHeight')};
}
const group=g=>pick(g,'id name visible locked');
const cleanName=name=>{
 const stem=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,70).trim().replace(/[. ]+$/g,'');
 return !stem||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)?'叠境工程':stem;
};
export async function verifySharedFile(service,root,file){
 const {path,bytes,sha256}=file;
 if(typeof path!=='string'||!path.endsWith('.layerscene')||/[<>:"/\\|?*\x00-\x1f]/.test(path)||!Number.isSafeInteger(bytes)||bytes>maxFile)
  throw service.editError('叠境工程文件清单无效。',409);
 const target=join(root,path),info=await lstat(target).catch(()=>null);
 if(!(await lstat(root)).isDirectory()||!info?.isFile()||info.size!==bytes||await realpath(target)!==join(await realpath(root),path))
  throw service.editError('叠境工程文件缺失或大小已变化。',409);
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(target))hash.update(chunk);
 if(hash.digest('hex')!==sha256)throw service.editError('叠境工程内容已变化。',409);
}

export async function sharedWriter(service,root,name){
 await mkdir(root);
 const path=cleanName(name)+'.layerscene',handle=await open(join(root,path),'wx');
 const hash=createHash('sha256'),blobs=new Map(),pages=[];
 let size=0;
 const fail=()=>{throw service.editError('叠境工程超出文件容量，请分批选页交付。',413);};
 const limit=capacity(fail);
 async function write(bytes){
  size+=bytes.length;
  if(size>maxFile)fail();
  hash.update(bytes);
  await handle.writeFile(bytes);
 }
 async function add(bytes,expected){
  limit.add(bytes.length);
  const key=sha(bytes);
  if(expected&&expected!==key)throw service.editError('叠境工程素材与采用版不一致。',409);
  if(!blobs.has(key)){
   if(blobs.size>=50000)fail();
   await write(bytes);
   blobs.set(key,bytes.length);
  }
  return key;
 }
 return {close:()=>handle.close(),
  async page(page,{version,original,list,assetBytes,whole,board}){
   limit.begin();
   const {layout,source}=version;
   if(layout.layers.length>2000||list.length>textLimit)fail();
   const instances=layout.layers.map(cleanLayer),assets=[];
   for(const id of new Set(instances.filter(l=>l.type==='image').map(l=>l.versionId))){
    const asset=version.assets.find(a=>a.versionId===id);
    await add(await assetBytes(asset),asset.sha256);
    assets.push({...pick(asset,'versionId componentId sha256'),...edgeAlignment(asset)});
   }
   await add(original,source.sha256);
   if(board){
    const rows=readRows(service,list);
    const verified=validateObservations(board,{rows,version:version.list.version??version.listVersion,
     basis:{pageId:page.itemId,inputDigest:version.list.id??version.listEntryId}},{...source,id:page.wholeVersionId});
    if(verified.length!==board.observations.length)throw service.editError('请核对整图组件的摆放记录。',409);
   }
   const frozen=standaloneList(service,{...version.list,...board},list,version.list.sha256,instances);
   const adopted=whole?{mime:whole.mime,sha256:await add(whole.bytes,whole.sha256)}:
    page.wholeVersionId?pick(source,'mime sha256'):null;
   if(whole?.selection){
    const selected=whole.selection,bytes=await selected.listBytes();
    if(bytes.length>textLimit)fail();
    const current=standaloneList(service,selected.list,bytes,selected.list.listSha256);
    adopted.list={...current.definition,sha256:await add(current.bytes,current.expected)};
    adopted.assets=[];
    for await(const asset of selected.assets()){
     adopted.assets.push({rowId:current.ids.get(asset.rowId)??asset.rowId,sha256:await add(asset.bytes,asset.sha256)});
    }
   }
   pages.push({name:page.name,businessState:page.businessState,width:layout.width,height:layout.height,
    source:pick(source,'mime sha256'),whole:adopted,assets,instances,groups:(layout.groups??[]).map(group),
    list:{...frozen.definition,sha256:await add(frozen.bytes,frozen.expected)}});
  },
  async finish(common){
   const index=Buffer.from(JSON.stringify({name,pages,blobs:[...blobs]},portable));
   if(index.length>maxIndex)fail();
   const zipped=gzipSync(index),footer=Buffer.alloc(footerSize);
   if(zipped.length>maxIndex)fail();
   footer.write(sha(zipped),0,32,'hex');footer.writeUInt32BE(zipped.length,32);magic.copy(footer,36);
   await write(zipped);await write(footer);
   const file={path,bytes:size,sha256:hash.digest('hex')};
   const {deliveryId,projectId,planDigest}=common;
   await writeFile(join(root,'manifest.json'),JSON.stringify({kind:'layerscene-shared-delivery',deliveryId,projectId,planDigest,
    pages:common.pages,files:[file]},null,2),{flag:'wx'});
  }};
}

async function unpack(service,handle,size,project,root){
 function check(value){if(!value)throw service.editError('叠境工程格式无效或文件损坏，请重新选择完整的 .layerscene 文件。',400);}
 async function read(offset,length){
  const bytes=Buffer.alloc(length);
  let pos=0;
  while(pos<length){
   const {bytesRead}=await handle.read(bytes,pos,length-pos,offset+pos);check(bytesRead);pos+=bytesRead;
  }
  return bytes;
 }
 check(size>footerSize);
 const footer=await read(size-footerSize,footerSize),length=footer.readUInt32BE(32),end=size-footerSize-length;
 check(footer.subarray(36).equals(magic)&&length<=maxIndex&&end>0);
 const compressed=await read(end,length);
 check(sha(compressed)===footer.subarray(0,32).toString('hex'));
 const {name,pages,blobs}=JSON.parse(gunzipSync(compressed,{maxOutputLength:maxIndex}).toString('utf8'),portable);
 const named=value=>typeof value==='string'&&value.trim()&&value.length<=120;
 // 恢复副本和美术编辑副本会在原工程名后追加后缀。
 check(typeof name==='string'&&name.trim()&&name.length<=1024&&Array.isArray(pages)&&pages.length&&Array.isArray(blobs)&&blobs.length<=50000);
 project.name=name;
 const index=new Map(),used=new Set();
 let offset=0;
 const capacityCheck=capacity(()=>check(false));
 for(const [key,n] of blobs){
  check(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)&&!index.has(key)&&Number.isSafeInteger(n)&&n>0&&n<=imageLimit&&offset+n<=end);
  index.set(key,{offset,n});offset+=n;
 }
 check(offset===end);
 async function blob(key,limit=imageLimit){
  const entry=index.get(key);check(entry&&entry.n<=limit);
  capacityCheck.add(entry.n);
  const bytes=await read(entry.offset,entry.n);check(sha(bytes)===key);used.add(key);
  return bytes;
 }
 const createdAt=new Date().toISOString(),versions=new Map(),components=new Map();
 const references=project.referencePlanning.references;
 const staging={directory:()=>root,editError:(...args)=>service.editError(...args)};
 async function saveAsset(id,componentId,name,sha256){
  check(validId(id)&&validId(componentId));
  const bytes=await blob(sha256),dimensions=pngSize(bytes);
  const existing=versions.get(id);
  if(existing)check(existing.sha256===sha256&&existing.componentId===componentId);
  else{
   const originalFile='assets/'+id+'.png';
   await writeFile(join(root,originalFile),bytes,{flag:'wx'});
   versions.set(id,{id,componentId,sha256,originalFile,mime:'image/png',createdAt,...dimensions});
   if(!components.has(componentId))components.set(componentId,{id:componentId,name});
  }
  return {versionId:id,componentId,sha256,bytes};
 }
 const savedAsset=(rowId,{id,componentId,sha256})=>({rowId,kind:'saved',projectAsset:true,
  versionId:id,componentId,artifactId:id,sha256});
 async function receiveList(definition,ref,pageId,id,register=true){
  const bytes=await blob(definition.sha256,textLimit),rows=readRows(service,bytes);
  const file=join('references',ref.id+'(组件列表).md');
  const list={id,version:1,sha256:definition.sha256,rows,observationVersion:0,
   observations:[],ordinaryTexts:[],artworkTexts:[],...pick(definition,listKeys)};
  check([list.observations,list.ordinaryTexts,list.artworkTexts].every(Array.isArray));
  const observations=list.observations.map(item=>({...item,pageId,inputDigest:id,sourceReferenceId:ref.id,sourceSha256:ref.sha256}));
  list.observations=validateObservations({observations},{rows,version:1,basis:{pageId,inputDigest:id}},ref);
  check(list.observations.length===observations.length);
  const importedAssets=[];
  if(register){
   await writeFile(join(root,file),bytes,{flag:'wx'});
   project.canvasComponentLists.push({...list,pageId,sourceVersionId:ref.id,sourceSha256:ref.sha256,listSha256:list.sha256,
    listPath:join(service.directory(project.id),file),importedAssets,createdAt});
  }
  return {list,bytes,importedAssets};
 }
 await mkdir(join(root,'references'));await mkdir(join(root,'assets'));
 for(const record of pages){
  capacityCheck.begin();
  const pageId=randomUUID(),nodeId=randomUUID(),versionId=randomUUID(),revisionId=randomUUID();
  const {width,height,name,businessState}=record;
  check(named(name)&&[width,height].every(n=>Number.isInteger(n)&&n>0&&n<=8192));
  check(Array.isArray(record.instances)&&record.instances.length&&record.instances.length<=2000);
  const instances=record.instances.map(cleanLayer),groups=record.groups.map(group);
  const page={id:pageId,name,width,height,createdAt,instances,groups};
  if(typeof businessState==='string')page.businessState=businessState;
  project.pages.push(page);
  check(new Set(instances.map(l=>l.id)).size===instances.length);
  validateLayerOrganization(page,Error);
  const assets=[];
  for(const item of record.assets){
   const {versionId:id,componentId,sha256}=item;
   const layer=instances.find(l=>l.type==='image'&&l.versionId===id&&l.componentId===componentId);
   check(layer&&!assets.some(a=>a.versionId===id));
   const saved=await saveAsset(id,componentId,layer.name,sha256);
   if(item.qualityRule==='edge-trim'){
    const {width,height}=versions.get(id),crop=item.edgeCrop;
    check(crop&&[crop.left,crop.top,crop.sourceWidth,crop.sourceHeight].every(Number.isSafeInteger)&&
     crop.left>=0&&crop.top>=0&&crop.left+width<=crop.sourceWidth&&crop.top+height<=crop.sourceHeight);
    Object.assign(saved,edgeAlignment({...item,width,height}));
   }
   assets.push(saved);
  }
  for(const layer of instances){
   if(layer.type==='text'){
    layer.style??=structuredClone(defaultImageVersionTextStyle);
    service.validateText({name:layer.name,content:layer.content,role:layer.role,style:layer.style});
   }
   check(validId(layer.id)&&named(layer.name)&&[layer.x,layer.y,layer.width,layer.height,layer.rotation].every(Number.isFinite)&&layer.width>0&&layer.height>0&&layer.width<=100000&&layer.height<=100000&&Math.abs(layer.rotation)<=3600);
   check(layer.type==='text'||layer.type==='image'&&assets.some(a=>a.versionId===layer.versionId&&a.componentId===layer.componentId));
  }
  async function reference({mime,sha256},label){
   check(Object.hasOwn(extensions,mime));
   const id=randomUUID(),file='references/'+id+'.'+extensions[mime],bytes=await blob(sha256);
   const {width,height}=await decodeImportImage(service,bytes,extensions[mime]);
   await writeFile(join(root,file),bytes,{flag:'wx'});
   const ref={id,name:label,role:'structure',width,height,file,mime,sha256,source:{kind:'page-source',pageId,createdAt}};
   references.push(ref);
   return {ref,bytes};
  }
  const different=record.whole&&record.whole.sha256!==record.source.sha256;
  const {ref,bytes}=await reference(record.source,different||!record.whole?'分层还原依据':'已采用整图');
  const whole=different?(await reference(record.whole,'已采用整图')).ref:ref;
  const source={nodeId:ref.id,versionId:ref.id,...pick(ref,'width height sha256 mime')};
  const {list,bytes:listBytes,importedAssets}=await receiveList(record.list,ref,pageId,revisionId,different||!record.whole?.list);
  for(const row of list.rows){
   const layer=instances.find(l=>l.type==='image'&&(l.restorationMember?.key===row.englishName||
    l.restorationMember?.id===row.id||l.componentDefinition?.englishName===row.englishName));
   if(!layer)continue;
   const asset=versions.get(layer.versionId);
   check(asset);
   importedAssets.push(savedAsset(row.id,asset));
   layer.restorationMember??={id:row.id,key:row.englishName};
   layer.componentDefinition??=row;
  }
  if(record.whole?.list){
   const selected=await receiveList(record.whole.list,whole,pageId,randomUUID());
   const remaining=new Map(selected.list.rows.map(row=>[row.id,row]));
   for(const {rowId,sha256} of record.whole.assets){
    const row=remaining.get(rowId);
    check(row&&remaining.delete(rowId));
    const id=randomUUID();
    await saveAsset(id,randomUUID(),row.name,sha256);
    selected.importedAssets.push(savedAsset(rowId,versions.get(id)));
   }
  }
  const layout=describePageLayout(project,page);
  const generated={id:versionId,revisionId,sourceVersionId:ref.id,sourceSha256:ref.sha256,observationVersion:0,
   layerCount:instances.length,assets:importedAssets.map(a=>({componentId:a.rowId,sha256:a.sha256}))};
  await writeLayeredImageVersionSnapshot(staging,{projectId:project.id,pageId,nodeId,versionId},{
   layout,assets,restoration:{source,list,generated},
   evidence:[{...source,bytes},{mime:'text/markdown',sha256:list.sha256,bytes:listBytes}]});
  const parent={nodeId:ref.id,versionId:ref.id,sha256:ref.sha256};
  const node={id:nodeId,versionId,kind:'layered',layeredSnapshot:true,name:'分层还原稿',status:'分层还原稿',
   preview:{width,height},parent,...layerCapabilities(instances),componentRestoration:{id:versionId,revisionId,layerCount:instances.length}};
  const adoptedWhole={nodeId:whole.id,versionId:whole.id},adoptedLayered={nodeId,versionId};
  page.imageVersionCanvas={nodes:[node],currentOriginalId:whole.id,...(record.whole?{adoptedWhole}:{}),adoptedLayered,adoptedNodeId:nodeId,
   adoptedVersionId:versionId,adoptions:[
    ...(record.whole?[{...adoptedWhole,kind:'original',name:whole.name,adoptedAt:createdAt,componentSource:{...pick(whole,'name width height sha256 mime file'),versionId:whole.id}}]:[]),
    {...adoptedLayered,kind:'layered',name:node.name,adoptedAt:createdAt,designSize:{width,height},
     componentSource:{versionId:ref.id,sha256:ref.sha256,...listIdentity(list),listVersion:1}}]};
 }
 check(used.size===index.size);
 project.components=[...components.values()];project.versions=[...versions.values()];
 project.requiredFeatures=addedLayerFeatures(project);
}

export async function importSharedProject(service,stream){
 const id=randomUUID(),destination=service.directory(id);
 await mkdir(service.root,{recursive:true});
 // 已有工程扫描只接受完整的 UUID 目录，传输与解包全程使用临时名称。
 const root=await mkdtemp(join(service.root,'.import-')),archive=join(root,'.incoming');
 let installed=false,published=false;
 try{
  let size=0;
  await pipeline(stream,async function*(input){
   for await(const chunk of input){
    size+=chunk.length;
    if(size>maxFile)throw service.editError('叠境工程文件超过 4 GB。',413);
    yield chunk;
   }
  },createWriteStream(archive,{flags:'wx'}));
  const project={schemaVersion:1,id,revision:0,pages:[],canvasComponentLists:[],
   referencePlanning:{references:[],requests:[],versions:[],approvals:[],draft:null}};
  const handle=await open(archive,'r');
  try{await unpack(service,handle,size,project,root);}finally{await handle.close();}
  await rm(archive);
  await writeFile(join(root,'project.json'),JSON.stringify(project),{flag:'wx',flush:true});
  await rename(root,destination);
  installed=true;
  const result=await service.open(id);
  published=true;
  return {project:result};
 }catch(error){
  if(error.status)throw error;
  throw service.editError('无法导入叠境工程，请核对文件完整性及磁盘空间。',400);
 }finally{
  if(!published){service.projects.delete(id);service.history.reset(id);await rm(installed?destination:root,{recursive:true,force:true});}
 }
}

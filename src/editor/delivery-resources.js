import {createHash} from 'node:crypto';
import {join,posix} from 'node:path';
import {mkdir,rename,rmdir,unlink,writeFile} from 'node:fs/promises';
import {componentPixelSize,imageDecodeIssue} from './page-state.js';

const tag=id=>createHash('sha256').update(String(id)).digest('hex').slice(0,10);
function safeName(value){
 const stem=String(value??'').normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase()
  .replace(/[^a-z0-9]+/g,'_').slice(0,64).replace(/^_+|_+$/g,'');
 if(!stem||/^[0-9a-f]{8}_[0-9a-f]{4}_/.test(stem))return '';
 return !/^[a-z]/.test(stem)||/^(con|prn|aux|nul|com\d|lpt\d)$/.test(stem)?'ui_'+stem.slice(0,61).replace(/_+$/,''):stem;
}

function reserveFile(folder,file,{width,height},used){
 let path=folder+'/'+file;
 for(let n=1;used.has(path);n++)path=folder+'/'+width+'x'+height+(n===1?'':'_'+n)+'/'+file;
 used.add(path);
 return path;
}

// 身份取自工程组件，文件名只用于交付。规格冲突以目录区分。
export function deliveryNames(previous=[]){
 const names=new Map(),owners=new Map();
 function name(asset){
  const key=asset.componentId;
  if(!names.has(key)){
   let stem=safeName(asset.englishName)||'component_'+tag(key);
   const base=stem;
   for(let n=1;owners.has(stem);n++){
    const suffix='_'+tag(key)+(n===1?'':'_'+n);
    stem=base.slice(0,64-suffix.length).replace(/_+$/,'')+suffix;
   }
   owners.set(stem,key);names.set(key,stem);
  }
  return names.get(key);
 }
 for(const entry of previous)name(entry);
 return {name,entries:()=>[...names].map(([componentId,englishName])=>({componentId,englishName})),path(asset,used,folder='assets'){
  return reserveFile(folder,name(asset)+'.png',asset,used);
 }};
}

// 同一原件按交付范围内的最大显示宽高取样。cover 的可见区域取决于目标宽高比。
export function programTextureSizes(versions){
 const sizes=new Map();
 function key(asset,layer,size){
  return JSON.stringify([asset.componentId,asset.sha256,layer.imageFit==='cover'?size.width/size.height:'stretch']);
 }
 for(const {assets,layout} of versions){
  const byVersion=new Map(assets.map(a=>[a.versionId,a]));
  for(const layer of layout.layers){
   if(layer.type!=='image')continue;
   const asset=byVersion.get(layer.versionId);
   if(!asset?.sha256||!asset.componentId)continue;
   const size=componentPixelSize(layer.width,layer.height),id=key(asset,layer,size);
   const prior=sizes.get(id)??size;
   sizes.set(id,{width:Math.max(prior.width,size.width),height:Math.max(prior.height,size.height)});
  }
 }
 return (asset,layer,size)=>{
  const target=sizes.get(key(asset,layer,size));
  return target&&!imageDecodeIssue(target)?target:size;
 };
}

export function nameProgramAssets(names,assets,layers,files){
 const used=new Set(),paths=new Map(),originals=new Map(),pending=new Map();
 function assign(asset,path,folder){
  const next=names.path(asset,used,folder);
  pending.set(next,files.get(path));files.delete(path);
  return next;
 }
 for(const a of assets){
  if(a.original?.path){
   const path=a.original.path;
   if(!originals.has(path))originals.set(path,assign({...a,...a.original},path,'originals'));
   a.original.path=originals.get(path);
  }
  paths.set(a.path,assign(a,a.path,'assets'));
  a.path=paths.get(a.path);
  a.englishName=names.name(a);
 }
 for(const [path,bytes] of pending)files.set(path,bytes);
 for(const l of layers)if(l.type==='image')l.asset=paths.get(l.asset);
}


export function bindProgramTextures(description,adaptation){
 const links=new Map();
 for(const a of description.assets)a.fileName=posix.basename(a.path);
 description.layers=description.layers.map(layer=>{
  if(layer.type!=='image')return layer;
  const {asset}=layer,link={fileName:posix.basename(asset),asset};
  links.set(layer.id,link);
  return {...layer,...link};
 });
 const attach=row=>links.has(row.instanceId)?{...row,...links.get(row.instanceId)}:row;
 return {...adaptation,assignments:adaptation.assignments.map(attach),
  viewports:adaptation.viewports.map(v=>({...v,layers:v.layers.map(attach)}))};
}

export function pageDirectory(name,index){
 const stem=Array.from(name.replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').trim()).slice(0,48).join('').replace(/[. ]+$/,'');
 return `${String(index+1).padStart(3,'0')}-${stem||'界面'}`;
}

// 交付目录按业务界面归组。借用弹窗底图和同一导入序号都不足以认定同一界面。
export function interfaceFolders(pages,shares){
 const members=new Map(),groups=new Map(),folders=new Map(),stems=new Set(),parents=new Map();
 const reserved=new Set(['manifest.json','打开说明.md',...pages.map((p,i)=>pageDirectory(p.name,i).toLowerCase())]);
 const key=(number,label)=>JSON.stringify([number,label]);
 for(const {name,itemId} of pages){
  const [,number='',label]=name.trim().match(/^(?:(\d+)[-_.、 ]+)?(.*)$/s);
  const stem=label.replace(/\d+$/,'').trim()||label;
  const prefixes=Array.from(stem.matchAll(/[-_－]/g),m=>stem.slice(0,m.index).trim()).filter(Boolean);
  members.set(itemId,{number,stem,prefixes});
  stems.add(key(number,stem));
 }
 // 缺少根页时，已记录的同族状态可共同证明界面名。普通业务前缀不能单独作为依据。
 for(const share of shares)for(const state of share.states){
  const row=members.get(state.itemId),base=members.get(state.parentId);
  if(!row||!base||!['current','temporary'].includes(state.basis)||state.relation!=='same_family_variant'||row.number!==base.number)continue;
  if(row.stem===base.stem)continue;
  if(row.stem.startsWith(base.stem))parents.set(key(row.number,row.stem),base.stem);
  else{
   const common=row.prefixes.findLast(part=>base.prefixes.includes(part));
   if(common)stems.add(key(row.number,common));
  }
 }
 for(const [id,row] of members){
  // 只沿严格缩短的名称回溯，任意输入次序和反向环都不会循环。
  let root=row.prefixes.find(part=>stems.has(key(row.number,part)))??row.stem;
  while(parents.has(key(row.number,root)))root=parents.get(key(row.number,root));
  row.stem=root;
  const group=key(row.number,row.stem);
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(id);
 }
 for(const ids of groups.values()){
  if(ids.length<2)continue;
  const {stem}=members.get(ids[0]);
  let name=Array.from(stem.normalize('NFKC').replace(/[\x00-\x1f<>:"/\\|?*]/g,'_')).slice(0,48).join('').trim().replace(/[. ]+$/,'')||'界面';
  if(/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name))name='_'+name;
  const base=name;
  for(let n=2;reserved.has(name.toLowerCase());n++)name=base+'_'+n;
  reserved.add(name.toLowerCase());
  for(const id of ids)folders.set(id,name);
 }
 return folders;
}

// 高清原件只在本界面内复用。独立工程备份仍嵌入该状态所需的完整原件。
export function interfaceOriginals(staging,names,kind){
 const used=new Set(),paths=new Map(),files=[];
 return {files,async store(folder,asset,bytes){
  if(!folder||/[\\/:]/.test(folder)||/^\.{1,2}$/.test(folder))throw Error('界面目录无效');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  if(asset.sha256!==sha256)throw Error('界面原件摘要不符');
  const key=JSON.stringify([folder,asset.componentId,sha256]);
  if(!paths.has(key)){
   const path=names.path(asset,used,folder+'/'+kind);
   await mkdir(join(staging,posix.dirname(path)),{recursive:true});
   await writeFile(join(staging,path),bytes,{flag:'wx'});
   files.push({path,sha256,bytes:bytes.length});
   paths.set(key,path);
  }
  return '../'+paths.get(key).slice(folder.length+1);
 }};
}

function interfaceRoot(written){
 const dir=written.page.directory;
 if(!/^pages\/(?!\.{1,2}(?:\/|$))[^/\\:]+(?:\/(?!\.{1,2}$)[^/\\:]+)?$/.test(dir))throw Error('程序页面目录无效');
 return dir.split('/').slice(0,2).join('/');
}

function localTexture(written,asset){
 const from=written.page.directory+'/'+asset.path;
 const file=written.files.find(f=>f.path===from);
 if(!file||file.sha256!==asset.sha256||!/^assets\/(?:\d+x\d+(?:_\d+)?\/)?[a-z0-9_]+\.png$/.test(asset.path))
  throw Error('程序贴图与交付记录不符');
 return file;
}

function pointToTexture(description,from,to){
 for(const layer of description.layers)if(layer.asset===from)layer.asset=to;
 for(const asset of description.assets)if(asset.path===from)asset.path=to;
}

export async function shareTextures(staging,pages){
 const groups=new Map(),files=[],used=new Set(),movedFrom=new Set(),vacated=new Set();
 for(const written of pages){
  interfaceRoot(written);
  for(const asset of written.description.assets){
   const key=JSON.stringify([asset.componentId,asset.original?.sha256,asset.width,asset.height,asset.sha256]);
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({written,asset});
  }
 }
 for(const group of groups.values()){
  const {asset:first,written:owner}=group[0],root=interfaceRoot(owner);
  const shared=group.some(g=>interfaceRoot(g.written)!==root);
  const move=shared||root!==owner.page.directory;
  if(!move&&group.length<2)continue;
  const dest=move?reserveFile(shared?'shared':root+'/assets',posix.basename(first.path),first,used):root+'/'+first.path;
  if(move)await mkdir(join(staging,posix.dirname(dest)),{recursive:true});
  for(const [i,{written,asset}] of group.entries()){
   const {page,description}=written,file=localTexture(written,asset),from=file.path;
   if(!i&&!move)continue;
   if(!i){
    await rename(join(staging,from),join(staging,dest));
    files.push({...file,path:dest});
   }else await unlink(join(staging,from));
   movedFrom.add(posix.dirname(from));
   movedFrom.add(page.directory+'/assets');
   vacated.add(from);
   written.files=written.files.filter(f=>f!==file);
   pointToTexture(description,asset.path,posix.relative(page.directory,dest));
  }
 }
 // 默认位置随共用贴图腾出后，优先把本页的第一个独有规格放回 assets 根目录。
 for(const written of pages)for(const asset of written.description.assets){
  if(!asset.path.startsWith('assets/'))continue;
  const local='assets/'+posix.basename(asset.path),dest=written.page.directory+'/'+local;
  if(asset.path===local||!vacated.delete(dest))continue;
  const file=localTexture(written,asset);
  await rename(join(staging,file.path),join(staging,dest));
  movedFrom.add(posix.dirname(file.path));
  file.path=dest;
  pointToTexture(written.description,asset.path,local);
 }
 // 仅处理本次暂存区里移走了贴图的目录。先检查规格子目录，仍有文件时保留原目录。
 for(const dir of [...movedFrom].sort((a,b)=>b.length-a.length)){
  try{await rmdir(join(staging,dir));}
  catch(e){if(e.code!=='ENOTEMPTY'&&e.code!=='EEXIST')throw e;}
 }
 return files;
}

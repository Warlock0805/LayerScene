import {createHash,createPublicKey,verify} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {zipFiles} from './zip.js';

export const repository='Warlock0805/LayerScene',maxZip=256*1024*1024,maxManifest=128*1024;
export const sha=data=>createHash('sha256').update(data).digest('hex');
export class UpdateError extends Error{}
export function requireUpdate(condition,message){if(!condition)throw new UpdateError(message);}
const ensure=requireUpdate;
export const zipName=version=>'LayerScene-'+version+'-win-x64.zip';

// 只接受市场构建程序的 ZIP32 STORE 格式。按本地记录读取，重建完整目录并逐字节核对。
// 不解压到磁盘，也不将未经核对的文件名传给系统解压工具。
function readMarketZip(bytes){
 const files=new Map();
 let offset=0;
 try{
  while(bytes.readUInt32LE(offset)===0x04034b50){
   const size=bytes.readUInt32LE(offset+18),length=bytes.readUInt16LE(offset+26);
   const start=offset+30+length,path=bytes.toString('utf8',offset+30,start);
   if(files.size>=10000||length>512||start+size>bytes.length||files.has(path))throw Error();
   files.set(path,bytes.subarray(start,start+size));
   offset=start+size;
  }
  if(!zipFiles(files).equals(bytes))throw Error();
 }catch{throw new UpdateError('ZIP 文件路径、目录边界或内容无效');}
 return files;
}
export function inspectMarket(name,bytes){
 ensure(bytes.length<=maxZip,'ZIP 超过大小限制');
 const files=readMarketZip(bytes);
 const release=JSON.parse(files.get('release.json'));
 const {files:list,...metadata}=release;
 ensure(name===zipName(metadata.productVersion),'ZIP 附件名与版本不符');
 ensure(list.length===files.size-1,'运行清单文件数不符');
 const seen=new Set(['release.json']);
 for(const {path,size,sha256} of list){
  const data=files.get(path);
  ensure(!seen.has(path)&&data?.length===size&&sha(data)===sha256,'运行清单文件缺失或摘要不符');
  seen.add(path);
 }
 compatible(metadata,'win32','x64');
 try{checkRuntime(files,release);}
 catch(error){if(error instanceof UpdateError)throw error;throw new UpdateError('运行清单或工作流入口缺失');}
 return {files,release,metadata};
}

export function verifyManifest(envelope,pin){
 ensure(pin,'尚未配置可信签名指纹，请通过独立渠道向团队核对');
 try{
  const {publicKey,payload,signature}=envelope;
  const der=Buffer.from(publicKey,'base64'),sig=Buffer.from(signature,'base64');
  ensure(sha(der)===pin,'签名公钥与可信指纹不符');
  const key=createPublicKey({key:der,format:'der',type:'spki'});
  if(typeof payload!=='string'||Buffer.byteLength(payload)>maxManifest||
     key.asymmetricKeyType!=='ed25519'||publicKey!==der.toString('base64')||signature!==sig.toString('base64')||
     !verify(null,Buffer.from(payload),key,sig))throw Error();
  const manifest=JSON.parse(payload);
  const {metadata,assets,signingKeyId}=manifest,asset=assets[0];
  ensure(signingKeyId===pin&&manifest.repository===repository&&manifest.channel==='stable','签名清单来源、指纹或发布通道不符');
  ensure(assets.length===1&&asset.name===zipName(metadata.productVersion)&&Number.isSafeInteger(asset.size)&&
   asset.size>0&&asset.size<=maxZip&&/^[a-f0-9]{64}$/.test(asset.sha256),'签名清单附件无效');
  return {metadata,asset,signingKeyId};
 }catch(error){
  if(error instanceof UpdateError)throw error;
  throw new UpdateError('签名或清单无效，请重新获取同一正式版本的附件');
 }
}
export function verifyMarket({name,bytes},{metadata,asset,signingKeyId}){
 ensure(name===asset.name,'ZIP 附件名与签名清单不符');
 ensure(bytes.length===asset.size,'ZIP 长度不符，请重新下载');
 ensure(sha(bytes)===asset.sha256,'ZIP 摘要不符，请重新下载');
 const checked=inspectMarket(name,bytes);
 ensure(isDeepStrictEqual(metadata,checked.metadata),'签名清单与运行清单不一致');
 return {files:checked.files,release:checked.release,signingKeyId};
}

const versionPart='(0|[1-9][0-9]{0,5})';
const stable=new RegExp('^'+[versionPart,versionPart,versionPart].join('\\.')+'$');
export function newer(target,current){
 ensure(typeof target==='string'&&stable.test(target)&&stable.test(current),'需要三段数字正式版本');
 const a=target.split('.').map(Number),b=current.split('.').map(Number);
 return (a[0]-b[0]||a[1]-b[1]||a[2]-b[2])>0;
}
// Agent Plugins 在展开参数前校验可执行文件路径。历史包仍按发布时的入口核对。
export function bundledNodeCommand(version){
 return newer(version,'0.1.35')?'./runtime/node/node.exe':'${PLUGIN_ROOT}/runtime/node/node.exe';
}
const workflows=['black-white-pair-ui-assets','change-ui-style','open-canvas','component-assembly','component-reuse','project-restyle'];
export function compatible(m,platform,arch){
 ensure(platform==='win32'&&arch==='x64'&&m.platform===platform&&m.arch===arch,'仅支持 Windows x64 平台');
 ensure(m.schemaVersion===1&&stable.test(m.productVersion)&&m.tag==='v'+m.productVersion&&
  m.productVersion===m.pluginVersion&&m.editorVersion===m.productVersion&&/^[a-f0-9]{40}$/.test(m.commit),'版本、标签或提交不符');
 ensure(m.protocolVersion==='2024-11-05','协议不兼容');
 ensure(isDeepStrictEqual(m.requiredCapabilities,['layerscene_open_canvas','layerscene_component_observation']),'所需聊天能力不兼容');
 ensure(isDeepStrictEqual(m.runtimeVersions,{node:'24.22.2',python:'3.11.9',pillow:'10.3.0'}),'运行依赖与当前支持范围不符');
 ensure(m.minReadableSchema===1&&m.writableSchema===1&&isDeepStrictEqual(m.requiredMigrations,[]),'工程格式不兼容或需要迁移');
 ensure(Array.isArray(m.workflows)&&workflows.every(name=>m.workflows.some(w=>w.name===name))&&
  new Set(m.workflows.map(w=>w.path)).size===m.workflows.length&&new Set(m.workflows.map(w=>w.version)).size===m.workflows.length&&
  m.workflows.every(w=>workflows.includes(w.name)&&/^[a-f0-9]{64}$/.test(w.fingerprint)&&
   /^[\w-]+$/.test(w.version)&&w.version.startsWith(w.name+'-')&&
   (w.path==='layerscene/skills/open-canvas'&&w.name==='open-canvas'||/^layerscene\/resources\/[\w-]+\/[\w-]+$/.test(w.path)&&w.path.endsWith('/'+w.version))),
  '工作流版本、目录或指纹无效');
}

function checkWorkflows(files,release){
 const bundled=JSON.parse(files.get('layerscene/app/src/editor/bundled-workflows.json'));
 for(const {name,path,version,fingerprint} of release.workflows){
  const read=p=>files.get(path+'/'+p);
  const msg='工作流 '+name+' 版本或摘要不符';
  ensure(read('SKILL.md')?.length,msg);
  let hashes;
  if(name==='black-white-pair-ui-assets'){
   const entry=JSON.parse(read('manifest.json'));
   ensure(entry.schema==='layerscene-component-workflow-v1'&&entry.version===version&&entry.dependencies?.pillow===release.runtimeVersions.pillow,msg);
   hashes=Object.fromEntries(Object.keys(entry.files).sort().map(key=>[key,entry.files[key]]));
  }else if(name==='change-ui-style'||name==='open-canvas'){
   hashes=(bundled[version]??bundled[name])?.files;
  }else{
   ensure(sha(read('SKILL.md'))===fingerprint,msg);
   continue;
  }
  ensure(hashes?.['SKILL.md']&&sha(JSON.stringify(hashes))===fingerprint,msg);
  for(const [file,digest] of Object.entries(hashes)){
   const bytes=read(file);
   ensure(bytes&&sha(name==='open-canvas'?bytes.toString().replaceAll('\r\n','\n'):bytes)===digest,msg);
  }
 }
}

function checkRuntime(files,release){
 const json=name=>JSON.parse(files.get('layerscene/'+name));
 const market=JSON.parse(files.get('.agents/plugins/marketplace.json'));
 const local=market.plugins[0];
 ensure(market.name==='layerscene-local'&&market.plugins.length===1&&local.name==='layerscene'&&
  local.source.source==='local'&&local.source.path==='./layerscene','市场入口不符');
 const app=json('app/package.json');
 ensure(app.version===release.editorVersion&&app.layersceneRelease===true&&app.type==='module','编辑器版本不符');
 for(const path of ['plugin.json','.codex-plugin/plugin.json']){
  const plugin=json(path);
  ensure(plugin.version===release.pluginVersion&&plugin.name==='layerscene','插件版本不符');
 }
 for(const path of ['mcp.json','.mcp.json']){
  const mcp=json(path).mcpServers.layerscene;
  ensure((path!=='mcp.json'||mcp.type==='stdio')&&mcp.command===bundledNodeCommand(release.pluginVersion)&&mcp.cwd==='${PLUGIN_ROOT}'&&
   isDeepStrictEqual(mcp.args,['${PLUGIN_ROOT}/server.mjs','--canvas-config','${PLUGIN_ROOT}/canvas.json']),'MCP 入口不符');
 }
 for(const path of ['server.mjs','canvas.json','app/src/editor/start.js','app/public/editor/index.html','runtime/node/node.exe',
  'runtime/python/python.exe','runtime/python/PIL/__init__.py','runtime/python/PIL/_imaging.cp311-win_amd64.pyd'])
  ensure(files.get('layerscene/'+path)?.length,'随包运行依赖或入口缺失');
 const server=files.get('layerscene/server.mjs').toString();
 ensure(server.includes("protocolVersion:'"+release.protocolVersion+"'")&&
  server.includes("serverInfo:{name:'layerscene',version:'"+release.pluginVersion+"'}"),'MCP 协议或版本不符');
 checkWorkflows(files,release);
}

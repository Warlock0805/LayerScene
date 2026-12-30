import {fileURLToPath} from 'node:url';
import {pluginRoot} from './installation.js';
import {execFile} from 'node:child_process';
import {readdir,readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {bundledNodeCommand} from './plugin-release.js';
import {basename,join} from 'node:path';

const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const recovery='请在 Codex 更新叠境插件，重新打开聊天后从「更多」重查。';
const unknown=reason=>({status:'unknown',message:reason+'。'+recovery});

export async function installedPlugin(home=process.env.CODEX_HOME||join(homedir(),'.codex')){
 const cache=join(home,'plugins','cache','layerscene-local','layerscene');
 const installs=[];
 for(const entry of await readdir(cache,{withFileTypes:true})){
  if(!entry.isDirectory())continue;
  const dir=join(cache,entry.name);
  const manifest=await readJson(join(dir,'plugin.json')).catch(error=>{
   if(error.code!=='ENOENT')throw error;
  });
  if(manifest?.name==='layerscene')installs.push(dir);
 }
 if(installs.length!==1)return null;
 const [dir]=installs;
 if(!validCanvasCommand((await readJson(join(dir,'mcp.json'))).mcpServers.layerscene,basename(dir)))return null;
 return dir;
}

export function validCanvasCommand(command,version){
 return command?.type==='stdio'&&(command.command==='node'||command.command===bundledNodeCommand(version))&&command.cwd==='${PLUGIN_ROOT}'&&
  JSON.stringify(command.args)===JSON.stringify(['${PLUGIN_ROOT}/server.mjs','--canvas-config','${PLUGIN_ROOT}/canvas.json']);
}

// 仅向已安装画布入口请求公开清单。限定本地读取范围，不继承宿主的凭据和启动选项。
export async function listTools(dir,node=process.execPath){
 const args=[process.allowedNodeEnvironmentFlags.has('--permission')?'--permission':'--experimental-permission',
  '--allow-fs-read='+dir,'server.mjs','--canvas-config','canvas.json'];
 const input=[{id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'layerscene',version:'1'}}},
  {method:'notifications/initialized'},{id:2,method:'tools/list'}];
 const output=await new Promise((resolve,reject)=>{
  const child=execFile(node,args,{cwd:dir,env:{},windowsHide:true,timeout:5000},
   (error,stdout)=>error?reject(error):resolve(stdout));
  child.stdin.on('error',reject);
  child.stdin.end(input.map(request=>JSON.stringify({jsonrpc:'2.0',...request})).join('\n')+'\n');
 });
 const messages=output.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 const info=messages.find(message=>message.id===1)?.result?.serverInfo;
 const tools=messages.find(message=>message.id===2)?.result?.tools;
 if(info?.name!=='layerscene'||!Array.isArray(tools))throw new Error('无法核对叠境工具清单');
 return {version:info.version,tools};
}

function checkTool(tools,name,operation,choices,fields){
 const schema=tools.find(tool=>tool.name===name)?.inputSchema;
 const missing=[];
 if(!schema)missing.push(name);
 else{
  for(const [field,values] of Object.entries(choices)){
   const options=schema.properties?.[field]?.enum;
   for(const value of values)if(!options?.includes(value))missing.push(field+'='+value);
  }
  for(const path of fields){
   let field=schema;
   let keyPath='';
   for(const key of path.split('.')){
    keyPath=keyPath?keyPath+'.'+key:key;
    if(field?.type==='array')field=field.items;
    if(field?.anyOf)field=field.anyOf.find(item=>item.type==='object');
    field=field?.properties?.[key];
    if(!field){
     if(!missing.includes(keyPath))missing.push(keyPath);
     break;
    }
   }
  }
 }
 return missing.length?
  {status:'blocked',message:operation+'缺少 '+missing.join('、')+'。'+recovery}:
  {status:'ready',message:operation+'的安装入口已核对，请以当前聊天实际工具为准。'};
}

export async function inspectBundledPlugin(){
 const directory=fileURLToPath(pluginRoot);
 const {version,tools}=await listTools(directory);
 return {...compatibility(version,tools),names:tools.map(tool=>tool.name)};
}

export async function inspectCanvasPlugin(){
 try{
  const dir=await installedPlugin();
  if(dir){
   const {version,tools}=await listTools(dir);
   return compatibility(version,tools);
  }
 }catch{}
 return unknownCompatibility();
}

export function compatibility(version,tools){
   const imageEdit=checkTool(tools,'layerscene_image_version_edit','整图改图与局部重绘',
    {action:['read','begin','sync'],status:['completed','failed']},
    ['canvasUrl','requestId','attemptId','resultPath','reviewPath','reason']);
   const observation=checkTool(tools,'layerscene_component_observation','聊天组件观察',
    {action:['prepare','publish','preview','probe']},[
     'canvasUrl','sourceVersionId','listPath','listSha256','backupPath','filePath','sourceSha256',
     ...['projectId','pageId','sourceVersionId','sourceSha256','filePath','baseRevisionId','baseListSha256',
      'componentId','baseObservationVersion','requestId','workflowVersion','workflowFingerprint','analysisTarget.layer','analysisTarget.exclude'].map(key=>'target.'+key),
     ...['componentId','referenceBBox','repeatBoxes','fillBounds','evidence','observationMethod','status',
      'includes','excludes','z','layer','question','overlays','appearance.structure','appearance.color','appearance.material',
      'appearance.direction','appearance.effects','appearance.bounds','fill.track','fill.ends','fill.texture','fill.basis',
      'progress.visibleBBox','progress.value','progress.direction','instanceDetails.z','instanceDetails.owner',
      'instanceDetails.ownerInstance','instanceDetails.progress.visibleBBox','instanceDetails.progress.value',
      'instanceDetails.progress.direction','instanceDetails.occlusion','instanceDetails.completeness',
      'palette.group','palette.difference','palette.target','palette.evidence','palette.structureChanged','palette.materialChanged',
      'palette.protect.x','palette.protect.y','palette.protect.width','palette.protect.height'].map(key=>'observations.'+key),
     'analysisTarget.layer','analysisTarget.exclude','target.batchId',
     ...['englishName','subject','color','material','fixedText','decoration','state','referenceBBox','repeatBoxes',
      'evidence','question','layer'].map(key=>'seriesObservations.'+key),
     ...['content','classification','layer','purpose','style.appearance','evidence','referenceBBox','z','style.color','style.fontFamily',
      'style.fontSize','style.textAlign','style.fontWeight','style.stroke.width','style.stroke.color',
      'style.shadow.offsetX','style.shadow.offsetY','style.shadow.blur','style.shadow.color'].map(key=>'ordinaryTexts.'+key),
     ...['observations.instanceDetails','seriesObservations.instanceDetails','ordinaryTexts'].flatMap(prefix=>
      ['placementId','controlId','presentation.grayscale','interactable','condition','actionHint','restoreWhen'].map(key=>prefix+'.'+key)),
     'seriesObservations.instanceDetails.occlusion','seriesObservations.instanceDetails.completeness',
     'seriesObservations.z','seriesObservations.instanceDetails.z','seriesObservations.instanceDetails.owner',
     'seriesObservations.instanceDetails.ownerInstance','seriesObservations.instanceDetails.progress.value',
     'seriesObservations.instanceDetails.progress.direction','seriesObservations.instanceDetails.progress.visibleBBox',
     'artworkTexts.componentId','artworkTexts.content','artworkTexts.referenceBBox'
    ]);
   const singleRestyle=checkTool(tools,'layerscene_single_restyle','单页换风格',
    {action:['workflow','start','begin','return','cancel','sync'],delivery:['file','page']},
    ['canvasUrl','manifestPath','stem','sourcePath','styleReferencePath','sourceVersionId','instructions',
     'retryOf','operationId','promptPath','callId','resultPath','failure','workflowFingerprint','confirmed','planPath','requestId']);
   const batchRestyle=checkTool(tools,'layerscene_batch_restyle','批量换风格',
    {action:['start','sync'],delivery:['file','page']},['canvasUrl','workflowFingerprint','manifestPath','instructions',
     'importOperationId','targets.stem','targets.pageId','targets.sourceVersionId','batchId']);
   const result={version,imageEdit,observation,singleRestyle,batchRestyle};
   if(version.localeCompare('0.1.30','en',{numeric:true})>=0){
    for(const [name,fields] of Object.entries({
     check_update:[],prepare_update:['targetVersion','sha256','confirmed'],
     apply_update:['candidateId','operationId','sha256','confirmed'],update_status:['operationId']
    }))result[name]=checkTool(tools,'layerscene_'+name,'聊天更新',{},fields);
   }
   return result;
}

function unknownCompatibility(){
 return {version:null,imageEdit:unknown('整图改图与局部重绘的插件入口待核对'),
  observation:unknown('聊天组件观察的插件入口待核对'),singleRestyle:unknown('单页换风格的插件入口待核对'),
  batchRestyle:unknown('批量换风格的插件入口待核对')};
}

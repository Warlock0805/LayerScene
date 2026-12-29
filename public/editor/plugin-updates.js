function describe(m){
 const {node,python,pillow}=m.runtimeVersions;
 return [
  '目标版本 '+m.productVersion+' · Windows x64',
  '插件 '+m.pluginVersion+' · 编辑器 '+m.editorVersion+' · MCP '+m.protocolVersion,
  '工程可读格式 '+m.minReadableSchema+' 至 '+m.writableSchema+'，写入格式 '+m.writableSchema+'，无需迁移',
  'Node.js '+node+' · Python '+python+' · Pillow '+pillow,
  '工作流版本 '+m.workflows.length+' 个 · 当前聊天能力需在切换后复验'
 ].join('\n');
}

export function registerUpdateWindow(token,inspect,onActivated){
 if(document.documentElement?.dataset?.updates!=='on')return;
 const windowId=crypto.randomUUID(),path='/api/updates/window';
 let frozen=false,closed=false,timer,challenge;
 function send(input,keepalive=false){
  return fetch(path,{method:'POST',headers:{'X-LayerScene-Token':token},body:JSON.stringify({windowId,...input}),keepalive});
 }
 const pause=event=>{if(frozen){event.stopImmediatePropagation();event.preventDefault();}};
 for(const name of ['pointerdown','keydown','click','submit','beforeinput','drop'])window.addEventListener(name,pause,true);
 async function poll(){
  try{
   const res=await send({});
   if(closed)return;
   if(res.status===403&&frozen){
    const page=await fetch('/',{cache:'no-store'});
    if(page.headers.get('X-LayerScene-Canvas')==='1'&&page.headers.get('X-LayerScene-Version')){
     onActivated?.();sessionStorage.setItem('layerscene-switch','1');location.reload();return;
    }
   }
   if(!res.ok)return;
   const next=(await res.json()).challenge;
   if(next!==challenge){
    challenge=next;
    document.body.inert=frozen=!!challenge;
    if(frozen){
     const state=inspect();
     state.blocked=!!state.blocked||!!document.querySelector('dialog[open]:not(#about-dialog)');
     await send({...state,challenge});
    }
   }
  }catch{/* 交接时服务短暂离线，保留窗口等待同一地址恢复。 */}
  finally{if(!closed)timer=setTimeout(poll,frozen?450:1300);}
 }
 window.addEventListener('pagehide',()=>{
  closed=true;clearTimeout(timer);send({leave:true},true).catch(()=>{});
 });
 window.addEventListener('pageshow',()=>{if(closed){closed=false;poll();}});
 poll();
 return windowId;
}

export function initPluginUpdates({api,token,inspectWindow,onActivated}){
 const windowId=registerUpdateWindow(token,inspectWindow,onActivated);
 const el=id=>document.getElementById('update-'+id);
 const dialog=document.getElementById('about-dialog');
 const request=(action,input={})=>api('/api/updates/'+action,input);
 const status=el('status');
 let tag,busy=false;
 async function run(message,action){
  if(busy)return;
  busy=true;
  status.textContent=message;
  const buttons=['save','check','download','files','close','confirm','staged','verify'];
  for(const id of buttons)el(id).disabled=true;
  try{await action();}
  catch(error){status.textContent=error.message;}
  finally{
   busy=false;
   for(const id of buttons)el(id).disabled=false;
  }
 }
 function show({currentVersion,fingerprint,staged=[],progress,unsaved,tasks}){
  el('result').textContent=progress?[
   '本机安装 '+(progress.installed??'待核对'),
   '编辑器 '+(progress.editor===currentVersion?'已就绪 '+currentVersion:'待核对'),
   '聊天待复验，请重开聊天核对工具和参数。',progress.message??progress.phase
  ].join('\n'):'';
  el('staged').replaceChildren();
  el('candidate').hidden=el('switch').hidden=true;
  for(const item of staged)ready({...item,unsaved,tasks});
  el('current').textContent='当前运行版本 '+currentVersion;
  el('setup').hidden=!!fingerprint;
  el('trust').textContent=fingerprint?'可信签名指纹 '+fingerprint:
   '尚未配置可信签名指纹。请向团队通过独立渠道核对公钥指纹，避免使用下载页面或附件提供的值。';
  status.textContent='';
 }
 document.getElementById('about-button').onclick=()=>{
  document.getElementById('project-more').open=false;
  el('offer').hidden=true;
  dialog.showModal();
  return run('正在读取本机版本…',async()=>show(await request('status')));
 };
 dialog.oncancel=event=>{if(busy)event.preventDefault();};
 el('close').onclick=()=>dialog.close();
 el('save').onclick=()=>run('正在保存…',async()=>{
  show(await request('trust',{fingerprint:el('pin').value.trim(),confirmed:true}));
  el('pin').value='';
 });
 el('check').onclick=()=>run('正在检查 GitHub 正式发布…',async()=>{
  el('offer').hidden=true;
  const {upToDate,metadata,notes,asset}=await request('check');
  if(upToDate){status.textContent='暂无更高的正式版本。';return;}
  tag=metadata.tag;
  el('target').textContent=describe(metadata)+'\n'+asset.name+' · '+(asset.size/1048576).toFixed(1)+' MB\n\n变更说明\n'+(notes||'发布者未填写说明');
  el('offer').hidden=false;
  status.textContent='签名清单已验证，请确认是否下载。';
 });
 function ready({metadata,id,sha256,unsaved=[],tasks=[]}){
  el('pending').textContent=['打开工程待保存 · '+(unsaved.join('、')||'无'),'待核对任务 · '+(tasks.join('、')||'无')].join('\n');
  const option=document.createElement('option');
  option.value=id;option.dataset.sha256=sha256;option.textContent=metadata.productVersion+' · '+id;
  el('staged').append(option);
  el('staged').value=id;
  el('switch').hidden=!windowId;
  el('candidate').hidden=false;
  el('candidate').dataset.id=id;
  el('candidate').textContent='候选 '+metadata.productVersion+' 已暂存，尚未安装。';
  status.textContent='已验证签名、ZIP 和运行清单。当前服务保持运行。';
 }
 el('verify').onclick=()=>run('正在比对当前聊天…',async()=>{
  let input;
  try{input=JSON.parse(el('chat').value);}catch{throw Error('请粘贴完整的 JSON 核对结果。');}
  const {message}=await request('chat',input);
  status.textContent=message;
  el('result').textContent=el('result').textContent.replace('聊天待复验，请重开聊天核对工具和参数。','');
  el('chat').value='';
 });
 el('staged').onchange=()=>{
  el('candidate').dataset.id=el('staged').value;
  el('candidate').textContent='当前选择 '+el('staged').selectedOptions[0].textContent;
 };
 el('confirm').onclick=()=>run('正在核对窗口、工程和原任务…',async()=>{
  const {folder,version}=await request('switch',{id:el('candidate').dataset.id,sha256:el('staged').selectedOptions[0].dataset.sha256,confirmed:true,windowId});
  status.textContent='正在切换至 '+version+'，请等待同一地址恢复。若长时间无响应，请按安装与恢复说明核对 '+folder+' 中的 switch.json。';
 });
 if(windowId&&sessionStorage.getItem('layerscene-switch')){
  sessionStorage.removeItem('layerscene-switch');
  document.getElementById('about-button').click();
 }
 el('download').onclick=()=>run('正在下载并验证…',async()=>{
  el('offer').hidden=true;
  const controller=new AbortController();
  el('cancel').hidden=false;
  el('cancel').onclick=()=>controller.abort();
  try{ready(await api('/api/updates/download',{tag,confirmed:true},controller.signal));}
  catch(error){
   if(!controller.signal.aborted)throw error;
   status.textContent='已取消下载。当前服务保持运行。';
  }finally{
   el('cancel').hidden=true;
   el('cancel').onclick=null;
  }
 });
 el('files').onchange=()=>run('正在验证本地包…',async()=>{
  const files=[...el('files').files];
  el('files').value='';
  el('offer').hidden=true;
  const zip=files.find(file=>/^LayerScene-[0-9.]+-win-x64\.zip$/.test(file.name));
  const manifest=files.find(file=>file.name==='LayerScene-release.json');
  if(files.length!==2||!zip||!manifest)throw Error('请同时选择原名 ZIP 和 LayerScene-release.json');
  if(zip.size>256*1024*1024||manifest.size>128*1024)throw Error('附件过大，请核对正式版文件');
  const response=await fetch('/api/updates/import',{method:'POST',headers:{
   'X-LayerScene-Token':token,'X-Manifest-Size':String(manifest.size),'X-Zip-Name':zip.name
  },body:new Blob([manifest,zip])});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  ready(result);
 });
}

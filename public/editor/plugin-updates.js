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

export function initPluginUpdates({api,token}){
 const el=id=>document.getElementById('update-'+id);
 const dialog=document.getElementById('about-dialog');
 const request=(action,input={})=>api('/api/updates/'+action,input);
 const status=el('status');
 let tag,busy=false;
 async function run(message,action){
  if(busy)return;
  busy=true;
  status.textContent=message;
  const buttons=['save','check','download','files','close'];
  for(const id of buttons)el(id).disabled=true;
  try{await action();}
  catch(error){status.textContent=error.message;}
  finally{
   busy=false;
   for(const id of buttons)el(id).disabled=false;
  }
 }
 function show({currentVersion,fingerprint}){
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
 function ready({metadata,id}){
  el('candidate').hidden=false;
  el('candidate').dataset.id=id;
  el('candidate').textContent='候选 '+metadata.productVersion+' 已暂存，尚未安装。';
  status.textContent='已验证签名、ZIP 和运行清单。当前服务保持运行。';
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

export function initRuntimeSettings({root,api,getProjectId=()=>null,onBack=()=>{}}){
 const runtimeApi=(url,body)=>{
  const projectId=getProjectId();
  return api(projectId?url+'?projectId='+encodeURIComponent(projectId):url,body);
 };
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=action;return n;};
 let busy=false,session=0,timer,returnFocus,background;
 const status=el('p','','runtime-settings-status'),checks=el('div','','runtime-settings-checks'),path=el('input','','runtime-python-path'),guide=el('p','准备 Python 3.12：Windows 从 Python 官网下载安装管理器，安装后打开终端依次执行下方两条命令；第一条安装兼容版本，第二条显示解释器完整路径。将显示的 python.exe 路径填入下方并验证保存，再点击重新检查。macOS / Linux 安装 Python 3.12 并填入 python3 的完整路径。无需更改环境变量。','runtime-python-guide');
 const download=el('a','打开 Python 官方下载页','runtime-python-download');download.href='https://www.python.org/downloads/';download.target='_blank';download.rel='noopener';
 const installer=el('a','Python 官方 Windows 安装说明');installer.href='https://docs.python.org/3/using/windows.html';installer.target='_blank';installer.rel='noopener';
 const note=el('p','','runtime-settings-download'),directory=el('p','','runtime-settings-directory');
 const check=button('重新检查','runtime-settings-check',()=>act(()=>runtimeApi('/api/image-runtime'))),select=button('验证并保存解释器','runtime-python-select',()=>act(()=>runtimeApi('/api/image-runtime/python',{executable:path.value.trim()}))),prepare=button('准备图片与组件依赖','runtime-settings-prepare',()=>act(()=>runtimeApi('/api/image-runtime/prepare',{}),true));
 path.type='text';path.placeholder='选择已安装的 Python 解释器完整路径';const label=el('label','Python 解释器程序完整路径');label.append(path);status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const panel=el('section');panel.className='card modal-card';panel.style.maxHeight='85vh';panel.style.overflowY='auto';panel.style.overflowWrap='anywhere';
 const back=button('返回原界面','runtime-settings-back',()=>{close();onBack();returnFocus?.focus();});
 let maintenance=[];
 const controls=()=>[back,...maintenance,download,installer,path,select,check,prepare].filter(n=>!n.disabled&&!n.hidden);
 const commands=el('pre','pymanager install 3.12\npymanager list --format=exe 3.12'),separator=el('span',' · ');
 panel.append(el('h2','随附工作流与图片依赖'),back,status,checks,el('h3','准备图片依赖'),guide,commands,download,separator,installer,label,select,check,directory,note,prepare,el('p','PNG 导入、已有成果查看、手动编辑和保存可继续使用。环境准备完成后，由你回到原操作继续；原图随工程保留。'));root.append(panel);
 root.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();back.onclick();}if(event.key==='Tab'){event.preventDefault();event.stopPropagation();const available=controls(),index=available.indexOf(document.activeElement);available[index<0?(event.shiftKey?available.length-1:0):(index+(event.shiftKey?-1:1)+available.length)%available.length]?.focus();}};
 function renderDevelopment(item){
  const {name,source,sourceFingerprint,candidate}=item;
  const description={missing:'未安装，继续使用现行版本',same:'与现行版本相同',changed:'有变化',incomplete:'缺少必要文件',blocked:item.message};
  const differences=[item.changes?.length?'变化文件 '+item.changes.join('、'):'',item.missing?.length?'缺少 '+item.missing.join('、'):''];
  checks.append(el('p',[item.version??name,source,description[item.status],...differences].filter(Boolean).join(' · '),'workflow-source-'+name));
  const control=(action,label)=>{
   const node=button(label,'workflow-'+action+'-'+name,async()=>{
    const own=session;
    node.disabled=true;
    if(action==='validate')node.textContent='正在验证…';
    try{
     const target=action==='rollback'?item.previous:candidate;
     await runtimeApi('/api/image-runtime/workflows',{name,action,sourceFingerprint,id:candidate?.id,version:target?.version,fingerprint:target?.fingerprint});
     if(own===session)await act(()=>runtimeApi('/api/image-runtime'));
    }catch(error){
     if(own===session&&['activate','rollback'].includes(action))await act(()=>runtimeApi('/api/image-runtime'));
     if(own===session){status.textContent=error.message+'。请核对后重新检查。';node.disabled=false;node.textContent=label;}
    }
   });
   maintenance.push(node);
   checks.append(node);
  };
  if(item.status==='changed'&&candidate?.status!=='checking')control('sync','从本机同步');
  if(item.previous)control('rollback','切回 '+item.previous.version);
  if(!candidate)return;
  const state={pending:'待验证',cancelled:'已取消',checking:'正在验证',passed:'验证通过',failed:'验证失败'};
  const evidence=candidate.evidence;
  const details=evidence?[
   '文件、引用与脚本已核对（'+evidence.fileCount+' 个文件）','Python '+evidence.python,'Pillow '+evidence.pillow,
   '随附插件 '+evidence.plugin+' 工具与字段兼容','识别请求 '+evidence.analysis.version+' · '+evidence.analysis.request,
   '组件历史恢复 '+evidence.history.version+' · '+evidence.history.request,
   ...(evidence.restyle?['换风格试做 '+evidence.restyle.current.version+' · '+evidence.restyle.current.request,
    '换风格历史恢复 '+evidence.restyle.history.version+' · '+evidence.restyle.history.request]:[]),
   '原制作任务 '+evidence.production.original,'新制作预检 '+evidence.production.current,evidence.verifiedAt
  ]:[];
  checks.append(el('p',[state[candidate.status],candidate.version,'SHA-256 '+candidate.fingerprint,'候选变化 '+candidate.changes.join('、'),
    ...details,candidate.message].filter(Boolean).join(' · '),'workflow-candidate-'+name));
  if(candidate.status==='passed')control('activate','启用');
  if(!['checking','cancelled'].includes(candidate.status))control('validate',candidate.status==='pending'?'验证候选':'重新验证');
  if(candidate.status!=='cancelled')control('cancel','取消候选');
 }
 function render(result){
  status.textContent=result.operation.phase==='failed'?result.operation.message:result.ready?'图片与组件依赖已就绪。':result.operation.phase==='idle'?'图片与组件依赖待准备。'+(result.issues?.map(i=>i.message+'；'+i.action).join('。')??'请查看各项结果。'):result.operation.message;
  checks.replaceChildren();for(const item of result.checks){checks.append(el('p',`${item.name}：${item.ready?'已就绪':'待处理'}；${item.detail??''}`));}
  if(result.workflows?.length){
   checks.append(el('h3','随附规则'));
   for(const item of result.workflows){
    const row=el('p',item.ready?item.label+' · 完整（'+item.fileCount+' 个文件） · '+item.version+' · '+item.source+' · SHA-256 '+item.fingerprint:item.version+' · '+item.message);
    checks.append(row);
   }
  }
  maintenance=[];
  if(result.development){
   checks.append(el('h3','开发版工作流维护'),el('p','同步创建独立候选。启用或切回只影响后续新任务，已提交的任务沿用原版本。'));
   for(const item of result.development)renderDevelopment(item);
  }
  if(result.capabilities?.length){
   checks.append(el('h3','插件与宿主'));
   for(const item of result.capabilities){
    const state=item.status==='ready'?'已核实':item.status==='blocked'?'待处理':'待核对';
    checks.append(el('p',item.label+' · '+state+' · '+item.message));
   }
  }
  if(!path.value)path.value=result.selectedPython??'';
  if(result.bundled){
   for(const node of [commands,download,separator,installer,prepare,directory])node.hidden=true;
   guide.textContent='叠境随附 Python 和 Pillow，支持离线使用。'+(result.ready?'也可选择已有的兼容环境。':result.guide.message);
   note.textContent='当前解释器 '+result.dependencies.python.executable;
   return;
  }
  note.textContent=result.download.description+' 下载内容：'+result.download.package+'；来源：'+result.download.source;directory.textContent='工具管理的运行目录：'+result.runtimeDirectory;
 }
 async function act(action,preparing=false){if(busy)return;const own=session,previousFocus=document.activeElement;busy=true;check.disabled=select.disabled=prepare.disabled=true;status.textContent=preparing?'正在检查并准备运行环境…':'正在检查运行环境…';
  async function poll(){try{const result=await runtimeApi('/api/image-runtime');if(own===session&&!root.hidden)render(result);}catch{}if(own===session&&busy)timer=setTimeout(poll,400);}
  if(preparing)timer=setTimeout(poll,200);
  try{const result=await action();if(own===session&&!root.hidden)render(result);}catch(error){if(own===session)status.textContent=error.message+'；请核对后重试。';}finally{if(own===session){clearTimeout(timer);busy=false;check.disabled=select.disabled=prepare.disabled=false;if(!root.hidden&&(!document.activeElement||document.activeElement===document.body))(controls().includes(previousFocus)?previousFocus:back).focus();}}
 }
 function close(){session++;clearTimeout(timer);busy=false;root.hidden=true;for(const [node,inert]of background??[])node.inert=inert;background=null;}
 return {async open(){if(!background){returnFocus=document.activeElement;background=[...document.body.children].filter(node=>node!==root).map(node=>[node,node.inert]);for(const [node]of background)node.inert=true;}session++;root.hidden=false;busy=false;back.focus();await act(()=>runtimeApi('/api/image-runtime'));},close};
}

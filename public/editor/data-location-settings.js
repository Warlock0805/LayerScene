export function initDataLocationSettings({root,api,canSelect}){
 const $=id=>root.querySelector('#'+id);
 let state,busy=false,background=null,opening=0,plan=null;
 const migrationControls=['data-migration-directory','data-migration-inspect','data-migration-check','data-migration-confirm','data-migration-cancel'];
 const controls=()=>[$('data-existing-directory'),$('data-location-select'),...migrationControls.map($),$('data-location-back')].filter(node=>!node.disabled&&!node.hidden);
 function render(value){
  state=value;$('data-current-directory').textContent=value.currentDirectory;
  $('data-backup-directory').textContent=value.backupDirectory??'';
  $('data-private-directory').textContent=value.privateDirectory??'';
  $('data-runtime-directory').textContent=value.runtimeDirectory??'';
  $('data-pending-directory').textContent=value.pendingDirectory??'尚未选择';
  $('data-location-feedback').textContent=value.message||(value.source==='environment'?'当前目录由启动设置指定，不能在此修改；调整启动设置后重新启动。':'工程与素材保存在当前目录。选择既有目录后，下次启动会再次核对再启用。');
  $('data-location-select').disabled=!value.canSelect;
  $('data-existing-directory').disabled=!value.canSelect;
  for(const id of migrationControls)$(id).disabled=!value.canSelect;
 }
 $('data-location-select').onclick=async()=>{
  if(busy||!state?.canSelect)return;
  try{
   canSelect();busy=true;$('data-location-back').focus();$('data-location-select').disabled=true;
   render(await api('/api/data-location/existing',{directory:$('data-existing-directory').value.trim()}));
  }catch(error){$('data-location-feedback').textContent=error.message;}
  finally{busy=false;$('data-location-select').disabled=!state?.canSelect;}
 };
 function resetPlan(){plan=null;$('data-migration-summary').hidden=true;$('data-migration-confirm').hidden=true;$('data-migration-cancel').hidden=true;}
 $('data-migration-directory').oninput=resetPlan;
 $('data-migration-cancel').onclick=()=>{resetPlan();$('data-migration-inspect').focus();};
 async function migrationAction(action){
  if(busy||!state?.canSelect)return;
  try{
   canSelect();busy=true;$('data-location-back').focus();
   for(const node of controls())if(node!==$('data-location-back'))node.disabled=true;
   $('data-location-feedback').textContent=action==='migrate'?'正在复制并校验工程，请等待完成…':'正在核对源目录、目标目录、工程、原请求、容量和权限…';
   const directory=$('data-migration-directory').value.trim();
   if(action==='migrate'){
    if(!plan||plan.directory!==directory)throw new Error('目录已变化，请重新核对迁移范围。');
    render(await api('/api/data-location/migrate',{directory,inspectionId:plan.inspectionId,confirmed:true}));resetPlan();
   }else{
    resetPlan();plan=await api('/api/data-location/migration/'+action,{directory});
    $('data-migration-directory').value=plan.directory;
    $('data-migration-summary').textContent=`源目录：${plan.sourceDirectory}；目标目录：${plan.directory}；工程：${plan.projects.map(p=>p.name+'（'+p.id+'）').join('、')||'暂无工程'}；复制范围包含工程、素材、历史、草稿与备份。所需容量 ${plan.requiredBytes} 字节；可用空间 ${plan.availableBytes} 字节；读写权限已通过。${plan.canResume?`已校验 ${plan.verifiedFiles} 个文件，待补齐 ${plan.missingFiles} 个文件。`:''}`;
    $('data-migration-summary').hidden=false;$('data-migration-confirm').hidden=false;$('data-migration-cancel').hidden=false;
    $('data-location-feedback').textContent='核对完成，请审阅范围后确认复制，或取消保留输入。';
   }
  }catch(error){resetPlan();$('data-location-feedback').textContent=error.message;}
  finally{busy=false;for(const id of ['data-existing-directory','data-location-select',...migrationControls])$(id).disabled=!state?.canSelect;}
 }
 $('data-migration-inspect').onclick=()=>migrationAction('inspect');
 $('data-migration-check').onclick=()=>migrationAction('check');
 $('data-migration-confirm').onclick=()=>migrationAction('migrate');
 const close=()=>{if(!busy){opening++;root.hidden=true;for(const [node,inert] of background??[])node.inert=inert;background=null;document.querySelector('#settings-button').focus();}};
 $('data-location-back').onclick=close;
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  if(event.key==='Tab'){
   event.preventDefault();event.stopPropagation();
   const available=controls(),index=available.indexOf(document.activeElement);
   available[index<0?(event.shiftKey?available.length-1:0):(index+(event.shiftKey?-1:1)+available.length)%available.length]?.focus();
  }
 };
 return {async open(){
  const generation=++opening;
  if(!background){background=[...document.body.children].filter(node=>node!==root).map(node=>[node,node.inert]);for(const [node] of background)node.inert=true;}
  root.hidden=false;$('data-location-back').focus();
  try{const value=await api('/api/data-location');if(generation!==opening)return;render(value);controls()[0]?.focus();}
  catch(error){if(generation===opening)$('data-location-feedback').textContent=error.message;}
 },close};
}

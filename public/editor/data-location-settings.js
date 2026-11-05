export function initDataLocationSettings({root,api,canSelect}){
 const $=id=>root.querySelector('#'+id);
 let state,busy=false;
 function render(value){
  state=value;$('data-current-directory').textContent=value.currentDirectory;
  $('data-backup-directory').textContent=value.backupDirectory??'';
  $('data-private-directory').textContent=value.privateDirectory??'';
  $('data-runtime-directory').textContent=value.runtimeDirectory??'';
  $('data-pending-directory').textContent=value.pendingDirectory??'尚未选择';
  $('data-location-feedback').textContent=value.message||(value.source==='environment'?'当前目录由 LAYERSCENE_EDITOR_ROOT 启动配置指定；请通过启动配置调整。':'工程与素材保存在当前目录。选择既有目录后，下次启动会再次核对再启用。');
  $('data-location-select').disabled=!value.canSelect;
  $('data-existing-directory').disabled=!value.canSelect;
 }
 $('data-location-select').onclick=async()=>{
  if(busy||!state?.canSelect)return;
  try{
   canSelect();busy=true;$('data-location-select').disabled=true;
   render(await api('/api/data-location/existing',{directory:$('data-existing-directory').value.trim()}));
  }catch(error){$('data-location-feedback').textContent=error.message;}
  finally{busy=false;$('data-location-select').disabled=!state?.canSelect;}
 };
 const close=()=>{if(!busy){root.hidden=true;document.querySelector('#settings-button').focus();}};
 $('data-location-back').onclick=close;
 root.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();close();}};
 return {async open(){root.hidden=false;try{render(await api('/api/data-location'));}catch(error){$('data-location-feedback').textContent=error.message;}},close};
}

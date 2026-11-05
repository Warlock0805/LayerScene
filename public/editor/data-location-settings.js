export function initDataLocationSettings({root,api,canSelect}){
 const $=id=>root.querySelector('#'+id);
 let state,busy=false,background=null,opening=0;
 const controls=()=>[$('data-existing-directory'),$('data-location-select'),$('data-location-back')].filter(node=>!node.disabled&&!node.hidden);
 function render(value){
  state=value;$('data-current-directory').textContent=value.currentDirectory;
  $('data-backup-directory').textContent=value.backupDirectory??'';
  $('data-private-directory').textContent=value.privateDirectory??'';
  $('data-runtime-directory').textContent=value.runtimeDirectory??'';
  $('data-pending-directory').textContent=value.pendingDirectory??'尚未选择';
  $('data-location-feedback').textContent=value.message||(value.source==='environment'?'当前目录由启动设置指定，不能在此修改；调整启动设置后重新启动。':'工程与素材保存在当前目录。选择既有目录后，下次启动会再次核对再启用。');
  $('data-location-select').disabled=!value.canSelect;
  $('data-existing-directory').disabled=!value.canSelect;
 }
 $('data-location-select').onclick=async()=>{
  if(busy||!state?.canSelect)return;
  try{
   canSelect();busy=true;$('data-location-back').focus();$('data-location-select').disabled=true;
   render(await api('/api/data-location/existing',{directory:$('data-existing-directory').value.trim()}));
  }catch(error){$('data-location-feedback').textContent=error.message;}
  finally{busy=false;$('data-location-select').disabled=!state?.canSelect;}
 };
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

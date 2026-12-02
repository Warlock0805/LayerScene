let nativeWorkbenchOrigin;
const parentWindow=window.parent;

if(parentWindow&&parentWindow!==window){
 window.addEventListener('message',event=>{
  if(event.source===parentWindow&&event.data?.type==='layerscene/workbench-native-ready'){
   nativeWorkbenchOrigin=event.origin;
   window.dispatchEvent(new Event('layerscene-workbench-native-ready'));
  }
 });
 parentWindow.postMessage({type:'layerscene/workbench-ready'},'*');
}

export function nativeWorkbenchAvailable(){return nativeWorkbenchOrigin!==undefined;}

export function continueInCurrentChat(action){
 if(!nativeWorkbenchAvailable())return false;
 parentWindow.postMessage({type:'layerscene/workbench-confirm',...action},nativeWorkbenchOrigin==='null'?'*':nativeWorkbenchOrigin);
 return true;
}

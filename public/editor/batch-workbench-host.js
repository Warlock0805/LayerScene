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

const executionLabels={
 sending:'等待宿主确认发送结果',accepted:'宿主已接收，等待原聊天回执',running:'原聊天正在处理',
 completed:'原聊天已回接阶段结果',failed:'原聊天登记失败',rejected:'宿主拒绝发送',unknown:'请核对原发送结果'
};

export function executionLabel(execution){return `${executionLabels[execution.status]} · ${execution.requestId}`;}

export function continueInCurrentChat({batchId,kind,approvalId,listEntryId,afterAdoptionId}){
 if(!nativeWorkbenchAvailable())return false;
 parentWindow.postMessage({type:'layerscene/workbench-confirm',batchId,kind,approvalId,
  ...(listEntryId?{listEntryId}:{}),...(afterAdoptionId?{afterAdoptionId}:{})},nativeWorkbenchOrigin==='null'?'*':nativeWorkbenchOrigin);
 return true;
}

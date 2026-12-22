import {createHash} from 'node:crypto';
import {stableId} from './batch-workbench-layout.js';
import {encodeRgbaPng} from './png.js';

export function isPopupForeground(plan,componentId,textIndex){
 return textIndex===undefined?plan.foreground.includes(componentId):plan.foregroundTexts.includes(textIndex);
}

// 只调整跨组遮挡。每组内保留既有层序、全部实例和普通文字。
export function popupComposition(ordered,plan,design,pageId,versionId){
 const groups=[],instances=[],front=[],back=[];
 for(const {layer,textIndex} of ordered){
  const above=isPopupForeground(plan,layer.restorationMember?.id,textIndex);
  if(above&&layer.restorationMember)layer.restorationMember={...layer.restorationMember,popupForeground:true};
  (above?front:back).push(layer);
 }
 function appendGroup(layers,name){
  if(layers.length>1){
   const id=stableId('popup-group',pageId,name);
   groups.push({id,name,visible:true,locked:false});
   for(const layer of layers)layer.groupId=id;
  }
  instances.push(...layers);
 }
 appendGroup(back,'底图组件');
 let mask;
 if(plan.opacity){
  const {width,height}=design,name='全屏遮罩';
  const bytes=encodeRgbaPng(width,height,Buffer.alloc(width*height*4,Buffer.from([0,0,0,Math.round(255*plan.opacity/100)])));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const componentId=stableId('popup-dimmer',pageId),id=stableId(componentId,sha256);
  mask={bytes,versionId:id,componentId,sha256};
  instances.push({id:stableId(versionId,'mask'),type:'image',name,versionId:id,componentId,x:0,y:0,width,height,
   restorationMember:{id:'mask',key:'__popup_mask__'}});
 }
 appendGroup(front,'弹窗前景');
 return {instances,groups,mask};
}

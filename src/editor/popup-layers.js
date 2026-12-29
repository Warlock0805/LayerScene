import {controlBounds} from './layer-frame.js';

const visible=l=>l.visible!==false&&l.effectiveVisible!==false&&l.opacity!==0;
const tagged=l=>l.restorationMember?.key==='__popup_mask__';

// 历史装配的遮挡分析只使用当时的名称和尺寸条件。
export function frozenPopupMask({layers,width,height}){
 return layers.findLast(l=>l.type==='image'&&visible(l)&&/遮罩|蒙层/.test(l.name)&&l.width>=width*.95&&l.height>=height*.95);
}

function covers(layer,{width,height}){
 if(layer.rotation%360||layer.progress)return false;
 const {x=0,y=0,clip}=layer;
 const left=Math.max(0,clip?.x??0),top=Math.max(0,clip?.y??0);
 const right=Math.min(layer.width,clip?clip.x+clip.width:layer.width);
 const bottom=Math.min(layer.height,clip?clip.y+clip.height:layer.height);
 return x+left<=.01&&y+top<=.01&&x+right>=width-.01&&y+bottom>=height-.01;
}

function blocks(mask,layer){
 if(mask===layer||layer.z>mask.z)return false;
 const box=controlBounds(layer);
 if(mask.rotation||box.rotation)return true;
 const area=l=>({x:l.x+(l.clip?.x??0),y:l.y+(l.clip?.y??0),width:l.clip?.width??l.width,height:l.clip?.height??l.height});
 const a=area(mask),b=area(box);
 return !(a.x>=b.x+b.width||a.y>=b.y+b.height||b.x>=a.x+a.width||b.y>=a.y+a.height);
}

export const isPopupRelation=relation=>['modal_panel','floating_reward_overlay'].includes(relation);

// 遮罩只提供可核对的分界。明确的前景归属优先，不能凭弹窗名称把底层按钮带入前景。
export function popupPartition(layout,state){
 const {layers,groups=[]}=layout;
 const group=new Map(groups.map(g=>[g.id,g.name]));
 const front=l=>l.restorationMember?.popupForeground||group.get(l.groupId)==='弹窗前景';
 const back=l=>group.get(l.groupId)==='底图组件';
 const declared=isPopupRelation(state?.relation)||state?.maskMode||layers.some(l=>front(l)||tagged(l));
 const size=layout.designSize??layout;
 const registered=layers.some(l=>l.type==='image'&&visible(l)&&tagged(l));
 const masks=layers.filter(l=>l.type==='image'&&visible(l)&&(tagged(l)||/遮罩|蒙层/.test(l.name)&&
  (covers(l,size)||!registered&&state?.maskMode==='custom'||/全屏|弹窗/.test(l.name))));
 const mask=masks.findLast(tagged)??masks.at(-1);
 if(!mask&&!declared)return;
 const issues=[],background=[],foreground=[];
 const full=mask&&covers(mask,size);
 if(mask&&!full)issues.push('遮罩未覆盖完整画幅，请核对位置、裁切和透出区域。');
 if(!mask&&state?.maskMode!=='none'&&(state?.maskMode||layers.some(tagged)||!layers.some(front)))
  issues.push('缺少可验证的可见遮罩，请核对完整布局。');
 if(mask&&state?.maskMode==='none')issues.push('制作记录为无遮罩，当前布局含遮罩，请核对。');
 const ordered=mask&&layers.every(l=>Number.isFinite(l.z))&&layers.every(l=>l===mask||l.z!==mask.z);
 const split=ordered&&(full||tagged(mask)&&state?.maskMode==='custom');
 if(mask&&!ordered)issues.push('遮罩层序不明确，请核对。');
 if(masks.length>1)
  issues.push('存在多层遮罩，请核对弹窗范围。');
 if(split&&layers.some(l=>l!==mask&&(front(l)&&l.z<mask.z||back(l)&&l.z>mask.z)))
  issues.push('弹窗分组与遮罩层序冲突，请核对前景和底图。');
 for(const layer of layers){
  if(layer===mask)continue;
  (front(layer)||!back(layer)&&split&&layer.z>mask.z?foreground:background).push(layer.id);
 }
 if(!layers.some(l=>foreground.includes(l.id)&&visible(l)))issues.push('未定位可见弹窗前景，请核对完整布局。');
 // 保留人工归组，但点击拦截取决于实际层序。层序相同或缺失时不允许穿透。
 const covered=layers.filter(l=>masks.some(m=>blocks(m,l))).map(l=>l.id);
 return {mask,background,foreground,covered,issues,verified:!!full&&!issues.length};
}

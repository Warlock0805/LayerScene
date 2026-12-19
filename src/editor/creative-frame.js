import {pngSize,designComponentPng} from './png.js';
import {digest} from './reference-planning.js';

const orientation=({width,height})=>width>height?'landscape':width<height?'portrait':'square';
const directions={landscape:'横屏',portrait:'竖屏',square:'正方形'};
const gcd=(a,b)=>b?gcd(b,a%b):a;

// 比较短边的取整误差，允许 16:9 的 1672×941 高清原件。
function proportional(design,image){
 return orientation(design)===orientation(image)&&
  Math.abs(image.width*design.height-image.height*design.width)<=Math.max(design.width,design.height)/2;
}

export function creativeFrame(design,source,preference='reflow',base){
 const {width,height}=design,unit=gcd(width,height),target=orientation(design);
 const layout=preference==='in_place'&&proportional(design,source)?'in_place':'reflow';
 const label=width+'×'+height+'（'+width/unit+':'+height/unit+'，'+directions[target]+'）';
 const arrangement=base?'图一为唯一编辑对象，按绑定的完整底图延续布局和风格。图二原图只说明状态差异，禁止整屏重排、贴图或拼接。':layout==='reflow'
  ?'按设计画幅重新布局，重新划分主体、导航、操作区和阅读顺序，保留交互路径和信息优先级。禁止旋转、拉伸、裁切或补边迁就原图。'
  :'保持原布局、相对位置和尺寸关系。';
 const instruction='目标设计画幅 '+label+'。按此比例生成铺满画面的高清原图，宽高不低于设计尺寸且短边至少 720 像素。'+
  '内容依据为 '+source.width+'×'+source.height+' 原图，保留全部功能、文字含义、数字、业务状态、层级、控件数量和图标标签关系。'+arrangement;
 return {target,layout,label,instruction};
}

export function creativePlan(design,source,prompt,preference,base){
 const {target,layout,label}=creativeFrame(design,source,preference);
 if(base)return {route:'family_extension',method:'full_canvas_edit',tool:'image_gen',edit_object:base.path,base,
  designSize:design,target,layout,scope:base.delta,base_compatibility:base.temporary?'临时参考只提供布局和共用视觉，核对本页主体，原候选独立审核。':'按审核通过的底图继承未变化区域和共用组件，核对原页差异。',prompt};
 return {route:'first_redraw',method:'full_screen_generate',tool:'image_gen',edit_object:source.path,
  designSize:design,target,layout,scope:'完整界面按 '+label+' 高清重绘',
  base_compatibility:'原图提供功能与内容，工程设计尺寸确定画幅，参考图只提供风格。',prompt};
}

// 按最近的整数边校正。优先对齐同族原件，不用补像素绕过高清下限。
export function correctionSize(design,image,base){
 const {width:w,height:h}=image;
 if(orientation(design)!==orientation(image)||w<design.width||h<design.height||Math.min(w,h)<720)return;
 const possible=({width,height})=>Math.abs(width-w)<=2&&Math.abs(height-h)<=2&&!frameIssue(design,{width,height});
 if(base)return possible(base)&&(w!==base.width||h!==base.height)?{width:base.width,height:base.height}:undefined;
 if(proportional(design,image))return;
 for(const d of [1,2])for(const k of [d,-d]){
  for(const target of [{width:w+k,height:h},{width:w,height:h+k}])if(possible(target))return target;
 }
}

export function correctFrame(design,bytes,base){
 const {width,height}=pngSize(bytes),target=correctionSize(design,{width,height},base);
 if(!target)return;
 const normalized=designComponentPng(bytes,target.width,target.height);
 if(frameIssue(design,pngSize(normalized)))throw Error('画幅校正后仍不合格。');
 return {bytes:normalized,...target,correction:{original:{width,height,sha256:digest(bytes)},...target,sha256:digest(normalized)}};
}

export function frameIssue(design,image){
 const {width,height}=image;
 if(proportional(design,image)&&width>=design.width&&height>=design.height&&Math.min(width,height)>=720)return null;
 return '画幅不合格，设计要求 '+creativeFrame(design,image).label+'，实际 '+width+'×'+height+
  '。请核对方向、比例和清晰度，短边至少 720 像素且宽高不低于设计尺寸。原件与调用记录已保留。';
}

const directionAxis={'left-to-right':0,'right-to-left':2,'top-to-bottom':1,'bottom-to-top':3};
export const linearDirections=Object.keys(directionAxis);
const radialDirections=['clockwise','counterclockwise'];
export const radialDirection=direction=>radialDirections.includes(direction);
const progressInstruction=(directions,extension)=>`进度、血量、经验条逐项确认用途，区分固定连线。空槽、填充和可移动标记独立列出。填充 referenceBBox 记录实测满条内沿的完整原图框，保留两端及厚度，禁止按左右留边猜测。填写 fill:{track:"底槽的 englishName",ends:"两端造型",texture:"纹理",basis:"完整范围及补全依据"}。每个实例填写 progress:{visibleBBox:实际亮段原图框或空值 null,value:0 到 1,direction:"${directions.join('、')} 之一"}，${extension}多处时在 instanceDetails 各项中填写。制作独立 100% 满条，排除外框、标记和文字。端点被遮挡或仅有空槽且缺少外观依据时用 question 标出疑问，禁止猜测。`;
export const canvasProgressFormat='radial-v2';
export const fillPrompt=progressInstruction([...linearDirections,...radialDirections],'环形按整圆记录满幅和圆心，visibleBBox 为 null，startAngle 按十二点为 0 度顺时针计，默认 0，保留独立裁切。');
export const linearFillPrompt=progressInstruction(linearDirections,'');

export function fillSpec({fill,referenceBBox,question}){
 if(question)return '满条待核对，'+question;
 const [left,top,right,bottom]=referenceBBox;
 return '按底槽内沿独立制作 100% 满条，原图范围 '+(right-left)+' × '+(bottom-top)+
  '，保留两端造型 '+fill.ends+'，纹理 '+fill.texture+'，补全依据 '+fill.basis+
  '。审核完整主体和端点，禁止拉伸短条，排除底槽、外框、文字、标记及其他组件';
}

const contains=(outer,inner)=>Array.isArray(outer)&&outer.length===4&&inner.every((v,i)=>i<2?v>=outer[i]:v<=outer[i]);
const boxes=item=>[item.referenceBBox,...(Array.isArray(item.repeatBoxes)?item.repeatBoxes:[])];
const note=v=>typeof v==='string'&&v.trim()&&v.length<=250&&!/[|\r\n\p{Cf}]/u.test(v);

function validProgress(progress,box,format){
 if(progress&&(Object.hasOwn(progress,'sector')||Object.hasOwn(progress,'fullFrame')))return false;
 const {value,direction,visibleBBox:b}=progress??{};
 if(!Number.isFinite(value)||value<0||value>1)return false;
 if(radialDirection(direction))return format===canvasProgressFormat&&b===null&&(progress.startAngle===undefined||
  Number.isFinite(progress.startAngle)&&progress.startAngle>=0&&progress.startAngle<360);
 if(!Object.hasOwn(directionAxis,direction))return false;
 if(value===0)return b===null;
 if(!Array.isArray(b)||b.length!==4||!b.every(Number.isInteger)||b[2]<=b[0]||b[3]<=b[1]||!contains(box,b))return false;
 const start=directionAxis[direction],axis=start%2;
 // 原图整数边界允许一个像素的混色误差。
 return Math.abs(b[start]-box[start])<=1&&Math.abs((box[axis+2]-box[axis])*value-(b[axis+2]-b[axis]))<=1;
}

export function isProgressFill(row,item){
 return !!(item?.fill||item?.fillBounds||/进度填充|血量填充|血条填充|经验填充/.test(row.name)||/(?:^|-)fill$/.test(row.englishName));
}

export function fillIssue(item,rows,observations,partial=false,format=canvasProgressFormat){
 const {fill,progress,instanceDetails,question}=item;
 if(fill===undefined&&progress===undefined&&!instanceDetails?.some?.(detail=>detail?.progress!==undefined))return;
 if(!fill||item.fillBounds!==undefined||!note(fill.track)||item.artworkTexts?.length)return '满条须独立关联底槽，分开记录亮段、文字和标记';
 const row=rows.find(row=>row?.englishName===fill.track);
 const track=row&&observations.find(o=>o?.componentId===row.id||o?.id===row.id);
 if((!row&&!partial)||row&&(!track||track===item||track.fill))return '满条缺少有效的独立底槽';
 for(const key of ['ends','texture','basis']){
  if(!note(fill[key])&&!(question&&fill[key]===undefined))return '满条需说明两端造型、纹理及补全依据，无法确认请标明具体疑问';
 }
 if(progress!==undefined&&instanceDetails?.[0]?.progress!==undefined)return '主实例显示进度重复';
 for(const [i,box] of boxes(item).entries()){
  if(track&&!boxes(track).some(b=>contains(b,box)))return '第 '+(i+1)+' 个满条范围超出底槽';
  const state=i===0&&progress!==undefined?progress:instanceDetails?.[i]?.progress;
  if(!(question&&state===undefined)&&!validProgress(state,box,format))return '第 '+(i+1)+' 个满条实例的亮段、方向与显示进度不符';
 }
}

export function fillReviewPosition({palette,componentId,referenceBBox,evidence,fill,progress,repeatBoxes,instanceDetails,question,z,fillBounds}){
 return {componentId,referenceBBox,evidence,...(palette?{palette}:{}),...(question?{question}:{}),...(fill?{fill,progress}:{}),...(fillBounds?{fillBounds}:{}),
  ...(repeatBoxes!==undefined?{repeatBoxes}:{}),...(instanceDetails!==undefined?{instanceDetails}:{}),...(z!==undefined?{z}:{})};
}

export function applyProgress(layer,item,index=0){
 const state=item.instanceDetails?.[index]?.progress??(index===0?item.progress:undefined);
 if(!state)return;
 const {direction,value}=state,axis=directionAxis[direction];
 const frame=state.fullFrame??{x:0,y:0,width:layer.width,height:layer.height};
 if(radialDirection(direction)){
  layer.progress={...structuredClone(state),fullFrame:{...frame},sector:true};
  return;
 }
 const width=axis%2?frame.width:frame.width*value;
 const height=axis%2?frame.height*value:frame.height;
 layer.progress=structuredClone(state);
 const left=frame.x+(axis===2?frame.width-width:0),top=frame.y+(axis===3?frame.height-height:0);
 const x=Math.min(layer.width,Math.max(0,left)),y=Math.min(layer.height,Math.max(0,top));
 layer.clip={x,y,width:Math.max(0,Math.min(layer.width,left+width)-x),height:Math.max(0,Math.min(layer.height,top+height)-y)};
}

export function fillRequirements({fill,referenceBBox}){
 const [left,top,right,bottom]=referenceBBox;
 return {geometry:'完整底槽内沿 '+(right-left)+' × '+(bottom-top)+'，两端造型 '+fill.ends,
  appearance:'填充纹理 '+fill.texture,
  completion:'依内沿补全 100% 满条，保留厚度及端点，禁止拉伸短条。依据 '+fill.basis,
  exclusions:'排除底槽、外框、文字、独立标记及其他组件'};
}

import {anchorLayer} from './layer-frame.js';
import {createHash} from 'node:crypto';

export const adaptationRegions={background:'背景',body:'主体',modal:'弹窗',top:'顶部控件',bottom:'底部控件'};
export const viewportIds=['design','typical-1','typical-2'];
const noInsets={top:0,right:0,bottom:0,left:0};
const regionDefaults={
 background:{scale:'cover',anchorX:'center',anchorY:'center',safeArea:false,overflow:'clip'},
 body:{scale:'contain',anchorX:'center',anchorY:'center',safeArea:true,overflow:'keep-visible'},
 modal:{scale:'contain',anchorX:'center',anchorY:'center',safeArea:true,overflow:'keep-visible'},
 top:{scale:'fixed',anchorX:'nearest',anchorY:'start',safeArea:true,overflow:'keep-visible'},
 bottom:{scale:'fixed',anchorX:'nearest',anchorY:'end',safeArea:true,overflow:'keep-visible'}
};
const sameRatio=(a,b)=>a.width*b.height===b.width*a.height;
const isPortrait=({width,height})=>height>width;
const pair=(width,height)=>({width,height});
const center=(start,size)=>start+size/2;
const round=value=>Math.round(value*1e6)/1e6;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isReturn=layer=>layer.type==='image'&&/返回|后退|(?:^|[-_\s])(?:back|return)(?:[-_\s]|$)/i.test(
 [layer.name,layer.restorationMember?.key].filter(Boolean).join(' '));

function viewportChoices(designSize,batch,page){
 const variants=[pair(1280,800),pair(1560,720),pair(1280,720),pair(1440,900)]
  .map(size=>isPortrait(designSize)?pair(size.height,size.width):size)
  .filter(size=>!sameRatio(size,designSize));
 const chosen=[designSize,...variants.slice(0,2)];
 return viewportIds.map((id,index)=>({
  id,...(index?page.sizes?.[id]??batch.sizes?.[id]??chosen[index]:chosen[index]),
  safeArea:page.safeAreas?.[id]??batch.safeAreas?.[id]??noInsets
 }));
}

const navigation=/导航|(?:^|[-_\s])(?:nav|navigation|tab)(?:[-_\s]|$)/i;
const attachment=/角标|红点|加号|(?:^|[-_\s])(?:badge|plus|add|dot)(?:[-_\s]|$)/i;

function regionFor(layer,layout,name){
 if(layer.restorationMember?.key==='__popup_mask__')return 'background';
 if(layer.restorationMember?.popupForeground)return 'modal';
 if(isReturn(layer)&&layer.y<layout.height*.25)return 'top';
 if(/弹窗|浮层|对话框|(?:^|[-_\s])(?:modal|dialog|popup)(?:[-_\s]|$)/i.test(name))return 'modal';
 if(layer.type==='image'&&(/背景|(?:^|[-_\s])(?:background|backdrop|bg)(?:[-_\s]|$)/i.test(name)||
  layer.z===0&&layer.width>=layout.width*.8&&layer.height>=layout.height*.8))return 'background';
 const compact=layer.height<=layout.height*.22&&layer.width<=layout.width*.35;
 if(/顶栏|顶部控件|(?:^|[-_\s])(?:header|top-bar)(?:[-_\s]|$)/i.test(name)||
  compact&&layer.y<=layout.height*.12)return 'top';
 if(/底栏|底部控件|(?:^|[-_\s])(?:footer|bottom-bar)(?:[-_\s]|$)/i.test(name)||
  layer.y>=layout.height*.7&&navigation.test(name)||compact&&layer.y+layer.height>=layout.height*.9)return 'bottom';
 return 'body';
}

// 只延展原图中横跨底边的装饰条。还原时为透明边缘预留的出血随画幅保留。
function bottomStrip(layer,name,{layout,source}){
 const box=layer.canvasPlacement?.referenceBBox;
 return layer.type==='image'&&!layer.rotation&&!layer.clip&&/底部导航栏|底栏|(?:navigation|bottom)[-_ ]bar|footer/i.test(name)&&
  box?.[0]===0&&box[2]===source?.width&&box[3]===source?.height&&
  layer.height<=layout.height*.25&&layer.x<=0&&layer.x>=-layout.width*.02&&
  layer.x+layer.width>=layout.width&&layer.x+layer.width<=layout.width*1.02&&
  layer.y+layer.height>=layout.height&&layer.y+layer.height<=layout.height*1.02;
}

// 历史还原稿缺少 owner，按每个实例与小底板的实际交叠识别归属。
function nearbyControl(layer,controls){
 let best,score=.15;
 for(const candidate of controls){
  if(candidate.z>=layer.z)continue;
  const ratio=overlap(layer,candidate)/(layer.width*layer.height);
  if(ratio>score){score=ratio;best=candidate;}
 }
 return best;
}

function assignLayers(version,batch,page){
 const {layout}=version,groups=new Map(layout.groups.map(group=>[group.id,group.name]));
 const members=new Map(),controls=[],byId=new Map();
 const assignments=layout.layers.map(layer=>{
  const member=layer.restorationMember;
  if(member?.key)members.set(member.key+'#'+(member.instance??0),layer);
  const name=[layer.name,member?.key,groups.get(layer.groupId)].filter(Boolean).join(' ');
  const manual=page.assignments?.[layer.id];
  const region=manual??regionFor(layer,layout,name);
  const item={instanceId:layer.id,name:layer.name,type:layer.type,region};
  byId.set(layer.id,item);
  const custom={...batch.rules?.[region],...page.rules?.[region]};
  const x=center(layer.x,layer.width)/layout.width;
  if(!manual&&!custom.anchorX){
   if(region==='bottom'&&navigation.test(name))item.anchorX='center';
   if(region==='body'&&(x<.12||x>.88)&&/侧栏|入口|side[-_ ]button/i.test(name))item.anchorX=x<.5?'start':'end';
  }
  if(!manual&&region==='bottom'&&!Object.keys(custom).length&&bottomStrip(layer,name,version))item.fitWidth=true;
  if(layer.effectiveVisible&&layer.type==='image'&&region!=='background'&&!attachment.test(name)&&
   layer.width<=layout.width*.4&&layer.height<=layout.height*.25)controls.push(layer);
  return item;
 });
 for(const layer of layout.layers){
  if(page.assignments?.[layer.id]||isReturn(layer))continue;
  const member=layer.restorationMember,item=byId.get(layer.id);
  const explicit=member?.owner&&members.get(member.owner+'#'+(member.ownerInstance??0));
  const owner=explicit||(layer.type==='text'||attachment.test(layer.name+' '+member?.key)?nearbyControl(layer,controls):null);
  if(!owner)continue;
  const parent=byId.get(owner.id);
  item.region=parent.region;
  delete item.anchorX;
  item.anchorInstanceId=parent.anchorInstanceId??parent.instanceId;
 }
 return assignments;
}

export function adaptationBasis(record,entry,version){
 const batch=record.adaptationRules??{},page=entry.adaptationRules??{};
 const {designSize}=version;
 const batchRules=Object.fromEntries(Object.entries(regionDefaults).map(([id,rule])=>[id,{...rule,...batch.rules?.[id]}]));
 const rules=Object.fromEntries(Object.entries(batchRules).map(([id,rule])=>[id,{...rule,...page.rules?.[id]}]));
 const anchors={...version,layout:{...version.layout,layers:version.layout.layers.map(anchorLayer)}};
 const assignments=assignLayers(anchors,batch,page);
 const viewports=viewportChoices(designSize,batch,page);
 // 仅在默认固定区块放不下时补偿同锚点组，补偿量随适配依据一起冻结。
 for(const viewport of viewports.slice(1))fitControlGroups(anchors,assignments,rules,batch,page,viewport);
 const reviewDigest=hash({schemaVersion:1,version:version.fingerprint,rules,assignments,viewports});
 return {batchRules,rules,assignments,viewports,reviewDigest};
}

export function adaptationConfiguration(record,entry){
 const configuration={batch:record.adaptationRules??{},page:entry.adaptationRules??{}};
 return {configuration,configurationDigest:hash(configuration)};
}

const ruleOptions={
 scale:['cover','contain','fixed'],
 anchorX:['start','center','end','nearest'],
 anchorY:['start','center','end','nearest'],
 safeArea:[true,false],
 overflow:['clip','keep-visible']
};
const isRecord=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const keyed=(value,keys)=>isRecord(value)&&Object.keys(value).every(key=>keys.includes(key));
const sizeKeys=['width','height'],insetKeys=Object.keys(noInsets);
const validSize=size=>keyed(size,sizeKeys)&&sizeKeys.every(key=>Number.isInteger(size[key])&&size[key]>0&&size[key]<=8192)&&
 size.width*size.height<=32e6;
const validInsets=value=>keyed(value,insetKeys)&&insetKeys.every(key=>Number.isInteger(value[key])&&value[key]>=0&&value[key]<=8191);

export function changeAdaptationConfiguration(record,entry,version,scope,patch,error){
 const sections=scope==='page'?['rules','safeAreas','sizes','assignments']:['rules','safeAreas'];
 if(!['batch','page'].includes(scope)||!keyed(patch,sections))
  throw error('请选择适配规则的批次或当前页面范围。',400);
 const target=scope==='batch'?record:entry;
 const next=structuredClone(target.adaptationRules??{});
 const ids=version.layout.layers.map(layer=>layer.id);
 const availableKeys={rules:Object.keys(adaptationRegions),safeAreas:viewportIds,sizes:viewportIds.slice(1),assignments:ids};
 for(const [section,changes] of Object.entries(patch)){
  if(!keyed(changes,availableKeys[section]))throw error('适配设置包含未识别的画幅、区块或图层。',400);
  const nextSection=next[section]??={};
  for(const [key,value] of Object.entries(changes)){
   if(value===null){delete nextSection[key];continue;}
   if(section==='rules'){
    if(!keyed(value,Object.keys(ruleOptions))||!Object.entries(value).every(([field,option])=>ruleOptions[field].includes(option)))
     throw error('请选择区块的缩放、锚点、安全区和溢出方式。',400);
    nextSection[key]={...nextSection[key],...value};
   }else if(section==='safeAreas'&&validInsets(value)||section==='sizes'&&validSize(value)||
    section==='assignments'&&Object.hasOwn(adaptationRegions,value))nextSection[key]=value;
   else throw error('请核对画幅尺寸、安全区边距或图层分区。',400);
  }
  if(!Object.keys(nextSection).length)delete next[section];
 }
 if(hash(next)===hash(target.adaptationRules??{}))return false;
 target.adaptationRules=next;
 const viewports=viewportChoices(version.designSize,record.adaptationRules??{},entry.adaptationRules??{});
 if(viewports.some((viewport,index)=>isPortrait(viewport)!==isPortrait(version.designSize)||
  viewports.slice(0,index).some(previous=>sameRatio(previous,viewport))))
  throw error('请使用同朝向、不同宽高比的典型画幅。',400);
 return true;
}

function frameFor(viewport){
 const {width,height,safeArea:{top,right,bottom,left}}=viewport;
 return {x:left,y:top,width:width-left-right,height:height-top-bottom};
}

function anchor(value,point,size){
 if(value==='nearest')return point<size/3?0:point>size*2/3?1:.5;
 return {start:0,center:.5,end:1}[value];
}

function place(layer,assignment,origin,rule,design,viewport,safeBounds){
 const {region}=assignment;
 if(region==='background'&&layer.restorationMember?.key==='__popup_mask__'&&layer.x===0&&layer.y===0&&layer.width===design.width&&layer.height===design.height)
  return {instanceId:layer.id,region,scale:1,x:0,y:0,width:viewport.width,height:viewport.height};
 if(assignment.fitWidth){
  const factor=viewport.width/design.width;
  return {instanceId:layer.id,region,scale:1,x:round(layer.x*factor),y:round(viewport.height+layer.y-design.height),
   width:round(layer.width*factor),height:layer.height};
 }
 const frame=rule.safeArea?safeBounds:{x:0,y:0,width:viewport.width,height:viewport.height};
 const scales=[frame.width/design.width,frame.height/design.height];
 const scale=rule.scale==='fixed'?1:rule.scale==='cover'?Math.max(...scales):Math.min(...scales);
 const offset=assignment.offsets?.[viewport.id];
 const fx=anchor(origin.anchorX??rule.anchorX,center(origin.layer.x,origin.layer.width),design.width);
 const fy=anchor(rule.anchorY,center(origin.layer.y,origin.layer.height),design.height);
 return {instanceId:layer.id,region,scale:round(scale),
  x:round((offset?.x??0)+frame.x+fx*frame.width+(layer.x-fx*design.width)*scale),
  y:round((offset?.y??0)+frame.y+fy*frame.height+(layer.y-fy*design.height)*scale),
  width:round(layer.width*scale),height:round(layer.height*scale)};
}

function bounds(layer,{x,y,width,height,scale}){
 const clip=layer.clip?{x:layer.clip.x*scale,y:layer.clip.y*scale,width:layer.clip.width*scale,height:layer.clip.height*scale}:
  {x:0,y:0,width,height};
 const cx=width/2,cy=height/2,angle=(layer.rotation??0)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
 const corners=[clip.x,clip.x+clip.width].flatMap(px=>[clip.y,clip.y+clip.height].map(py=>[
  x+cx+(px-cx)*cos-(py-cy)*sin,y+cy+(px-cx)*sin+(py-cy)*cos
 ]));
 const xs=corners.map(point=>point[0]),ys=corners.map(point=>point[1]);
 return {x:round(Math.min(...xs)),y:round(Math.min(...ys)),
  width:round(Math.max(...xs)-Math.min(...xs)),height:round(Math.max(...ys)-Math.min(...ys))};
}

function overlap(a,b){
 const width=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x);
 const height=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
 return width<=0||height<=0?0:width*height;
}

function outside(box,frame){
 return box.x<frame.x-.01||box.y<frame.y-.01||box.x+box.width>frame.x+frame.width+.01||
  box.y+box.height>frame.y+frame.height+.01;
}

function projectLayers(layout,assignments,rules,design,viewport,frame){
 const origins=new Map(layout.layers.map((layer,i)=>[layer.id,{layer:anchorLayer(layer),anchorX:assignments[i].anchorX}]));
 return layout.layers.map((layer,i)=>{
  const item=assignments[i],origin=origins.get(item.anchorInstanceId??layer.id);
  const placement=place(layer,item,origin,rules[item.region],design,viewport,frame);
  return {...placement,bounds:bounds(layer,placement)};
 });
}

function fitControlGroups({layout,designSize:design},assignments,rules,batch,page,viewport){
 const frame=frameFor(viewport);
 if(frame.width<=0||frame.height<=0||frame.width>=design.width&&frame.height>=design.height)return;
 const groups=new Map(),projected=projectLayers(layout,assignments,rules,design,viewport,frame);
 const stack=layout.layers.map((layer,i)=>{
  const item=assignments[i],key=item.anchorInstanceId??layer.id;
  const box=projected[i].bounds;
  const part={layer,item,box,key,original:bounds(layer,{...layer,scale:1})};
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(part);
  return part;
 });
 for(const [key,parts] of groups){
  const region=parts[0].item.region;
  if(!['top','bottom'].includes(region)||batch.rules?.[region]||page.rules?.[region]||
   parts.some(({layer:l,item,original})=>item.region!==region||item.fitWidth||page.assignments?.[l.id]||
    l.locked||l.effectiveLocked||l.manual||l.protected||outside(original,{x:0,y:0,...design})))continue;
  const shown=parts.filter(p=>p.layer.effectiveVisible);
  if(!shown.some(p=>outside(p.box,frame)))continue;
  function offset(axis,size){
   const low=frame[axis]-Math.min(...shown.map(p=>p.box[axis]));
   const high=frame[axis]+frame[size]-Math.max(...shown.map(p=>p.box[axis]+p.box[size]));
   return low>high?null:round(Math.max(low,Math.min(0,high)));
  }
  const x=offset('x','width'),y=offset('y','height');
  if(x===null||y===null)continue;
  const shift=b=>({...b,x:round(b.x+x),y:round(b.y+y)});
  // 不把越界变成对其它控件的遮挡，也不拆开已编组的图层。
  const conflicts=stack.filter(p=>p.key!==key&&p.layer.effectiveVisible&&p.item.region!=='background');
  if(shown.some(p=>conflicts.some(c=>p.layer.groupId&&p.layer.groupId===c.layer.groupId||
   overlap(shift(p.box),c.box)>overlap(p.box,c.box)+.01)))continue;
  for(const part of parts){
   (part.item.offsets??={})[viewport.id]={x,y};
   part.box=shift(part.box);
  }
 }
}

function diagnose(stack,screen,safeBounds,rules){
 const issues=[];
 for(const [index,item] of stack.entries()){
  const {layer,region,box}=item;
  if(!layer.effectiveVisible)continue;
  const rule=rules[region],critical=layer.type==='text'||isReturn(layer);
  if(item.fitWidth&&box.y>=0)continue;
  if((critical||rule.overflow==='keep-visible')&&outside(box,screen)){
   issues.push({kind:'viewport-clip',region,instanceId:layer.id,name:layer.name,bounds:box,
    message:'图层超出画面边界。'});
  }else if((critical||rule.safeArea&&rule.overflow==='keep-visible')&&outside(box,safeBounds)){
   issues.push({kind:'safe-area',region,instanceId:layer.id,name:layer.name,bounds:box,
    message:'图层进入设备不可用区域。'});
  }
  if(!critical||!box.width||!box.height)continue;
  for(let above=index+1;above<stack.length;above++){
   const upper=stack[above];
   const coverage=overlap(box,upper.box)/(box.width*box.height);
   if(!upper.layer.effectiveVisible||coverage<.35)continue;
   const originalOverlap=overlap(item.original,upper.original)/(item.original.width*item.original.height);
   if(coverage-originalOverlap<.08)continue;
   issues.push({kind:'occlusion',region,instanceId:layer.id,name:layer.name,bounds:box,
    relatedInstanceId:upper.layer.id,relatedRegion:upper.region,
    message:`与上层「${upper.layer.name}」的显示范围重叠，请核对遮挡。`});
  }
 }
 return issues;
}

export function buildAdaptationReview(record,entry,version){
 const basis=adaptationBasis(record,entry,version),{designSize,layout,source,conversion}=version;
 const original=layout.layers.map(layer=>bounds(layer,{...layer,scale:1}));
 const hasVisibleLayers=layout.layers.some(layer=>layer.effectiveVisible);
 const viewports=basis.viewports.map(viewport=>{
  const safeBounds=frameFor(viewport);
  if(safeBounds.width<=0||safeBounds.height<=0)
   return {...viewport,safeBounds,layers:[],issues:[{kind:'safe-area-size',message:'安全区没有可用空间，请调整设备边距。'}]};
  const layers=projectLayers(layout,basis.assignments,basis.rules,designSize,viewport,safeBounds);
  const stack=layers.map(({region,bounds:box},index)=>({layer:layout.layers[index],region,box,original:original[index],
   fitWidth:basis.assignments[index].fitWidth}));
  const screen={x:0,y:0,width:viewport.width,height:viewport.height};
  const issues=hasVisibleLayers?diagnose(stack,screen,safeBounds,basis.rules):[{kind:'empty-layout',message:'此版本没有可见图层。'}];
  return {...viewport,safeBounds,layers,issues};
 });
 return {schemaVersion:1,versionId:version.id,designSize,source:{width:source.width,height:source.height,
  versionId:source.versionId,sha256:source.sha256},conversion,...basis,...adaptationConfiguration(record,entry),viewports};
}

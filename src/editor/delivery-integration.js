import {controlBounds} from './layer-frame.js';
import {declaredVariable,textClassification,variableText} from './text-binding.js';
import {renderDeliveryReport} from './delivery-report.js';
import {isPopupRelation,popupPartition} from './popup-layers.js';
import {posix} from 'node:path';

const button=/按钮|返回|关闭|领取|购买|确定|取消|确认|页签|出拳|手势|开关|滑块|选项|点击|跳转|button|toggle|tab[-_]/i;

function category(l){
 const label=[l.name,l.purpose,l.content].join(' ');
 if(l.progress)return /血量|血条|兵力|生命/.test(label)?'health':/加载/.test(label)?'loading':/经验/.test(label)?'experience':'progress';
 if(l.type==='image'){
  if(/红点|角标|可领取/.test(label))return 'notification';
  if(/头像|英雄像/.test(label))return 'portrait';
  if(/道具|物品|奖励图标/.test(label))return 'item-icon';
  return;
 }
 if(/倒计时|剩余时间|\d+:\d+/.test(label.normalize('NFKC')))return 'countdown';
 if(/名称|英雄名|角色名|道具名/.test(label))return 'display-name';
 if(/奖励|规则|描述|说明|价格|下注额/.test(label))return 'configuration';
 if(/货币|资源|金币|钻石|元宝/.test(label))return 'currency';
 if(/等级|战力|数量|兵力|血量|碎片/.test(label))return 'stat';
 return;
}
function intent(name){
 for(const [match,key] of [[/返回/,'back'],[/关闭/,'close'],[/领取|领奖/,'claim'],[/购买|兑换/,'purchase'],[/消耗|使用/,'consume'],[/切换|页签|选中/,'select'],[/进入|跳转/,'navigate']])if(match.test(name))return key;
}
export function deliveryBinding(l){
 if(l.progress)return {kind:'progress',usage:category(l),source:'runtime',status:'verify',declared:true};
 if(l.type==='image'){
  const usage=category(l);
  return usage&&{kind:'image',usage,source:'runtime',status:'verify',declared:false};
 }
 const type=textClassification(l);
 const declared=declaredVariable(l)===true;
 const inferred=category(l);
 const dynamic=variableText(l)||type!=='fixed'&&(l.role!=='ordinary'||type==='uncertain')&&
  (l.purpose||inferred||/姓名|时间|剩余|经验|\d/.test(l.name+' '+l.content));
 const usage=type==='fixed'?'copy':inferred??(dynamic?'value':'copy');
 const source=usage==='configuration'||usage==='display-name'?'configuration':dynamic?'runtime':'copy';
 return {kind:dynamic?'value':'text',usage,source,status:dynamic?'verify':'static-candidate',declared};
}

export function deliveryPageData({description:d,page={itemId:d.pageId,versionId:d.adoptedVersionId}},families=[]){
 const layers=d.layers;
 const parent=families.flatMap(f=>f.states).find(s=>s.itemId===page.itemId&&s.parentId&&!s.inactive);
 // 早期换风格的同族建议可能把普通状态标成弹窗。分层、遮罩记录和组件依赖才决定触摸拦截。
 const stateHint=parent?.origin==='restyle'&&isPopupRelation(parent.relation)&&!parent.maskMode&&!page.popupEvidence?.maskMode&&
  parent.evidence?.every(e=>e.origin==='restyle'||e.inactive);
 const partition=popupPartition(d,stateHint?undefined:{...page.popupEvidence,...parent}),mask=partition?.mask;
 const popup=partition&&{mask:mask?.id??null,background:partition.background,foreground:partition.foreground,
  issues:partition.issues,maskMode:parent?.maskMode??page.popupEvidence?.maskMode??(mask?'dark':'none'),blockPointer:true,basePageId:parent?.delta?parent.parentId:null,
  mode:partition.issues.length?'verify':'live-underlay',close:'restore-previous',fallback:'full-layout'};
 const controls=[],bindings=[],texts=[];
 const definitions=new Map(d.controls?.map(c=>[c.id,c]));
 const maskedGroups=new Set(layers.filter(l=>l.controlId&&(popup?.background.includes(l.id)||partition?.covered.includes(l.id))).map(l=>l.controlId));
 for(const l of layers){
  const under=popup?.background.includes(l.id);
  const info={pageId:page.itemId,versionId:page.versionId,instanceId:l.id,name:l.name,
   ...(l.fileName?{fileName:l.fileName,asset:l.asset}:{})};
  const c=definitions.get(l.controlId)??l;
  const rule=deliveryBinding(l);
  if(rule){
   const binding={...info,...rule,source:under?'underlying-page':rule.source,
    example:l.content??l.asset,progress:l.progress,clip:l.clip,controlId:l.controlId,purpose:l.purpose};
   if(rule.kind==='text')texts.push(binding);else bindings.push(binding);
  }
  const presentation=l.presentation??c.presentation;
  const declared=!!(l.controlId||c.interactable!=null||c.condition||c.actionHint||c.restoreWhen||presentation?.state);
  if(l===mask||!declared&&!button.test(l.name))continue;
  const disabled=c.interactable===false||c.state==='disabled'||presentation?.state==='disabled';
  const masked=under||partition?.covered.includes(l.id)||maskedGroups.has(l.controlId);
  const blocked=masked||l.visible===false||l.effectiveVisible===false||disabled;
  const state=c.state??presentation?.state??(disabled?'disabled':/已选中|选中态/.test(l.name)?'selected':'normal');
  controls.push({...info,controlId:l.controlId,declared,requested:c.interactable,
   enabled:blocked?false:c.interactable??null,reason:masked?'modal-mask':blocked?'disabled':undefined,
   state,presentation,suggestedAction:intent(c.actionHint??'')??intent(l.name),condition:c.condition,action:c.actionHint,restoreWhen:c.restoreWhen,requiresBinding:true,
   bounds:controlBounds(l)});
 }
 return {bindings,texts,view:{pageId:page.itemId,versionId:page.versionId,controls,popup,
  kind:popup?'popup':parent?.relation==='same_family_variant'||stateHint?'variant':'page',
  state:parent&&{parentId:parent.parentId,relation:parent.relation,mode:parent.delta?'delta':'full-layout',
   ...(parent.delta?.verify?.length?{verify:parent.delta.verify}:{}),
   ...(stateHint&&!partition?{review:'verify-popup'}:{})}}};
}

// 制作参考与最终分层复用分别核对。用相同组件的版次和实际摆放提供候选，运行时只沿用实时底页。
function underlayEvidence(pages,views){
 const linked=[];
 const key=l=>JSON.stringify([l.componentId,l.versionId]),position=l=>JSON.stringify([key(l),l.x,l.y,l.width,l.height,l.rotation??0]);
 const sources=pages.filter((p,i)=>!views[i].popup&&p.page.status==='confirmed').map(({description:d,page})=>{
  const images=d.layers.filter(l=>l.type==='image');
  return {page,versions:new Set(images.map(key)),boxes:new Set(images.map(position))};
 });
 for(const [i,{description:d,page}] of pages.entries()){
  const popup=views[i].popup;
  if(!popup)continue;
  const ids=new Set(popup.background),images=d.layers.filter(l=>ids.has(l.id)&&l.type==='image');
  const candidates=sources.map(s=>{
   const overlap=images.filter(l=>s.versions.has(key(l))),matched=images.filter(l=>s.boxes.has(position(l)));
   return {itemId:s.page.itemId,versionId:s.page.versionId,matched:matched.length,
    sharedVersions:[...new Set(overlap.map(l=>l.versionId))],instances:overlap.map(l=>l.id)};
  }).filter(c=>c.matched>=3);
  const best=Math.max(...candidates.map(c=>c.matched));
  const close=candidates.filter(c=>c.matched>=best*.95).sort((a,b)=>b.sharedVersions.length-a.sharedVersions.length||b.matched-a.matched);
  const [first,second]=close;
  if(!first||second&&first.matched===second.matched&&first.sharedVersions.length===second.sharedVersions.length)continue;
  popup.layerReference={...first,status:'verify',usage:'visual-evidence'};
  const {versionId:baseVersionId,...reference}=popup.layerReference;
  linked.push({pageId:page.itemId,versionId:page.versionId,baseVersionId,...reference});
 }
 return linked;
}
// 只解析明确指向唯一交付界面的文字。游戏回调和前置条件由接入方核实。
function transitions(views,pages){
 const names=pages.map(({page})=>({id:page.itemId,name:page.name.replace(/^\d+[-_]/,'')}));
 for(const view of views)for(const control of view.controls){
  const {suggestedAction:action}=control;
  const returning=action==='back'||action==='close';
  const label=String(control.action??control.name).replace(/^(?:进入|跳转到?|打开|前往|切换到?)\s*/,'').replace(/(?:按钮|入口)$/,'');
  const candidates=names.filter(n=>n.id!==view.pageId&&n.name&&n.name===label);
  const target=returning?view.popup?.basePageId:!['claim','purchase','consume'].includes(action)&&candidates.length===1?candidates[0].id:null;
  const destination=views.find(v=>v.pageId===target);
  const kind=returning&&view.popup?'close-popup':destination?.popup?'open-popup':destination?'navigate':action??'click';
  control.transition={kind,targetPageId:target??null,status:target?'verify':'needs-binding',
   ...(returning?{fallback:'previous'}:{}),...(control.reason==='modal-mask'?{blockedUntil:'popup-closed'}:{})};
 }
}

// 包内引用使用完整路径，绑定和交互以实例为单位，不把共享图片当成共享数据。
export function deliveryDetails(pages,families){
 return pages.map(written=>deliveryPageData(written,families));
}

export function integrationFiles(pages,families,files,deliveryId,details=deliveryDetails(pages,families)){
 const inventory=new Map(files.map(f=>[f.path,f.sha256])),resources=new Map(),bindings=[],texts=[],views=[],rows=[],appearance=[];
 let instances=0,requestedBytes=0,requestedTextures=0;
 const sizes=new Map(files.map(f=>[f.path,f.bytes]));
 for(const [index,written] of pages.entries()){
  const {page,description:d}=written;
  const data=details[index];
  bindings.push(...data.bindings);texts.push(...data.texts);views.push(data.view);
  appearance.push(...(d.pending??[]).filter(p=>p.kind==='text-appearance').map(p=>({...p,pageId:page.itemId})));
  const assets=new Map();
  for(const a of d.assets){
   const path=posix.join(page.directory,a.path);
   if(!/^(shared|pages)\//.test(path)||!inventory.has(path)||inventory.get(path)!==a.sha256)throw Error('未能验证包内资源 '+path);
   requestedTextures++;requestedBytes+=sizes.get(path)??0;
   if(!resources.has(path))resources.set(path,{path,bytes:sizes.get(path),shared:path.startsWith('shared/'),componentId:a.componentId,
    name:posix.basename(path,'.png'),fileName:posix.basename(path),width:a.width,height:a.height,sha256:a.sha256,
    suggestedLoadKey:'ui_skin/'+path.slice(0,-4),cacheKey:deliveryId+'/'+path,instances:[]});
   assets.set(a.path+'#'+a.versionId,resources.get(path));
  }
  for(const l of d.layers.filter(l=>l.type==='image')){
   const a=assets.get(l.asset+'#'+l.versionId);
   if(!a||a.componentId!==l.componentId)throw Error('组件引用不一致 '+page.name+' '+l.id);
   a.instances.push({pageId:page.itemId,layeredVersionId:page.versionId,instanceId:l.id,versionId:l.versionId,
    artPath:l.artPath,name:l.name});instances++;
  }
  const popup=data.view.popup;
  if(popup?.foreground.length)popup.layout=page.directory+'/popup.json';
  rows.push({priorLayer:page.priorLayer,visualReview:page.visualReview,source:d.source,verification:d.verification,name:page.name,pageId:page.itemId,versionId:page.versionId,design:d.designSize,layout:page.layout.path,
   adaptation:page.adaptation.path,previews:files.filter(f=>f.path.startsWith(page.directory+'/preview-')).map(f=>f.path),
   status:page.status,issues:[...page.issues,...(popup?.issues??[]),
    ...(data.view.state?.verify?.length?['同族实例身份待核对，按目标完整布局核对增删项。']:[]),
    ...(data.view.state?.review==='verify-popup'?
    ['换风格曾标注弹窗，当前分层无弹窗依据，按完整界面核对交互。']:[])],controls:data.view.controls.length,bindings:data.bindings.length});
 }
 transitions(views,pages);
 const layerReuse=underlayEvidence(pages,views);
 const all=[...resources.values()],summary={layerReuse:layerReuse.length,requestedTextures,savedTextures:requestedTextures-all.length,
  savedBytes:requestedBytes-all.reduce((n,a)=>n+(a.bytes??0),0),controls:views.reduce((n,v)=>n+v.controls.length,0),
  blocked:views.flatMap(v=>v.controls).filter(c=>c.reason==='modal-mask').length,
  underlayBindings:bindings.filter(b=>b.source==='underlying-page'&&b.kind!=='image').length,
  pages:rows.length,instances,textures:all.length,shared:all.filter(a=>a.shared).length,
  families:families.length,bindings:bindings.length,appearance:appearance.length,progress:bindings.filter(b=>b.kind==='progress').length,
  popups:views.filter(v=>v.popup).length,viewports:rows.reduce((n,r)=>n+r.previews.length,0)};
 const reports=new Map();
 const save=(name,content)=>reports.set(name,Buffer.from(JSON.stringify({schemaVersion:1,deliveryId,...content},null,2)+'\n'));
 for(const {page,description} of pages){
  const {popup,controls}=views.find(v=>v.pageId===page.itemId);
  if(!popup?.layout)continue;
  const ids=new Set([popup.mask,...popup.foreground]);
  const layers=description.layers.filter(l=>ids.has(l.id));
  const groupIds=new Set(layers.map(l=>l.groupId));
  save(popup.layout,{pageId:page.itemId,versionId:page.versionId,designSize:description.designSize,mask:popup.mask,
   blockPointer:true,underlay:'live',productionBase:popup.basePageId,layerReference:popup.layerReference,
   mode:popup.mode,issues:popup.issues,maskMode:popup.maskMode,groups:description.groups.filter(g=>groupIds.has(g.id)),layers,
   controls:controls.filter(c=>popup.foreground.includes(c.instanceId))});
 }
 const byPage=new Map(pages.map(({page})=>[page.itemId,page]));
 for(const resource of all){
  const usage=new Map();
  for(const id of new Set(resource.instances.map(instance=>instance.pageId))){
   const page=byPage.get(id),directory=page.directory.split('/').slice(0,2).join('/');
   if(!usage.has(directory))usage.set(directory,[]);
   usage.get(directory).push(page.name);
  }
  if(resource.shared!==(usage.size>1))throw Error('贴图目录与实际使用界面不符 '+resource.path);
  resource.usage=[...usage].map(([directory,pages])=>({directory,pages}));
 }
 save('resource-index.json',{resources:all});
 // 页内弹窗保留本页路径，根清单中的同一引用从程序包根目录解析。
 const directories=new Map(pages.map(({page})=>[page.itemId,page.directory]));
 function packageLink(item){
  if(!item.asset)return item;
  const asset=posix.join(directories.get(item.pageId),item.asset);
  if(!resources.has(asset))throw Error('未能定位绑定贴图 '+asset);
  return {...item,asset,...(item.example===item.asset?{example:asset}:{})};
 }
 save('data-bindings.json',{bindings:bindings.map(packageLink),texts,appearance});
 save('interactions.json',{pages:views.map(view=>({...view,controls:view.controls.map(packageLink)})),layerReuse});
 save('integration.json',{summary,pages:rows,coordinates:'top-left',targetRuntime:'unverified',bindingsStatus:'verify',
  steps:['按审核设计尺寸核对启动场景、坐标系、安全区和三画幅。','按完整路径和包版本加载共享贴图，实例状态分别维护。','用原有业务数据驱动文字、进度和按钮回调。遮罩下沿用实时底页并拦截触摸。','逐页运行核对加载、交互、状态切换、返回与资源释放。']});
 renderDeliveryReport(reports,{rows,summary,resources:all,families});
 return reports;
}

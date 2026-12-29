import {controlStateFeature,layerFeatures} from './project-features.js';
import {controlIssue,controlMetadata,presentationFeature} from './instance-presentation.js';
import {deliveryLink} from './delivery-report.js';
import {deliveryPageData} from './delivery-integration.js';

export const guidePath='程序实现说明.md';

export function deliveryLayout(layout,controlSource=[]){
 const {layers}=layout;
 const features=layerFeatures(layers);
 if(layers.some(l=>l.presentation||l.controlId||l.interactable!=null||l.condition||l.actionHint||l.restoreWhen))features.push(presentationFeature);
 if(!features.length)return layout;
 const controls=deliveryControls(layers,controlSource);
 if(controls.some(c=>c.state))features.push(controlStateFeature);
 return {...layout,schemaVersion:2,requiredFeatures:[...new Set([...(layout.requiredFeatures??[]),...features])],controls};
}

export function deliveryControls(layers,controlSource=[]){
 const issue=controlIssue(layers);
 if(issue)throw new Error(issue);
 const inherited=new Map(controlSource.map(c=>[c.id,c]));
 const controls=new Map();
 for(const layer of layers){
  const id=layer.controlId;
  if(!id)continue;
  if(!controls.has(id))controls.set(id,{interactable:null,...inherited.get(id),id,layerIds:[]});
  const group=controls.get(id);
  if(layer.id)group.layerIds.push(layer.id);
  Object.assign(group,controlMetadata(layer));
 }
 return [...controls.values()];
}

// 将用户输入作为行内代码展示，条件和动作只供阅读。
function literal(value){
 const text=String(value??'待核对').replace(/[\r\n]+/g,' ');
 let fence='`';
 while(text.includes(fence))fence+='`';
 return fence+' '+text+' '+fence;
}

export function programGuide(layout,page,view=deliveryPageData({description:layout}).view){
 const interactions=new Map(view.controls.map(c=>[c.instanceId,c]));
 const {pageName,pageId,revision,adoptedVersionId,layers}=layout;
 const lines=page?[`### ${literal(page.name)} · ${page.status==='confirmed'?'确认版':'联调预览'} ${literal(page.versionId)}`,
  '',`[布局 ${literal(page.layout.path)}](${deliveryLink(page.layout.path)}) · [适配 ${literal(page.adaptation.path)}](${deliveryLink(page.adaptation.path)}) · 资源相对目录 ${literal(page.directory)}`]:
  ['# 程序实现说明'];
 lines.push('',`页面 ${literal(pageName)} · ${literal(pageId)} · 修订 ${literal(revision)}`);
 if(adoptedVersionId)lines.push('采用版 '+literal(adoptedVersionId));
 if(layout.source?.componentRevision)lines.push('清单修订 '+literal(layout.source.componentRevision)+' · 原图版本 '+literal(layout.source.sourceVersionId));
 if(!page)lines.push('','以同目录的 `layout.json` 为准。按 layers 数组顺序从底层绘制到顶层，保留可见性、透明度、裁切与绕中心旋转。普通文字按独立图层绘制。');
 else for(const issue of layout.issues)lines.push('- 待处理 '+literal(issue));
 lines.push(layers.some(l=>l.presentation?.grayscale)?'使用原色贴图，逐层应用 presentation.grayscale（0 正常，1 全灰），保留原有透明度。':'全部使用正常贴图。');
 lines.push('交互与灰度、图层锁定独立，未注明的行为、触发及恢复条件待核对。');
 const controls=new Map(layout.controls?.map(c=>[c.id,c]));
 const uses=new Map();
 for(const {id,asset} of layers)if(asset){
  if(!uses.has(asset))uses.set(asset,[]);
  uses.get(asset).push(id);
 }
 for(const [asset,ids] of uses)if(ids.length>1)lines.push('- 共用资源 '+literal(asset)+' · 实例 '+ids.map(literal).join('、'));
 for(const {id,layerIds} of controls.values())lines.push('- 控件 '+literal(id)+' · 关联图层 '+layerIds.map(literal).join('、'));
 for(const layer of layers){
  lines.push('',`${page?'####':'##'} ${literal(layer.name)} · 实例 ${literal(layer.id)}`,'');
  if(layer.unplaced)lines.push('- 未装配，位置待核对');
  if(layer.type==='text')lines.push('- 文字 '+literal(layer.content));
  else{
   lines.push(`- 组件 ${literal(layer.componentId)} · 颜色版本 ${literal(layer.versionId)} · 资源 ${literal(layer.asset)}`);
   if(layer.assetStatus==='missing-or-invalid')lines.push('- 缺失资源，待核对');
   if(layer.artworkText)lines.push('- 图内艺术字 '+literal(layer.artworkText));
  }
  const control=controls.get(layer.controlId)??layer;
  if(layer.controlId)lines.push('- 控件 '+literal(layer.controlId));
  const actual=interactions.get(layer.id);
  const interaction=actual?.reason==='modal-mask'?'遮罩下不可点击，关闭后按原页状态恢复':
   actual?.enabled===false||control.state==='disabled'||layer.presentation?.state==='disabled'?'不可点击':
   control.interactable==null?'待核对':control.interactable?'可点击':'不可点击';
  lines.push(`- 作用图层 ${literal(layer.id)} · 灰度 ${layer.presentation?.grayscale??0} · 交互 ${interaction}`);
  if(control.state||layer.presentation?.state)lines.push('- 控件状态 '+literal(control.state??layer.presentation.state));
  lines.push(`- 触发 ${literal(control.condition||null)} · 动作 ${literal(control.actionHint||null)} · 恢复 ${literal(control.restoreWhen||null)}`);
  if(layer.presentationReview)lines.push('- 待核对 '+literal(layer.presentationReview));
 }
 for(const issue of layout.quality?.issues??[])lines.push('- 待核对 '+literal(issue.message));
 return lines.join('\n')+'\n';
}

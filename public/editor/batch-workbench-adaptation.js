const regionNames={background:'背景',body:'主体',modal:'弹窗',top:'顶部控件',bottom:'底部控件'};
const scaling={cover:'等比铺满',contain:'等比完整显示',fixed:'原像素尺寸'};
const horizontal={start:'左侧',center:'水平居中',end:'右侧',nearest:'就近锚定'};
const vertical={start:'顶部',center:'垂直居中',end:'底部',nearest:'就近锚定'};
const overflowModes={clip:'允许画面裁切', 'keep-visible':'保持完整可见'};
const sides={top:'上',right:'右',bottom:'下',left:'左'};

function scaleProperties(record,fields,scale){
 return {...record,...Object.fromEntries(fields.map(key=>[key,record[key]*scale]))};
}

export function adaptedLayoutSnapshot(snapshot,viewport){
 const {width,height}=viewport;
 const placements=new Map(viewport.layers.map(layer=>[layer.instanceId,layer]));
 const layers=snapshot.layout.layers.map(layer=>{
  const {x,y,width,height,scale}=placements.get(layer.id);
  const result={...layer,x,y,width,height};
  if(layer.progress?.fullFrame)result.progress={...layer.progress,fullFrame:scaleProperties(layer.progress.fullFrame,['x','y','width','height'],scale)};
  if(layer.clip)result.clip=scaleProperties(layer.clip,['x','y','width','height'],scale);
  if(layer.type==='text'){
   const style=scaleProperties(layer.style,['fontSize'],scale);
   if(style.stroke)style.stroke=scaleProperties(style.stroke,['width'],scale);
   if(style.shadow)style.shadow=scaleProperties(style.shadow,['offsetX','offsetY','blur'],scale);
   result.style=style;
  }
  return result;
 });
 return {...snapshot,layout:{...snapshot.layout,width,height,layers}};
}

export function createBatchAdaptationPanel({request,element,assetData,renderPagePreview,allowBatchRules=true}){
 const button=(id,label,action)=>{
  const node=element('button',label);
  node.id=id;node.type='button';node.onclick=action;
  return node;
 };
 const option=(value,label)=>{
  const node=element('option',label);node.value=value;return node;
 };
 const select=(id,values,selected)=>{
  const node=element('select');node.id=id;
  node.append(...Object.entries(values).map(([value,label])=>option(value,label)));
  node.value=selected;
  return node;
 };
 const input=(id,type,value)=>{
  const node=element('input');node.id=id;node.type=type;
  if(type==='checkbox')node.checked=value;
  else{node.value=value;node.min=0;node.max=8192;node.step=1;node.required=true;}
  return node;
 };
 const label=(text,control)=>{
  const node=element('label',text);node.append(control);return node;
 };
 const box=(className,area,viewport)=>{
  const node=element('div',undefined,className);
  for(const [key,value] of Object.entries({left:area.x/viewport.width,top:area.y/viewport.height,
   width:area.width/viewport.width,height:area.height/viewport.height}))node.style[key]=value*100+'%';
  node.setAttribute('aria-hidden','true');
  return node;
 };

 return {async render(root,{route,page,snapshot,onReviewed,onSaved,versionPath,initialConfirmationId}){
  const versionId=snapshot.version.id,itemId=page.itemId;
  const current=versionId===page.currentVersionId,path=versionPath??`${route}/${itemId}/versions/${versionId}/adaptation`;
  let draft=await request(path),review=draft,archived=initialConfirmationId??draft.confirmationId??(!current?draft.confirmations.at(-1)?.id:null);
  let viewportId='design',region='background',scope='page',pickedLayer,marked,showSafe=true,images=new Map(),assets;
  const controls=element('div'),feedback=element('p',undefined,'muted');
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  root.append(controls,feedback);
  const prepare=async()=>{
   onReviewed(null);
   images=new Map();
   if(archived){
    review=await request(path+'?confirmationId='+encodeURIComponent(archived));
    images=new Map(review.previews.map(value=>[value.viewportId,value.url]));
    draw();
    return;
   }
   review=draft;
   draw();
   const issueCount=review.viewports.reduce((total,viewport)=>total+viewport.issues.length,0);
   if(issueCount)onReviewed(null,issueCount);
   if(review.viewports.some(viewport=>!viewport.layers.length&&viewport.issues.length))return;
   assets??=await Promise.all(snapshot.assets.map(assetData));
   const previews=[];
   for(const viewport of review.viewports){
    const png=await renderPagePreview(adaptedLayoutSnapshot({...snapshot,assets},viewport));
    previews.push({viewportId:viewport.id,png});
    images.set(viewport.id,`data:image/png;base64,${png}`);
   }
   draw();
   if(current&&!issueCount)
    onReviewed({itemId,versionId,reviewDigest:review.reviewDigest,previews});
  };
  let busy=false;
  const run=async(action,message)=>{
   if(busy)return;
   busy=true;draw();feedback.textContent='正在更新合成预览…';feedback.setAttribute('role','status');
   try{await action();feedback.textContent=message;}
   catch(error){feedback.textContent=error.message;feedback.setAttribute('role','alert');}
   finally{busy=false;draw();}
  };
  const save=patch=>run(async()=>{
   draft=await request(route+'/adaptation/rules',{itemId,versionId,scope,patch,configurationDigest:draft.configurationDigest});
   await onSaved();
   await prepare();
  },'已保存适配设置并重新合成。');
  function draw(){
   const viewport=review.viewports.find(view=>view.id===viewportId);
   const header=element('div',undefined,'batch-layout-controls');
   const format=value=>Number(value.toFixed(4));
   const {designSize,source,conversion}=review;
   const dimensions=element('p',`设计尺寸 ${designSize.width} × ${designSize.height} · 图版 ${source.width} × ${source.height} 像素 · 换算比例 ${format(conversion.scale)}，偏移 (${format(conversion.offsetX)}, ${format(conversion.offsetY)})`,'muted');
   const archives=select('adaptation-revision',Object.fromEntries([
    ['', '当前适配规则'],
    ...[...draft.confirmations].reverse().map(({id,confirmedAt})=>[id,`已确认 · ${new Date(confirmedAt).toLocaleString('zh-CN')}`])
   ]),archived??'');
   archives.onchange=()=>{archived=archives.value||null;return run(prepare,archived?'已加载确认时的合成图。':'已更新预览。');};
   if(draft.confirmations.length)header.append(label('适配版本',archives));
   const views=element('div',undefined,'batch-layout-controls');
   for(const [index,view] of review.viewports.entries()){
    const title=`${view.id==='design'?'设计尺寸':'屏幕尺寸 '+index} · ${view.width} × ${view.height}`;
    const choice=button(`adaptation-viewport-${view.id}`,title,()=>{viewportId=view.id;marked=null;draw();});
    choice.setAttribute('aria-pressed',String(view.id===viewportId));
    views.append(choice);
   }
   const stage=element('figure',undefined,'batch-layout-stage batch-adaptation-stage');
   stage.style.setProperty('--page-ratio',`${viewport.width} / ${viewport.height}`);
   if(images.has(viewportId)){
    const img=element('img');img.id='adaptation-current-image';img.src=images.get(viewportId);
    img.alt=`${page.name} · ${viewport.width} × ${viewport.height} 实际图层合成`;
    stage.append(img);
   }
   if(showSafe&&viewport.safeBounds.width>0&&viewport.safeBounds.height>0)
    stage.append(box('batch-adaptation-safe',viewport.safeBounds,viewport));
   const highlight=marked&&viewport.layers.find(layer=>layer.instanceId===marked);
   if(highlight)stage.append(box('batch-adaptation-highlight',highlight.bounds,viewport));
   const overlay=input('adaptation-show-safe','checkbox',showSafe);
   overlay.onchange=()=>{showSafe=overlay.checked;draw();};
   views.append(label('标出安全区',overlay));
   const issues=element('ul',undefined,'batch-layout-issues');
   for(const view of review.viewports){
    for(const [index,issue] of view.issues.entries()){
     const item=element('li');
     const focus=button(`adaptation-issue-${view.id}-${index}`,
      `${view.width} × ${view.height} · ${[regionNames[issue.region],issue.name,issue.message].filter(Boolean).join(' · ')}`,()=>{
       viewportId=view.id;marked=issue.instanceId;pickedLayer=issue.instanceId;
       if(issue.region)region=issue.region;
       draw();
       (document.getElementById(issue.region?'adaptation-region':'adaptation-safe-top')??
        document.getElementById(`adaptation-viewport-${view.id}`))?.focus();
      });
     focus.dataset.adaptationIssue=issue.kind;
     item.append(focus);issues.append(item);
    }
   }
   const settings=element('div',undefined,'batch-adaptation-settings');
   if(current&&!archived)settings.append(ruleForm(),viewportForm(viewport),layerForm());
   controls.replaceChildren(dimensions,header,views,stage,...(issues.childElementCount?[issues]:[]),settings);
   if(busy)for(const control of controls.querySelectorAll('input,select,button'))control.disabled=true;
  }
  function ruleForm(){
   const form=element('div',undefined,'batch-layout-controls');
   const chooseScope=select('adaptation-scope',{page:'当前页面',batch:'整个批次'},scope);
   chooseScope.onchange=()=>{scope=chooseScope.value;draw();};
   const chooseRegion=select('adaptation-region',regionNames,region);
   chooseRegion.onchange=()=>{region=chooseRegion.value;draw();};
   const configured=scope==='batch'?review.batchRules[region]:review.rules[region];
   const scale=select('adaptation-scale',scaling,configured.scale);
   const anchorX=select('adaptation-anchor-x',horizontal,configured.anchorX);
   const anchorY=select('adaptation-anchor-y',vertical,configured.anchorY);
   const safe=input('adaptation-safe-use','checkbox',configured.safeArea);
   const overflow=select('adaptation-overflow',overflowModes,configured.overflow);
   if(allowBatchRules)form.append(label('规则范围',chooseScope));
   form.append(label('区块',chooseRegion),label('缩放',scale),label('水平锚点',anchorX),
    label('垂直锚点',anchorY),label('使用安全区',safe),label('溢出',overflow),
    button('adaptation-save-rule','保存区块规则',()=>save({rules:{[region]:
     {scale:scale.value,anchorX:anchorX.value,anchorY:anchorY.value,safeArea:safe.checked,overflow:overflow.value}}})));
   if(draft.configuration[scope].rules?.[region])
    form.append(button('adaptation-reset-rule',scope==='page'&&allowBatchRules?'沿用批次规则':'恢复拟定规则',()=>save({rules:{[region]:null}})));
   return form;
  }
  function viewportForm(viewport){
   const form=element('div',undefined,'batch-layout-controls');
   const safeArea=scope==='batch'?draft.configuration.batch.safeAreas?.[viewport.id]??{top:0,right:0,bottom:0,left:0}:viewport.safeArea;
   const insets=Object.entries(sides).map(([key,name])=>[key,label(name+'边距',input('adaptation-safe-'+key,'number',safeArea[key]))]);
   form.append(element('span','安全区边距（像素）'),...insets.map(([,node])=>node),
    button('adaptation-save-safe','保存安全区',()=>{
     const fields=insets.map(([key,node])=>[key,node.querySelector('input')]);
     if(fields.every(([,control])=>control.reportValidity()))
      return save({safeAreas:{[viewport.id]:Object.fromEntries(fields.map(([key,field])=>[key,Number(field.value)]))}});
    }));
   if(draft.configuration[scope].safeAreas?.[viewport.id])
    form.append(button('adaptation-reset-safe',scope==='page'&&allowBatchRules?'沿用批次边距':'恢复初始边距',()=>save({safeAreas:{[viewport.id]:null}})));
   if(scope==='page'&&viewport.id!=='design'){
    const width=input('adaptation-width','number',viewport.width),height=input('adaptation-height','number',viewport.height);
    width.min=height.min=1;
    form.append(label('画幅宽度',width),label('画幅高度',height),button('adaptation-save-size','保存典型尺寸',()=>{
     if(width.reportValidity()&&height.reportValidity())
      return save({sizes:{[viewport.id]:{width:Number(width.value),height:Number(height.value)}}});
    }));
    if(draft.configuration.page.sizes?.[viewport.id])
     form.append(button('adaptation-reset-size','恢复典型尺寸',()=>save({sizes:{[viewport.id]:null}})));
   }
   return form;
  }
  function layerForm(){
   const form=element('div',undefined,'batch-layout-controls');
   if(scope!=='page'||!review.assignments.length)return form;
   const currentLayer=review.assignments.find(layer=>layer.instanceId===pickedLayer)??review.assignments[0];
   const layer=select('adaptation-layer',Object.fromEntries(review.assignments.map(item=>[item.instanceId,item.name])),currentLayer.instanceId);
   layer.onchange=()=>{pickedLayer=marked=layer.value;draw();};
   const assigned=select('adaptation-layer-region',{'':'自动分区',...regionNames},
    draft.configuration.page.assignments?.[currentLayer.instanceId]??'');
   form.append(label('图层分区',layer),label(`当前归属 · ${regionNames[currentLayer.region]}`,assigned),
    button('adaptation-save-layer','保存图层分区',()=>save({assignments:{[currentLayer.instanceId]:assigned.value||null}})));
   return form;
  }
  await run(prepare,archived?'已加载确认时的合成图。':'已合成所选页面的三种画幅。');
 }};
}

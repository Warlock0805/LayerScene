import { canvasLayerName } from './page-state.js';
import { layerStackUnits } from './layer-organization.js';

export function targetFor(page, id) {
  const layer=page.instances.find(n=>n.id===id);
  if(layer)return layer;
  const group=page.groups?.find(n=>n.id===id);
  if(!group)return null;
  const members=page.instances.filter(n=>n.groupId===id), x=Math.min(...members.map(n=>n.x)), y=Math.min(...members.map(n=>n.y));
  return {...group,type:'group',x,y,width:Math.max(...members.map(n=>n.x+n.width))-x,height:Math.max(...members.map(n=>n.y+n.height))-y,rotation:0};
}

export function isLocked(page, layer) {
  return !!(layer.locked || page.groups?.some(g=>g.id===layer.groupId&&g.locked) || (layer.type==='group'&&page.instances.some(n=>n.groupId===layer.id&&n.locked)));
}

export function isVisible(page, layer) {
  return layer.visible!==false&&!page.groups?.some(g=>g.id===layer.groupId&&g.visible===false);
}

export const layerFontFields=['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight'];

export function writeLayerTextFields(fields,layer) {
  const s=layer.style;
  for(const key of ['content','role'])fields[key].value=layer[key];
  for(const key of layerFontFields)fields[key].value=s[key];
  for(const [key,value] of Object.entries({
    gradientEnabled:s.gradient?'on':'off',gradientStart:s.gradient?.startColor??s.color,
    gradientEnd:s.gradient?.endColor??s.color,gradientAngle:s.gradient?.angle??180,
    strokeEnabled:s.stroke?'on':'off',strokeWidth:s.stroke?.width??2,strokeColor:s.stroke?.color??'#482512',
    shadowEnabled:s.shadow?'on':'off',shadowX:s.shadow?.offsetX??0,shadowY:s.shadow?.offsetY??3,
    shadowBlur:s.shadow?.blur??0,shadowColor:s.shadow?.color??'#482512'
  }))fields[key].value=value;
}

export function readLayerTextStyle(fields) {
  return {fontFamily:fields.fontFamily.value.trim(),fontSize:Number(fields.fontSize.value),color:fields.color.value,
    textAlign:fields.textAlign.value,fontWeight:Number(fields.fontWeight.value),lineHeight:Number(fields.lineHeight.value),
    gradient:fields.gradientEnabled.value==='on'?{startColor:fields.gradientStart.value,endColor:fields.gradientEnd.value,angle:Number(fields.gradientAngle.value)}:null,
    stroke:fields.strokeEnabled.value==='on'?{width:Number(fields.strokeWidth.value),color:fields.strokeColor.value}:null,
    shadow:fields.shadowEnabled.value==='on'?{offsetX:Number(fields.shadowX.value),offsetY:Number(fields.shadowY.value),blur:Number(fields.shadowBlur.value),color:fields.shadowColor.value}:null};
}

export function renderLayerList(list,page,{name,selection,choose,rowId}) {
  list.replaceChildren();
  const add=(layer,child=false)=>{
    const button=document.createElement('button');
    button.type='button';button.className=`layer-row${child?' group-member':''}`;button.dataset.id=layer.id;
    if(rowId)button.id=rowId(layer.id);
    button.textContent=`${layer.type==='group'?'组 · ':layer.type==='text'?'文字 · ':''}${name(layer)}${!isVisible(page,layer)?' · 隐藏':''}${isLocked(page,layer)?' · 锁定':''}`;
    button.onclick=event=>choose(layer.id,event.shiftKey||event.ctrlKey||event.metaKey);
    const active=selection.includes(layer.id);
    button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
    list.append(button);
  };
  for(const unit of layerStackUnits(page.instances).reverse()){
    const group=page.groups?.find(item=>item.id===unit.id);
    if(group)add({...group,type:'group'});
    for(const member of unit.layers.toReversed())add(member,!!group);
  }
}

export function createLayerControls({getProject,getPage=()=>getProject().pages[0],getSelection,select,mutate,history}) {
  const list=document.querySelector('#layer-list'), toolbar=document.createElement('div');
  toolbar.className='layer-tools';toolbar.setAttribute('aria-label','图层操作');
  const commands=[['上移','raise'],['下移','lower'],['显示 / 隐藏','visibility'],['锁定 / 解锁','lock'],['编组','group'],['解组','ungroup']];
  for(const [label,action] of commands) {
    const button=document.createElement('button');button.type='button';button.textContent=label;
    button.onclick=()=>{
      const ids=getSelection(),page=getPage(),target=targetFor(page,ids[0]);
      if(!ids.length)return mutate(null,'请先选择图层；按住 Shift 可多选。');
      const command={action,ids};
      if(action==='visibility')command.visible=target.visible===false;
      if(action==='lock')command.locked=!target.locked;
      mutate(command);
    };
    toolbar.append(button);
  }
  const clear=document.createElement('button');clear.textContent='选择页面';clear.onclick=()=>select(null);toolbar.append(clear);
  const remove=document.createElement('button');remove.id='delete-layer';remove.textContent='删除选中图层';
  remove.onclick=()=>{const ids=getSelection();return ids.length?mutate({action:'delete',ids}):mutate(null,'请先选择要删除的图层。');};toolbar.append(remove);
  list.before(toolbar);
  const help=document.createElement('p');help.className='muted';help.textContent='上方为前景。Shift 多选后编组；双击画布组员可编辑成员。';toolbar.after(help);
  const historyBar=document.createElement('div');historyBar.className='history-tools';
  for(const [label,action,title,keys] of [
    ['撤销','undo','Ctrl+Z（Mac：⌘Z）','Control+Z Meta+Z'],
    ['恢复','redo','Ctrl+Y 或 Ctrl+Shift+Z（Mac：⌘Shift+Z）','Control+Y Control+Shift+Z Meta+Shift+Z'],
  ]){const button=document.createElement('button');button.textContent=label;button.title=title;button.setAttribute('aria-keyshortcuts',keys);button.onclick=()=>history(action);historyBar.append(button);}
  (document.querySelector('#history-actions')??document.querySelector('.canvas-toolbar')).append(historyBar);
  return {
    render() {
      const project=getProject(),page=getPage();
      renderLayerList(list,page,{name:layer=>canvasLayerName(project,page.id,layer),selection:getSelection(),choose:select});
    },
    sync() {
      const ids=getSelection();
      for(const row of list.querySelectorAll('.layer-row')){const active=ids.includes(row.dataset.id);row.classList.toggle('active',active);row.setAttribute('aria-pressed',String(active));}
    }
  };
}

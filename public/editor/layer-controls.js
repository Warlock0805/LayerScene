import { canvasLayerName } from './page-state.js';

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
      const project=getProject(),page=getPage(),seen=new Set();list.replaceChildren();
      const add=(layer,child=false)=>{
        const button=document.createElement('button');button.className=`layer-row${child?' group-member':''}`;button.dataset.id=layer.id;
        button.textContent=`${layer.type==='group'?'组 · ':layer.type==='text'?'文字 · ':''}${canvasLayerName(project,page.id,layer)}${!isVisible(page,layer)?' · 隐藏':''}${isLocked(page,layer)?' · 锁定':''}`;
        button.onclick=event=>select(layer.id,event.shiftKey);list.append(button);
      };
      for(const layer of [...page.instances].reverse()){
        if(layer.groupId){
          if(seen.has(layer.groupId))continue;seen.add(layer.groupId);
          const group=targetFor(page,layer.groupId);add(group);
          for(const member of [...page.instances].reverse().filter(n=>n.groupId===group.id))add(member,true);
        }else add(layer);
      }
    },
    sync() {
      const ids=getSelection();
      for(const row of list.querySelectorAll('.layer-row')){const active=ids.includes(row.dataset.id);row.classList.toggle('active',active);row.setAttribute('aria-pressed',String(active));}
    }
  };
}

// 重绘按资源身份保留展开与收起，不把刷新结果当作用户的视图选择。
const disclosureRoots=new WeakMap();
export function preserveDetails(root,scope,render){
 const key=node=>node?.dataset?.disclosureKey||node?.id;
 let state=disclosureRoots.get(root);if(!state){state={scope:null,scopes:new Map()};disclosureRoots.set(root,state);}
 const previous=state.scope,sameScope=previous===scope;
 if(previous!==null)state.scopes.set(previous,new Map([...root.querySelectorAll('details')].filter(key).map(node=>[key(node),!!node.open])));
 const saved=state.scopes.get(scope),active=document.activeElement,focusKey=sameScope&&active?.tagName==='SUMMARY'?key(active.parentElement):null,scroll=[];
 if(sameScope)for(let node=root;node;node=node.parentElement)scroll.push([node,node.scrollTop,node.scrollLeft]);
 state.scope=scope;
 const restore=()=>{
  const entries=[...root.querySelectorAll('details')];
  for(const node of entries)if(saved?.has(key(node)))node.open=saved.get(key(node));else if(previous!==null&&!sameScope&&key(node))node.open=false;
  if(focusKey&&!active.isConnected)entries.find(node=>key(node)===focusKey)?.querySelector('summary')?.focus({preventScroll:true});
  for(const [node,top,left]of scroll){if(node.scrollTop!==top)node.scrollTop=top;if(node.scrollLeft!==left)node.scrollLeft=left;}
 };
 if(!render)return restore;
 try{return render();}finally{restore();}
}

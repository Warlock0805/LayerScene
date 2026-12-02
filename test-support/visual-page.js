import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
// 浏览器表面替身，执行真实面板与HTTP工程接口；不替代产品验收。
export async function openVisualPanel({origin,token,project,storage=new Map(),openOptions,initialPageId=project.pages[0].id,uuid=randomUUID,dropResponse}) {
 const elements=new Map(),timers=new Map(),listeners=new Map();let current=project,activePageId=initialPageId,back=false,planning=null,timerId=0;
 function node(tag){const n={tag,querySelector(selector){return this.querySelectorAll(selector)[0]??null;},remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parent=this.parentElement=null;},querySelectorAll(selector){return this.children.flatMap(c=>[...(c.tag===selector?[c]:[]),...c.querySelectorAll(selector)]);},children:[],dataset:{},style:{},hidden:false,value:'',checked:false,disabled:false,textContent:'',append(...nodes){for(const c of nodes){if(c.parentElement)c.remove();this.children.push(c);c.parent=c.parentElement=this;}},replaceChildren(...nodes){for(const c of this.children)c.parent=c.parentElement=null;this.children=[];this.append(...nodes);},setAttribute(){},focus(){}};let id;Object.defineProperty(n,'id',{get(){return id;},set(v){id=v;elements.set(v,n);}});return n;}
 const root=node('main'),localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const context=vm.createContext({document:{body:node('body'),createElement:node,addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)},window:{addEventListener(){}},crypto:{randomUUID:uuid},URLSearchParams,localStorage,setTimeout(fn){const id=++timerId;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},fetch:(path,options)=>fetch(new URL(path,origin),options)});
 vm.runInContext((await(await fetch(origin+'/disclosure-state.js')).text()).replace(/export function /g,'function '),context);
 vm.runInContext((await(await fetch(origin+'/page-state.js')).text()).replace(/export (function|const) /g,'$1 '),context);
 for(const file of ['image-picker','scoped-references','detail-target','global-style-library']){
  const script=await(await fetch(origin+'/'+file+'.js')).text();
  vm.runInContext(script.replace(/^import .*;\r?\n/gm,'').replace(/^export (function|const) /gm,'$1 '),context);
 }
 const source=await(await fetch(origin+'/visual-drafts.js')).text();
 vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function initVisualDrafts','function initVisualDrafts')+'\nglobalThis.init=initVisualDrafts;',context);
 const api=async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw new Error(v.error);if(dropResponse?.(path))throw new Error('受控连接未收到已保存的结果');return v;};
 const styleCatalog=context.createGlobalStyleCatalog(api);
 const panel=context.init({root,getProject:()=>current,getPage:()=>current.pages.find(p=>p.id===activePageId),acceptProject:p=>{current=p;},api,styleCatalog,onBack:()=>{back=true;},onDetailBranch:async pageId=>{panel.close();activePageId=pageId;await panel.open({mode:'visual-draft'});},onDetailSource:sourcePageId=>{activePageId=sourcePageId;back=true;},onPlan:s=>{planning=s;}});await panel.open(openOptions);
 return {elements,root,storage,get project(){return current;},get pageId(){return activePageId;},get back(){return back;},get planning(){return planning;},async poll(){const callbacks=[...timers.values()];timers.clear();for(const fn of callbacks)await fn();},click:id=>elements.get(id).onclick()};
}

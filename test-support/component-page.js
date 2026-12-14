import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
export async function openComponentPanel({origin,token,project,onStatus}){
 const elements=new Map();let current=project,back=false;
 function node(tag){const n={tag,tagName:tag.toUpperCase(),dataset:{},scrollTop:0,scrollLeft:0,querySelectorAll(selector){return this.children.flatMap(child=>[...(child.tag===selector?[child]:[]),...child.querySelectorAll(selector)]);},querySelector(selector){return this.querySelectorAll(selector)[0]??null;},children:[],hidden:false,value:'',disabled:false,textContent:'',append(...c){for(const child of c)child.parentElement=this;this.children.push(...c);},replaceChildren(...c){this.children=[];this.append(...c);},setAttribute(){}};Object.defineProperty(n,'id',{set(id){elements.set(id,n);}});return n;}
 const createElement=tag=>{const n=node(tag);if(onStatus){let value=n.textContent;Object.defineProperty(n,'textContent',{get(){return value;},set(text){value=text;if(elements.get('generation-status')===n)onStatus(text);}});}return n;};
 const root=node('main'),context=vm.createContext({document:{createElement},crypto:{randomUUID},fetch:(url,args)=>fetch(new URL(url,origin),args)});
 vm.runInContext((await(await fetch(origin+'/disclosure-state.js')).text()).replace(/export function /g,'function '),context);
 vm.runInContext((await(await fetch(origin+'/page-state.js')).text()).replace(/export function /g,'function ').replace(/export const /g,'const '),context);
 const recovery=await(await fetch(origin+'/task-recovery.js')).text();
 vm.runInContext(recovery.replace(/^import .*;\r?\n/gm,'').replace(/^export (const|function) /gm,'$1 '),context);
 const source=await(await fetch(origin+'/component-generation.js')).text();vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function initComponentGeneration','function initComponentGeneration')+'\nglobalThis.init=initComponentGeneration;',context);
 const api=async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),v=await r.json();if(!r.ok)throw new Error(v.error);return v;};
 const panel=context.init({root,getProject:()=>current,acceptProject:p=>{current=p;},api,onBack:()=>{back=true;}});await panel.open();
 return {elements,root,refresh:()=>panel.refresh(),click:id=>elements.get(id).onclick(),get project(){return current;},get back(){return back;}};
}

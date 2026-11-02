import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
export async function openComponentPanel({origin,token,project}){
 const elements=new Map();let current=project,back=false;
 function node(tag){const n={tag,children:[],hidden:false,value:'',disabled:false,textContent:'',append(...c){this.children.push(...c);},replaceChildren(...c){this.children=[...c];},setAttribute(){}};Object.defineProperty(n,'id',{set(id){elements.set(id,n);}});return n;}
 const root=node('main'),context=vm.createContext({document:{createElement:node},crypto:{randomUUID},fetch:(url,args)=>fetch(new URL(url,origin),args)});
 vm.runInContext((await(await fetch(origin+'/page-state.js')).text()).replace(/export function /g,'function '),context);
 const source=await(await fetch(origin+'/component-generation.js')).text();vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function initComponentGeneration','function initComponentGeneration')+'\nglobalThis.init=initComponentGeneration;',context);
 const api=async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),v=await r.json();if(!r.ok)throw new Error(v.error);return v;};
 const panel=context.init({root,getProject:()=>current,acceptProject:p=>{current=p;},api,onBack:()=>{back=true;}});await panel.open();
 return {elements,root,click:id=>elements.get(id).onclick(),get project(){return current;},get back(){return back;}};
}

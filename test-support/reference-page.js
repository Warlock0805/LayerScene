import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
// 只替代浏览器表面；面板脚本与本机HTTP工程状态都是真实实现。
export async function openPlanningPanel({origin,token,project,storage=new Map()}) {
  const elements=new Map();let current=project,back=false;
  function node(tag) {
    const n={tag,children:[],dataset:{},style:{},hidden:false,value:'',checked:false,disabled:false,textContent:'',append(...children){for(const child of children){this.children.push(child);child.parent=this;}},replaceChildren(...children){this.children=[];this.append(...children);},setAttribute(){},remove(){this.parent.children=this.parent.children.filter(c=>c!==this);},querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)]);}};
    n.querySelector=selector=>n.querySelectorAll(selector)[0]??null;
    Object.defineProperty(n,'id',{set(value){elements.set(value,n);},get(){return [...elements].find(([,v])=>v===n)?.[0];}});return n;
  }
  const root=node('main');root.hidden=true;
  const localStorage={getItem:key=>storage.get(key)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  class FileReader {readAsDataURL(file){this.result=`data:image/png;base64,${file.png}`;queueMicrotask(()=>this.onload());}}
  const context=vm.createContext({structuredClone,document:{createElement:node},crypto:{randomUUID},localStorage,FileReader,setTimeout(){},clearTimeout(){},fetch:(path,options)=>fetch(new URL(path,origin),options)});
  vm.runInContext((await(await fetch(origin+'/disclosure-state.js')).text()).replace(/export function /g,'function '),context);
  vm.runInContext((await(await fetch(origin+'/analysis-feedback.js')).text()).replace(/export function /g,'function '),context);
  vm.runInContext((await(await fetch(origin+'/page-state.js')).text()).replace(/export function /g,'function '),context);
  const source=await(await fetch(origin+'/reference-planning.js')).text();
  vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replace('export function initReferencePlanning','function initReferencePlanning')+'\nglobalThis.init=initReferencePlanning;',context);
  const api=async(path,body)=>{const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();if(!response.ok)throw new Error(value.error);return value;};
  const panel=context.init({root,getProject:()=>current,acceptProject:p=>{current=p;},api,onBack:()=>{back=true;}});
  await panel.open();
  return {elements,root,storage,get project(){return current;},get back(){return back;},click:id=>elements.get(id).onclick(),upload:async(file,role)=>{elements.get('reference-role').value=role;elements.get('reference-upload').files=[file];await elements.get('reference-upload').onchange();}};
}

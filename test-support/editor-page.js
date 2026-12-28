import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

// 浏览器边界替身：执行全部真实编辑器模块，网络仍走临时 HTTP 服务。
export async function openEditorPage({origin, projectId, previewPng, storage=new Map(), nativeFocus=false, modules}) {
  const timers=new Map(), timerDue=new Map(), listeners=new Map(), requests=new Set();let sequence=0,gate=null,fileGate=null,clock=0;
  const listen=(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);};
  const emit=(name,event)=>Promise.all([...(listeners.get(name)??[])].map(fn=>fn(event)));
  const matches=(n,s)=>s.startsWith('#')?n.id===s.slice(1):s.startsWith('.')?n.className.split(' ').includes(s.slice(1).split('[')[0])&&(!s.includes('[data-id=')||n.dataset.id===s.match(/data-id="([^"]+)"/)[1]):n.tagName===s.toUpperCase();
  const document={activeElement:null,createElement:tag=>new Node(tag),createElementNS:(_namespace,tag)=>new Node(tag),getElementById:id=>document.body.querySelector('#'+id),querySelector:s=>s.startsWith('meta')?{content:token}:document.body.querySelector(s),querySelectorAll:s=>document.body.querySelectorAll(s),addEventListener:listen,removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)};
  class Node {
    constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.style={setProperty(name,value){this[name]=value;},getPropertyValue(name){return this[name]??'';}};this.dataset={};this.attributes={};this.className='';this.value='';this.hidden=false;this.disabled=false;this.scrollLeft=0;this.scrollTop=0;this.clientWidth=900;this.clientHeight=700;this.textContent='';this.classList={toggle:(name,on)=>{const c=new Set(this.className.split(' ').filter(Boolean));if(on??!c.has(name))c.add(name);else c.delete(name);this.className=[...c].join(' ');},add:name=>this.classList.toggle(name,true)};}
    append(...nodes){for(const n of nodes){n.parentElement=this;this.children.push(n);}}
    cloneNode(deep=false){
      const node=new Node(this.tagName);
      for(const key of ['id','type','name','value','list','className','hidden','textContent','maxLength','min','max','step','required'])if(this[key]!==undefined)node[key]=this[key];
      node.attributes={...this.attributes};
      if(deep)node.append(...this.children.map(child=>child.cloneNode(true)));
      return node;
    }
    replaceChildren(...nodes){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...nodes);}
    querySelectorAll(s){return this.children.flatMap(n=>[...(matches(n,s)?[n]:[]),...n.querySelectorAll(s)]);}
    querySelector(s){return this.querySelectorAll(s)[0]??null;}
    contains(node){for(let current=node;current;current=current.parentElement)if(current===this)return true;return false;}
    setAttribute(k,v){this.attributes[k]=v;if(k==='class')this.className=v;}
    getAttribute(k){return this.attributes[k]??this[k]??null;}
    before(n){const a=this.parentElement.children;n.parentElement=this.parentElement;a.splice(a.indexOf(this),0,n);}
    after(n){const a=this.parentElement.children;n.parentElement=this.parentElement;a.splice(a.indexOf(this)+1,0,n);}
    remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
    set disabled(value){this._disabled=!!value;if(nativeFocus&&this._disabled&&document.activeElement===this){emit('focusout',{target:this});document.activeElement=document.body;}}
    get disabled(){return this._disabled;}
    focus(){if(nativeFocus&&this.disabled)return;if(document.activeElement&&document.activeElement!==this)emit('focusout',{target:document.activeElement});document.activeElement=this;emit('focusin',{target:this});}
    click(){return this.onclick?.({target:this,currentTarget:this,preventDefault(){},stopPropagation(){}});}
    select(){this.focus();}
    showModal(){this.open=true;}
    close(){this.open=false;this.onclose?.();}
    async decode(){}
    scrollTo(x,y){this.scrollLeft=x;this.scrollTop=y;}
    scrollIntoView(){}
    getBoundingClientRect(){return {left:100,top:150,right:1000,bottom:850};}
    setPointerCapture(){}
    get childElementCount(){return this.children.length;}
    get isConnected(){return this===document.body||!!this.parentElement?.isConnected;}
    get elements(){const list=this.querySelectorAll('input').concat(this.querySelectorAll('textarea'),this.querySelectorAll('select'),this.querySelectorAll('button'));for(const n of list)if(n.name)list[n.name]=n;return list;}
  }
  document.body=new Node('body');
  let html;
  try{html=await(await fetch(origin)).text();}
  catch(cause){throw new Error(`编辑器测试页面读取失败（${origin}）：${cause.message}`,{cause});}
  const token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const stack=[document.body],voids=new Set(['meta','link','input','br']);
  for(const part of html.matchAll(/<\/?([a-z][\w-]*)([^>]*)>/gi)){
    const [raw,tag,attrs]=part;if(['html','head','body','!doctype'].includes(tag)||tag==='script')continue;
    if(raw.startsWith('</')){const index=stack.findLastIndex(n=>n.tagName===tag.toUpperCase());if(index>0)stack.length=index;continue;}
    if(tag==='option'&&stack.at(-1).tagName==='OPTION')stack.pop();
    const n=new Node(tag);for(const a of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)){const k=a[1],v=a[2]??true;if(k==='class')n.className=v;else n[k]=v;}
    stack.at(-1).append(n);if(!voids.has(tag))stack.push(n);
  }
  if(projectId)storage.set('layerscene-last-project',projectId);
  const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const location=new URL(origin),history={replaceState(_state,_title,url){location.href=new URL(url,location).href;}};
  const fetchPage=(path,args)=>{
    const ownGate=gate&&(gate.path?path===gate.path&&(args?.method??'GET')===gate.method:/^\/api\/projects\/[^/]+$/.test(path)&&args?.method!=='POST')?gate:null;if(ownGate)gate=null;
    const request=(async()=>{const response=await fetch(new URL(path,origin),args);if(ownGate){ownGate.arrive();await ownGate.wait;}for(const method of ['json','text','arrayBuffer','blob']){const read=response[method].bind(response);response[method]=(...args)=>{const body=read(...args);requests.add(body);body.then(()=>requests.delete(body),()=>requests.delete(body));return body;};}return response;})();
    requests.add(request);request.then(()=>requests.delete(request),()=>requests.delete(request));return request;
  };
  class FileReader {readAsDataURL(file){const own=fileGate;fileGate=null;(async()=>{if(own){own.arrive();await own.wait;}this.result=`data:image/png;base64,${file.png??Buffer.from(await file.arrayBuffer()).toString('base64')}`;this.onload?.();})().catch(()=>this.onerror?.());}}
  const context=vm.createContext({atob,Blob,URL,URLSearchParams,location,history,document,window:{addEventListener:listen,removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn),getComputedStyle:node=>node.style},localStorage:store,sessionStorage:store,crypto:{randomUUID},structuredClone,FileReader,fetch:fetchPage,confirm:()=>true,requestAnimationFrame:fn=>fn(),setTimeout:(fn,delay=0)=>{timers.set(++sequence,fn);timerDue.set(sequence,clock+delay);return sequence;},clearTimeout:id=>{timers.delete(id);timerDue.delete(id);}});
  // 同一 VM 内按文件名提供预载的真实模块导出，真实浏览器另测网络加载与重试。
  const editorModules=new Map();
  context.importEditorModule=async path=>editorModules.get(path.split('?')[0]);
  for(const file of modules??['data-location-settings','analysis-feedback','disclosure-state','batch-resource-deletion','text-renderer','version-sync','page-state','portable-project','export-panel','scene-visuals','scene-assembly','layer-controls','business-operation','pending-drafts','batch-readiness','conversation-workbench','project-onboarding','codex-panel','reference-planning','component-generation','image-picker','scoped-references','global-style-library','detail-target','preflight-actions','visual-drafts','scene-redesign','saved-style-management','style-versions','suite-plan','style-pages','restyle-pages','batch-image-import','batch-visual-creation','batch-task-management','batch-component-production','production-experience','task-recovery','workspace-navigation','assets-management','runtime-settings','client-settings','subscription-settings','dialogue-production','dialogue-layout-style','project-dialogue-handoff','project-dialogue','canvas-batch-export','canvas-batch-overview','canvas-restyle','component-inheritance','canvas-component-observation','canvas-batch-layout','canvas-component-batches','canvas-assembly','canvas-skill-results','batch-workbench-art-revisions','batch-workbench-adaptation','batch-workbench-layout','project-restoration-review','project-delivery','project-batch-attachment','batch-workbench-host','batch-workbench-style','project-style-sample','project-screen-review','layer-organization','layer-layout-review','image-version-layered','image-version-canvas','image-version-edits','image-version-compare','creative-scope','creative-layer-quality','creative-assembly','project-creative','app']){
    const dependencies=file==='batch-workbench'?['text-renderer','export-panel','batch-workbench-art-revisions','batch-workbench-adaptation','batch-workbench-layout','batch-workbench-art-delivery','batch-workbench-program-delivery'].filter(name=>!modules?.includes(name)):[];
    if(['canvas-component-observation','canvas-component-batches','batch-workbench-component-assets'].includes(file)&&
       !editorModules.has('./component-production-progress.js'))dependencies.push('component-production-progress');
    if(file==='app')dependencies.push('feedback-report','feedback');
    if(['app','batch-workbench'].includes(file)&&!editorModules.has('./plugin-updates.js'))dependencies.push('plugin-updates');
    if(file==='canvas-component-observation')dependencies.push('instance-presentation');
    for(const name of [...dependencies,file]){
      const source=await readFile(new URL(name==='page-state'?'../src/editor/page-state.js':`../public/editor/${name}.js`,import.meta.url),'utf8');
      const names=Array.from(source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm),match=>match[1]);
      vm.runInContext(source.replace(/\bimport\(/g,'importEditorModule(').replace(/^import .*;\r?\n/gm,'').replace(/export (async function|function|const) /g,'$1 '),context,{filename:name+'.js'});
      editorModules.set('./'+name+'.js',vm.runInContext('({'+names.join(',')+'})',context));
    }
  }
  // 只在专项测试显式提供时替代浏览器的栅格绘制边界；其余真实模块和HTTP保持。
  if(previewPng!==undefined){
    context.controlledPreviewPng=typeof previewPng==='function'?previewPng:()=>previewPng;
    vm.runInContext('renderPagePreview=async snapshot=>controlledPreviewPng(snapshot)',context);
  }
  const idle=async()=>{for(let i=0;i<35;i++){await new Promise(r=>setTimeout(r,3));if(!requests.size&&i>3)return;}};
  const waitFor=async(predicate,description='页面目标就绪')=>{const deadline=Date.now()+15000;while(Date.now()<deadline){const value=predicate();if(value)return value;await idle();}throw new Error(`编辑器测试等待失败：${description}（${origin}）；页面提示：${document.querySelector('#notice')?.textContent??''}`);};
  await idle();
  if(projectId)await waitFor(()=>!document.querySelector('#editor').hidden&&document.querySelector('#project-title').textContent,'工程画布载入');
  const currentPageLabel=()=>document.querySelector('#page-list').children.find(row=>row.getAttribute('aria-current')==='true')?.textContent??'';
  const canvasSize=()=>{const {width,height}=document.querySelector('#stage').style;return [width,height].map(value=>value?.replace(/px$/,'')).join(' × ');};
  async function returnToProjects(){await ui.click('#home-button');return ui.click('#project-list-return-confirm');}
  const ui={document,location,currentPageLabel,canvasSize,returnToProjects,dispose(){timers.clear();timerDue.clear();},$:s=>document.querySelector(s),idle,waitFor,delayNextFileRead(){let release,arrive;const wait=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);fileGate={wait,arrive};return {release,arrived};},delayNextResponse({path,method='POST'}){let release,reject,arrive;const wait=new Promise((resolve,fail)=>{release=resolve;reject=fail;}),arrived=new Promise(r=>arrive=r);gate={wait,arrive,path,method};return {release,arrived,disconnect:()=>reject(new TypeError('编辑器响应中断'))};},pendingTimers:()=>[...timerDue].map(([id,due])=>({id,inMs:due-clock})),async advanceTimers(ms){clock+=ms;const due=[...timerDue].filter(([,when])=>when<=clock);for(const [id] of due){const fn=timers.get(id);timers.delete(id);timerDue.delete(id);if(fn)await fn();}await idle();},delayNextProjectRead(){let release,arrive;const wait=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r);gate={wait,arrive};return {release,arrived};},async click(s,event={}){const n=await waitFor(()=>document.querySelector(s),`操作入口 ${s}`);n.focus();await n.onclick?.({target:n,preventDefault(){},stopPropagation(){},...event});await idle();},async key(key){await emit('keydown',{key,preventDefault(){}});await idle();},async poll(){const batch=[...timers.values()];timers.clear();timerDue.clear();for(const fn of batch)await fn();await idle();}};
  return ui;
}

export async function openImageImportBatch(page,batchId){
 await page.click('#task-recovery-button');
 const scope=page.$('#task-recovery-scope');scope.value='project';
 await scope.onchange();
 await page.click('#task-recovery-open-import-'+batchId);
}

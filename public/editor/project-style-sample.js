import {loadBatchStyle} from './batch-workbench-style.js';

export function initProjectStyleSample({api,getProject,getPage}){
 const byId=id=>document.getElementById(id);
 const dialog=byId('project-style-sample'),title=byId('project-style-sample-title');
 const open=byId('project-style-sample-open'),close=byId('project-style-sample-close');
 const content=byId('project-style-sample-content'),status=byId('project-style-sample-status');
 const history=byId('project-style-sample-history'),choice=byId('project-style-sample-choice');
 const setup=byId('project-style-sample-setup'),pages=byId('project-style-sample-pages');
 const create=byId('project-style-sample-create'),refresh=byId('project-style-sample-refresh');
 let owner;

 const stillHere=scope=>dialog.open&&owner===scope&&scope.projectId===getProject()?.id&&scope.pageId===getPage()?.id;
 const route=scope=>`/api/projects/${scope.projectId}/style-sample`;
 const request=(path,body)=>api(`/api/batch-workbench${path}`,body);
 const pageLabel=page=>page.businessState?`${page.name} · ${page.businessState}`:page.name;

 function element(parent,tag,text){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  parent.append(node);
  return node;
 }

 async function showBatch(scope,batch){
  if(!stillHere(scope))return;
  const page=batch.projectStyleSample?.pages.find(page=>page.pageId===scope.pageId);
  if(batch.projectStyleSample?.projectId!==scope.projectId||!page)throw new Error('所选样图范围没有当前工程界面。');
  scope.batchId=batch.id;
  choice.value=batch.id;
  const panel=document.createElement('div');
  content.replaceChildren(panel);
  status.textContent='';
  await loadBatchStyle(batch,{request,container:panel,representativeItemId:page.itemId,feedback:(message,failed)=>{
   if(stillHere(scope)&&scope.batchId===batch.id&&panel.parentElement===content){
    status.textContent=message;
    status.className=failed?'batch-warning':'';
   }
  }});
 }

 async function load(scope,preferred){
  if(!stillHere(scope))return;
  status.textContent='正在读取样图范围…';
  const {pages:available,scopes}=await api(`${route(scope)}?pageId=${scope.pageId}`);
  if(!stillHere(scope))return;
  choice.replaceChildren();
  history.hidden=!scopes.length;
  for(const batch of scopes){
   const label=batch.pages.map(pageLabel).join('、');
   const option=element(choice,'option',batch.reference?`${label} · 已采用 ${batch.reference.sha256.slice(0,12)}`:label);
   option.value=batch.id;
  }
  pages.replaceChildren();
  element(pages,'legend','选入此范围的界面');
  setup.hidden=!available.some(page=>page.pageId===scope.pageId);
  setup.open=!scopes.length;
  if(!setup.hidden)for(const page of available){
   const label=element(pages,'label'),input=element(label,'input');
   input.type='checkbox';input.value=page.pageId;
   input.checked=input.disabled=page.pageId===scope.pageId;
   element(label,'span',pageLabel(page));
  }
  const batchId=scopes.some(batch=>batch.id===preferred)?preferred:scopes[0]?.id;
  if(batchId){
   const batch=await request(`/${batchId}`);
   await showBatch(scope,batch);
  }else status.textContent=setup.hidden?'请先为当前界面设置原图。':'';
 }

 async function run(scope,operation){
  if(!stillHere(scope)||scope.busy)return;
  scope.busy=true;
  create.disabled=refresh.disabled=choice.disabled=true;
  status.className='';
  try{await operation();}
  catch(error){if(stillHere(scope)){status.textContent=error.message;status.className='batch-warning';}}
  finally{if(stillHere(scope)){scope.busy=false;create.disabled=refresh.disabled=choice.disabled=false;}}
 }

 open.onclick=()=>{
  const project=getProject(),page=getPage();
  if(!project||!page)return;
  const scope=owner={projectId:project.id,pageId:page.id};
  title.textContent=`风格样图 · ${page.name}`;
  content.replaceChildren();history.hidden=setup.hidden=true;
  dialog.showModal();
  return run(scope,()=>load(scope));
 };
 create.onclick=()=>{
  const scope=owner,pageIds=Array.from(pages.querySelectorAll('input')).filter(input=>input.checked).map(input=>input.value);
  return run(scope,async()=>{
   const batch=await api(route(scope),{pageIds});
   await load(scope,batch.id);
  });
 };
 choice.onchange=()=>{
  const scope=owner,batchId=choice.value;
  return run(scope,async()=>showBatch(scope,await request(`/${batchId}`)));
 };
 refresh.onclick=()=>{
  const scope=owner;
  return run(scope,()=>load(scope,scope.batchId));
 };
 close.onclick=()=>dialog.close();
 dialog.onclose=()=>{owner=null;};
 return {render(){if(dialog.open&&(!owner||!stillHere(owner)))dialog.close();}};
}

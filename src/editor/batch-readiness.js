import {mkdir,readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const copy=v=>structuredClone(v);
const fail=(m,status=409)=>{throw new ProjectError(m,status);};

// 总览只组织已确认的单项准备；聊天创建及核验仍由宿主原操作负责。
export function createBatchReadiness({service,hostOperations,getConnectionGeneration,directory=join(service.root,'.batch-readiness')}){
 let transaction=Promise.resolve();
 const serial=fn=>{const p=transaction.catch(()=>{}).then(fn);transaction=p;return p;};
 const file=id=>join(directory,hash(id)+'.json');
 async function save(b){b.updatedAt=new Date().toISOString();await mkdir(directory,{recursive:true});const temp=join(directory,randomUUID()+'.tmp');await writeFile(temp,JSON.stringify(b),{mode:0o600});await rename(temp,file(b.id));}
 async function read(projectId,id){let b;try{b=JSON.parse(await readFile(file(id),'utf8'));}catch(e){if(e.code==='ENOENT')fail('批量准备总览不存在',404);throw e;}if(b.projectId!==projectId)fail('批量准备不属于当前工程',404);return b;}
 function snapshot(projectId,pageIds){
  const p=service.current(projectId),state=service.conversationState(projectId);
  return pageIds.map(id=>{const page=p.pages.find(p=>p.id===id);if(!page)fail('原选页面已删除，请重新核对范围');const item=state.interfaces.find(i=>i.pageIds.includes(id));return {pageId:id,interfaceId:item.id,pageDigest:hash({page,versions:p.versions.filter(v=>page.instances.some(i=>i.versionId===v.id))}),memberPageIds:copy(item.pageIds)};});
 }
 async function assertScope(b){
  const s=service.conversationState(b.projectId);
  for(const item of b.items.filter(i=>i.action!=='reuse')){
   const slot=s.interfaces.find(v=>v.id===item.interfaceId)?.editing;
   if(!slot||slot.creations.some(c=>['creating','unknown'].includes(c.status)&&c.operationId!==item.operationId))fail('当前界面原操作已变化，请重新核对批量目标');
   if(slot.current&&!slot.creations.some(c=>c.operationId===item.operationId&&c.binding?.id===slot.current.id)&&!(slot.associations??[]).some(c=>c.operationId===item.operationId&&c.bindingId===slot.current.id))fail('当前界面聊天已变化，请重新核对批量目标');
  }
  if(b.items.some(i=>i.action==='reuse'&&s.interfaces.find(v=>v.id===i.interfaceId)?.editing.current?.id!==i.frozenBindingId))fail('复用聊天已变化，请重新核对批量目标');
  if(hash(s.codexProject)!==hash(b.codexProject)||String(s.generation??0)!==String(b.bindingGeneration)||String(await getConnectionGeneration())!==String(b.connectionGeneration)||hash(snapshot(b.projectId,b.pageIds))!==hash(b.snapshot))fail('工程、页面来源、版本、成员或连接归属已变化，请重新核对批量范围');
 }
 function view(b){const items=b.items;return {batch:copy({...b,counts:{create:items.filter(i=>i.action==='create').length,associate:items.filter(i=>i.action==='associate').length,reuse:items.filter(i=>i.action==='reuse').length,ready:items.filter(i=>i.ready).length}})};}
 async function list(projectId){const values=[];try{for(const name of await readdir(directory)){if(!name.endsWith('.json'))continue;const b=JSON.parse(await readFile(join(directory,name),'utf8'));if(b.projectId===projectId)values.push(view(b).batch);}}catch(e){if(e.code!=='ENOENT')throw e;}return {batches:values.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))};}
 async function preview(projectId,input){return serial(async()=>{
  if(!Array.isArray(input.pageIds)||!input.pageIds.length)fail('请选择本次制作的页面版本',400);
  const pageIds=[...new Set(input.pageIds)],s=service.conversationState(projectId);
  if(!s.codexProject||!s.planning.current)fail('请先完成本工程规划聊天绑定');
  const frozen=snapshot(projectId,pageIds),items=[];
  for(const snap of frozen){
   if(items.some(i=>i.interfaceId===snap.interfaceId))continue;
   const slot=s.interfaces.find(i=>i.id===snap.interfaceId).editing,choice=(input.choices??[]).find(c=>c.interfaceId===snap.interfaceId),original=slot.creations.findLast(c=>['creating','unknown'].includes(c.status));
   let action=slot.current?'reuse':original?'recover':choice?.action??'create';
   if(!['reuse','recover','create','associate'].includes(action))fail('批量准备选择无效',400);
   const item={interfaceId:snap.interfaceId,pageId:snap.pageId,pageIds:pageIds.filter(id=>frozen.find(p=>p.pageId===id).interfaceId===snap.interfaceId),name:service.current(projectId).pages.find(p=>p.id===snap.pageId).name,role:'editing',action,threadId:choice?.threadId??null,binding:slot.current??null,frozenBindingId:slot.current?.id??null,state:'pending',ready:false,operationId:original?.operationId??null};
   if(action==='associate'){
    const choices=await hostOperations.candidates(projectId,{role:'editing',pageId:item.pageId});
    if(!choices.threads.some(t=>t.threadId===item.threadId))fail('请选择符合当前工程、项目和排他规则的真实聊天');
    if(items.some(i=>i.action==='associate'&&i.threadId===item.threadId))fail('同一聊天不能关联多个持续界面');
   }
   if(slot.current){const r=await hostOperations.preflight(projectId,{role:'editing',pageId:item.pageId,kind:'component-generation'});item.ready=r.ready;item.state=r.ready?'reused':'unverified';item.checks=r.checks;}
   items.push(item);
  }
  const connectionGeneration=await getConnectionGeneration(),identity={projectId,pageIds,snapshot:frozen,codexProject:s.codexProject,bindingGeneration:s.generation??0,connectionGeneration,choices:items.map(i=>[i.interfaceId,i.action,i.threadId,i.binding?.id??null,i.operationId])};
  const digest=hash(identity),prior=(await list(projectId)).batches.find(b=>b.digest===digest);
  if(prior&&!input.retryFailed)return view(prior);
  if(input.retryFailed&&!items.some(i=>i.action==='create'&&s.interfaces.find(v=>v.id===i.interfaceId).editing.creations.some(c=>c.status==='failed'))&&!prior?.items.some(i=>i.state==='failed'))fail('未知或待保存项只能核对原操作');
  const b={id:randomUUID(),...identity,digest,items,confirmedAt:null,businessScope:null,createdAt:new Date().toISOString()};
  for(const item of items)if(!item.operationId&&['create','associate'].includes(item.action))item.operationId='batch-'+hash([b.id,item.interfaceId]).slice(0,48);
  await save(b);return view(b);
 });}
 async function update(b,{reconcile=false}={}){
  for(const item of b.items){
   try{
    let result;
    if(item.operationId){
     try{result=await hostOperations.inspect(item.operationId);}catch(e){if(e.status!==404)throw e;}
     if(reconcile&&result?.state==='unknown'&&item.action!=='associate')result=await hostOperations.reconcile(b.projectId,{role:'editing',pageId:item.pageId,creationOperationId:item.operationId});
    }
    if(result){item.operation=result.operation;item.state=result.state==='bound'?'bound':result.state==='pending'?'processing':result.state;item.message=result.operation?.message??null;}
    const state=service.conversationState(b.projectId,{pageId:item.pageId}),binding=state.editing?.current;
    item.ready=false;
    if(binding&&(!item.operationId||result?.state==='bound')){
     const r=await hostOperations.preflight(b.projectId,{role:'editing',pageId:item.pageId,kind:'component-generation'});item.ready=r.ready;item.binding=r.binding??binding;item.checks=r.checks;if(!r.ready){item.state='unverified';item.message=r.message;}else if(item.action==='reuse')item.state='reused';
    }
   }catch(e){item.ready=false;item.message=e.message;if(!['unknown','pending-save','processing'].includes(item.state))item.state='failed';}
  }
  await save(b);return view(b);
 }
 async function get(projectId,id){return serial(async()=>{const b=await read(projectId,id);return update(b);});}
 async function confirm(projectId,id,input){return serial(async()=>{
  const b=await read(projectId,id);if(input.confirmed!==true||input.digest!==b.digest)fail('请一次明确确认当前总览及创建和关联数量');await assertScope(b);
  if(!b.confirmedAt){b.confirmedAt=new Date().toISOString();await save(b);}
  for(const item of b.items){
   if(!['create','associate'].includes(item.action)||!['pending','processing'].includes(item.state))continue;
   await assertScope(b);
   // 每项意图和稳定原操作先落盘，跨标签重试只能恢复该原操作。
   item.state='processing';await save(b);
   try{const r=await hostOperations[item.action==='create'?'ensure':'associate'](projectId,{operationId:item.operationId,role:'editing',pageId:item.pageId,confirmed:true,...(item.action==='associate'?{threadId:item.threadId}:{})});item.operationId=r.operation?.operationId??item.operationId;item.operation=r.operation;item.state=r.state;}catch(e){item.state='failed';item.message=e.message;}
   await save(b);
  }
  return update(b);
 });}
 async function reconcile(projectId,id,input={}){return serial(async()=>{const b=await read(projectId,id);if(!b.confirmedAt)fail('请先明确确认准备范围');return update(b,{reconcile:input.reconcile===true});});}
 async function scope(projectId,id,input){return serial(async()=>{
  const b=await read(projectId,id);await assertScope(b);await update(b);await assertScope(b);
  const selected=[...new Set(input.readyPageIds??[])];
  if(input.confirmed!==true||!selected.length||selected.some(id=>!b.pageIds.includes(id)||!b.items.some(i=>i.pageIds.includes(id)&&i.ready)))fail('请明确选择当前已就绪的原选页面版本');
  const frozen={pageIds:copy(b.pageIds),selectedPageIds:copy(b.pageIds),readyPageIds:selected,snapshot:b.snapshot.filter(p=>selected.includes(p.pageId)),bindings:b.items.filter(i=>i.pageIds.some(id=>selected.includes(id))).map(i=>({interfaceId:i.interfaceId,bindingId:i.binding.id})),confirmedAt:new Date().toISOString()};
  b.businessScope=frozen;await save(b);return view(b);
 });}
 async function validateScope(projectId,id,pageIds,selectedPageIds){const b=await read(projectId,id);if(selectedPageIds&&hash([...selectedPageIds].sort())!==hash([...b.pageIds].sort()))fail('业务原选成员与批量总览不同，请重新核对范围');await assertScope(b);if(!b.businessScope||hash(pageIds)!==hash(b.businessScope.readyPageIds))fail('请先明确选择批量已就绪业务范围');await update(b);await assertScope(b);for(const item of b.businessScope.bindings)if(!b.items.some(i=>i.interfaceId===item.interfaceId&&i.ready&&i.binding?.id===item.bindingId))fail('已选业务聊天已变化，请重新核对范围');return copy(b.businessScope);}
 return {list,preview,get,confirm,reconcile,scope,validateScope};
}

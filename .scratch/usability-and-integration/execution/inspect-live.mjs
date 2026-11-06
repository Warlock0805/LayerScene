const origin='http://127.0.0.1:4325',projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function read(path,extra={}){const r=await fetch(origin+path,{headers:{'X-LayerScene-Token':token,...extra}}),value=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(value));return value;}
const p=await read('/api/projects/'+projectId);
const summary={at:new Date().toISOString(),revision:p.revision,pages:p.pages.map(v=>({id:v.id,name:v.name,instances:v.instances.length})),bindings:{planning:p.conversationBindings.planning.current?.threadId,editing:p.conversationBindings.editing.current?.threadId},analysis:(p.referencePlanning?.requests??[]).map(v=>({requestId:v.requestId,status:v.status,error:v.error,execution:v.execution})),tasks:(p.componentGeneration?.tasks??[]).map(v=>({id:v.id,requestId:v.requestId,status:v.status,error:v.error,execution:v.execution}))};
summary.batches=(p.sceneAssembly?.batches??[]).map(v=>({id:v.id,pageId:v.pageId,status:v.status,members:v.members.map(m=>({componentId:m.componentId,requestId:m.requestId,status:m.status,error:m.dispatchError}))}));
if(summary.tasks.length){const binding=await read('/api/component-codex/binding');summary.componentRequests=[];for(const task of summary.tasks){const r=await read('/api/component-codex/requests/'+task.requestId,{'X-LayerScene-Session':binding.sessionToken});summary.componentRequests.push({requestId:r.requestId,status:r.status,error:r.error,execution:r.execution});}}
const draftId=process.argv[2]??'1dd3f902-164b-4d80-be84-613fbbed5bc9';
if(!/^[0-9a-f-]{36}$/.test(draftId))throw Error('草稿标识不符');
const {draft}=await read('/api/projects/'+projectId+'/pending-drafts/'+draftId);
summary.draft={id:draft.id,stage:draft.stage,role:draft.role,path:draft.operation.path,requestId:draft.requestId,preparationStatus:draft.preparation?.status,preparationMessage:draft.preparation?.message};
console.log(JSON.stringify(summary,null,2));

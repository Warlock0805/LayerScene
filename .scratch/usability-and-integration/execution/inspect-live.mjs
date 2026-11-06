const origin='http://127.0.0.1:4325',projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function read(path,extra={}){const r=await fetch(origin+path,{headers:{'X-LayerScene-Token':token,...extra}}),value=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(value));return value;}
const p=await read('/api/projects/'+projectId);
const summary={revision:p.revision,pages:p.pages.map(v=>({id:v.id,name:v.name,instances:v.instances.length})),bindings:{planning:p.conversationBindings.planning.current?.threadId,editing:p.conversationBindings.editing.current?.threadId},analysis:(p.referencePlanning?.requests??[]).map(v=>({requestId:v.requestId,status:v.status,error:v.error,execution:v.execution})),tasks:(p.componentGeneration?.tasks??[]).map(v=>({id:v.id,requestId:v.requestId,status:v.status,error:v.error,execution:v.execution}))};
const {draft}=await read('/api/projects/'+projectId+'/pending-drafts/1dd3f902-164b-4d80-be84-613fbbed5bc9');
summary.draft={stage:draft.stage,role:draft.role,path:draft.operation.path,requestId:draft.requestId};
console.log(JSON.stringify(summary,null,2));

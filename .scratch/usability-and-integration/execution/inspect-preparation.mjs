const origin='http://127.0.0.1:4325',projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
for(const path of ['/api/projects/'+projectId+'/pending-drafts/acceptance-first-representative','/api/projects/'+projectId+'/conversations?editorContext=0']){
const response=await fetch(origin+path,{headers:{'X-LayerScene-Token':token}}),v=await response.json();
console.log(JSON.stringify(v.draft?{stage:v.draft.stage,preparation:v.draft.preparation?.status,message:v.draft.preparation?.message,requestId:v.draft.requestId,operation:v.draft.preparation?.operation?.operation,request:v.request}: {codexProject:v.codexProject,planning:v.planning?.current,editing:v.editing?.current}));}
const res=await fetch(origin+'/api/projects/'+projectId+'/conversations?editorContext=1',{headers:{'X-LayerScene-Token':token}}),state=await res.json();
const {writeFile}=await import('node:fs/promises');
await writeFile(new URL('./current-project-snapshot.json',import.meta.url),JSON.stringify(state.project,null,2));
console.log(JSON.stringify({currentPages:state.project?.pages,currentVersionCount:state.project?.versions?.length}));
const diagnostic=await fetch(origin+'/api/projects/'+projectId+'/conversations/diagnostics/probe-d6d90742c5cc3f8ecdd6a1e8435622d74bd12d88c6682d763b543b194e9910bb',{headers:{'X-LayerScene-Token':token}});
console.log(JSON.stringify({diagnostic:await diagnostic.json()}));

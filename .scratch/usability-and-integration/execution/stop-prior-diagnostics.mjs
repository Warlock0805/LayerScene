import {writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1],results=[];
for(const operationId of ['probe-d6d90742c5cc3f8ecdd6a1e8435622d74bd12d88c6682d763b543b194e9910bb','probe-5fce5c2c355d4faaf7a3274e612e02e2656dbb4d45c99fe5a653c2fcfc8ec28e']){
const response=await fetch(origin+'/api/projects/'+projectId+'/conversations/diagnostics/'+operationId+'/cancel',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({confirmed:true})}),value=await response.json();
if(!response.ok)throw Error(response.status+' '+JSON.stringify(value));
results.push({operationId,state:value.operation?.state,message:value.operation?.message});}
await writeFile(new URL('./prior-diagnostics-stopped.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),results},null,2));console.log(JSON.stringify(results));

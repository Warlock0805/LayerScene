import{readFile,writeFile,access}from'node:fs/promises';import{resolve,dirname,isAbsolute}from'node:path';
const b='.scratch/open-tasks-20261110/',s=JSON.parse(await readFile(b+'task-state.json','utf8'));
const docs=new Set(s.tickets.map(t=>t.path));
for(const file of ['acceptance-status.md','browser-acceptance.md','review.md','verification.md','plugin-review.md','merge-validation.md'])docs.add(b+file);
for(const d of ['portable-codex-connection','usability-and-integration','workflow-reliability'])for(const f of ['requirements-map.md','ticket-plan.md'])docs.add('.scratch/'+d+'/'+f);
const pub=JSON.parse(await readFile('.scratch/spec-ticket-revision/publication-validation.json','utf8'));
for(const d of ['portable-codex-connection','usability-and-integration'])for(const id of s.tickets.filter(t=>t.path.includes('/'+d+'/')&&t.merged).map(t=>t.id)){const files=(await import('node:fs/promises')).readdir;for(const name of await files('.scratch/'+d+'/evidence'))if(name.toLowerCase()==='20261110-'+id.toLowerCase()+'-acceptance.md')docs.add('.scratch/'+d+'/evidence/'+name);}
const missing=[],results=[];let count=0;
for(const file of docs){let text;try{text=await readFile(file,'utf8');}catch(error){missing.push({file,reason:error.code});continue;}let links=0;for(const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){let target=m[1].trim().replace(/^<|>$/g,'').split('#')[0];if(!target||/^[a-z][a-z+.-]*:\/\//i.test(target)||/^(mailto:|codex:|plugin:)/i.test(target))continue;target=decodeURIComponent(target);if(target.includes(' "'))target=target.split(' "')[0];const path=isAbsolute(target)?target:resolve(dirname(file),target);links++;count++;try{await access(path);}catch{missing.push({file,target,path});}}results.push({file,links});}
await writeFile(b+'document-link-audit.json',JSON.stringify({at:new Date().toISOString(),files:results.length,localLinks:count,missing,results},null,2)+'\n');console.log(JSON.stringify({files:results.length,localLinks:count,missing}));

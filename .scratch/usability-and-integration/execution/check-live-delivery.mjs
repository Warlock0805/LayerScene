import assert from 'node:assert/strict';
import { readFile,writeFile,access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4',exportId='98ebf307-b6c5-463f-ae98-3f26b9062ff8',origin='http://127.0.0.1:4325';
const receipt=new URL('./live-delivery-check.json',import.meta.url);
try{await access(receipt);throw Error('本次恢复已有记录，请核对原副本，不重复导入');}catch(e){if(e.code!=='ENOENT')throw e;}
const root=join('E:/LayerScene/.runtime/editor-projects',projectId,'exports',exportId),hash=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(await readFile(join(root,'manifest.json'))),layout=JSON.parse(await readFile(join(root,'layout.json'))),archive=JSON.parse(await readFile(join(root,'project.layerscene.json')));
for(const f of manifest.files)assert.equal(hash(await readFile(join(root,f.path))),f.sha256,f.path);
assert.equal(layout.width,941);assert.equal(layout.height,1671);assert.equal(layout.layers.filter(v=>v.type==='text').length,14);
assert.equal(hash(await readFile(join(root,'assets/ecc29e7a-d658-4925-99b6-98f7ab12c7b8.png'))),'795ca07ec8791079990f274cf27b19b7609b0774aa4d7174597b78fa8bb00656');
assert.equal(hash(await readFile(join(root,'assets/ee73bb7d-361a-4816-b179-b950204f8807.png'))),'05d3c915675da973c961dafe0025e6f1fbc2b5faf962ed1d35f0cb7d5a090bc9');
const archived=JSON.parse(Buffer.from(archive.files.find(f=>f.path==='project.json').base64,'base64'));
assert.equal(archived.revision,41);assert.equal(archived.pages.length,2);
const title=archived.pages[1].instances.find(v=>v.id==='7787086d-7380-4ea0-8cf5-dd47ec96a02e');assert.equal(title.name,'标题 · 侠侣');assert.equal(title.content,'侠侣');
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function api(path,body){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const v=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(v));return v;}
const source=await api('/api/projects/'+projectId);assert.deepEqual(source.pages,archived.pages);
const imported=await api('/api/project-import',{archive}),copy=imported.project;
// 先保留实际恢复身份，后续失败只核对这一副本。
const result={at:new Date().toISOString(),projectId,exportId,revision:41,restoredProjectId:copy.id,fileDigestsVerified:manifest.files.length,originalPngBytesUnchanged:true,preview:{width:941,height:1671,sha256:hash(await readFile(join(root,'preview.png')))},layers:{images:3,texts:14},quality:manifest.quality.status,checksComplete:false};
await writeFile(receipt,JSON.stringify(result,null,2)+'\n');
assert.notEqual(copy.id,projectId);assert.deepEqual(copy.pages,source.pages);
assert.equal(copy.conversationBindings.planning.current,null);assert.equal(copy.conversationBindings.editing.current,null);
assert.notEqual(copy.conversationBindings.interfaces[0].id,source.conversationBindings.interfaces[0].id);
const provenance=copy.conversationBindings.sources.at(-1);assert.equal(provenance.planning.current.threadId,source.conversationBindings.planning.current.threadId);assert.equal(provenance.editing.current.threadId,source.conversationBindings.editing.current.threadId);
for(const versionId of ['ecc29e7a-d658-4925-99b6-98f7ab12c7b8','ee73bb7d-361a-4816-b179-b950204f8807']){
 const r=await fetch(origin+'/api/projects/'+copy.id+'/assets/'+versionId,{headers:{'X-LayerScene-Token':token}});assert.equal(r.status,200);assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(await readFile(join(root,'assets',versionId+'.png'))));
}
const recovery=await api('/api/projects/'+copy.id+'/recovery-status');assert.ok(recovery.tasks.every(t=>t.archived));
result.checksComplete=true;result.restoredBindings={planning:null,editing:null};result.historicalTasks=recovery.tasks.map(v=>({id:v.task?.id,archived:v.archived,issues:v.issues}));result.distinctInterfaceIdentity=true;result.preservedTitleName=title.name;
await writeFile(receipt,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));

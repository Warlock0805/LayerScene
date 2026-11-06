import {writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',projectId='80b241b8-8aa7-442b-ad55-7d6efc693da4',base='/api/projects/'+projectId;
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function call(path,body){const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)}),v=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(v));return v;}
const p=await call(base+'/save',{}),draftBase=base+'/pending-drafts/acceptance-first-representative';
const review=await call(draftBase+'/review',{confirmed:true});
const result=await call(draftBase+'/prepare-start',{confirmed:true,revision:review.draft.revision});
await writeFile(new URL('./representative-resumption.json',import.meta.url),JSON.stringify({savedRevision:p.revision,review:{changes:review.changes,revision:review.draft.revision,canStart:review.canStart},stage:result.draft.stage,preparation:result.draft.preparation?.status,message:result.draft.preparation?.message,requestId:result.draft.requestId},null,2));
console.log(JSON.stringify({stage:result.draft.stage,preparation:result.draft.preparation?.status,message:result.draft.preparation?.message}));

import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const record=JSON.parse(await readFile(new URL('./zero-analysis-start.json',import.meta.url),'utf8'));
if(record.projectId!==projectId||record.pageId!==pageId||record.status!=='reference-saved')throw Error('仅恢复已保存参考、尚未派发的本次分析');
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function call(path,body){const r=await fetch(origin+'/api/projects/'+projectId+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();if(!r.ok)throw Error(JSON.stringify({status:r.status,error:value.error,reason:value.conversationWait?.reason}));return value;}
const context={kind:'reference-analysis',projectId,pageId,referenceIds:[record.referenceId],visualBasis:{mode:'uploaded',referenceId:record.referenceId}};
if(process.argv[2]==='diagnose'){
 const result=await call('/conversations/diagnostics',{role:'editing',confirmed:true,context});
 await writeFile(new URL('./zero-analysis-diagnostic.json',import.meta.url),JSON.stringify({at:new Date().toISOString(),...result},null,2)+'\n');console.log(JSON.stringify(result,null,2));
}else if(process.argv[2]==='submit'){
 const source=await readFile(new URL('./start-zero-analysis.mjs',import.meta.url),'utf8');
 const instructions=source.match(/const instructions='([^']+)';/)[1];
 const result=await call('/continuous-analysis',{pageId,referenceIds:[record.referenceId],visualBasis:context.visualBasis,instructions});
 Object.assign(record,{resumedAt:new Date().toISOString(),status:'analysis-submitted',result});await writeFile(new URL('./zero-analysis-start.json',import.meta.url),JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify(record,null,2));
}else throw Error('仅允许diagnose或submit');

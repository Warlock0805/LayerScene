import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',id='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const steps={
 'planning-diagnostic':{path:'/conversations/diagnostics',body:{role:'planning',confirmed:true,context:{kind:'manual-binding',projectId:id}}},
 'associate-components':{path:'/conversations/associate',body:{role:'editing',pageId,threadId:'01a1b06c-522e-75c0-8ecf-cc5be4408fdd',confirmed:true,operationId:'zero-components-association-82304035'}},
 'component-diagnostic':{path:'/conversations/diagnostics',body:{role:'editing',confirmed:true,context:{kind:'manual-binding',projectId:id,pageId}}},
 'closeout-diagnostic':{path:'/conversations/diagnostics',body:{role:'editing',confirmed:true,context:{kind:'page-closeout',projectId:id,pageId,assets:[{path:'E:/LayerScene/.runtime/editor-projects/'+id+'/assets/ecc29e7a-d658-4925-99b6-98f7ab12c7b8.png',sha256:'795ca07ec8791079990f274cf27b19b7609b0774aa4d7174597b78fa8bb00656'},{path:'E:/LayerScene/.runtime/editor-projects/'+id+'/assets/ee73bb7d-361a-4816-b179-b950204f8807.png',sha256:'05d3c915675da973c961dafe0025e6f1fbc2b5faf962ed1d35f0cb7d5a090bc9'}]}}}
};
const step=process.argv[2],input=steps[step];if(!input)throw Error('只允许本次明确的准备步骤');
if(step==='closeout-diagnostic')for(const asset of input.body.context.assets)asset.file='assets/'+asset.path.split('/').at(-1);
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
const r=await fetch(origin+'/api/projects/'+id+input.path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input.body)}),v=await r.json();
const result={at:new Date().toISOString(),step,projectId:id,httpStatus:r.status,operation:v.operation??null,error:v.error??null,message:v.message??null};
await writeFile(new URL('./zero-'+step+'.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));if(!r.ok)process.exitCode=1;

import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',id='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='a0e6f8fe-e37e-43fd-9813-166284704c12';
const steps={
 'planning-diagnostic':{path:'/conversations/diagnostics',body:{role:'planning',confirmed:true,context:{kind:'manual-binding',projectId:id}}},
 'associate-components':{path:'/conversations/associate',body:{role:'editing',pageId,threadId:'01a1b06c-522e-75c0-8ecf-cc5be4408fdd',confirmed:true,operationId:'zero-components-association-82304035'}},
 'component-diagnostic':{path:'/conversations/diagnostics',body:{role:'editing',confirmed:true,context:{kind:'manual-binding',projectId:id,pageId}}}
};
const step=process.argv[2],input=steps[step];if(!input)throw Error('只允许本次明确的三个准备步骤');
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
const r=await fetch(origin+'/api/projects/'+id+input.path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input.body)}),v=await r.json();
const result={at:new Date().toISOString(),step,projectId:id,httpStatus:r.status,operation:v.operation??null,error:v.error??null,message:v.message??null};
await writeFile(new URL('./zero-'+step+'.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));if(!r.ok)process.exitCode=1;

import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep,basename} from 'node:path';
import {once} from 'node:events';
import {createEditorServer} from '../../../src/editor/server.js';
import {ProjectService} from '../../../src/editor/project-service.js';
import {fetchTestRoot} from '../../../test-support/test-http.js';

const root=await mkdtemp(join(tmpdir(),'ls-http-phase-')),started=Date.now();let passed=0,failed=0;
assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep)&&basename(root).startsWith('ls-http-phase-'));
try{
 for(let round=1;round<=5;round++){
  for(const phase of ['fallback-fixture-initial-root','candidate-preview-initial-root'])for(let sample=0;sample<10;sample++){
   const service=new ProjectService(join(root,`${round}-${phase}-${sample}`));
   if(phase==='candidate-preview-initial-root')await service.create({name:'隔离首次HTTP阶段',width:512,height:512});
   const server=phase==='fallback-fixture-initial-root'?createEditorServer({root:service.root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(){throw new Error('首次HTTP阶段不应派发');}}}}):createEditorServer({root:service.root,service});
   try{
    server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}`;
    const response=await fetchTestRoot({server,origin,phase,diagnostic:message=>console.log(message)});assert.equal(response.status,200);assert.ok((await response.text()).includes('name="editor-token"'));passed++;
   }catch(error){failed++;if(error.message!=='fetch failed')console.log(JSON.stringify({phase,status:'non-fetch-failure',name:error.name}));}
   finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
  }
  console.log(JSON.stringify({round,passed,failed}));
 }
}finally{await rm(root,{recursive:true,force:true,maxRetries:5});}
console.log(JSON.stringify({kind:'bounded-initial-http-probe',rounds:5,samples:passed+failed,passed,failed,durationMs:Date.now()-started,status:failed?'captured':'not-reproduced'}));
process.exitCode=failed?1:0;

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {currentSessionVisualExecutionInstructions} from '../../src/bridge/queue-transport.js';

const runner=fileURLToPath(new URL('../../src/bridge/visual-return-runner.mjs',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(...args)=>JSON.parse(execFileSync(process.execPath,[runner,...args],{encoding:'utf8',windowsHide:true,stdio:'pipe'}));
async function freezeParameters(directory,parameters){
 const bytes=JSON.stringify(parameters);
 await writeFile(join(directory,'tool-parameters.json'),bytes,{flag:'wx'});
 return hash(bytes);
}

test('固定执行代码把兆级返回一次传入文件，交给独立审核的是原始 PNG',async t=>{
 const root=await mkdtemp(join(tmpdir(),'test-visual-return-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'visual-drafts','capture-1');await mkdir(directory,{recursive:true});
 const parameters={prompt:'冻结参数',transparent_background:false};
 const parametersSha256=await freezeParameters(directory,parameters);
 const instructions=currentSessionVisualExecutionInstructions({context:{parameters,attemptId:'capture-1',storage:{directory,parametersSha256},canvasReview:{}}});
 assert.ok(instructions.some(line=>line.includes('独立审核者')&&line.includes('pngPath')));
 const code=instructions[instructions.indexOf('LAYERSCENE_VISUAL_CAPTURE_CODE')+1];assert.ok(code);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const actual={output:[{'actual/png':`data:image/png;base64,${png.toString('base64')}`}],extra:{untouched:'A'.repeat(4_000_000),nested:['完整保留']}};
 const records=new Map(),reported=[];let stagingPath,calls=0,transfers=0,rendered=0;
 const tools={
  async exec_command({cmd}){
   if(!stagingPath){
    assert.match(cmd,/['"]prepare['"]/);assert.ok(cmd.includes(parametersSha256));
    const ready=run('prepare',directory,parametersSha256);stagingPath=ready.stagingPath;
    return {exit_code:0,output:JSON.stringify(ready)};
   }
   assert.match(cmd,/['"]save['"]/);assert.ok(cmd.includes(stagingPath));
   return {exit_code:0,output:JSON.stringify(run('save',directory,stagingPath))};
  },
  async image_gen__imagegen(input){calls++;assert.equal(JSON.stringify(input),JSON.stringify(parameters));return actual;},
  async apply_patch(patch){
   transfers++;
   const prefix=`*** Begin Patch\n*** Add File: ${stagingPath.replaceAll('\\','/')}\n+`;
   assert.ok(patch.startsWith(prefix));assert.ok(patch.endsWith('\n*** End Patch'));
   await writeFile(stagingPath,patch.slice(prefix.length,-'*** End Patch'.length),{flag:'wx'});
  },
 };
 t.after(async()=>{if(stagingPath)await rm(dirname(stagingPath),{recursive:true,force:true});});
 const execute=()=>runInNewContext(`(async()=>{${code}\n})()`,{tools,ALL_TOOLS:Object.keys(tools).map(name=>({name})),load:key=>records.get(key),store:(key,value)=>records.set(key,value),text:value=>reported.push(structuredClone(value)),generatedImage:value=>{assert.equal(value,actual);rendered++;}});
 await execute();
 await assert.rejects(execute(),/本次调用已开始/);
 assert.deepEqual([calls,transfers,rendered],[1,1,1]);
 const [receipt]=reported;
 assert.deepEqual(receipt.png,{pointer:'/output/0/actual~1png',encoding:'data-url',sha256:hash(png)});
 assert.deepEqual(await readFile(receipt.pngPath),png);
 const raw=await readFile(receipt.rawResultPath);
 assert.deepEqual(JSON.parse(raw),actual);
 assert.equal(receipt.rawResultSha256,hash(raw));
 await assert.rejects(readFile(stagingPath),{code:'ENOENT'});
});

test('保存阻塞时保留同次完整返回，明确字段后补存，拒绝覆盖不同结果',async t=>{
 const root=await mkdtemp(join(tmpdir(),'test-visual-return-recovery-'));
 const directory=join(root,'visual-drafts','capture-2');await mkdir(directory,{recursive:true});
 const parametersSha256=await freezeParameters(directory,{prompt:'冻结参数',transparent_background:false});
 const {stagingPath}=run('prepare',directory,parametersSha256);
 t.after(async()=>{await rm(root,{recursive:true,force:true});await rm(dirname(stagingPath),{recursive:true,force:true});});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const value={actual:png.toString('base64'),alternate:png.toString('base64')};
 const raw=Buffer.from(JSON.stringify(value));
 await writeFile(stagingPath,raw,{flag:'wx'});
 assert.throws(()=>run('save',directory,stagingPath),/指定唯一 PNG 字段/);
 const rawResultPath=join(directory,'raw-result.json');
 assert.deepEqual(await readFile(rawResultPath),raw);
 await assert.rejects(readFile(join(directory,'original.png')),{code:'ENOENT'});
 const receipt=run('save',directory,stagingPath,'/actual','base64');
 assert.deepEqual(await readFile(receipt.pngPath),png);
 assert.deepEqual(run('save',directory,rawResultPath,'/actual','base64'),receipt);
 const changed=run('prepare',directory,parametersSha256);
 t.after(()=>rm(dirname(changed.stagingPath),{recursive:true,force:true}));
 await writeFile(changed.stagingPath,JSON.stringify({...value,late:true}),{flag:'wx'});
 assert.throws(()=>run('save',directory,changed.stagingPath,'/actual','base64'),/拒绝覆盖/);
 assert.deepEqual(await readFile(rawResultPath),raw);
 assert.deepEqual(await readFile(receipt.pngPath),png);
});

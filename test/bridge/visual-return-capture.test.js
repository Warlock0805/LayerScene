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
import {archiveNativeVisualReturn,visualReturnProtocol} from '../../src/editor/visual-return.js';

const runner=fileURLToPath(new URL('../../src/bridge/visual-return-runner.mjs',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(...args)=>JSON.parse(execFileSync(process.execPath,[runner,...args],{encoding:'utf8',windowsHide:true,stdio:'pipe'}));
async function freezeParameters(directory,parameters){
 const bytes=JSON.stringify(parameters);
 await writeFile(join(directory,'tool-parameters.json'),bytes,{flag:'wx'});
 return hash(bytes);
}

test('固定执行代码只读取参数并生图，原 PNG 用于审核且服务原样保存完整返回',async t=>{
 const root=await mkdtemp(join(tmpdir(),'test-visual-return-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'visual-drafts','capture-1');await mkdir(directory,{recursive:true});
 const images=join(root,'generated_images'),native=join(images,'00000000-0000-0000-0000-000000000021');
 await mkdir(native,{recursive:true});
 const path=join(native,'exec-00000000-0000-0000-0000-000000000022.png');
 const rawResultPath=join(directory,'raw-result.json');
 const parameters={prompt:'冻结参数',transparent_background:false};
 const parametersSha256=await freezeParameters(directory,parameters);
 const storage={directory,parametersSha256,rawResultPath,returnProtocol:visualReturnProtocol};
 const instructions=currentSessionVisualExecutionInstructions({context:{parameters,attemptId:'capture-1',storage,canvasReview:{}}});
 assert.ok(instructions.some(line=>line.includes('独立审核者')&&line.includes('png.sha256')));
 const code=instructions[instructions.indexOf('LAYERSCENE_VISUAL_CAPTURE_CODE')+1];assert.ok(code);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await writeFile(path,png,{flag:'wx'});
 const actual={image_url:`data:image/png;base64,${png.toString('base64')}`,output_hint:`Generated images are saved to ${native} as ${path} by default.\n原图留在宿主。`,extra:{nested:['完整保留 🎨']}};
 const records=new Map(),reported=[];let calls=0,commands=0,rendered=0;
 const tools={
  async exec_command({cmd,sandbox_permissions}){
   commands++;assert.equal(sandbox_permissions,undefined);
   assert.match(cmd,/['"]parameters['"]/);assert.ok(cmd.includes(parametersSha256));
   return {exit_code:0,output:JSON.stringify(run('parameters',directory,parametersSha256))};
  },
  async image_gen__imagegen(input){calls++;assert.equal(JSON.stringify(input),JSON.stringify(parameters));return actual;},
 };
 const execute=()=>runInNewContext(`(async()=>{${code}\n})()`,{tools,load:key=>records.get(key),store:(key,value)=>records.set(key,value),text:value=>reported.push(structuredClone(value)),generatedImage:value=>{assert.equal(value,actual);rendered++;}});
 await execute();
 await assert.rejects(execute(),/本次调用已开始/);
 assert.deepEqual([calls,commands,rendered],[1,1,1]);
 const [receipt]=reported;
 assert.deepEqual(receipt.png,{pointer:'/image_url',encoding:'data-url',sha256:hash(png)});
 assert.equal(receipt.pngPath,path);
 assert.equal(receipt.rawResultSha256,hash(JSON.stringify(actual)));
 assert.equal(JSON.parse(receipt.generatedReturn.template).image_url,null);
 await assert.rejects(readFile(receipt.rawResultPath),{code:'ENOENT'});
 await assert.rejects(archiveNativeVisualReturn(storage,{...receipt,rawResultSha256:'0'.repeat(64)},images),/完整工具返回.*摘要不符/);
 await assert.rejects(archiveNativeVisualReturn(storage,{...receipt,png:{...receipt.png,sha256:'0'.repeat(64)}},images),/原始|宿主 PNG/);
 await assert.rejects(archiveNativeVisualReturn(storage,receipt,directory),/生图目录/);
 await assert.rejects(readFile(receipt.rawResultPath),{code:'ENOENT'});
 assert.deepEqual((await archiveNativeVisualReturn(storage,receipt,images)).bytes,png);
 const raw=await readFile(receipt.rawResultPath);
 assert.equal(raw.toString('utf8'),JSON.stringify(actual));
 assert.deepEqual(await readFile(path),png);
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

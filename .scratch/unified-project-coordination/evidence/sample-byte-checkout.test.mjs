import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url)),scope='.scratch/unified-project-coordination/samples';
const git=(cwd,args,input)=>execFileSync('git',['-C',cwd,...args],{input,maxBuffer:16*1024*1024});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>JSON.stringify((function sorted(v){return Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;})(value));

test('core.autocrlf启用时真实Git检出保留冻结样本原字节及确认绑定',async t=>{
 const temporary=await mkdtemp(join(tmpdir(),'ls-sample-checkout-'));t.after(()=>rm(temporary,{recursive:true,force:true,maxRetries:5}));
 const files=git(root,['ls-tree','-rz','--name-only','HEAD','--',scope]).toString('utf8').split('\0').filter(Boolean);assert.ok(files.length);
 git(temporary,['init','--quiet']);git(temporary,['config','core.autocrlf','true']);git(temporary,['config','core.safecrlf','false']);
 const attributes=await readFile(join(root,'.gitattributes'));await writeFile(join(temporary,'.gitattributes'),attributes);
 const add=(path,bytes)=>{const blob=git(temporary,['hash-object','-w','--stdin'],bytes).toString('utf8').trim();git(temporary,['update-index','--add','--cacheinfo','100644',blob,path]);};
 add('.gitattributes',attributes);const originals=new Map();for(const file of files){const bytes=git(root,['show',`HEAD:${file}`]);originals.set(file,bytes);add(file,bytes);}
 const checkout=join(temporary,'checkout');await mkdir(checkout);git(temporary,['checkout-index','--all','--force',`--prefix=${checkout.replaceAll('\\','/')}/`]);
 const actual=new Map(),changed=[];for(const file of files){const bytes=await readFile(join(checkout,file));actual.set(file,bytes);if(!bytes.equals(originals.get(file)))changed.push({file,blobSha256:sha(originals.get(file)),checkoutSha256:sha(bytes)});}
 t.diagnostic(JSON.stringify({sampleFiles:files.length,changedFiles:changed}));assert.deepEqual(changed,[],'Git检出必须逐字节保留已冻结样本');
 let receipts=0,bindings=0;
 for(const file of files.filter(f=>f.endsWith('/confirmation-receipt.json'))){
  const receipt=JSON.parse(actual.get(file)),{receipt_sha256,...unsigned}=receipt;assert.equal(sha(canonical(unsigned)),receipt_sha256,`${file} 原回执摘要`);assert.equal(sha(canonical(receipt.entries)),receipt.batch_scope_sha256,`${file} 原批次摘要`);receipts++;
  for(const entry of receipt.entries){const path=entry.component_list_path.replaceAll('\\','/'),index=path.indexOf(scope+'/');assert.ok(index>=0,'回执清单须属于冻结样本目录');const relative=path.slice(index);assert.equal(sha(actual.get(relative)),entry.component_list_sha256,relative+' 原清单绑定');bindings++;}
 }
 assert.equal(receipts,3);assert.equal(bindings,5);t.diagnostic(JSON.stringify({byteIdenticalFiles:files.length,verifiedReceipts:receipts,verifiedListBindings:bindings,sourceHead:git(root,['rev-parse','HEAD']).toString('utf8').trim()}));
});

import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const paths=execFileSync('git',['ls-files','--','.scratch/unified-project-coordination/evidence/alpha-single-runtime/','.scratch/unified-project-coordination/evidence/07-alpha-single-*.json'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean),files=[];
for(const path of paths){const original=await readFile(path),indexed=execFileSync('git',['show',':'+path],{maxBuffer:16*1024*1024});assert.equal(sha(indexed),sha(original),path);files.push({path,sha256:sha(original),bytes:original.length});}
const result={verifiedAt:new Date().toISOString(),files,verifiedFileCount:files.length,indexMatchesOriginalBytes:true,scope:'核对本期Git暂存证据与原文件逐字节一致；仅固定原字节属性，不修改运行材料、冻结批准、原返回或PNG'};
await writeFile(new URL('../evidence/07-alpha-single-evidence-bytes-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({files:files.length,indexMatchesOriginalBytes:true}));

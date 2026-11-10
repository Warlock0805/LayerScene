import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const label=process.argv[2]??'';if(!['','final-regression'].includes(label))throw Error('回归输出标签无效');
const root=resolve('.'),out=resolve('.scratch/open-tasks-20261110',label);
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function sourceDigest(){
 const files=git('ls-files','--','src','public','plugins','resources','test','package.json').split(/\r?\n/).filter(Boolean);
 const entries=[];for(const file of files)entries.push([file,hash(await readFile(file))]);
 return {fileCount:entries.length,sha256:hash(JSON.stringify(entries))};
}
async function tests(directory){const result=[];for(const entry of await readdir(directory,{withFileTypes:true})){const path=join(directory,entry.name);if(entry.isDirectory())result.push(...await tests(path));else if(entry.name.endsWith('.test.js'))result.push(path);}return result.sort();}
await mkdir(out,{recursive:true});try{await readFile(join(out,'full-regression.log'));throw Error('已有回归日志，停止覆盖原记录');}catch(error){if(error.code!=='ENOENT')throw error;}const temporary=join(out,'full-regression-tmp');await mkdir(temporary,{recursive:true});
const files=await tests('test'),startedAt=new Date().toISOString(),sourceCommit=git('rev-parse','HEAD'),source=await sourceDigest();
const start={sourceCommit,startedAt,fileCount:files.length,concurrency:4,source,files};
await writeFile(join(out,'full-regression-start.json'),JSON.stringify(start,null,2)+'\n');
const logPath=join(out,'full-regression.log'),log=createWriteStream(logPath,{flags:'wx'});let tail='';
const child=spawn(process.execPath,['--test','--test-concurrency=4','--test-reporter=tap',...files],{cwd:root,env:{...process.env,TEMP:temporary,TMP:temporary},windowsHide:true,stdio:['ignore','pipe','pipe']});
for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{log.write(data);tail=(tail+data.toString()).slice(-12000);});
const exitCode=await new Promise((accept,reject)=>{child.once('error',reject);child.once('close',code=>accept(code));});
await new Promise(accept=>log.end(accept));
const finalCommit=git('rev-parse','HEAD'),finalSource=await sourceDigest(),endedAt=new Date().toISOString();
const result={...start,finalCommit,endedAt,elapsedMs:Date.parse(endedAt)-Date.parse(startedAt),exitCode,headUnchanged:finalCommit===sourceCommit,sourceUnchanged:JSON.stringify(source)===JSON.stringify(finalSource),finalSource,logSha256:hash(await readFile(logPath)),summary:tail.split(/\r?\n/).slice(-35)};
await writeFile(join(out,'full-regression-result.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));process.exitCode=exitCode??1;

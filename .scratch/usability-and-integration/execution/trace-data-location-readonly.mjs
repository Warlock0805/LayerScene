import * as filesystem from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve,isAbsolute,dirname} from 'node:path';
import {ProjectError} from '../../../src/editor/project-service.js';
import {pendingResourceWork} from '../../../src/editor/resource-presence.js';

const [dataRoot,privateDirectory,revision]=process.argv.slice(2);
if(!dataRoot||!privateDirectory||![dataRoot,privateDirectory].every(isAbsolute)||revision&&!/^[a-f0-9]{7,40}$/.test(revision))throw new Error('需要明确的数据根、私有目录绝对路径及可选提交编号');
const source=revision?execFileSync('git',['show',`${revision}:src/editor/data-location.js`],{encoding:'utf8'}):await filesystem.readFile(new URL('../../../src/editor/data-location.js',import.meta.url),'utf8');
// 只提取原门禁及其只读依赖，避免启动数据目录配置或任何服务。
const prelude=source.slice(source.indexOf('const fail='),source.indexOf('async function inspectDirectory'));
const guards=source.slice(source.indexOf('async function inspectDirectory'),source.indexOf('const markerName='));
const links=source.slice(source.indexOf('async function noLinks'),source.indexOf('async function snapshot'));
const assertSafe=Function('join','resolve','isAbsolute','dirname','ProjectError','pendingResourceWork',prelude+guards+links+'\nreturn assertSafe;')(join,resolve,isAbsolute,dirname,ProjectError,pendingResourceWork);
const fs=Object.fromEntries(['readFile','readdir','realpath','stat','lstat'].map(name=>[name,filesystem[name]]));
const results=[];
for(const [scope,directory,privateRoot,receiptRoots]of [['source-private',null,privateDirectory,[dataRoot]],['target-data',dataRoot,undefined,[]]]){
 try{await assertSafe(fs,directory,undefined,privateRoot,receiptRoots);results.push({scope,status:'safe'});}
 catch(error){results.push({scope,status:'blocked',message:error.message});}
}
console.log(JSON.stringify({source:revision??'working-tree',dataRoot,privateDirectory,results},null,2));
if(results.some(row=>row.status==='blocked'))process.exitCode=1;

import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root='E:/LayerScene',base=root+'/.scratch/open-tasks-20261110/',cache='C:/Users/Administrator/.codex/plugins/cache/layerscene-local/layerscene/0.1.2';
const hash=b=>createHash('sha256').update(b).digest('hex'),git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
git('merge-base','--is-ancestor','57da6bcc89ed5f54bb0e12f50870582f6ddd210a','HEAD');
const scope=await readFile(cache+'/scope.json');if(hash(scope)!=='e722e8e219da7cba8d323d05a40c2347509dab04ac4369848320d2395cfa4e4d')throw Error('scope变化，停止覆盖');
const manifest=JSON.parse(await readFile(cache+'/plugin.json','utf8'));if(manifest.version!=='0.1.2'||manifest.name!=='layerscene')throw Error('安装对象不符');
const changes=[];
for(const name of ['server.mjs','entry.html']){
 const old=await readFile(cache+'/'+name),previous=execFileSync('git',['show','2d9c3478:plugins/layerscene/'+name],{cwd:root});
 if(old.toString('utf8').replaceAll('\r\n','\n')!==previous.toString('utf8').replaceAll('\r\n','\n'))throw Error('已安装文件与本轮基线不符，保留并停止：'+name);
 const source=await readFile(root+'/plugins/layerscene/'+name),backup=base+'plugin-012-'+(name==='server.mjs'?'server-before-candidate-state.mjs':'entry-before-candidate-state.html');
 await writeFile(backup,old,{flag:'wx'});changes.push({name,source,backup,oldSha256:hash(old),newSha256:hash(source)});
}
for(const change of changes){await writeFile(cache+'/'+change.name,change.source);if(hash(await readFile(cache+'/'+change.name))!==change.newSha256)throw Error('安装同步摘要不符：'+change.name);}
if(!scope.equals(await readFile(cache+'/scope.json')))throw Error('scope意外变化');
const result={at:new Date().toISOString(),version:'0.1.2',gitHead:git('rev-parse','HEAD'),scopeSha256:hash(scope),scopeUnchanged:true,changes:changes.map(({source,...entry})=>entry),nativeHostLoaded:false,livePanelVerified:false};
await writeFile(base+'plugin-012-candidate-state-install.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));

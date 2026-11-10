import {readFile,writeFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const base='.scratch/open-tasks-20261110',stateFile=base+'/task-state.json';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const state=JSON.parse(await readFile(stateFile,'utf8'));
const completed=[];
for(const ticket of state.tickets){
 const done=/\*\*Resolution:\*\* completed/.test(await readFile(ticket.path,'utf8'));
 if(done){ticket.state='completed';completed.push(ticket.id);}
 else if(ticket.branch&&ticket.merged&&ticket.state!=='in-revalidation')ticket.state='merged-awaiting-applicable-acceptance';
}
for(const ticket of state.tickets)if(!ticket.branch&&ticket.state!=='completed')ticket.state=ticket.blockedBy.every(id=>completed.includes(id))?'ready':'waiting-dependencies';
Object.assign(state,{updatedAt:new Date().toISOString(),productSource:'3c19afad9c88a7c5e0dc433562736d7a8fc733ba',completedThisScope:completed,openThisScope:state.tickets.filter(t=>t.state!=='completed').map(t=>t.id),executable:state.tickets.filter(t=>t.state!=='completed'&&t.blockedBy.every(id=>completed.includes(id))).map(t=>t.id)});
await writeFile(stateFile,JSON.stringify(state,null,2)+'\n');
const protectedFiles=[['.scratch/workflow-reliability/current-session-plan.md','6a7b8e039e706cfda94c7689b1c38c88af097809fdb8ca452858b85cf44fd853'],['.scratch/workflow-reliability/execution/reward-current-state.json','db296a51e6a143133b93e8c677bd7dafcff9d96d6fb69d9a00cfd6eaf7957d2b']];
for(const [path,expected]of protectedFiles)if(createHash('sha256').update(await readFile(path)).digest('hex')!==expected)throw Error('原用户文件已变化，停止提交：'+path);
const files=[];
for(const entry of await readdir(base,{withFileTypes:true})){
 if(!entry.isFile()||entry.name==='candidate-connection-state-01.json')continue;
 const path=base+'/'+entry.name;if((await stat(path)).size<=1024*1024)files.push(path);
}
for(const id of ['P02','P04','P05','P06','P07','P09','P13']){
 files.push(state.tickets.find(t=>t.id===id).path);
 files.push('.scratch/portable-codex-connection/evidence/20261110-'+(id==='P09'?'p09':id)+'-acceptance.md');
}
const manifest={at:new Date().toISOString(),files:files.sort(),protectedUserFilesUnchanged:true,completed,ready:state.tickets.filter(t=>t.state==='ready').map(t=>t.id)};
await writeFile(base+'/checkpoint-files.json',JSON.stringify(manifest,null,2)+'\n');files.push(base+'/checkpoint-files.json');
git('add','-f','--',...files);
const staged=git('diff','--cached','--name-only').split(/\r?\n/).filter(Boolean);
if(staged.some(path=>!files.includes(path)))throw Error('暂存区含授权清单之外文件，停止提交');
git('diff','--cached','--check');
console.log(JSON.stringify({completed,ready:manifest.ready,stagedCount:staged.length,protectedUserFilesUnchanged:true}));

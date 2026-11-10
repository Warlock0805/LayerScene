import {execFileSync} from 'node:child_process';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
const root=resolve('E:/LayerScene'),base=resolve(root,'.scratch/worktrees'),git=(args,cwd=root)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const original=JSON.parse(await readFile('.scratch/open-tasks-20261110/historical-worktree-protection.json','utf8'));
for(const item of original.worktrees)if(git(['rev-parse','HEAD'],item.path)!==item.head)throw Error('历史工作树HEAD变化，停止清理');
const entries=[];
for(const name of ['ot-u02-state-view-fix-20261110','ot-candidate-state-review-fix-20261110','ot-p12-original-handoff-20261111','ot-p12-handoff-review-fix-20261111']){
 const path=await realpath(resolve(base,name)),inside=relative(base,path);
 if(inside!==name||!inside||inside.startsWith('..')||isAbsolute(inside))throw Error('解析目录超出本轮明确工作树');
 const status=git(['status','--porcelain=v1','--untracked-files=all','--ignored=matching'],path),head=git(['rev-parse','HEAD'],path);
 if(status){entries.push({path,head,status:'retained-local-files',statusLines:status.split(/\r?\n/).length});continue;}
 try{git(['merge-base','--is-ancestor',head,'HEAD']);}catch{entries.push({path,head,status:'retained-unmerged'});continue;}
 git(['worktree','remove',path]);entries.push({path,head,status:'removed-clean-merged'});
}
for(const item of original.worktrees)if(git(['rev-parse','HEAD'],item.path)!==item.head)throw Error('历史工作树HEAD变化');
const result={at:new Date().toISOString(),forceUsed:false,originalHistoricalWorktreesUnchanged:true,historicalCount:original.count,entries};
await writeFile('.scratch/open-tasks-20261110/worktree-cleanup-handoff.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));

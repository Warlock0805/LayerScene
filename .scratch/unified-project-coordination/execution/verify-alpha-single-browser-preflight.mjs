import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const evidence=new URL('../evidence/',import.meta.url),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=[];
for(const name of ['07-alpha-single-browser-upgrade-save.json','07-alpha-single-browser-approve.json','07-alpha-single-browser-start.json']){
 const bytes=await readFile(new URL(name,evidence)),document=JSON.parse(bytes),r=document.normalized_result;
 assert.equal(r.completeness.status,'complete');assert(r.steps.every(s=>s.status==='completed'));assert(!r.events.items.some(item=>item.kind==='page-error'));
 const screenshots=[];
 for(const step of r.steps){const v=step.artifacts?.screenshot?.value;if(!v?.savedFile)continue;const screenshot=await readFile(v.savedFile);assert.equal(sha(screenshot),v.sha256);screenshots.push({path:v.savedFile,sha256:v.sha256});}
 const posts=r.events.items.filter(item=>item.kind==='request'&&item.method==='POST'&&/\/alpha-single\/(proposal|approve|start)$/.test(item.url?.url??'')).map(item=>({url:item.url.url,transactionId:item.transaction_id}));
 for(const post of posts)assert(r.events.items.some(item=>item.kind==='response'&&item.transaction_id===post.transactionId&&item.status===200));
 if(name.includes('-approve.json'))assert.deepEqual(posts.map(p=>new URL(p.url).pathname.split('/').at(-1)),['proposal','approve']);
 if(name.includes('-start.json'))assert.deepEqual(posts.map(p=>new URL(p.url).pathname.split('/').at(-1)),['start']);
 files.push({path:name,sha256:sha(bytes),evidenceId:document.evidence_id,completedSteps:r.steps.length,completeness:r.completeness.status,pageErrors:0,screenshots,posts});
}
const approved=JSON.parse(await readFile(new URL('07-alpha-single-state-approved.json',evidence),'utf8')),started=JSON.parse(await readFile(new URL('07-alpha-single-state-started.json',evidence),'utf8'));
assert.equal(approved.approvals.length,1);assert.equal(approved.tasks.length,0);assert.equal(started.tasks.length,1);assert.equal(started.tasks[0].workPermits.length,0);assert.equal(Object.keys(started.images[0].owner).length,0);
assert.equal(started.proposals[0].originalBudget.used,6);assert.equal(started.approvals[0].maxCalls,1);assert.equal(started.tasks[0].predecessor.lineageCallLimit,7);
const result={observedAt:new Date().toISOString(),files,requestId:started.tasks[0].requestId,taskId:started.tasks[0].id,approvalOnlyBeforeExplicitStart:true,uniqueTaskAtStart:true,imageCallsAtStart:0,historicalCalls:6,newCallLimit:1,lineageCallLimit:7,scope:'对既有真实浏览器及服务快照只读复核；不重复按钮操作或调用图片'};
await writeFile(new URL('07-alpha-single-browser-preflight-verification.json',evidence),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({files:files.length,completedSteps:files.map(f=>f.completedSteps),pageErrors:0,uniqueTaskAtStart:true,imageCallsAtStart:0}));

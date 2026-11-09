import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const evidence=new URL('../evidence/',import.meta.url),sha=bytes=>createHash('sha256').update(bytes).digest('hex'),files=[];
const expected={
 'assembly-upgrade-save':{},
 'assembly-adopt':{'apply-assembly':2},
 'layout-review':{'review-assembly':1},
 'export':{'prepare-export':1,'finish-export':1},
 'reopen':{}
};
for(const [label,counts] of Object.entries(expected)){
 const name=`07-alpha-single-browser-${label}.json`,bytes=await readFile(new URL(name,evidence)),document=JSON.parse(bytes),r=document.normalized_result;
 assert.equal(r.completeness.status,'complete',name);assert(r.steps.every(step=>step.status==='completed'),name);assert(!r.events.items.some(item=>item.kind==='page-error'),name);
 const screenshots=[];for(const step of r.steps){const value=step.artifacts?.screenshot?.value;if(!value?.savedFile)continue;assert.equal(sha(await readFile(value.savedFile)),value.sha256);screenshots.push({path:value.savedFile,sha256:value.sha256});}assert(screenshots.length>0,name);
 const posts=r.events.items.filter(item=>item.kind==='request'&&item.method==='POST').map(item=>({path:new URL(item.url.url).pathname,transactionId:item.transaction_id}));
 assert(!posts.some(post=>/\/(alpha-single|alpha-intermediate|fallback-successor)\/(start|approve|proposal)$/.test(post.path)),name);
 for(const [endpoint,count] of Object.entries(counts)){
  const calls=posts.filter(post=>post.path.endsWith('/'+endpoint));assert.equal(calls.length,count,`${name}:${endpoint}`);
  for(const call of calls)assert(r.events.items.some(item=>item.kind==='response'&&item.transaction_id===call.transactionId&&item.status===200),`${name}:${endpoint}`);
 }
 files.push({path:name,sha256:sha(bytes),evidenceId:document.evidence_id,completedSteps:r.steps.length,completeness:r.completeness.status,pageErrors:0,screenshots,verifiedPostCounts:counts});
}
const result={verifiedAt:new Date().toISOString(),browser:'真实Chrome自动化，临时浏览器配置与固定产品地址4325',files,newImageCallsByVerification:0,scope:'只读核对原浏览器记录及截图原字节；采用同一计划两次、整屏待调整审核、真实导出及独立冷重开均成功，不重放操作'};
await writeFile(new URL('07-alpha-single-browser-final-verification.json',evidence),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({files:files.length,steps:files.map(file=>file.completedSteps),pageErrors:0,applyPosts:2,reviewPosts:1,exportCompleted:true}));

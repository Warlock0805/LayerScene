import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {visualPageState} from '../../src/editor/page-state.js';
const phase=process.argv[2];if(!['before-reopen','after-reopen'].includes(phase))throw Error('需要精确核对阶段');
const base='.scratch/open-tasks-20261110/',id='e2e1d413-038c-4da4-9fc6-e782176b4e81',directory='.runtime/editor-projects/'+id,sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourceBytes=await readFile('.runtime/editor-projects/4097515c-3aca-4862-b3d5-45cd7a7c2ddf/project.json'),source=JSON.parse(sourceBytes),bytes=await readFile(directory+'/project.json'),project=JSON.parse(bytes);
const pages=project.pages.map(page=>{const state=visualPageState(project,page.id),input=state.input;return {id:page.id,name:page.name,width:page.width,height:page.height,instanceIds:page.instances.map(instance=>instance.id),input:input?{digest:input.digest,functions:input.functions,visualRequirements:input.visualRequirements,creationControls:input.creationControls,structureReference:input.structureReference?{id:input.structureReference.id,sha256:input.structureReference.sha256,width:input.structureReference.width,height:input.structureReference.height}:null,detailTarget:input.detailTarget??null,preservation:input.preservation?{rules:input.preservation.rules,region:input.preservation.region}:null}:null,applicableApprovalIds:state.approvals.filter(approval=>approval.inputDigest===input?.digest&&approval.input?.pageId===page.id).map(approval=>approval.id),attemptIds:state.attempts.map(attempt=>attempt.id),requestIds:state.requests.map(request=>request.requestId),candidateIds:state.candidates.map(candidate=>candidate.id)};});
const layout=pages.find(page=>page.name==='布局调整 · 零图片现场'),restyle=pages.find(page=>page.name==='截图换风格 · 零图片现场'),detail=pages.find(page=>page.id==='f61d7d5f-4e3c-434d-8df2-99c2fb716ab6'),text=pages.find(page=>page.id==='58b561b8-35f6-4bbe-ad4a-0075b9aff35c');
const ids=(values,key)=>values.map(value=>value[key]),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameHistory=['approvals','attempts','requests','candidates'].map(key=>({key,unchangedIds:equal(ids(source.visualDrafts[key]??[],key==='requests'?'requestId':'id'),ids(project.visualDrafts[key]??[],key==='requests'?'requestId':'id'))}));
const target=project.pages.find(page=>page.id==='25af3006-165a-48b0-ac11-36e55a8f1792').instances.find(instance=>instance.id==='3cdcb2b5-f86a-4303-bd92-532449c91bd6'),sourceTarget=source.pages.find(page=>page.id==='25af3006-165a-48b0-ac11-36e55a8f1792').instances.find(instance=>instance.id===target.id);
const revisionProposals=(project.componentGeneration?.revisionProposals??[]).filter(proposal=>proposal.instanceId===target.id),revisionApprovals=project.componentGeneration?.revisionApprovals??[];
const assetBytes=await readFile(directory+'/assets/a78e25e2-03d7-438c-9a22-8cc4bb9e117b.png'),candidateBytes=await readFile(directory+'/visual-drafts/69db99f9-132f-4306-ae1f-ba30354fcfd2/original.png');
const checks={
 sourceQAUnchanged:sha(sourceBytes)==='63ae2f3f287d6ec3254bbf0ae781d619e439085d42b8aba39da143a877a785c5',
 originalFivePagesUnchanged:source.pages.every(page=>equal(page,project.pages.find(item=>item.id===page.id))),
 noCurrentCodexBinding:!project.conversationBindings.codexProject&&!project.conversationBindings.planning.current&&!project.conversationBindings.editing.current,
 layoutSourceMatches:layout.input.structureReference.sha256==='e7dc6515637c6ae1173b21add9f06816339fd8bb12904d1166eaa27a050574c9',
 layoutControlsMatch:layout.input.creationControls.style==='preserve'&&layout.input.creationControls.layout==='change',
 restyleControlsMatch:restyle.input.creationControls.style==='change'&&restyle.input.creationControls.layout==='preserve',
 detailSourceMatches:detail.input.detailTarget.source.id==='69db99f9-132f-4306-ae1f-ba30354fcfd2'&&detail.input.detailTarget.source.sha256==='be469ee2e97bda0cdbe442cf0a859d4d9dec4476ea1305654b7c17fa31bbd6cd',
 detailRegionMatches:equal(detail.input.detailTarget.region,{x:131,y:850,width:130,height:81}),
 textHasNoSource:text.width===512&&text.height===512&&!text.input.structureReference&&text.input.visualRequirements.includes('奖励展示'),
 newInputsUnapproved:[layout,restyle,detail,text].every(page=>!page.applicableApprovalIds.length),
 visualHistoryIdsUnchanged:sameHistory.every(item=>item.unchangedIds),
 instanceGeometryAndVersionUnchanged:equal(target,sourceTarget),
 candidateFileUnchanged:sha(candidateBytes)==='be469ee2e97bda0cdbe442cf0a859d4d9dec4476ea1305654b7c17fa31bbd6cd',
 buttonFileUnchanged:sha(assetBytes)==='1a4abac87f1142a9c694fc338ac7e65dfd539a29a528002fe4c1df9a538f6c5e',
 revisionApprovalsUnchanged:equal(ids(revisionApprovals,'id'),ids(source.componentGeneration?.revisionApprovals??[],'id'))
};
const result={at:new Date().toISOString(),phase,projectId:id,revision:project.revision,projectFileSha256:sha(bytes),checks,pages:[layout,restyle,detail,text],visualHistory:sameHistory,instance:{pageId:'25af3006-165a-48b0-ac11-36e55a8f1792',target,revisionProposalIds:revisionProposals.map(proposal=>proposal.id),revisionApprovalIds:revisionApprovals.map(approval=>approval.id)},newExternalOperations:{newMainChats:0,identityDeliveries:0,diagnosticDeliveries:0,businessRequests:0,imageCalls:0},qualification:'真实浏览器仅保存输入和准备未批准局部范围；保留的历史请求/候选不计为新业务，不证明宿主或图片质量'};
if(phase==='after-reopen'){const before=JSON.parse(await readFile(base+'canvas-local-before-reopen.json','utf8'));result.savedBytesUnchanged=before.projectFileSha256===result.projectFileSha256;checks.savedBytesUnchanged=result.savedBytesUnchanged;}
await writeFile(base+'canvas-local-'+phase+'.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({at:result.at,phase,id,revision:result.revision,checks,revisionProposalIds:result.instance.revisionProposalIds}));
if(Object.values(checks).some(value=>!value))process.exitCode=1;

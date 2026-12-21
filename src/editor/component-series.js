import {canvasWorkflowVersion,stateWorkflowVersion} from './component-runtime.js';
import {controlIssue} from './instance-presentation.js';
import {stableId} from './batch-workbench-layout.js';
import {instanceIssue} from './component-observations.js';
import {relative} from 'node:path';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('./component-series.py',import.meta.url));

// 500 张图的本机绝对路径可能超过系统命令行长度。只从已校验的工作流载入脚本。
export async function componentSeries(service,root,items,validate=false){
 const python=await service.workflowRuntime.imagePython();
 return new Promise((resolve,reject)=>{
  const child=execFile(python,['-I','-B','-X','utf8',script,root],{windowsHide:true,timeout:35000,maxBuffer:4*1024*1024},
   (error,out,err)=>{
    if(!error){try{return resolve(JSON.parse(out));}catch{}}
    reject(service.editError('组件系列校验失败，'+(err.trim()||'请核对随附组件规则及 Python。'),409));
   });
  child.stdin.on('error',()=>{}); // 解释器提前退出时由执行回调报告错误。
  child.stdin.end(JSON.stringify({paths:items.map(item=>item.filePath),lists:validate?items.map(item=>item.list.filePath):undefined}));
 });
}

const dimensions=['subject','color','material','fixedText','decoration','state'];
const detail=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=1000;
export function reviewSeries(service,item,prior,values,result,scope){
 const fail=message=>{throw service.editError(message,409);};
 if(!Array.isArray(values)||!values.length||values.length>400)fail('请补充系列成员的外观和状态对照。');
 const current=[canvasWorkflowVersion,stateWorkflowVersion].includes(item.analysisTarget.workflowVersion);
 const seen=new Set(),known=new Map();
 for(const page of prior){
  for(const entry of page.list.seriesReview??[]){
   if(entry.kind==='shared')continue;
   const source={pageId:page.pageId,sourceVersionId:page.source.id,revisionId:page.list.id,listSha256:page.list.listSha256,
    ...(current?{sourceSha256:page.source.sha256,observationVersion:page.list.observationVersion??0}:{}),
    requestId:page.list.chatRequestId,componentId:entry.componentId,name:page.name,englishName:entry.englishName};
   const original=page.list.rows.find(row=>row.id===entry.componentId&&row.englishName===entry.englishName);
   if(!original)fail(page.name+' '+entry.componentId+' 已变化，请重新核对系列。');
   known.set(entry.englishName,{...entry,source,componentName:original.name,original,observation:page.list.observations.find(o=>o.componentId===original.id)});
  }
 }
 const review=values.map(value=>{
  const key=value?.englishName,row=result.rows.find(row=>row.englishName===key);
  if(!detail(key)||seen.has(key)||dimensions.some(k=>!detail(value[k])))fail((key??'')+' 系列成员缺项或重复，请逐项核对。');
  seen.add(key);
  const entry=Object.fromEntries(['englishName',...dimensions].map(k=>[k,value[k]]));
  const same=other=>dimensions.every(k=>entry[k]===other[k]);
  const ref=known.get(key);
  const gray=current&&Array.isArray(value.instanceDetails)&&value.instanceDetails.some(d=>d?.presentation?.grayscale>0);
  const matches=old=>same(old)||gray&&dimensions.every(k=>k==='state'||entry[k]===old[k]);
  if(row){
   const similar=[...known.values()].filter(old=>old.subject===entry.subject);
   const equal=similar.find(matches);
   if(ref||equal)fail(row.id+' '+key+' 与 '+(ref??equal).source.name+' 的 '+(ref??equal).englishName+' 重复，请核对共用项或状态变化。');
   const base=similar[0];
   return {...entry,componentId:row.id,kind:base?'changed':'new',...(base?{source:base.source}:{})};
  }
  if(!ref||!matches(ref))fail(key+' 没有外观和状态相同的前图成员，请将变化项独立列入本图清单。');
  const excluded=[key,ref.componentName].some(name=>scope.target?.exclude.includes(name)||
   scope.excluded?.some(row=>row.englishName===name||row.name===name));
  if(scope.target?.layer&&scope.target.layer!==value.layer||excluded)
   fail(key+' 超出指定层或属于排除项。');
  const {referenceBBox,repeatBoxes=[],evidence,question}=value;
  const {layer,z,instanceDetails}=value;
  if(z!==undefined&&(!Number.isInteger(z)||Math.abs(z)>10000))fail(key+' 层序无效。');
  if(!current&&(instanceDetails||z!==undefined))fail(key+' 请使用支持实例状态的系列工作流。');
  if(!detail(evidence)||question!==undefined&&!detail(question))fail(key+' 缺少本图位置依据或疑问无效。');
  const componentId='S-'+key;
  const extras=current?{componentId,definition:{...ref.original,id:componentId},includes:ref.observation?.includes,excludes:ref.observation?.excludes,
   ...(layer?{layer}:{}),...(z!==undefined?{z}:{}),...(instanceDetails?{instanceDetails}:{})}:{};
  return {...entry,kind:'shared',source:ref.source,referenceBBox,repeatBoxes,evidence,...extras,...(question?{question}:{})};
 });
 const shared=review.filter(v=>v.kind==='shared');
 const rows=[...result.rows,...shared.map(v=>v.definition).filter(Boolean)],observations=[...result.observations,...shared];
 for(const v of shared){
  const issue=instanceIssue({...v,componentId:v.componentId??v.englishName},item.source,rows,observations);
  if(issue)fail(issue);
  for(const [i,d] of (v.instanceDetails??[]).entries()){
   if(d.progress)fail(v.englishName+' 请单独核对进度填充。');
   d.placementId??=stableId(item.analysisTarget.requestId,v.componentId,i?[...v.repeatBoxes[i-1]]:v.referenceBBox);
  }
 }
 const conflict=controlIssue([...observations.flatMap(o=>o.instanceDetails??[]),...result.ordinaryTexts]);
 if(conflict)fail(conflict);
 const missing=result.rows.find(row=>!seen.has(row.englishName));
 if(missing)fail(missing.id+' 缺少系列核对。');
 return review;
}

export async function validateSeries(service,root,items){
 const verified=await componentSeries(service,root,items,true);
 for(const [index,item] of items.entries()){
  const stats=verified[index];
  if(!stats||relative(item.filePath,stats.source_path)||relative(item.list.filePath,stats.component_list_path)||
    stats.sha256!==item.list.listSha256||stats.list_row_count!==item.list.rows.length)
   throw service.editError(item.name+' 的原图、权威清单或行数发生变化，请重新核对。',409);
  item.componentCount=stats.expanded_component_count;
  for(const {source} of item.list.seriesReview??[]){
   if(!source)continue;
   const original=items.find(page=>page.seriesId===item.seriesId&&page.pageId===source.pageId&&page.source.id===source.sourceVersionId);
   if(!original||original.seriesIndex>=item.seriesIndex||original.list.id!==source.revisionId||
      original.list.listSha256!==source.listSha256||original.list.chatRequestId!==source.requestId||
      source.sourceSha256&&(source.sourceSha256!==original.source.sha256||source.observationVersion!==(original.list.observationVersion??0)))
    throw service.editError(item.name+' 引用的 '+source.name+' '+source.componentId+' 已变化，请重新核对。',409);
  }
 }
}

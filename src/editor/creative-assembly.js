import {trimMode} from './png-alpha-bounds.js';
import {randomUUID} from 'node:crypto';
import {isProgressFill} from './progress-fill.js';
import {digest} from './reference-planning.js';
import {componentScope} from './creative-component-plan.js';
import {creativeSkip} from '../../public/editor/creative-scope.js';
import {activeComponentPlan} from './canvas-component-observation.js';

// 预览和确认均从识别回执、当前清单和可用原件重新计算。生成权限只覆盖本次缺件。
export function assemblyPreview(project,scope,source,bad){
 const {batchId,stage}=source.scope;
 if(stage!=='observe'||source.cancelled||source.paused)bad('请先完成识别批次。');
 const existing=scope.batches.find(b=>b.assemblyOf===batchId&&!b.cancelled);
 if(existing)return {existing:existing.batchId};
 const rows=[],skips=[];
 for(const item of source.scope.items){
  const step=source.progress[item.pageId],page=scope.pages.find(p=>p.pageId===item.pageId);
  if(['waiting','running'].includes(step.state))bad('请先完成组件识别，再核对制作预算。');
  const list=page?.list,entry=project.canvasComponentLists?.find(l=>l.id===list?.id);
  let reason=step.state!=='completed'?'识别未通过':!page?'界面已变化':page.issue||creativeSkip(page,'assemble');
  if(!reason&&(page.source.versionId!==item.source.versionId||page.source.sha256!==item.source.sha256||
     !entry||step.list?.id!==list.id||step.list.sha256!==list.sha256||step.list.observationVersion!==list.observationVersion))
   reason='图版或识别清单已变化，请核对最新版本';
  if(!reason){
   const missing=entry.rows.find(r=>{
    const position=entry.observations.find(o=>o.componentId===r.id);
    return !position?.evidence||position.question&&isProgressFill(r,position)||!position.includes||!position.excludes||!['透明PNG','单图'].includes(r.outputType);
   });
   if(list.review.length&&!list.newCount&&!list.reuseSources.length)reason=list.review[0];
   else if(missing)reason=missing.id+' 位置、边界或输出类型待核对';
   else if(source.scope.workflows.incremental&&!activeComponentPlan(entry))reason='增量识别依据待核对';
  }
  if(reason)skips.push({name:item.name,reason});
  else rows.push({...page,fixes:activeComponentPlan(entry)?.fixes??[]});
 }
 // 无可用来源的复用件不能改按新件收费。向下游传递阻断，其他页面继续。
 let changed;
 do{
  changed=false;
  for(const row of [...rows]){
   const missing=row.list.reuseSources.find(ref=>{
    const donor=scope.pages.find(p=>p.pageId===ref.pageId);
    return !donor?.list||donor.issue||donor.style?.digest!==row.style?.digest||
     donor.list.id!==ref.revisionId||donor.list.sha256!==ref.sha256||donor.list.observationVersion!==ref.observationVersion||
     donor.source.versionId!==ref.sourceVersionId||ref.sourceSha256&&ref.sourceSha256!==donor.source.sha256||donor.list.pending.includes(ref.sourceId)&&!rows.some(p=>p.pageId===ref.pageId);
   });
   if(missing&&!row.list.newCount){
    skips.push({name:row.name,reason:'共用组件来源未就绪'});
    rows.splice(rows.indexOf(row),1);changed=true;
   }
  }
 }while(changed);
 componentScope(rows,scope.pages,null,bad,'assemble');
 const details=rows.map(p=>({pageId:p.pageId,name:p.name,available:p.qualified,reuse:p.list.reuseSources.length,
  instances:p.list.instances,gray:p.list.gray,review:p.list.review,
  ...(p.list.palette?{recolor:p.list.palette.filter(m=>m.action==='recolor'&&p.list.pending.includes(m.id))
   .map(({id,baseId,target})=>({id,baseId,target}))}:{}),
  fresh:p.list.newCount,limit:p.list.maximum,fixes:p.fixes.length,pending:p.fixes.filter(x=>x.status==='pending').length}));
 const plan={batchId,hash:source.hash,owner:source.execution?.owner,scopeDigest:scope.scopeDigest,details,skips,pageIds:rows.map(p=>p.pageId),
  budget:details.reduce((n,p)=>n+p.limit,0)};
 return {...plan,planHash:digest(plan),operationId:randomUUID()};
}

export const assemblyVersion='component-assembly-v5';
const assemblyProfiles={
 'component-assembly-v2':{profile:'layer-quality-v1',trimming:trimMode.initial,trimEdges:false,trimClipped:false},
 'component-assembly-v3':{profile:'layer-quality-v2',trimming:trimMode.projection,trimEdges:true,trimClipped:false},
 'component-assembly-v4':{profile:'layer-quality-v3',trimming:trimMode.projection,trimEdges:true,trimClipped:true},
 [assemblyVersion]:{profile:'layer-quality-v4',trimming:trimMode.connected,trimEdges:true,trimClipped:true}
};
export const assemblyProfile=version=>Object.hasOwn(assemblyProfiles,version)?assemblyProfiles[version]:undefined;

// 一、二版使用初版裁边，三、四版使用当时的像素投影规则。未核实的正文无权选择算法。
export function assemblyTrimMode(binding){
 if(typeof binding?.text!=='string'||!binding.text||digest(binding.text)!==binding.sha256)return;
 if(binding.version==='component-assembly-v1')return trimMode.initial;
 return assemblyProfile(binding.version)?.trimming;
}

export function batchTrimMode(scope){
 const binding=scope.workflows?.assembly;
 if(binding)return assemblyTrimMode(binding);
 if(!scope.assembly&&['restore','full'].includes(scope.stage))return trimMode.projection;
}

// 复审可显式选择新标准。冻结正文、原装配版本与复审版本分别留证。
export function qualityRules(binding,inspection='frozen'){
 if(!['frozen','latest'].includes(inspection))return;
 if(binding&&assemblyTrimMode(binding)===undefined)return;
 const productionVersion=binding?.version;
 const inspectionVersion=inspection==='latest'||!binding?assemblyVersion:productionVersion;
 if(inspectionVersion==='component-assembly-v1')return {productionVersion,inspectionVersion,profile:'manual',manual:true};
 const rules=assemblyProfile(inspectionVersion);
 if(rules)return {...rules,inspectionVersion,productionVersion,verifyPopup:inspectionVersion===assemblyVersion};
}
export const knownQualityProfile=profile=>Object.values(assemblyProfiles).some(r=>r.profile===profile);

export function assemblyPrompt(scope,hash,cmd,execution,approval){
 const {name,projectId,batchId,budget,items,assembly}=scope;
 return [
  '请用 @叠境 执行工程「'+name+'」 '+projectId+' 的一键制作并还原。批次 '+batchId+'，摘要 '+hash+'，来源识别批次 '+assembly.batchId+'，共 '+items.length+' 页。',
  '先调用 layerscene_canvas_context，canvasUrl=http://127.0.0.1:4325/?canvas='+batchId+'&projectId='+projectId+'。执行 '+cmd+' status。核对执行权，先同步已有回执，按 next 领取，不重建任务。',
  execution?.pending?'已移交，先执行 '+cmd+' claim --confirmed 并核对执行权。':execution?.owner?'沿用执行对话 '+execution.owner+'，其他对话只读。':'按当前对话身份独占执行。',
  approval?.continuationOnly?'授权编号 '+assembly.id+'，仅接续零调用步骤，核对原回执、复用、还原与适配，禁止新增生图。':
  budget?'编辑器已确认组件生图和自动返修，授权编号 '+assembly.id+'，独立上限 '+budget+' 次。仅在 generationApproval.usable 且编号、页面、清单和剩余预算匹配时调用，无需逐页询问。':'全部复用，生图 0 次。',
  '按领取的 assemblySkill、componentSkill、componentPlan 和 corrections 逐页核对，图片级子代理隔离（fork_turns="none"）。执行 prepare 自动复用合格素材。仅对剩余组件使用冻结的内置组件任务包，独立 alpha、逐件视觉审核和限额内自动返修，按原请求同步。',
  ...(assemblyProfile(scope.workflows.assembly?.version)?.trimEdges?['由工具裁去透明外边并补偿位置。核对原件与裁后图层，保护光效、阴影和半透明尾迹，发现误裁保留原稿交复核。']:[]),
  ...(assemblyProfile(scope.workflows.assembly?.version)?['还原后由工具自动检查分层组合、零生图修正和三画幅适配。按 status.pages 的 layerQuality 对照采用整图复核身份、状态、满条、遮挡及重复元素。配置修正独立交接，禁止将机器结果当作人工通过。']:[]),
  '每页合格后继续 next，执行 restore 与 adapt 的 prepare，生成独立分层稿并检查三种画幅。保留整图、人工修改、替换、删除和布局，修正项留待核验。局部质量问题留待集中审核，继续其他页。暂停、授权冲突、未知回执或超限时停止派发。完成后汇总，保留人工采用权。'
 ].join('\n');
}

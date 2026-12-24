import {readSource,localPath} from './canvas-sources.js';
import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {promisify,isDeepStrictEqual} from 'node:util';
import {execFile} from 'node:child_process';
import {boundRestyleWorkflow,runBoundRestyleSkill} from './batch-restyle-skill.js';
import {restyleOf} from './creative-schedule.js';
import {digest} from './reference-planning.js';
import {frameIssue,correctFrame} from './creative-frame.js';
import {pngSize} from './png.js';

const checks=['function_text_values','state_and_layering','composition_and_style','style_reference_fidelity','source_style_residue',
 'component_redesign_completeness','seams_and_color_fringe','safety'];
const roles=['background','subjects','icons','text','frames','buttons','effects'];
const complete=v=>typeof v==='string'&&v.trim()&&v.length<3000;

// 原调用和清单绑定原始字节。同族像素诊断使用确定性校正后的等尺寸图，分别留存两份核验结果。
async function reviewAlignedFrame({call,step,fixed,verify,report,fail}){
 const folder=dirname(call.result.path),aligned=join(folder,'frame-'+fixed.correction.sha256+'.png');
 await writeFile(aligned,fixed.bytes,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 if(!(await readFile(aligned)).equals(fixed.bytes))fail('同族校正副本有变化，请核对原回执。');
 const raw=await verify(call.result.path,join(folder,'frame-original.json'),true);
 const result=await verify(aligned,join(folder,'frame-aligned.json'));
 const mismatch='full-canvas output dimensions must match its accepted base';
 if(call.method!=='full_canvas_edit'||raw.method!==call.method||result.method!==call.method||
    raw.input_sha256!==call.result.sha256||raw.input!==call.result.path||
    !isDeepStrictEqual(raw.failures,[mismatch])||!isDeepStrictEqual(raw.machine_checks?.failures,[mismatch])||
    result.ok!==true||result.machine_checks?.status!=='passed'||result.visual_review?.status!=='passed'||
    result.input_sha256!==fixed.correction.sha256||result.metrics.base_sha256!==step.base.sha256||
    !isDeepStrictEqual(result.review_inputs,raw.review_inputs)||!isDeepStrictEqual(result.visual_review,raw.visual_review)||
    !isDeepStrictEqual(result.metrics.size,[fixed.width,fixed.height]))fail('同族校正仅允许微小画幅偏差，请核对原件、底图及审核记录。');
 const proof={
  verification_schema_version:result.verification_schema_version,method:call.method,pixel_policy:result.pixel_policy,
  input:call.result.path,input_sha256:call.result.sha256,review_inputs:result.review_inputs,
  frame_correction:{...fixed.correction,original_report:raw,aligned_report:result},
  metrics:{...result.metrics,size:raw.metrics.size,comparison_size:result.metrics.size},
  machine_checks:{...result.machine_checks,basis:'original_bound_to_aligned_frame'},
  visual_review:result.visual_review,project_validation:result.project_validation,
  warnings:[...result.warnings,'原始回执保留原尺寸，同族差异诊断及视觉复核使用校正版。'],
  failures:result.failures,ok:result.ok
 };
 await writeFile(report,JSON.stringify(proof));
}

export function reviewForm(base,layout){
 const standard=layout==='in_place'?'按原图位置、相对尺寸、层级和遮挡复核。':'按新构图核对分区、阅读顺序、控件数量、操作路径、遮挡及可读性，坐标偏移本身不是缺陷。';
 return {layout:base?'以已验收底图为准，逐区核对未变化内容、位置、比例和材质。':standard,themeReview:'',...(base?{continuity:''}:{}),decision:'pass / repair',note:'',defect:'',checks:base?[...checks,'base_visual_continuity','foreground_base_style_cohesion']:checks,
  evidence:Object.fromEntries(roles.map(key=>[key,''])),risk:'',anchor:'',components:[],componentFormat:'按源图坐标登记组件，至少填写 id、name 和 role。'};
}
export async function recordResult(service,record,item,step,input){
 const {projectId,batchId}=record.scope;
 const workflow=restyleOf(record,step.ruleVersion??1);
 const path=join(service.directory(projectId),'.creative-batches',batchId,step.jobFolder,'ui-style-job.json');
 const manifest=JSON.parse(await readFile(path,'utf8')),stem=step.stem;
 const page=manifest.items.find(row=>row.stem===stem);
 const call=manifest.calls.find(c=>c.id===step.callId&&c.item_id===stem);
 const fail=(msg,status=409)=>{throw service.editError(msg,status);};
 if(!call||!page||input.callId&&input.callId!==call.id)fail('请核对原始调用编号。');
 const run=(cmd,...args)=>runBoundRestyleSkill(service,workflow,cmd,path,...args);
 if(input.action==='receipt'){
  if(!complete(input.resultPath)||input.callId!==call.id)fail('请提供本次原始 PNG 和调用编号。',400);
  const original=await readSource(service,localPath(service,input.resultPath),25*1024*1024);
  try{pngSize(original);}catch{fail('请提供这次调用的原始 PNG。',400);}
  if(call.result){
   if(digest(original)!==call.result.sha256)fail('原调用已绑定其他回执。');
  }else await run('return-result','--call-id',call.id,'--result',input.resultPath);
  return;
 }
 if(!call.result||!complete(input.note)||!['pass','repair'].includes(input.decision))fail('请先登记原件并填写实际审核结论。',400);
 if(['accepted','needs_repair'].includes(call.status))fail('本次审核已有结论，请同步原记录。');
 if(input.decision==='repair'){
  if(!complete(input.defect))fail('返修需要缺陷分类。',400);
  await run('review','--call-id',call.id,'--defect',input.defect,'--outcome','no_improvement','--note',input.note);
  return;
 }
 if(step.theme&&(!complete(input.themeReview)||step.base&&!complete(input.continuity)))
  fail('需要题材替换审核证据，同族页还需逐区核对底图连续性。',400);
 const required=reviewForm(step.base).checks;
 if(!Array.isArray(input.checks)||!required.every(key=>input.checks.includes(key))||
   !roles.every(key=>complete(input.evidence?.[key]))||!complete(input.anchor)||!complete(input.risk)||
   !Array.isArray(input.components)||!input.components.length)fail('请实际审核功能、布局、风格和七类重绘证据，补齐组件记录。',400);
 const bytes=await readSource(service,localPath(service,call.result.path),25*1024*1024,join(dirname(path),'candidates'));
 if(digest(bytes)!==call.result.sha256)fail('原件摘要不符，已保留候选。');
 let fixed;
 if(step.correction){
  const base=step.base&&pngSize(await readFile(step.base.path));
  fixed=correctFrame(item.design,bytes,base);
  if(!fixed||fixed.correction.sha256!==step.correction.sha256||input.correctionSha256!==step.correction.sha256||
    digest(await readFile(step.correction.path))!==step.correction.sha256)fail('请对照原回执与校正版，核实校正版摘要后审核。');
 }else if(frameIssue(item.design,pngSize(bytes)))fail('原件画幅不符，已保留候选。');
 const align=step.base&&fixed&&call.method==='full_canvas_edit';
 const folder=dirname(call.result.path),report=join(folder,align?'frame-review.json':'review.json'),parts=join(folder,'parts.json');
 if(call.status==='returned'){
  const {resources}=await boundRestyleWorkflow(service,workflow);
  const args=['-B',resources['scripts/verify_ui_output.py'],'--role','candidate','--candidate-dir',manifest.candidate_dir,
   '--method',call.method,'--manifest',path,'--manifest-stem',stem,'--style-ref',manifest.style_ref.path,
   '--review-note',[input.note,input.themeReview,input.continuity].filter(Boolean).join('。'),'--style-risk',input.risk,'--style-anchor',input.anchor,
   ...required.flatMap(k=>['--visual-check',k]),...roles.flatMap(k=>['--redesign-evidence-'+k,input.evidence[k]])];
  if(step.base)args.push('--base',step.base.path,'--pixel-policy','diagnostic',...page.semantic_changed_regions.flatMap(r=>['--region',r]));
  const python=await service.workflowRuntime.imagePython();
  const verify=async(file,output,checkOriginal=false)=>{
   const options={windowsHide:true,timeout:45000,env:{...process.env,PYTHONIOENCODING:'utf-8'}};
   const {stdout}=await promisify(execFile)(python,[...args,'--input',file,'--report',output],options)
    .catch(e=>{
     if(checkOriginal&&e.code===2&&e.stdout?.trim().startsWith('{'))return e;
     fail('视觉证据核验失败 '+(e.stderr||e.message).slice(-360));
    });
   return JSON.parse(stdout);
  };
  if(align)await reviewAlignedFrame({call,step,fixed,verify,report,fail});
  else await verify(call.result.path,report);
  await run('review','--call-id',call.id,'--verification',report);
 }
 const proof=JSON.parse(await readFile(report,'utf8'));
 if(!page.components?.sha256){
  await writeFile(parts,JSON.stringify({schema_version:1,item_id:stem,image_sha256:call.result.sha256,source_sha256:page.source.sha256,
   spec_sha256:proof.review_inputs.spec_sha256,coordinate_space:'source',canvas_size:page.source_size,components:input.components,review_note:input.note}));
  await run('sync-components','--stem',stem,'--file',parts);
 }
 await run('mark','--stem',stem,'--status','accepted','--promote-from',call.result.path,'--verification',report);
}

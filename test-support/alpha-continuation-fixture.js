import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {ProjectService} from '../src/editor/project-service.js';
import {createReferencePlanning} from '../src/editor/reference-planning.js';
import {createEditorServer} from '../src/editor/server.js';
import {fixtureProductionReview} from './production-review.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];
export function solidPng(width=16,height=16,background=0){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 const stride=width*4+1,pixels=Buffer.alloc(height*stride);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*stride+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:background;pixels[i+3]=255;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

export async function fixture(t,{maxCalls=1,single=false,withAssembly=false,withText=false,approvedComponentIds=single?['C01']:['C01','C02'],serviceOptions={}}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),envelopes=[];let service=new ProjectService(root,serviceOptions);
 const makeServer=()=>createEditorServer({root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 let server=makeServer();
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 let origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:160,height:96}),planning=createReferencePlanning(service),png=await readFile(new URL('../test/fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{pageId:p.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({requestId:'analysis',text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'普通底板',description:'完整独立普通底板；排除普通文字继续',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'关闭按钮',description:'独立关闭按钮',outputType:'透明PNG',englishName:'close'}].filter(row=>!single||row.id==='C01'),ordinaryTexts:withText?[{content:'继续',classification:'fixed',owner:'独立文字层'}]:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{pageId:p.pages[0].id,digest:d.digest,componentIds:approvedComponentIds,memberBudgets:approvedComponentIds.map(componentId=>({componentId,maxCalls})),route:'transparent-first-v3',maxCalls:approvedComponentIds.length*maxCalls,stopCondition:'逐件合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value;
 const batch=withAssembly?(await call(`/api/projects/${p.id}/assembly-batches`,{operationId:'predecessor-batch',pageId:p.pages[0].id,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:[{componentId:'C01',approvalId:planning.state(p.id).approvals[0].id,maxCalls}]})).value:null;
 async function submit(componentId,{pageId=p.pages[0].id,approvalId=planning.state(p.id).approvals[0].id,owner='image-owner',suffix='',memberMaxCalls=maxCalls}={}){
  const requestId=batch?.members.find(m=>m.componentId===componentId)?.requestId??'image-'+componentId+suffix,input={requestId,targetThreadId:binding.targetThreadId,text:'受控单图制作，不调用真实图片',context:{projectId:p.id,pageId,approvalId,componentId,maxCalls:memberMaxCalls,...(batch?{batchId:batch.id}:{})}};
  const result=await call('/api/component-codex/requests',input,{'x-layerscene-session':binding.sessionToken});assert.equal(result.status,202,JSON.stringify(result.value));
  const e=envelopes.find(v=>v.requestId===requestId);assert.ok(e);let n=0;
  const callback=(result,status='running',extra={})=>call(`/api/component-codex/callback/${requestId}`,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
  const claim=(executorId=owner,extra={})=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控图片级协调者真实委派返回'},...extra});
  const op=(operation,args={},extra={})=>callback({taskId:e.context.id,operationId:'op-'+componentId+suffix+'-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,...extra});
  return {e,callback,claim,op,owner,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控图片级协调者开始本图顺序成员'})};
 }
 async function prepare(a,{dispatch=true}={}){
  assert.equal((await a.claim()).status,200);assert.equal((await a.start()).status,200);
  const r=await a.op('reference',{box:[0,0,80,80]});assert.equal(r.status,200,JSON.stringify(r.value));
  const identity={...r.value.application.authority,observation:{status:'observed',location:'受控外部观察独立主体',reference_sha256:r.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(specIds.map(id=>[id,id==='exclusions'?'排除普通文字继续和相邻组件':'受控夹具独立主体完整结构外观'])),effects_kind:'none'};
  const initialized=await a.op('initialize',{identity,fallback:{background:'black',reason:'受控浅色主体边缘在黑底清晰'}});assert.equal(initialized.status,200,JSON.stringify(initialized.value));
  if(!dispatch)return {identity:initialized.value.application.authority.identity,identitySha256:initialized.value.application.authority.identity_sha256};
  const advanced=await a.op('advance',{ready:{executor:a.owner,storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);
  return {identity:initialized.value.application.authority.identity,work:advanced.value.application.work,identitySha256:initialized.value.application.authority.identity_sha256};
 }
 async function save(a,work,pngBytes=png){const raw={image_url:`data:image/png;base64,${pngBytes.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return a.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(pngBytes),forwarded:true});}
 async function review(a,prepared,pngBytes=png,{native=false}={}){return a.op('commit-reviewed',{component_id:'C01',phase:prepared.work.phase,attempt_id:prepared.work.attempt_id,review_note:{schema:native?'single-component-evidence-v1':'single-component-review-v1',...(native?{content:{status:'pass',details:'受控完整透明solid内容观察符合独立预期'}}:{}),identity_review:{status:'pass',reviewer:'受控外部观察夹具，非真实视觉验收',candidate_sha256:sha(pngBytes),identity_sha256:prepared.identitySha256,...(native?{reference_sha256:prepared.identity.reference_sha256}:{}),checks:Object.fromEntries(specIds.map(id=>[id,{...(native?{expected:prepared.identity.visual_spec[id]}:{}),status:'pass',observed:'受控夹具符合本项独立预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原尺寸深浅底与边缘夹具'}]))},output:{mode:prepared.work.phase==='solid'?'单图':'透明PNG',status:'pass',details:'受控输出，不代表模型质量'},...(native?{native_transparent:{status:'pass',candidate_sha256:sha(pngBytes),...Object.fromEntries(['light_background','dark_background','holes_and_edges','source_colors_and_effects'].map(key=>[key,'受控夹具透明质量符合本项独立预期']))}}:{})}});}
 const complete=a=>a.callback({taskId:a.e.context.id,coordinatorThreadId:a.e.targetThreadId,executorId:a.owner,imageCoordinationId:a.e.context.imageCoordinationId},'completed',{response:'受控原合格交付',source:{host:'local',interface:'controlled-test',responseId:a.e.requestId}});
 async function restart(){server.closeAllConnections();await new Promise(r=>server.close(r));service=new ProjectService(root);await service.open(p.id);server=makeServer();server.listen(0,'127.0.0.1');await once(server,'listening');origin=`http://127.0.0.1:${server.address().port}`;token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 return {root,p,batch,get service(){return service;},call,submit,png,prepare,save,review,complete,envelopes,get origin(){return origin;},get token(){return token;},restart};
}

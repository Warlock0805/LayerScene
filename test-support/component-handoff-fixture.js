import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {createEditorServer} from '../src/editor/server.js';
import {solidPng} from './alpha-continuation-fixture.js';
import {startTestServer} from './test-server.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function openHandoffFixture(root,runtime){
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),componentOptions:{runtime}}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function api(path,body){
  const response=await fetch(origin+'/api/canvas/'+path,{method:body?'POST':'GET',
   headers:{'x-layerscene-token':token,'content-type':'application/json'},body:JSON.stringify(body)});
  const value=await response.json();if(!response.ok)throw Error(value.error);return value;
 }
 async function confirm(name,count,color,selected){
  await mkdir(root,{recursive:true});
  const filePath=join(root,name+'.png'),listPath=join(root,name+'(组件列表).md');
  const ids=Array.from({length:count},(_,k)=>'C'+String(k+1).padStart(2,'0'));
  const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n'+
   ids.map((id,i)=>'| '+id+' | 浅色按钮'+i+' | 包含圆形按钮，排除数字 | 透明PNG | button'+i+' |\n').join('');
  await writeFile(filePath,solidPng(320,240,color));
  await writeFile(listPath,list);
  const {projectId,pageId}=await api('single-image',{operationId:randomUUID(),filePath,createProject:true});
  const prepared=await api('component-observation/prepare',{projectId,pageId});
  const observations=ids.map((componentId,i)=>{
   const x=i%8*40,y=Math.floor(i/8)*40;
   return {componentId,referenceBBox:[x,y,x+34,y+33],includes:'圆形按钮',excludes:'数字',
    evidence:'受控夹具中可辨识的分区 '+componentId,status:'observed',observationMethod:'actual-image-review'};
  });
  const {revisionId}=await api('component-observation/publish',{target:prepared.target,listPath,listSha256:sha(list),observations});
  const query={projectId,pageId,sourceVersionId:prepared.target.sourceVersionId,componentRevision:revisionId};
  const {source,list:current}=await api('component-observation/prepare',query);
  await api('component-observation/confirm',{...query,sourceSha256:source.sha256,listSha256:current.listSha256,
   observationVersion:current.observationVersion,componentIds:selected??ids,intent:'production',callLimit:count===1?6:count,
   attemptPolicy:'within-approved-retries'});
  const {list:approved}=await api('component-observation/prepare',query);
  const input={...query,componentApproval:approved.approvals.at(-1).id};
  return input;
 }
 async function make(...args){
  const input=await confirm(...args);
  return {input,...await api('component-production/handoff',input)};
 }
 return {api,origin,make,confirm,async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
export function fixtureSpecs(ids){
 const keys=['subject','geometry','appearance','details','exclusions','completion','effects'];
 return {specs:ids.map(componentId=>({componentId,effectsKind:'none',
  visualSpec:Object.fromEntries(keys.map(key=>[key,'受控矩形夹具 · '+key])),
  fallback:{background:'black',reason:'浅色夹具边缘在黑底清晰'}}))};
}

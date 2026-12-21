import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {solidPng} from './alpha-continuation-fixture.js';

const run=promisify(execFile);
const bundledSkill=fileURLToPath(new URL('../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const script=fileURLToPath(new URL('./canvas-production-fixture.py',import.meta.url));

export async function qualifyRestorationComponent({ok,projectId,pageId,sourceVersionId,componentRevision,directory}){
 const production='/api/canvas/component-production';
 const {target}=await ok(production+'/prepare',{projectId,pageId,sourceVersionId,componentRevision});
 const outputDirectory=join(directory,'签到切图');
 const workflow=action=>run(process.env.LAYERSCENE_PYTHON??'python',
  ['-B',script,bundledSkill,action,dirname(target.filePath),target.filePath,target.listPath,outputDirectory],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 await workflow('initialize');
 const {requestId}=await ok(production+'/start',{target,outputDirectory});
 for(const action of ['reserve','interrupt-save','accept','approve'])await workflow(action);
 const result=await ok(production+'/sync',{requestId});
 const [member]=result.members;
 assert.equal(member.status,'qualified',JSON.stringify(member));
 return member.artifacts.find(asset=>asset.kind==='qualified');
}

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const observation='/api/canvas/component-observation';
export const adoptionFixtureList='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n'+
 '| --- | --- | --- | --- | --- |\n'+
 '| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';

export async function prepareImageVersionAdoption({ok,origin,directory,list=adoptionFixtureList,observations,textBox=[4,34,36,46]}){
 const sourceBytes=solidPng(80,60,20),filePath=join(directory,'签到.png'),listPath=join(directory,'签到(组件列表).md');
 await Promise.all([writeFile(filePath,sourceBytes),writeFile(listPath,list)]);
 const {projectId,pageId}=await ok('/api/canvas/single-image',{operationId:randomUUID(),filePath,createProject:true});
 const projectPath='/api/projects/'+projectId,route=projectPath+'/pages/'+pageId+'/image-version-canvas';
 const {nodes:[source]}=await ok(route);
 const prepared=await ok(observation+'/prepare',{projectId,pageId,sourceVersionId:source.id});
 const {revisionId}=await ok(observation+'/publish',{target:prepared.target,listPath,listSha256:sha(list),
  observations:observations??[{componentId:'C01',referenceBBox:[4,3,34,25],z:0,includes:'连续边框',excludes:'数字',
   evidence:'核对底板在所选图版上的位置',status:'observed',observationMethod:'actual-image-review'}],
  ordinaryTexts:[{content:'每日签到',classification:'fixed',purpose:'标题',referenceBBox:textBox,evidence:'核对标题位置',z:2,
   style:{fontFamily:'sans-serif',fontSize:12,color:'#a45124',textAlign:'center',fontWeight:700}}]});
 const target={projectId,pageId,sourceVersionId:source.id,componentRevision:revisionId};
 const url=new URL(origin);url.search=new URLSearchParams({projectId,pageId,view:'versions'});
 return {projectId,pageId,route,projectPath,source,sourceBytes,target,url};
}

export async function prepareAdoptionRestoration(ok,fixture,directory){
 const {target,source,route,projectPath}=fixture,restoration='/api/canvas/component-restoration';
 const asset=await qualifyRestorationComponent({ok,...target,directory});
 const state=await ok(restoration+'/state?'+new URLSearchParams(target));
 const {revision}=await ok(projectPath);
 const {nodeId}=await ok(restoration+'/generate-node',{...target,nodeId:source.id,imageVersionId:source.versionId,
  versionId:state.restoration.versionId,revision});
 return {node:(await ok(route)).nodes.find(item=>item.id===nodeId),asset};
}

export async function legacyReceipt(f,scope,parts,reviewed=false){
 const folder=join(f.root,'projects',f.projectId,'reviewed-components',f.pageId,scope.sourceVersionId,scope.componentRevision);
 await mkdir(folder,{recursive:true});
 const requestId=randomUUID(),assets=[];
 for(const [componentId,png] of Object.entries(parts)){
  const sha256=sha(png);
  await writeFile(join(folder,sha256+'.png'),png);
  const artifactId=sha(componentId);
  const review=reviewed?{componentId,artifactId,verdict:'adopt',pngSha256:sha256,listSha256:scope.listSha256}:undefined;
  assets.push({componentId,artifactId,sha256,review});
 }
 await writeFile(join(folder,requestId+'.json'),JSON.stringify({requestId,batchId:randomUUID(),itemId:randomUUID(),listEntryId:randomUUID(),
  approvalId:randomUUID(),claimedAt:reviewed?'2026-12-10T08:01:00Z':'2026-12-10T08:00:00Z',sourceSha256:scope.sourceSha256,listSha256:scope.listSha256,assets}));
}

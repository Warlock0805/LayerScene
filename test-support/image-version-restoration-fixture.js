import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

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

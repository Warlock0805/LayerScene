import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp,readFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function taoyuanFixture(evidenceRoot,temp){
 const scratch=join(evidenceRoot,'.scratch');
 const root=join(scratch,'codex-workflow-redesign','acceptance','taoyuan-20261202');
 const sample=JSON.parse(await readFile(join(root,'sample.json'),'utf8'));
 const snapshot=join(scratch,'project-canvas-workflow','acceptance','12-taoyuan-fixture','original-project-snapshot');
 const project=join(temp,'taoyuan','project.json');
 // 实际工程会继续采用新图版，接续验收必须使用采样时的批准记录。
 let sourceDirectory=snapshot;
 const source=await readFile(join(snapshot,'project.json')).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  sourceDirectory=sample.sourceProject;
  return readFile(join(sourceDirectory,'project.json'));
 });
 assert.equal(createHash('sha256').update(source).digest('hex'),sample.sourceProjectSha256,'桃园工程修订与采样时不符');
 await cp(sourceDirectory,join(temp,'taoyuan'),{recursive:true});
 assert.ok((await readFile(project)).equals(source),'隔离副本与采样时工程一致');
 return {root,sample,project};
}

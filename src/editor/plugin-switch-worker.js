import {once} from 'node:events';
import {rename,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {launchEditor} from './plugin-handoff.js';
import {activateSwitch,saveProgress,describeFailure,planHash} from './plugin-switch.js';

if(!process.connected)throw Error('请通过已安装画布发起更新。');
process.send({phase:'ready'});
const [plan]=await once(process,'message');
process.send({phase:'received'});
process.disconnect();
const lock=join(plan.privateDirectory,'updates','active.json');
const active=JSON.parse(await readFile(lock));
if(active.worker!==process.pid||active.planHash!==planHash(plan))throw Error('更新交接身份不符。');
let finished=false;
try{
 const result=await activateSwitch(plan,{launch:launchEditor});
 finished=result.phase!=='恢复失败';
}catch(error){
 const progress=JSON.parse(await readFile(join(plan.folder,'switch.json')));
 if(progress.phase==='已受理'){
  const failure=describeFailure(error,'切换预检');
  await saveProgress(plan,{phase:'已停止',failure,installed:plan.current,editor:null,message:'切换已停止。'+failure.reason});
  finished=true;
 }
}finally{
 if(finished&&JSON.parse(await readFile(lock)).planHash===active.planHash)await rename(lock,join(plan.folder,'finished.json'));
}

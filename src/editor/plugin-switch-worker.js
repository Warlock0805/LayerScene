import {once} from 'node:events';
import {rename} from 'node:fs/promises';
import {join} from 'node:path';
import {launchEditor} from './plugin-handoff.js';
import {activateSwitch,saveProgress} from './plugin-switch.js';

if(!process.connected)throw Error('请通过已安装画布发起更新。');
process.send({phase:'ready'});
const [plan]=await once(process,'message');
process.send({phase:'received'});
process.disconnect();
try{
 await activateSwitch(plan,{launch:launchEditor});
}catch(error){
 await saveProgress(plan,{installed:null,editor:null,message:'切换已停止。'+error.message+'。请核对来源与备份 '+plan.folder+' 后重开画布。'});
}finally{
 await rename(join(plan.privateDirectory,'updates','active.json'),join(plan.folder,'finished.json'));
}

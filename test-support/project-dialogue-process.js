import {join} from 'node:path';
import {createEditorServer} from '../src/editor/server.js';
import {controlledSubscription} from './subscription.js';
import {startTestServer} from './test-server.js';

const [root,upstream]=process.argv.slice(2);
const privateDirectory=join(root,'private');
const subscription=controlledSubscription({responses:(_url,options)=>fetch(upstream,options)});
const {origin}=await startTestServer(()=>createEditorServer({
 root:join(root,'projects'),bindingOptions:{privateDirectory},
 codex:{transport:{async submit(){throw new Error('工程对话分析不得调用桌面宿主');}}},
 subscriptionOptions:{...subscription.options,privateDirectory}
}));

process.on('message',async command=>{
 if(command!=='authorize')return;
 const response=await subscription.callback();
 process.send({status:response.status});
});
process.send({origin,pid:process.pid});

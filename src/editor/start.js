import { resolve, join } from 'node:path';
import { createEditorServer } from './server.js';
import { createQueueTransport } from '../bridge/queue-transport.js';
const port=Number(process.env.LAYERSCENE_EDITOR_PORT||4325);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('编辑器端口配置不正确。');
const root=resolve(process.env.LAYERSCENE_EDITOR_ROOT||'.runtime/editor-projects');
const server=createEditorServer({root,codex:{routing:true,controlThreadId:process.env.LAYERSCENE_CONTROL_THREAD_ID||process.env.LAYERSCENE_THREAD_ID||'01a18b5e-80fa-7bb1-8a3f-2d5ebe268797',timeoutMs:Number(process.env.LAYERSCENE_RESPONSE_TIMEOUT_MS||120000),transport:createQueueTransport({executable:process.env.LAYERSCENE_CODEX_EXECUTABLE||'codex',messageDirectory:join(root,'.component-requests','queue-messages')})}});
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`编辑器端口 ${port} 已被占用。请由主代理核对现有服务，保存工程后在同一地址重启。`:error.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log(`LayerScene 编辑器：http://127.0.0.1:${port}\n工程目录：${root}`));

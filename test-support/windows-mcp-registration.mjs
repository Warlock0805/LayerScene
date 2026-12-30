// 隔离安装验收。先检查 Codex 已解析的配置，再用原命令握手，避免测试替宿主展开路径。
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join,normalize} from 'node:path';

const [cli,version]=process.argv.slice(2);
const root=join(process.env.CODEX_HOME,'plugins/cache/layerscene-local/layerscene',version);
const options={encoding:'utf8',timeout:30000,windowsHide:true};
const registry=JSON.parse(execFileSync(cli,['mcp','list','--json'],options));
const entries=registry.filter(server=>server.name==='layerscene');
assert.equal(entries.length,1,'Codex 未登记唯一的叠境 MCP');
const [{enabled,transport}]=entries;
assert.equal(enabled,true);
const {command,args,cwd}=transport;
assert.equal(normalize(command),join(root,'runtime/node/node.exe'));
assert.equal(normalize(cwd),root);
assert.deepEqual(args.map(arg=>normalize(arg)),[join(root,'server.mjs'),'--canvas-config',join(root,'canvas.json')]);

const requests=[
 {id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'registration-test',version:'1'}}},
 {method:'notifications/initialized'},
 {id:2,method:'tools/list'}
];
const input=requests.map(request=>JSON.stringify({jsonrpc:'2.0',...request})).join('\n')+'\n';
const replies=execFileSync(command,args,{...options,cwd,input}).trim().split(/\r?\n/).map(JSON.parse);
assert.deepEqual(replies.find(r=>r.id===1).result.serverInfo,{name:'layerscene',version});
const tools=replies.find(r=>r.id===2).result.tools;
assert.ok(tools.some(tool=>tool.name==='layerscene_open_canvas'));
console.log('PASS Codex MCP layerscene '+version+' enabled, registered command, initialize, layerscene_open_canvas');

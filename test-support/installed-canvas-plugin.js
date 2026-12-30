import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {cp,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export async function installPlugin(f){
 const {version}=JSON.parse(await readFile('plugins/layerscene/plugin.json','utf8'));
 const directory=join(f.root,'plugins','cache','layerscene-local','layerscene',version);
 const include=['plugin.json','mcp.json','.codex-plugin/plugin.json','.mcp.json','skills/open-canvas/SKILL.md',
  'entry.html','confirm-continue.html','batch-workbench-panel.html','server.mjs','canvas-open.mjs',
  'editor-launch.mjs','windows-session.mjs','desktop-session.mjs','canvas-screen-review.mjs','canvas-sources.mjs','canvas-skill-results.mjs',
  'canvas-batch-images.mjs','canvas-restyle.mjs','canvas-batch-restyle.mjs','canvas-component-batches.mjs',
  'component-observation.mjs','component-production.mjs','component-production-summary.mjs',
  'batch-workbench.mjs','batch-workbench-panel.mjs','batch-workbench-component-assets.mjs',
  'batch-workbench-resume.mjs','batch-workbench-restyle.mjs','batch-workbench-style.mjs',
  'confirmation-fixture.mjs','project-delivery.mjs','image-version-edits.mjs'];
 for(const file of include)await cp(join('plugins/layerscene',file),join(directory,file));
 await writeFile(join(directory,'canvas.json'),JSON.stringify({mode:'canvas',origin:f.origin}));
 return directory;
}

export async function installedCanvasPlugin(t,f){
 const dir=await installPlugin(f);
 const {args}=JSON.parse(await readFile(join(dir,'mcp.json'),'utf8')).mcpServers.layerscene;
 const proc=spawn(process.execPath,args.map(arg=>arg.replace('${PLUGIN_ROOT}',dir)),{windowsHide:true,timeout:60000,env:{...process.env,CODEX_HOME:f.root}});
 const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
 t.after(()=>proc.kill());
 let id=0;
 async function rpc(method,params={}){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
  const value=JSON.parse((await lines.next()).value);
  assert.equal(value.id,id);
  assert.equal(value.error,undefined);
  return value.result;
 }
 await rpc('initialize');
 proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
 const {tools}=await rpc('tools/list');
 return {tools,rpc};
}

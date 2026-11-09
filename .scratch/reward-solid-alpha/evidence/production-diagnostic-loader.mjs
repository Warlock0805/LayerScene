import {registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {relative} from 'node:path';
const root=fileURLToPath(new URL('../../../',import.meta.url)),cache=new Map(),baseline=process.env.LAYERSCENE_DIAGNOSTIC_BASELINE;
registerHooks({load(url,context,next){
 const loaded=next(url,context);if(!url.startsWith('file:')||loaded.format!=='module')return loaded;
 const name=relative(root,fileURLToPath(url)).replaceAll('\\','/');let source=String(loaded.source);
 if(baseline&&(name.startsWith('src/')||name.startsWith('test-support/'))){if(!cache.has(name))cache.set(name,execFileSync('git',['show',baseline+':'+name],{cwd:root,encoding:'utf8',windowsHide:true}));source=cache.get(name);}
 if(name==='src/bridge/server.js')source=source.replace('} catch (error) { send(error.status',"} catch (error) { console.error('[DEBUG-production-bridge]',error.name,error.message,error.stack);send(error.status");
 if(name==='test/editor/component-production-workflow.test.js')source=source.replace('assert.equal(summary.qualified,1);',"console.error('[DEBUG-production-qualified]',JSON.stringify({qualified:summary.qualified,taskContract:paused.componentGeneration.tasks[0].contractSha256??null,taskAttempt:paused.componentGeneration.tasks[0].attempt??null,deliveredVersionId:paused.componentGeneration.tasks[0].deliveredVersionId??null,versionContract:paused.versions[0].generation.contractSha256??null}));assert.equal(summary.qualified,1);");
 return {...loaded,source};
}});

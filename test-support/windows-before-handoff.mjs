// 在隔离的 0.1.31 安装内模拟旧画布已复制市场、插件和工程，但尚未写出 active.json 即断电。
import {cp,mkdir,readFile,readdir,writeFile,realpath} from 'node:fs/promises';
import {join,basename,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [test,root,market,old]=process.argv.slice(2);
const current='0.1.31',home=join(test,'codex'),privateDirectory=join(test,'local','LayerScene');
const directory=join(privateDirectory,'updates'),folder=join(directory,'switch-abc123');
const sha=value=>createHash('sha256').update(value).digest('hex');
assert.equal(await readFile(join(test,'test-installation'),'utf8'),current);
assert.equal(root,join(test,'custom'));
assert.equal(process.env.CODEX_HOME,home);
for(const path of [test,root,directory,market,old,home]){
 assert.equal(relative(test,path).startsWith('..'),false);
 assert.equal(relative(path,await realpath(path)),'');
}
assert.match(basename(market),/^0\.1\.\d+-[a-f0-9]{8}$/);
assert.equal(old,join(home,'plugins','cache','layerscene-local','layerscene',current));
const previous=(await readdir(join(privateDirectory,'markets'))).filter(name=>/^0\.1\.31-[a-f0-9]{8}$/.test(name));
assert.equal(previous.length,1);
const source=join(privateDirectory,'markets',previous[0]);
const candidates=(await readdir(directory)).filter(name=>/^candidate-[a-z0-9]{6}$/i.test(name));
assert.equal(candidates.length,1);
const [id]=candidates;
const signature=JSON.parse(await readFile(join(directory,id,'LayerScene-release.json')));
const {metadata,assets:[asset]}=JSON.parse(signature.payload),target=metadata.productVersion;
const stage=join(directory,'markets',target);
assert.match(target,/^\d+\.\d+\.\d+$/);
assert.equal(basename(market),target+'-'+metadata.commit.slice(0,8));
const {updateInventory}=await import(pathToFileURL(join(market,'layerscene/app/src/editor/plugin-switch.js')));
const inventory=await updateInventory(root,privateDirectory);
const key=sha(JSON.stringify([home,current,id,asset.sha256])).slice(0,32);
const record={id,current,target,sha256:asset.sha256,operationId:'before-handoff',home,previous:source,root,
 configDigest:inventory.configDigest,dataDigest:inventory.dataDigest,folders:[]};
await writeFile(join(directory,'legacy-'+key+'.json'),JSON.stringify(record),{flag:'wx'});
await mkdir(folder);
const copy=(from,to)=>cp(from,to,{recursive:true,force:false,errorOnExist:true});
await copy(market,stage);
await copy(old,join(folder,'layerscene'));
await copy(root,join(folder,'projects'));
for(const item of ['data-location.json','editor-launch.json'])await copy(join(privateDirectory,item),join(folder,item));
await copy(join(source,'.agents/plugins/marketplace.json'),join(folder,'marketplace.json'));
console.log('PASS prepared interrupted 0.1.31 backup before handoff');

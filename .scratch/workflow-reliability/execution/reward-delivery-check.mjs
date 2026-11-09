import assert from 'node:assert/strict';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join,isAbsolute} from 'node:path';

const usage=`奖励确认弹窗交付离线核对
node reward-delivery-check.mjs --input <JSON> [--output <新结果JSON>]
输入字段和证据边界见 reward-delivery-check.md。相对路径以输入 JSON 所在目录解析。
退出码：0=所列产物核对通过；1=核对失败；2=缺少证据。只读输入，输出文件独占创建。
本工具不操作服务、浏览器、图片生成、工程保存或恢复，不代替实际视觉审核。`;
const args=process.argv.slice(2);
if(args.length===1&&args[0]==='--help'){console.log(usage);process.exit(0);}
const options={};
for(let i=0;i<args.length;i+=2){if(!['--input','--output'].includes(args[i])||!args[i+1]||options[args[i]]){console.error(usage);process.exit(2);}options[args[i]]=args[i+1];}
if(!options['--input']){console.error(usage);process.exit(2);}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const checks=[],missing=[];
const check=async(name,fn)=>{try{const detail=await fn();checks.push({name,status:'pass',...(detail===undefined?{}:{detail})});}catch(error){checks.push({name,status:'fail',error:error.message});}};
let input,inputBytes;
try{inputBytes=await readFile(options['--input']);input=JSON.parse(inputBytes);}catch(error){console.error(error.message);process.exit(2);}
const base=dirname(resolve(options['--input']));
const file=p=>isAbsolute(p)?p:resolve(base,p);
const json=async p=>JSON.parse(await readFile(file(p),'utf8'));
const needed=(value,label)=>{if(value===undefined||value===null||value===''){missing.push(label);return false;}return true;};
const snapshots={};
for(const key of ['baseline','saved','reopened','copyImported','copyReopened','originalAfterCopyEdit']){
 if(needed(input.snapshots?.[key],`snapshots.${key}`))await check(`读取 ${key} 工程快照`,async()=>{snapshots[key]=await json(input.snapshots[key]);assert.ok(snapshots[key].id&&Array.isArray(snapshots[key].pages),'需要正式工程 JSON');return {path:file(input.snapshots[key]),sha256:sha(await readFile(file(input.snapshots[key]))),projectId:snapshots[key].id,revision:snapshots[key].revision};});
}
if(Object.keys(snapshots).length===6)await check('六个阶段分别保全快照文件',()=>assert.equal(new Set(Object.values(input.snapshots).map(file)).size,6,'不能把多个阶段指向同一个持续变化的工程文件'));
for(const key of ['projectId','pageId','exportDirectory','baselinePreview','baselineSha256'])needed(input[key],key);
const page=p=>{assert.equal(p.id,input.projectId);const found=p.pages.find(p=>p.id===input.pageId);assert.ok(found,'目标页缺失');assert.deepEqual([found.width,found.height],[640,480]);return found;};
const texts=['领取奖励','金币 +100','确认'];
const textBoxes=[[160,110,320,40],[180,190,280,40],[250,286,140,36]];
const imageBoxes=[[120,80,400,300],[220,276,200,56]];
const box=n=>[n.x,n.y,n.width,n.height];
const compareLayers=(layers,instances)=>{assert.equal(layers.length,instances.length);for(let i=0;i<instances.length;i++){assert.equal(layers[i].z,i);for(const [key,value]of Object.entries(instances[i]))assert.deepEqual(layers[i][key],value,`图层 ${i} 的 ${key}`);}};
let layout,manifest,archive,archivedProject;
if(input.exportDirectory)await check('读取正式导出快照及每个文件摘要',async()=>{
 const root=file(input.exportDirectory);layout=JSON.parse(await readFile(join(root,'layout.json')));manifest=JSON.parse(await readFile(join(root,'manifest.json')));
 assert.equal(layout.projectId,input.projectId);assert.equal(layout.pageId,input.pageId);assert.deepEqual([layout.width,layout.height],[640,480]);
 for(const key of ['projectId','pageId','revision','pageDigest','listDigest'])assert.deepEqual(manifest[key],layout[key],key);
 assert.ok(Array.isArray(manifest.files)&&manifest.files.length>=7,'导出文件清单不完整');
 const paths=new Set();for(const item of manifest.files){assert.ok(!isAbsolute(item.path)&&!item.path.includes('\\')&&!item.path.split('/').some(p=>p==='..'||p==='.'||!p),'导出相对路径无效');assert.ok(!paths.has(item.path),'导出路径重复');paths.add(item.path);const bytes=await readFile(join(root,item.path));assert.equal(bytes.length,item.bytes,item.path);assert.equal(sha(bytes),item.sha256,item.path);}
 for(const name of ['preview.png','layout.json','components.md','project.layerscene.json'])assert.ok(paths.has(name),`交付缺少 ${name}`);
 archive=JSON.parse(await readFile(join(root,'project.layerscene.json')));assert.equal(archive.format,'layerscene-editable-project');assert.equal(archive.version,1);
 const {digest,...body}=archive;assert.equal(sha(JSON.stringify(body)),digest,'备份总摘要');assert.equal(archive.source.projectId,input.projectId);
 const names=new Set();for(const item of archive.files){assert.ok(!names.has(item.path),'备份路径重复');names.add(item.path);const bytes=Buffer.from(item.base64,'base64');assert.equal(bytes.toString('base64'),item.base64);assert.equal(bytes.length,item.size,item.path);assert.equal(sha(bytes),item.sha256,item.path);}
 const record=archive.files.find(f=>f.path==='project.json');assert.ok(record);archivedProject=JSON.parse(Buffer.from(record.base64,'base64'));assert.equal(archivedProject.id,input.projectId);assert.equal(archivedProject.revision,layout.revision);
 compareLayers(layout.layers,page(archivedProject).instances);assert.equal(manifest.projectBackup.digest,digest);assert.equal(manifest.projectBackup.archiveId,archive.id);
 for(const layer of layout.layers.filter(n=>n.type==='image')){assert.equal(layer.asset,'assets/'+layer.versionId+'.png');assert.ok(paths.has(layer.asset),'图片不在交付清单');const bytes=await readFile(join(root,layer.asset));assert.equal(sha(bytes),layer.version.sha256,'交付图片与版本摘要');const entry=archive.files.find(f=>f.path===layer.asset);assert.ok(entry&&Buffer.from(entry.base64,'base64').equals(bytes),'备份保留全部页面原始PNG');}
 return {exportId:manifest.exportId,revision:layout.revision,files:manifest.files.length,archiveId:archive.id,archiveFiles:archive.files.length};
});

// Pillow 只解码输入并将 RGBA 返回 stdout；不修改或另存任何 PNG。
function rgba(path){const script="from PIL import Image\nimport sys\nim=Image.open(sys.argv[1]); im.load()\nassert im.format == 'PNG' and im.size == (640,480), '要求640x480 PNG'\nsys.stdout.buffer.write(im.convert('RGBA').tobytes())";const result=spawnSync(input.python??'python',['-c',script,path],{maxBuffer:2*1024*1024,windowsHide:true});assert.equal(result.status,0,result.error?.message??result.stderr?.toString());assert.equal(result.stdout.length,640*480*4);return result.stdout;}
function alphaGeometry(path){const script="from PIL import Image\nimport json,sys\nim=Image.open(sys.argv[1]); im.load()\nassert im.format == 'PNG', '要求原PNG'\nalpha=im.convert('RGBA').getchannel('A')\nprint(json.dumps({'size':im.size,'solid':alpha.point(lambda a:255 if a>=128 else 0).getbbox(),'visible':alpha.getbbox()}))";const result=spawnSync(input.python??'python',['-c',script,path],{encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.error?.message??result.stderr);return JSON.parse(result.stdout);}
if(input.baselinePreview&&input.exportDirectory&&input.baselineSha256)await check('640×480 整屏在弹窗框外逐像素 RGBA 保留',async()=>{
 const beforePath=file(input.baselinePreview),afterPath=join(file(input.exportDirectory),'preview.png');assert.equal(sha(await readFile(beforePath)),input.baselineSha256,'冻结基线摘要');
 const before=rgba(beforePath),after=rgba(afterPath);let outsideDifferences=0,insideDifferences=0,firstOutside=null;
 for(let y=0;y<480;y++)for(let x=0;x<640;x++){const i=(y*640+x)*4;if(!before.subarray(i,i+4).equals(after.subarray(i,i+4))){if(x>=120&&x<520&&y>=80&&y<380)insideDifferences++;else{outsideDifferences++;firstOutside??={x,y,before:[...before.subarray(i,i+4)],after:[...after.subarray(i,i+4)]};}}}
 assert.equal(outsideDifferences,0,JSON.stringify({outsideDifferences,firstOutside}));assert.ok(insideDifferences>0,'弹窗区域没有实际绘制变化');return {outsideDifferences,insideDifferences,rect:[120,80,520,380],baselineSha256:input.baselineSha256,previewSha256:sha(await readFile(afterPath))};
});
if(snapshots.baseline&&snapshots.reopened&&layout)await check('七个独立图层、原底图蒙层及文字内容字体层级',()=>{
 const before=page(snapshots.baseline),after=page(snapshots.reopened);assert.equal(before.instances.length,2);assert.equal(after.instances.length,7);assert.deepEqual(after.instances.slice(0,2),before.instances);
 for(const [i,layer]of before.instances.entries()){assert.equal(layer.type,'image');assert.deepEqual(box(layer),[0,0,640,480]);assert.equal(layer.rotation,0);assert.notEqual(layer.visible,false);const version=snapshots.baseline.versions.find(v=>v.id===layer.versionId);assert.equal(version.sha256,['58aeb13d67e866e8af188b4a1dc1f13d49ac57418bd9272c5d7fbedf70841913','ba4dd656a249fe00613f398cc6e01c6d823b949e9695ee00322ce67256c5abff'][i]);}
 for(const layer of layout.layers)assert.equal(layer.effectiveVisible,true,'图层必须实际可见');
 for(let i=0;i<2;i++){assert.equal(after.instances[i+2].type,'image');assert.equal(after.instances[i+2].rotation,0);}
 for(let i=0;i<3;i++){const layer=after.instances[i+4];assert.equal(layer.type,'text');assert.equal(layer.content,texts[i]);assert.deepEqual(box(layer),textBoxes[i]);assert.equal(layer.rotation,0);assert.notEqual(layer.visible,false);assert.equal(layer.style.fontFamily,input.fontFamily??'Microsoft YaHei');assert.equal(layer.style.fontSize,24);assert.equal(layer.style.textAlign,'center');assert.equal(layer.style.color.toLowerCase(),'#ffffff');const font=layout.quality.fonts.find(f=>f.instanceId===layer.id);assert.equal(font?.fontFamily,layer.style.fontFamily);assert.equal(font?.available,true,'实际导出字体不可用');const links=layout.ordinaryTexts.filter(t=>t.instanceId===layer.id);assert.equal(links.length,1,'普通文字独立关联缺失');assert.equal(links[0].content,layer.content);}
 compareLayers(layout.layers,after.instances);return after.instances.map((n,z)=>({id:n.id,type:n.type,z,versionId:n.versionId,content:n.content,box:box(n),style:n.style}));
});
if(snapshots.saved&&snapshots.reopened&&archivedProject)await check('保存、列表重开与导出备份保留同一可编辑内容',()=>{
 assert.equal(snapshots.saved.id,input.projectId);assert.deepEqual(snapshots.saved.pages,snapshots.reopened.pages);assert.deepEqual(snapshots.saved.versions,snapshots.reopened.versions);assert.deepEqual(snapshots.saved.conversationBindings,snapshots.reopened.conversationBindings);assert.deepEqual(archivedProject.pages,snapshots.reopened.pages);assert.deepEqual(archivedProject.versions,snapshots.reopened.versions);return {savedRevision:snapshots.saved.revision,reopenedRevision:snapshots.reopened.revision};
});
const originals=input.originals;
if(!Array.isArray(originals)||originals.length!==2){missing.push('originals（C01、C02 两件原返回）');}else{
 for(let i=0;i<2;i++){const original=originals[i];for(const key of ['componentId','versionId','png','sha256'])needed(original?.[key],`originals[${i}].${key}`);}
 if(layout&&snapshots.reopened)await check('两件原PNG主体显示框精确对应目标框',()=>{
  return originals.map((original,i)=>{
   const layer=page(snapshots.reopened).instances[i+2],decoded=alphaGeometry(file(original.png));
   const version=snapshots.reopened.versions.find(v=>v.id===layer.versionId),exported=layout.layers[i+2].version;
   assert.deepEqual(decoded.size,[version?.width,version?.height],'原PNG与工程版本尺寸不符');
   assert.deepEqual(decoded.size,[exported?.width,exported?.height],'原PNG与导出版本尺寸不符');
   assert.ok(decoded.visible,'原PNG没有alpha>0可见主体');
   const [width,height]=decoded.size,target=imageBoxes[i];
   assert.ok(box(layer).every(Number.isFinite)&&layer.width>0&&layer.height>0,'PNG placement必须为有限正尺寸');
   const measured=[['alpha>=128',decoded.solid],['alpha>0',decoded.visible]].filter(([,bounds])=>bounds).map(([alphaDefinition,alphaBounds])=>{
    const [left,top,right,bottom]=alphaBounds;
    return {alphaDefinition,alphaBounds,mappedBox:[layer.x+left/width*layer.width,layer.y+top/height*layer.height,(right-left)/width*layer.width,(bottom-top)/height*layer.height]};
   });
   // 仅允许少量乘除加带来的机器浮点舍入误差，不使用像素容差。
   const matching=measured.find(m=>m.mappedBox.every((value,j)=>Number.isFinite(value)&&Math.abs(value-target[j])<=Number.EPSILON*8*Math.max(1,Math.abs(value),Math.abs(target[j]))));
   assert.ok(matching,`${original.componentId} 主体框 ${JSON.stringify(measured)} 与目标 ${JSON.stringify(target)} 不符`);
   return {componentId:original.componentId,...matching,pngSize:decoded.size,placement:box(layer),targetBox:target,measurements:measured};
  });
 });
 if(layout&&archive&&snapshots.reopened)await check('两件原 PNG 字节、具体版本、正式导出及备份一致',async()=>{
  assert.deepEqual(originals.map(o=>o.componentId),['C01','C02']);assert.notEqual(originals[0].versionId,originals[1].versionId);assert.notEqual(originals[0].sha256,originals[1].sha256);
  for(let i=0;i<2;i++){const o=originals[i],bytes=await readFile(file(o.png));assert.equal(sha(bytes),o.sha256,'同次原返回冻结摘要');assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const layer=layout.layers[i+2];assert.equal(layer.versionId,o.versionId);assert.equal(layer.version.sha256,o.sha256);const version=snapshots.reopened.versions.find(v=>v.id===o.versionId);assert.equal(version.sha256,o.sha256);assert.equal(version.generation.componentId,o.componentId);assert.ok((archive.qualifications??[]).some(q=>q.versionId===o.versionId&&!q.error&&q.sha256===o.sha256&&q.qualification?.summary?.qualification?.all_qualified===true),'备份缺少原单件合格依据');assert.ok((await readFile(join(file(input.exportDirectory),'assets',o.versionId+'.png'))).equals(bytes));const entry=archive.files.find(f=>f.path==='assets/'+o.versionId+'.png');assert.ok(entry&&Buffer.from(entry.base64,'base64').equals(bytes));}
  return originals.map(({componentId,versionId,sha256,png})=>({componentId,versionId,sha256,originalPath:file(png)}));
 });
}
if(!needed(input.copyAssetsDirectory,'copyAssetsDirectory')){}else if(originals?.length===2&&snapshots.copyImported&&snapshots.copyReopened&&snapshots.reopened&&snapshots.originalAfterCopyEdit&&archive)await check('正式独立恢复、副本自有素材及数值编辑隔离',async()=>{
 const original=snapshots.reopened,copy=snapshots.copyImported,edited=snapshots.copyReopened;assert.notEqual(copy.id,input.projectId);assert.equal(copy.id,edited.id);assert.deepEqual(copy.pages,original.pages);assert.deepEqual(copy.versions,original.versions);assert.equal(copy.portableRecovery.sourceProjectId,input.projectId);assert.equal(copy.portableRecovery.archiveId,archive.id);
 for(const p of [copy,edited])for(const role of ['planning','editing'])assert.equal(p.conversationBindings[role].current,null,'副本不继承工作聊天');
 const ownAssets=file(input.copyAssetsDirectory);assert.equal(ownAssets.replaceAll('\\','/').split('/').at(-2),copy.id,'必须读取副本自身 ID 下的 assets 目录');assert.equal(ownAssets.replaceAll('\\','/').split('/').at(-1),'assets');
 assert.equal((await realpath(ownAssets)).toLowerCase(),ownAssets.toLowerCase(),'素材目录不能重定向到其他工程');
 const persisted=JSON.parse(await readFile(join(dirname(ownAssets),'project.json'),'utf8'));assert.equal(persisted.id,copy.id,'素材目录所属工程不符');assert.deepEqual(persisted.pages,edited.pages,'副本持久文件与冷重开快照不符');assert.deepEqual(persisted.versions,edited.versions);
 const imageLayers=layout.layers.filter(n=>n.type==='image');for(const layer of imageLayers){const bytes=await readFile(join(ownAssets,layer.versionId+'.png')),entry=archive.files.find(f=>f.path==='assets/'+layer.versionId+'.png');assert.ok(entry&&bytes.equals(Buffer.from(entry.base64,'base64')),'副本全部页面原PNG必须与备份一致');}
 for(const o of originals){const bytes=await readFile(join(ownAssets,o.versionId+'.png'));assert.ok(bytes.equals(await readFile(file(o.png))),'副本同次原返回PNG不符');}
 const expected=structuredClone(copy.pages),actual=structuredClone(edited.pages),target=expected.find(p=>p.id===input.pageId).instances.find(n=>n.type==='text'&&n.content==='金币 +100');assert.ok(target);target.content='金币 +200';
 const editedTarget=actual.find(p=>p.id===input.pageId)?.instances.find(n=>n.id===target.id);
 for(const layer of [target,editedTarget])for(const key of ['gradient','shadow','stroke'])if(layer?.style?.[key]===null)delete layer.style[key];
 assert.deepEqual(actual,expected,'副本冷重开后只改变指定数值文字');assert.equal(snapshots.originalAfterCopyEdit.id,input.projectId);assert.deepEqual(snapshots.originalAfterCopyEdit.pages,original.pages);assert.deepEqual(snapshots.originalAfterCopyEdit.versions,original.versions);assert.deepEqual(snapshots.originalAfterCopyEdit.conversationBindings,original.conversationBindings);
 for(const task of original.componentGeneration?.tasks??[])assert.ok(copy.portableRecovery.taskIds.includes(task.id),'历史任务必须归档');
 return {originalProjectId:input.projectId,copyProjectId:copy.id,copyAssetsDirectory:ownAssets,verifiedAssets:imageLayers.map(n=>n.versionId),editedText:'金币 +200',originalText:'金币 +100',bindingsInherited:false};
});
const failed=checks.filter(c=>c.status==='fail').length,status=failed?'fail':missing.length?'incomplete':'pass';
const result={kind:'reward-delivery-offline-artifacts',at:new Date().toISOString(),status,inputPath:resolve(options['--input']),inputSha256:sha(inputBytes),projectId:input.projectId,pageId:input.pageId,checks,missing:[...new Set(missing)],boundary:'仅核对所提供的正式产物。实际生成、宿主认可、操作顺序、图片与整屏视觉质量须由本轮操作和观察证据单独证明；不证明真实源目录离线恢复。'};
if(options['--output'])await writeFile(resolve(options['--output']),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(result,null,2));process.exitCode=status==='pass'?0:status==='fail'?1:2;

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';

// 以下夹具只验收离线检查器；不建立服务、真实工程或图片调用。
const cli=fileURLToPath(new URL('./reward-delivery-check.mjs',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=value=>Buffer.from(JSON.stringify(value));
function png(width,height,pixel){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const value of body){crc^=value;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 const raw=Buffer.alloc(height*(width*4+1));for(let y=0;y<height;y++)for(let x=0;x<width;x++)Buffer.from(pixel(x,y)).copy(raw,y*(width*4+1)+1+x*4);
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function fixture(t,{art=[png(2,2,()=>[180,20,30,255]),png(2,2,()=>[220,170,10,255])],placements=[[120,80,400,300],[220,276,200,56]],dimensions=[[2,2],[2,2]],valueEffects={}}={}){
 const temp=resolve('.scratch/verification-temp');await mkdir(temp,{recursive:true});const root=await mkdtemp(join(temp,'reward-check-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const projectId='11111111-1111-4111-8111-111111111111',copyId='22222222-2222-4222-8222-222222222222',pageId='reward-page',exportDirectory=join(root,'export'),copyAssetsDirectory=join(root,copyId,'assets');await mkdir(join(exportDirectory,'assets'),{recursive:true});await mkdir(copyAssetsDirectory,{recursive:true});
 const image=(id,versionId,b)=>({id,type:'image',versionId,componentId:id,name:id,x:b[0],y:b[1],width:b[2],height:b[3],rotation:0});
 const baselineLayers=[image('background','v0',[0,0,640,480]),image('overlay','v1',[0,0,640,480])];
 const versions=[{id:'v0',sha256:'58aeb13d67e866e8af188b4a1dc1f13d49ac57418bd9272c5d7fbedf70841913'},{id:'v1',sha256:'ba4dd656a249fe00613f398cc6e01c6d823b949e9695ee00322ce67256c5abff'}];
 const baseline={id:projectId,revision:1,pages:[{id:pageId,width:640,height:480,instances:baselineLayers}],versions:structuredClone(versions)};
 const baselineAssets=await Promise.all(['background','overlay'].map(name=>readFile(new URL('./reward-confirmation-'+name+'.png',import.meta.url))));
 for(let i=0;i<2;i++){await writeFile(join(exportDirectory,'assets','v'+i+'.png'),baselineAssets[i]);await writeFile(join(copyAssetsDirectory,'v'+i+'.png'),baselineAssets[i]);}
 const originals=[];for(let i=0;i<2;i++){const versionId='art-'+i,original=join(root,versionId+'.png');await writeFile(original,art[i]);await writeFile(join(exportDirectory,'assets',versionId+'.png'),art[i]);await writeFile(join(copyAssetsDirectory,versionId+'.png'),art[i]);originals.push({componentId:'C0'+(i+1),versionId,png:original,sha256:sha(art[i])});versions.push({id:versionId,sha256:sha(art[i]),width:dimensions[i][0],height:dimensions[i][1],generation:{componentId:'C0'+(i+1)}});}
 const textBoxes=[[160,110,320,40],[180,190,280,40],[250,286,140,36]],contents=['领取奖励','金币 +100','确认'];
 const textLayers=contents.map((content,i)=>({id:'t'+i,type:'text',content,x:textBoxes[i][0],y:textBoxes[i][1],width:textBoxes[i][2],height:textBoxes[i][3],rotation:0,style:{fontFamily:'Microsoft YaHei',fontSize:24,textAlign:'center',color:'#ffffff'}}));
 Object.assign(textLayers[1].style,valueEffects);
 const project={id:projectId,revision:9,pages:[{id:pageId,width:640,height:480,instances:[...baselineLayers,image('C01','art-0',placements[0]),image('C02','art-1',placements[1]),...textLayers]}],versions,conversationBindings:{planning:{current:{threadId:'original-design'}},editing:{current:{threadId:'original-components'}}},componentGeneration:{tasks:[{id:'task-1'},{id:'task-2'}]}};
 const archive={format:'layerscene-editable-project',version:1,id:'archive-1',source:{projectId,directory:join(root,projectId)},files:[{path:'project.json',base64:encode(project).toString('base64'),size:encode(project).length,sha256:sha(encode(project))},...originals.map((o,i)=>({path:'assets/'+o.versionId+'.png',base64:art[i].toString('base64'),size:art[i].length,sha256:o.sha256})),...baselineAssets.map((b,i)=>({path:'assets/v'+i+'.png',base64:b.toString('base64'),size:b.length,sha256:sha(b)}))],qualifications:originals.map(o=>({versionId:o.versionId,sha256:o.sha256,qualification:{summary:{qualification:{all_qualified:true}}}}))};archive.digest=sha(encode(archive));
 const fonts=textLayers.map(t=>({instanceId:t.id,fontFamily:t.style.fontFamily,available:true})),layout={projectId,pageId,revision:9,pageDigest:'frozen-page',listDigest:'frozen-list',width:640,height:480,layers:project.pages[0].instances.map((l,z)=>({...l,z,effectiveVisible:true,...(l.type==='image'?{asset:'assets/'+l.versionId+'.png',version:versions.find(v=>v.id===l.versionId)}:{})})),ordinaryTexts:textLayers.map(t=>({content:t.content,instanceId:t.id})),quality:{fonts}};
 const before=png(640,480,()=>[16,48,80,255]),after=png(640,480,(x,y)=>x>=120&&x<520&&y>=80&&y<380?[180,20,30,255]:[16,48,80,255]);await writeFile(join(root,'baseline.png'),before);
 await writeFile(join(exportDirectory,'layout.json'),encode(layout));await writeFile(join(exportDirectory,'project.layerscene.json'),encode(archive));await writeFile(join(exportDirectory,'preview.png'),after);await writeFile(join(exportDirectory,'components.md'),'夹具组件清单');await writeFile(join(exportDirectory,'extra.json'),'{}');
 const copy={...structuredClone(project),id:copyId,conversationBindings:{planning:{current:null},editing:{current:null}},portableRecovery:{sourceProjectId:projectId,archiveId:archive.id,taskIds:['task-1','task-2']}};
 const edited=structuredClone(copy);edited.pages[0].instances[5].content='金币 +200';
 await writeFile(join(root,copyId,'project.json'),encode(edited));
 const snapshots={baseline,saved:project,reopened:project,copyImported:copy,copyReopened:edited,originalAfterCopyEdit:project},paths={};for(const [name,value]of Object.entries(snapshots)){paths[name]=join(root,name+'.json');await writeFile(paths[name],encode(value));}
 const manifest={projectId,pageId,revision:9,pageDigest:'frozen-page',listDigest:'frozen-list',exportId:'fixture-export',projectBackup:{digest:archive.digest,archiveId:archive.id},files:[]};
 const refresh=async()=>{manifest.files=[];for(const path of ['layout.json','project.layerscene.json','preview.png','components.md','extra.json','assets/v0.png','assets/v1.png',...originals.map(o=>'assets/'+o.versionId+'.png')]){const bytes=await readFile(join(exportDirectory,path));manifest.files.push({path,sha256:sha(bytes),bytes:bytes.length});}await writeFile(join(exportDirectory,'manifest.json'),encode(manifest));};await refresh();
 const input={projectId,pageId,exportDirectory,baselinePreview:join(root,'baseline.png'),baselineSha256:sha(before),originals,snapshots:paths,copyAssetsDirectory};const inputPath=join(root,'input.json');
 const run=async()=>{await writeFile(inputPath,encode(input));const result=spawnSync(process.execPath,[cli,'--input',inputPath],{encoding:'utf8',maxBuffer:4*1024*1024,windowsHide:true});assert.ok(result.stdout,result.stderr);return {code:result.status,result:JSON.parse(result.stdout)};};
 const persistEdited=async()=>{await writeFile(paths.copyReopened,encode(edited));await writeFile(join(copyAssetsDirectory,'..','project.json'),encode(edited));};
 return {root,input,run,refresh,exportDirectory,paths,layout,project,copy,edited,persistEdited};
}
test('缺证据明确未完成，不给出成功',async t=>{const f=await fixture(t);delete f.input.originals;const r=await f.run();assert.equal(r.code,2);assert.equal(r.result.status,'incomplete');assert.ok(r.result.missing.some(m=>m.includes('originals')));});
test('完整合成产物通过结构核对，结论声明边界',async t=>{const f=await fixture(t),r=await f.run();assert.equal(r.code,0,JSON.stringify(r.result));assert.equal(r.result.status,'pass');assert.match(r.result.boundary,/视觉质量.*单独证明/);});

test('副本仅改数值且将原关闭文字效果显式保存为null时通过',async t=>{
 const f=await fixture(t),target=f.edited.pages[0].instances[5];Object.assign(target.style,{gradient:null,shadow:null,stroke:null});
 await f.persistEdited();const r=await f.run();
 assert.equal(r.code,0,JSON.stringify(r.result.checks.map(({name,status})=>({name,status}))));assert.equal(r.result.status,'pass');
});

test('副本目标数值层关闭效果由null存为缺省时语义一致',async t=>{
 const f=await fixture(t,{valueEffects:{gradient:null,shadow:null,stroke:null}});for(const key of ['gradient','shadow','stroke'])delete f.edited.pages[0].instances[5].style[key];await f.persistEdited();assert.equal((await f.run()).code,0);
});

test('副本目标数值层新增非空或非法效果仍拒绝',async t=>{
 const cases=[['gradient',{startColor:'#ffffff',endColor:'#000000',angle:180}],['shadow',{offsetX:1,offsetY:2,blur:3,color:'#000000'}],['stroke',{width:1,color:'#000000'}],['gradient',false],['shadow',{}]];
 for(const [index,[key,value]]of cases.entries())await t.test(key+'-'+index,async t=>{const f=await fixture(t);f.edited.pages[0].instances[5].style[key]=value;await f.persistEdited();const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('编辑隔离')&&c.status==='fail'&&c.error.includes('只改变指定数值文字')));});
});

test('副本非目标文字关闭效果表示变化仍拒绝',async t=>{
 const f=await fixture(t);f.edited.pages[0].instances[4].style.shadow=null;await f.persistEdited();const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('编辑隔离')&&c.status==='fail'&&c.error.includes('只改变指定数值文字')));
});

test('副本目标数值层的几何及其他样式变化仍拒绝',async t=>{
 for(const [name,change]of [['位置',n=>n.x++],['字号',n=>n.style.fontSize++],['其他关闭键',n=>n.style.other=null]])await t.test(name,async t=>{const f=await fixture(t);change(f.edited.pages[0].instances[5]);await f.persistEdited();const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('编辑隔离')&&c.status==='fail'&&c.error.includes('只改变指定数值文字')));});
});

test('C02原PNG保留透明留白并将实心主体精确映射到固定目标框',async t=>{
 const f=await fixture(t,{art:[png(2,2,()=>[180,20,30,255]),png(2170,725,(x,y)=>x>=13&&x<2152&&y>=64&&y<664?[220,170,10,128]:x>=5&&x<2160&&y>=60&&y<670?[220,170,10,127]:[0,0,0,0])],dimensions:[[2,2],[2170,725]],placements:[[120,80,400,300],[218.78447872837774,270.02666666666664,202.8985507246377,67.66666666666667]]});
 const r=await f.run();assert.equal(r.code,0,JSON.stringify(r.result));
 const geometry=r.result.checks.find(c=>c.name.includes('主体显示框'));assert.equal(geometry.status,'pass');
 assert.deepEqual(geometry.detail[1].alphaBounds,[13,64,2152,664]);assert.deepEqual(geometry.detail[1].targetBox,[220,276,200,56]);
});

test('C01非零alpha外轮廓精确覆盖目标且实心主体内缩时通过',async t=>{
 const f=await fixture(t,{art:[png(4,4,(x,y)=>x>=1&&x<3&&y>=1&&y<3?[180,20,30,255]:[180,20,30,127]),png(2,2,()=>[220,170,10,255])],dimensions:[[4,4],[2,2]]});
 const before=await readFile(f.input.originals[0].png),r=await f.run();assert.equal(r.code,0,JSON.stringify(r.result));
 const geometry=r.result.checks.find(c=>c.name.includes('主体显示框'));assert.equal(geometry.detail[0].alphaDefinition,'alpha>0');assert.deepEqual(geometry.detail[0].alphaBounds,[0,0,4,4]);
 assert.deepEqual(await readFile(f.input.originals[0].png),before,'CLI保留原PNG全部字节');
});

test('实际解码PNG尺寸与正式版本尺寸证据不符时拒绝',async t=>{
 const f=await fixture(t,{dimensions:[[2,2],[3,2]]}),r=await f.run();
 assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('主体显示框')&&c.status==='fail'&&c.error.includes('尺寸')));
});

test('C01主体微小位移也拒绝，不接受像素位置容差',async t=>{
 const f=await fixture(t,{placements:[[120.00000001,80,400,300],[220,276,200,56]]}),r=await f.run();
 assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('主体显示框')&&c.status==='fail'&&c.error.includes('C01 主体框')));
});

test('C02主体错误缩放时拒绝',async t=>{
 const f=await fixture(t,{placements:[[120,80,400,300],[220,276,200,56.00000001]]}),r=await f.run();
 assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('主体显示框')&&c.status==='fail'&&c.error.includes('C02 主体框')));
});

test('原PNG整画布框正确但实际alpha主体偏移时拒绝',async t=>{
 const f=await fixture(t,{art:[png(2,2,(x,y)=>x===1?[180,20,30,255]:[0,0,0,0]),png(2,2,()=>[220,170,10,255])]}),r=await f.run();
 assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('主体显示框')&&c.status==='fail'&&c.error.includes('C01 主体框')));
});

test('全透明原PNG即使所有摘要一致也拒绝',async t=>{
 const f=await fixture(t,{art:[png(2,2,()=>[0,0,0,0]),png(2,2,()=>[220,170,10,255])]}),r=await f.run();
 assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('主体显示框')&&c.status==='fail'&&c.error.includes('没有alpha')));
});
test('右边界 x=520 外一个 RGBA 像素改变即失败',async t=>{const f=await fixture(t);const pngBytes=png(640,480,(x,y)=>x===520&&y===80?[1,2,3,4]:x>=120&&x<520&&y>=80&&y<380?[180,20,30,255]:[16,48,80,255]);await writeFile(join(f.exportDirectory,'preview.png'),pngBytes);await f.refresh();const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('逐像素')&&c.status==='fail'));});
test('文字改变即使其他工程快照有效也失败',async t=>{const f=await fixture(t);f.project.pages[0].instances[5].content='金币 +101';await writeFile(f.paths.reopened,encode(f.project));const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('文字内容字体层级')&&c.status==='fail'));});
test('原生成 PNG 被替换时拒绝具体版本一致结论',async t=>{const f=await fixture(t);await writeFile(f.input.originals[0].png,png(2,2,()=>[1,2,3,255]));const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('原 PNG')&&c.status==='fail'));});
test('副本素材读取指向原项目目录时拒绝隔离结论',async t=>{const f=await fixture(t);f.input.copyAssetsDirectory=join(f.root,f.input.projectId,'assets');const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('编辑隔离')&&c.status==='fail'));});
test('副本编辑后原工程内容改变即失败',async t=>{const f=await fixture(t);f.project.pages[0].instances[5].content='金币 +200';await writeFile(f.paths.originalAfterCopyEdit,encode(f.project));const r=await f.run();assert.equal(r.code,1);assert.ok(r.result.checks.some(c=>c.name.includes('编辑隔离')&&c.status==='fail'));});
test('副本缺少原有蒙层素材时拒绝完整交付',async t=>{const f=await fixture(t);await rm(join(f.input.copyAssetsDirectory,'v1.png'));const r=await f.run();assert.equal(r.code,1,'副本必须保留底图、蒙层和两件美术全部四张PNG');});

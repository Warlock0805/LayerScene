import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

async function setup(t,{componentProductionSkillDirectory}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-resume-'));
 const projects=join(root,'projects');
 const {origin,server}=await startTestServer(()=>createEditorServer({root:projects,componentProductionSkillDirectory}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await (await fetch(`${origin}/batch-workbench`)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const request=(path,input)=>fetch(`${origin}${path}`,{method:input===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
 const call=async(path,input)=>{
  const response=await request(path,input),text=await response.text();
  assert.equal(response.status,200,text);
  return JSON.parse(text);
 };
 const original=Buffer.from(solidPng(7,6,[44,54,64,255]),'base64'),visual=Buffer.from(solidPng(9,8,[74,84,94,255]),'base64');
 const originalPath=join(root,'官职原图.png'),visualPath=join(root,'官职效果图.png');
 await Promise.all([writeFile(originalPath,original),writeFile(visualPath,visual)]);
 const batch=await call('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:originalPath,businessState:'可领取'}]});
 return {root,projects,origin,call,request,original,visual,originalPath,visualPath,batch,itemId:batch.items[0].id,route:`/api/batch-workbench/${batch.id}/resume`};
}

test('已有采用凭据将确切效果图带入组件分析，登记后重开仍可读取原字节',async t=>{
 const f=await setup(t),projectId=randomUUID(),pageId=randomUUID(),candidateId=randomUUID(),attemptId=randomUUID();
 const data=join(f.root,projectId),recordPath=join(data,'project.json'),referenceId=randomUUID(),sourceId=randomUUID();
 const raw=`visual-drafts/${candidateId}/original.png`,selected=`references/${referenceId}.png`;
 await Promise.all([mkdir(join(data,'visual-drafts',candidateId),{recursive:true}),mkdir(join(data,'references'),{recursive:true})]);
 const inputDigest='a'.repeat(64);
 const record={id:projectId,name:'历史工程',revision:17,pages:[{id:pageId,name:'官职',width:9,height:8,instances:[]}],
  visualDrafts:{candidates:[{id:candidateId,pageId,attemptId,file:raw,sha256:sha(f.visual),inputDigest,status:'user-confirmed'}],
   attempts:[{id:attemptId,context:{pageId,input:{pageId,digest:inputDigest,structureReferenceId:sourceId}}}],
   pageSelections:{[pageId]:{pageId,candidateId,referenceId,inputDigest,actor:'user',confirmationEvidence:'用户在官职页采用效果图',confirmedAt:'2026-11-30T02:29:17.579Z',target:{width:9,height:8}}}},
  referencePlanning:{references:[{id:sourceId,file:`references/${sourceId}.png`,sha256:sha(f.original)},{id:referenceId,file:selected,sha256:sha(f.visual),source:{kind:'visual-draft',candidateId}}]}};
 const recordBytes=JSON.stringify(record);
 await Promise.all([writeFile(join(data,raw),f.visual),writeFile(join(data,selected),f.visual),writeFile(join(data,'references',`${sourceId}.png`),f.original),writeFile(recordPath,recordBytes)]);
 const pending={action:'register',kind:'visual',itemId:f.itemId,filePath:f.visualPath};
 const [draft]=(await f.call(f.route,pending)).entries;
 assert.equal(draft.status,'pending');
 const input={...pending,evidence:{kind:'project',recordPath,pageId,candidateId}};
 const result=await f.call(f.route,input),[entry]=result.entries;
 assert.equal(result.entries.length,1);
 assert.equal(entry.id,draft.id);
 assert.equal(entry.status,'adopted',entry.reason);
 assert.equal(entry.provenance.candidateId,candidateId);
 assert.equal(entry.provenance.projectRevision,17);
 assert.equal(entry.artifact.sha256,sha(f.visual));
 assert.equal(entry.original.path,f.originalPath);
 assert.deepEqual(entry.designSize,{width:9,height:8});
 assert.deepEqual(result.items[0].stage,{kind:'component-analysis',basisId:entry.id});
 const reopened=await f.call(f.route);
 assert.deepEqual(reopened,result);
 const response=await f.request(`${f.route}/${entry.id}/image`);
 assert.equal(response.status,200);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),f.visual);
 assert.deepEqual(await f.call(f.route,input),result);
 assert.equal(await readFile(recordPath,'utf8'),recordBytes);
 assert.deepEqual(await f.call('/api/projects'),[]);
});

test('批次只保存图版元数据，旧记录的重复 PNG 在下次保存时移除',async t=>{
 const f=await setup(t);
 const pending={action:'register',kind:'visual',itemId:f.itemId,filePath:f.visualPath};
 const [visual]=(await f.call(f.route,pending)).entries;
 const path=f.batch.recordPath;
 const raw=JSON.parse(await readFile(path,'utf8'));
 assert.equal(raw.resume.entries[0].artifact.png,undefined);
 raw.resume.entries[0].artifact.png=f.visual.toJSON();
 raw.pageRestorations=[{versions:[{source:{...raw.resume.entries[0].artifact,versionId:visual.id}}]}];
 await writeFile(path,JSON.stringify(raw));
 await f.call(f.route,{action:'confirm',entryId:visual.id,sha256:sha(f.visual),sourceSha256:sha(f.original),evidence:'用户确认采用视觉稿'});
 const listPath=join(f.root,'官职效果图(组件列表).md');
 await writeFile(listPath,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 奖励箱 | 保留绿铜箱体，去掉周围背景。 | 透明PNG | chest |\n');
 await f.call(f.route,{action:'register',kind:'list',itemId:f.itemId,basisId:visual.id,filePath:listPath});
 const migrated=JSON.parse(await readFile(path,'utf8'));
 const [effect,list]=migrated.resume.entries;
 assert.equal(effect.artifact.png,undefined);
 assert.equal(list.basis.png,undefined);
 assert.deepEqual(migrated.pageRestorations[0].versions[0].source,{...effect.artifact,versionId:visual.id});
 assert.equal(migrated.resume.visuals[f.itemId],visual.id);
 assert.equal(effect.artifact.sha256,sha(f.visual));
 const response=await f.request(`${f.route}/${visual.id}/image`);
 assert.equal(response.status,200);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),f.visual);
});

test('整理已有五列清单可核对实际边界并确认部分范围，原文件换版后回到待核对',async t=>{
 const f=await setup(t),filePath=join(f.root,'官职原图(组件列表).md');
 const markdown=[
  '| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |',
  '| --- | --- | --- | --- | --- |',
  '| C01 | 奖励箱 | 包含绿铜箱体和合页，排除奖励数字和红色提示标记。 | 透明PNG | chest |',
  '| C02 | 返回箭头 | 包含相连的箭头和底座，不包含背景。 | 透明PNG | back-arrow |'
 ].join('\n')+'\n';
 await writeFile(filePath,markdown);
 const result=await f.call(f.route,{action:'register',kind:'list',itemId:f.itemId,filePath});
 const [entry]=result.entries;
 assert.equal(entry.status,'pending');
 assert.equal(entry.basis.sha256,sha(f.original));
 assert.deepEqual(entry.rows.map(({id,includes,excludes})=>[id,includes,excludes]),[
  ['C01','绿铜箱体和合页','奖励数字和红色提示标记'],['C02','相连的箭头和底座','背景']
 ]);
 assert.deepEqual(result.items[0].stage,{kind:'component-list-review',basisId:null,listId:entry.id});
 assert.equal(await (await f.request(`${f.route}/${entry.id}/list`)).text(),markdown);
 const confirm={action:'confirm',entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:entry.basis.sha256,
  componentIds:['C02'],evidence:'用户明确选择该图版的返回箭头'};
 const confirmed=await f.call(f.route,confirm);
 assert.equal(confirmed.entries[0].status,'confirmed');
 assert.deepEqual(confirmed.entries[0].confirmation.componentIds,['C02']);
 assert.deepEqual(confirmed.items[0].stage,{kind:'component-list',basisId:null,listId:entry.id});
 assert.equal(await readFile(filePath,'utf8'),markdown);
 await writeFile(filePath,markdown.replace('返回箭头','另一版箭头'));
 const reopened=await f.call(f.route);
 assert.equal(reopened.entries[0].status,'pending');
 assert.equal(reopened.entries[0].canConfirm,false);
 assert.equal(reopened.items[0].stage.kind,'component-list-review');
 assert.equal((await f.request(f.route,confirm)).status,409);
 assert.equal((await f.request(`${f.route}/${entry.id}/list`)).status,409);
});

test('工作台可登记候选、采用该字节版本、打开组件分析并返回批次',async t=>{
 const f=await setup(t);
 const page=await openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}`,modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#batch-resume-toggle'),'接续入口可见');
 await page.click('#batch-resume-toggle');
 page.$('#batch-resume-file').value=f.visualPath;
 await page.$('#batch-resume-form').onsubmit({preventDefault(){}});
 assert.match(page.$('#batch-resume-detail-title').textContent,/效果图待核对/);
 assert.equal(page.$('#batch-resume-visual').alt,'效果图');
 const [entry]=(await f.call(f.route)).entries;
 assert.equal(page.location.searchParams.get('resumeEntryId'),entry.id);
 const stale=await f.request(f.route,{action:'confirm',entryId:entry.id,sha256:sha(f.original),sourceSha256:sha(f.original),evidence:'用户明确采用'});
 assert.equal(stale.status,409);
 await page.click('#batch-resume-approve');
 assert.match(page.$('#batch-resume-detail-title').textContent,/组件分析/);
 await page.click('#batch-resume-add-list');
 assert.equal(page.$('#batch-resume-kind').value,'list');
 assert.equal(page.$('#batch-resume-basis').value,entry.id);
 await page.click('#batch-resume-back');
 assert.equal(page.$('#batch-resume-inspector').hidden,true);
 assert.equal(page.location.searchParams.get('resumeEntryId'),null);
 assert.equal(page.document.activeElement.id,`batch-resume-stage-${f.itemId}`);
});

const evidenceRoot=process.env.LAYERSCENE_RESUME_EVIDENCE_ROOT;
test('实物接续桃园乱斗的采用稿和待审变体，以及原 skill 确认的五列清单', {skip:!evidenceRoot},async t=>{
 const f=await setup(t,{componentProductionSkillDirectory:process.env.LAYERSCENE_COMPONENT_SKILL});
 const taoyuan=join(evidenceRoot,'.scratch','codex-workflow-redesign','acceptance','taoyuan-20261202');
 const sample=JSON.parse(await readFile(join(taoyuan,'sample.json'),'utf8')),originalProject=join(sample.sourceProject,'project.json');
 const production=join(evidenceRoot,'.scratch','codex-chat-and-canvas','evidence','10-component-source');
 const restyle=join(evidenceRoot,'.scratch','codex-chat-and-canvas','evidence','04-restyle-source');
 const listPath=join(production,'settings-confirm(组件列表).md'),outputDirectory=join(production,'settings-confirm切图');
 const settings=join(production,'settings-confirm.png'),confirmationPath=join(production,'batch-confirmation.json');
 const screens=join(restyle,'screens'),styleRecord=join(screens,'ui-style-job.json');
 const [adopted,candidate]=sample.pages.slice(1);
 const batch=await f.call('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:f.root,files:[
  {filePath:join(taoyuan,adopted.original.copy),businessState:'可领取'},
  {filePath:join(taoyuan,candidate.original.copy),businessState:'已领取'},
  {filePath:settings},{filePath:join(screens,'settings.png')}
 ]});
 const route=`/api/batch-workbench/${batch.id}/resume`;
 const [adoptedItem,candidateItem,componentItem,stylingItem]=batch.items;
 const originalPaths=[originalProject,listPath,confirmationPath,styleRecord];
 const before=await Promise.all(originalPaths.map(path=>readFile(path).then(sha)));
 for(const [page,item] of [[adopted,adoptedItem],[candidate,candidateItem]]){
  await f.call(route,{action:'register',kind:'visual',itemId:item.id,filePath:join(taoyuan,page.art.copy),
   evidence:{kind:'project',recordPath:originalProject,pageId:page.pageId,candidateId:page.candidateId}});
 }
 await f.call(route,{action:'register',kind:'list',itemId:componentItem.id,filePath:listPath,evidence:{outputDirectory,confirmationPath}});
 await f.call(route,{action:'register',kind:'visual',itemId:stylingItem.id,filePath:join(screens,'ai生成','settings.png'),
  evidence:{kind:'restyle',recordPath:styleRecord,materialsRoot:restyle,stem:'settings'}});
 const result=await f.call(route),[first,second,list,formal]=result.entries;
 assert.equal(first.status,'adopted',first.reason);
 assert.equal(first.artifact.sha256,adopted.art.sha256);
 assert.deepEqual(first.designSize,adopted.approvalTarget);
 assert.equal(first.original.sha256,adopted.original.sha256);
 assert.equal(second.status,'pending',second.reason);
 assert.match(second.reason,/待用户采用/);
 assert.equal(list.status,'confirmed',list.reason);
 assert.equal(list.provenance.revision,1);
 assert.equal(list.confirmation.confirmationId,'408c1dcc83694d7fa13c312090607d0d');
 assert.deepEqual(list.confirmation.componentIds,['C01']);
 assert.equal(list.artifact.sha256,'45ef8c6e66248a671a3759b25a1622794954b326705068024d464f34b02e932d');
 assert.match(list.rows[0].includes,/蓝色填充/);
 assert.match(list.rows[0].excludes,/SAVE/);
 assert.equal(formal.status,'pending',formal.reason);
 assert.equal(formal.provenance?.skillStatus,'accepted',formal.reason);
 assert.equal(formal.artifact.sha256,'72543ea5890be6392b984582cac45ee2c96918c2bfb4808f3b8a4e2b23d4095f');
 assert.deepEqual(result.items.map(item=>item.stage.kind),['component-analysis','visual-review','component-list','visual-review']);
 assert.deepEqual(await Promise.all(originalPaths.map(path=>readFile(path).then(sha))),before);
 assert.deepEqual(await f.call('/api/projects'),[]);
});

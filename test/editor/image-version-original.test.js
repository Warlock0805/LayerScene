import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-image-version-original-'));
 let active;
 const close=async()=>{
  if(!active)return;
  const {server}=active;
  active=null;
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 };
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 async function start(){
  await close();
  active=await startTestServer(()=>createEditorServer({root}));
  const {origin}=active,html=await(await fetch(origin)).text();
  const token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const request=async path=>{
   const response=await fetch(new URL(path,origin),{headers:{'x-layerscene-token':token}});
   assert.ok(response.ok,await response.clone().text());
   return response;
  };
  return {
   graph:async(projectId,pageId)=>(await request('/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas')).json(),
   image:async path=>Buffer.from(await(await request(path)).arrayBuffer()),
   open:async(projectId,pageId)=>{
    const params=new URLSearchParams({projectId,pageId,view:'versions'});
    const page=await openEditorPage({origin:origin+'?'+params,projectId});
    t.after(()=>page.dispose());
    return page;
   },
  };
 }
 const seed=async(project,files)=>{
  const directory=join(root,project.id);
  await mkdir(directory,{recursive:true});
  for(const [file,bytes] of files){
   const path=join(directory,file);
   await mkdir(dirname(path),{recursive:true});
   await writeFile(path,bytes);
  }
  await writeFile(join(directory,'project.json'),JSON.stringify(project));
 };
 return {seed,start};
}

async function replaceOriginal(page,png){
 assert.equal(page.$('#canvas-page-menu').hidden,false);
 assert.equal(page.$('#page-source-choose').textContent,'更换原图');
 const picker=page.$('#page-source-file');
 let opened=false;
 picker.click=()=>{opened=true;};
 await page.click('#page-source-choose');
 assert.equal(opened,true);
 picker.files=[{name:'新原图.png',size:png.length,png:png.toString('base64')}];
 await picker.onchange();
 await page.waitFor(()=>page.$('#notice').textContent.includes('原图已更换'),'原入口保存新原图');
}

test('从既有入口更换旧工程的原图，冷重开后旧原图和分支仍对应实际输入',async t=>{
 const {seed,start}=await fixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),layerId=randomUUID(),componentId=randomUUID(),oldId=randomUUID();
 const candidateId=randomUUID(),branchId=randomUUID(),unverifiedId=randomUUID();
 const oldPng=solidPng(30,20),candidatePng=solidPng(30,20,72),newPng=solidPng(36,24);
 const oldFile='assets/'+oldId+'.png';
 const candidate=(id,skill)=>({id,pageId,file:'visual-drafts/'+id+'/original.png',
  sha256:digest(candidatePng),width:30,height:20,skill});
 const first=candidate(candidateId,{sourceVersionId:oldId,sourceSha256:digest(oldPng)});
 const branch=candidate(branchId,{sourceVersionId:candidateId,sourceSha256:digest(candidatePng)});
 const unverified=candidate(unverifiedId,{sourceVersionId:oldId,sourceSha256:'f'.repeat(64)});
 await seed({
  schemaVersion:1,id:projectId,name:'旧工程',revision:1,
  components:[{id:componentId,name:'旧原图'}],
  versions:[{id:oldId,componentId,mime:'image/png',width:30,height:20,sha256:digest(oldPng),originalFile:oldFile}],
  pages:[{id:pageId,name:'奖励界面',width:30,height:20,groups:[],instances:[
   {id:layerId,type:'image',name:'旧原图.png',componentId,versionId:oldId,width:30,height:20,x:0,y:0,rotation:0},
  ]}],
  visualDrafts:{candidates:[first,branch,unverified],attempts:[],approvals:[],requests:[]},
 },[[oldFile,oldPng],...[first,branch,unverified].map(item=>[item.file,candidatePng])]);
 const firstConnection=await start(),page=await firstConnection.open(projectId,pageId);
 const graphBefore=await firstConnection.graph(projectId,pageId);
 assert.equal(graphBefore.currentOriginalId,oldId);
 assert.equal(graphBefore.nodes.find(node=>node.id===candidateId).parent.nodeId,oldId);
 await replaceOriginal(page,newPng);
 page.dispose();

 const reopened=await start(),coldPage=await reopened.open(projectId,pageId);
 const graph=await reopened.graph(projectId,pageId);
 assert.notEqual(graph.currentOriginalId,oldId);
 const old=graph.nodes.find(node=>node.id===oldId),current=graph.nodes.find(node=>node.id===graph.currentOriginalId);
 assert.deepEqual([old?.status,current?.status],['历史原图','当前原图']);
 assert.equal(current.parent,null);
 assert.equal(old.parent,null);
 assert.deepEqual(graph.nodes.find(node=>node.id===candidateId).parent,{nodeId:oldId,versionId:oldId,sha256:digest(oldPng)});
 assert.equal(graph.nodes.find(node=>node.id===branchId).parent.nodeId,candidateId);
 assert.equal(graph.nodes.find(node=>node.id===unverifiedId).parent,null);
 assert.equal(graph.adoptedNodeId,null);
 for(const [node,png] of [[old,oldPng],[current,newPng]]){
  await coldPage.click('#image-version-node-'+node.id);
  assert.equal(coldPage.$('#image-version-detail').hidden,false);
  assert.deepEqual(await reopened.image(coldPage.$('#image-version-detail').querySelector('img').src),png);
 }
});

test('更换为独立原图后，已采用整图和来源待核对的旧素材仍可查阅',async t=>{
 const {seed,start}=await fixture(t);
 const projectId=randomUUID(),pageId=randomUUID(),originalId=randomUUID(),adoptedId=randomUUID();
 const reviewedId=randomUUID(),uncertainId=randomUUID();
 const originalPng=solidPng(30,20),adoptedPng=solidPng(30,20,72),uncertainPng=solidPng(30,20,48);
 const reference=(id,name,png,source)=>({id,name,file:'references/'+id+'.png',role:'structure',
  sha256:digest(png),width:30,height:20,source});
 const original=reference(originalId,'已登记原图.png',originalPng,{kind:'page-source',pageId,createdAt:'2025-01-01T00:00:00.000Z'});
 const reviewed=reference(reviewedId,'已采用整图.png',adoptedPng,{kind:'visual-draft',candidateId:adoptedId});
 const uncertain=reference(uncertainId,'来源待核对.png',uncertainPng);
 const adopted={id:adoptedId,pageId,file:'visual-drafts/'+adoptedId+'/original.png',sha256:digest(adoptedPng),
  width:30,height:20,skill:{sourceVersionId:originalId,sourceSha256:digest(originalPng)}};
 await seed({
  schemaVersion:1,id:projectId,name:'已有采用的工程',revision:1,components:[],versions:[],
  pages:[{id:pageId,name:'已有采用的界面',width:30,height:20,groups:[],instances:[]}],
  referencePlanning:{references:[original,reviewed,uncertain],requests:[],versions:[],approvals:[]},
  visualDrafts:{candidates:[adopted],attempts:[],approvals:[],requests:[],
   pageSelections:{[pageId]:{pageId,candidateId:adoptedId,referenceId:reviewedId,confirmedAt:'2025-01-01T01:00:00.000Z'}}},
 },[[original.file,originalPng],[reviewed.file,adoptedPng],[adopted.file,adoptedPng],[uncertain.file,uncertainPng]]);
 const first=await start(),page=await first.open(projectId,pageId);
 await replaceOriginal(page,solidPng(36,24));
 page.dispose();

 const reopened=await start(),graph=await reopened.graph(projectId,pageId);
 assert.equal(graph.adoptedNodeId,adoptedId);
 const retained=graph.nodes.find(node=>node.id===graph.adoptedNodeId);
 assert.equal(retained.parent.nodeId,originalId);
 assert.deepEqual(await reopened.image(retained.preview.url),adoptedPng);
 assert.ok(!graph.nodes.some(node=>node.id===uncertainId));
 const coldPage=await reopened.open(projectId,pageId);
 await coldPage.click('#assets-button');
 const unclassified=coldPage.$('#reference-'+uncertainId);
 assert.match(unclassified.querySelector('p').textContent,/来源待核对\.png/);
 assert.deepEqual(await reopened.image(unclassified.querySelector('img').src),uncertainPng);
});

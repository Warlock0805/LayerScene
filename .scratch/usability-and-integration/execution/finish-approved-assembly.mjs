import { writeFile } from 'node:fs/promises';
const origin='http://127.0.0.1:4325',id='80b241b8-8aa7-442b-ad55-7d6efc693da4',batchId='60bcdcb3-a563-40f1-8fc2-24a5fe6154a4';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function api(path,body){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const value=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(value));return value;}
const p=await api('/api/projects/'+id),b=p.sceneAssembly.batches.find(v=>v.id===batchId),page=p.pages.find(v=>v.id===b.pageId);
if(b.texts.length!==14||b.members.length!==2||b.members.some(m=>!p.componentGeneration.tasks.some(t=>t.requestId===m.requestId&&t.status==='applied')))throw Error('原清单或组件完成状态不符');
const title=page.instances.find(v=>v.id===b.textBindings[b.texts[0].textRef]);
if(title?.name!=='标题 · 侠侣'||title.content!=='侠侣')throw Error('需保留的人工标题状态不符');
// 坐标来自实际观察的941×1671原图；只使用原清单已有条目。
const rows=[
 ['结伴',432,260,100,51,40,'#e8e9df'],['羁绊',700,260,101,51,40,'#e8e9df'],
 ['重置',105,696,70,43,31,'#f8f6e8'],['归隐',191,696,70,43,31,'#f8f6e8'],
 ['传功',237,1018,94,55,43,'#e8e9df'],['洗练',641,1018,96,55,43,'#e8e9df'],
 ['上阵',270,1408,92,61,45,'#e8e9df'],['升级',557,1408,94,62,45,'#231c0e'],
 ['0',402,196,36,45,31,'#e8d193'],['10',730,1418,55,46,34,'#231c0e'],
 ['100',786,1185,54,36,24,'#cd2626'],['侠侣(0/6)',405,1096,145,49,30,'#1d211d'],
 ['啊啊',191,435,38,94,32,'#a32c24']
];
if(rows.some((r,i)=>r[0]!==b.texts[i+1].content))throw Error('冻结普通文字内容不符');
const last=b.plans.at(-1),texts=[{...last.texts.find(v=>v.textRef===b.texts[0].textRef),instanceId:title.id,createNew:false}];
for(const [index,[content,x,y,width,height,fontSize,color]] of rows.entries()){
 const t=b.texts[index+1],existing=b.textBindings?.[t.textRef];
 texts.push({textRef:t.textRef,...(existing?{instanceId:existing}:{createNew:true}),placement:{x,y,width,height,rotation:0},style:{fontFamily:'Microsoft YaHei',fontSize,color,textAlign:'center',fontWeight:content==='侠侣(0/6)'?700:400,lineHeight:1.1,...(['重置','归隐'].includes(content)?{stroke:{width:2,color:'#202b23'}}:{})},z:31+index,evidence:`实际对照冻结源图的“${content}”位置、字号及颜色；仅关联原清单这一条独立文字，不新增清单项。`});
}
for(const text of texts){delete text.targetSnapshot;delete text.targetVersion;}
const images=last.images.map(m=>{const item={...m,placeExisting:false};delete item.targetSnapshot;delete item.targetVersion;return item;});
const plan=await api('/api/projects/'+id+'/assembly-plan',{batchId,sourceReferenceId:b.source.id,sourceSha256:b.source.sha256,images,texts,evidence:'主代理实际查看冻结源图及两个已审核PNG后补齐原清单14项普通文字。沿用原两个图片的已应用显示框，保留人工修改的标题名称和内容；仅完成原批准范围的文字装配，不产生图片调用。',autoApply:false});
await writeFile(new URL('./approved-text-assembly-plan.json',import.meta.url),JSON.stringify(plan,null,2)+'\n');
console.log(JSON.stringify({batchId,planDigest:plan.digest,images:plan.images.length,texts:plan.texts.length,applied:false,preservedTitle:{id:title.id,name:title.name}},null,2));

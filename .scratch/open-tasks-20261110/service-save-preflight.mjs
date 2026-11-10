import {writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325';
const page=await fetch(origin+'/');
if(!page.ok)throw new Error('产品首页不可访问：'+page.status);
const html=await page.text();
const token=/name="editor-token" content="([a-f0-9]+)"/.exec(html)?.[1];
const cookie=page.headers.get('set-cookie')?.split(';')[0];
if(!cookie)throw new Error('未取得同服务会话；未执行保存。');
const headers={Cookie:cookie};
const locationResponse=await fetch(origin+'/api/data-location',{headers});
if(!locationResponse.ok)throw new Error('原数据位置无法核对；保留原服务。');
const location=await locationResponse.json();
const listResponse=await fetch(origin+'/api/projects',{headers});
if(!listResponse.ok)throw new Error('工程列表无法核对：'+listResponse.status);
const list=await listResponse.json(),projects=Array.isArray(list)?list:list.projects;
if(!Array.isArray(projects))throw new Error('工程列表结构无法核对。');
const result={at:new Date().toISOString(),origin,dataLocation:location,projects:[],savedDirty:0};
for(const p of projects){
 const response=await fetch(origin+'/api/projects/'+encodeURIComponent(p.id),{headers});
 if(!response.ok){result.projects.push({id:p.id,name:p.name,loaded:false,status:response.status});continue;}
 const state=await response.json(),entry={id:p.id,name:p.name,loaded:true,revision:state.revision,editorDirty:state.editorDirty};
 if(state.editorDirty){
  if(!token)throw new Error('有未保存工程但未取得公开提交令牌；保留原服务。');
  const saved=await fetch(origin+'/api/projects/'+encodeURIComponent(p.id)+'/save',{method:'POST',headers:{...headers,'Content-Type':'application/json','X-LayerScene-Token':token},body:'{}'});
  if(!saved.ok)throw new Error('原工程保存失败；保留原服务。状态：'+saved.status);
  entry.saved=true;result.savedDirty++;
 }
 result.projects.push(entry);
}
await writeFile(new URL('./service-save-preflight.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({checked:result.projects.length,loaded:result.projects.filter(p=>p.loaded).length,savedDirty:result.savedDirty,allLoadedSaved:result.projects.every(p=>!p.loaded||!p.editorDirty||p.saved)}));

// 新对话只需工程、批次与摘要。令牌仅在本机请求中使用。
import {readFile} from 'node:fs/promises';
const [projectId,batchId,hash,action='status',pageId,ticket,option,file]=process.argv.slice(2);
async function run(){
 if(![projectId,batchId].every(id=>/^[a-f0-9-]{36}$/.test(id))||!/^[a-f0-9]{64}$/.test(hash))throw Error('请使用编辑器复制的完整任务命令。');
 const origin='http://127.0.0.1:4325';
 const html=await (await fetch(origin,{redirect:'error'})).text();
 const token=html.match(/name="editor-token" content="([^"]+)"/)?.[1];
 if(!token)throw Error('请先打开叠境工程。');
 const body={batchId,hash,action,pageId,ticket,executor:process.env.CODEX_THREAD_ID,confirmed:(['claim','pause'].includes(action)?pageId:option)==='--confirmed'};
 if(action==='begin')body.planPath=file;
 if(action==='defer')body.reason=option;
 if(action==='fail')Object.assign(body,{reason:option,unknown:file==='unknown',defect:file==='unknown'?undefined:file});
 if(action==='receipt')Object.assign(body,{callId:option,resultPath:file});
 if(action==='assess'||action==='prepare'&&file){
  const data=JSON.parse((await readFile(action==='assess'?option:file,'utf8')).replace(/^\uFEFF/,''));
  for(const key of action==='prepare'?['popup','popupLayers','designNote','supplementPlan','regions','theme','delta','preserve']:['popupChecks','findings','roles','dynamicRegions','autoRepair','decision','checks','evidence','risk','anchor','components','note','defect','severe','correctionSha256','themeReview','continuity','revisionEvidence'])body[key]=data[key];
 }
 if(action==='publish')body.observation=JSON.parse(await readFile(option,'utf8'));
 const res=await fetch(origin+'/api/projects/'+projectId+'/creative/control',{method:'POST',redirect:'error',
  headers:{Origin:origin,'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(body)});
 const result=await res.json();
 if(!res.ok)throw Error(result.error);
 // 状态保留逐页身份与进度，后续回执仅交接当前页及可领取的下一项。
 if(result.pages){
  if(action==='status'){
   for(const page of result.pages){
    if(page.pageId!==result.next?.pageId)delete page.take;
    if(page.reason?.length>180)page.reason=page.reason.slice(0,180)+'…';
   }
  }else if(pageId)result.pages=result.pages.filter(page=>page.pageId===pageId);
 }
 console.log(JSON.stringify(result,null,2));
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});

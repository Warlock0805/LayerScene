import {description,diagnostics,feedbackCode} from './feedback-report.js';

function featureFor(path){
 if(path.endsWith('/save'))return '保存';
 if(path.includes('component'))return '组件';
 if(path.includes('export'))return '导出';
 if(path.includes('image-version'))return '图版';
 if(path.includes('layer'))return '图层';
 return '工程';
}

export function initFeedback({api,getProjectId}){
 const el=name=>document.querySelector('#feedback-'+name);
 const dialog=el('dialog'),form=el('form'),status=el('status');
 const history=[],excluded=new Set();
 let snapshot,receipt,screenshot,busy=false,chooser;

 function record(project,feature,code,start){
  const at=Date.now();
  history.push({project,feature,code,durationMs:Math.max(0,at-start),at});
  if(history.length>100)history.shift();
 }
 async function request(path,body){
  const project=path.match(/^\/api\/projects\/([^/?]+)/)?.[1]??body?.projectId??getProjectId();
  const start=Date.now();
  try{
   const result=await api(path,body);
   if(body!==undefined&&/^\/api\/(projects|canvas)\b/.test(path))record(result?.id&&path==='/api/projects'?result.id:project,featureFor(path),'成功',start);
   return result;
  }catch(error){
   record(project,featureFor(path),feedbackCode(error),start);
   throw error;
  }
 }
 function show(part){
  for(const name of ['form','review','result'])el(name).hidden=name!==part;
  el('cancel').textContent=part==='result'?'关闭':'取消';
  status.textContent='';
  dialog.scrollTop=0;
 }
 function open(){
  document.querySelector('#project-more').open=false;
  show('form');
  dialog.showModal();
  el('problem').focus();
 }
 el('button').onclick=open;
 function errorEntry(status){
  const button=document.createElement('button');
  button.id='feedback-error';
  button.textContent='导出反馈包';
  const last=history.at(-1);
  if(!last||last.project!==getProjectId()||last.code==='成功'||Date.now()-last.at>5000)
   record(getProjectId(),'画布','操作失败',Date.now());
  button.onclick=open;
  status.append(button);
 }
 function lock(value){
  busy=value;
  for(const name of ['image','remove','cancel','edit','preview','export','choose','download','use-environment','use-operations','use-errors'])el(name).disabled=value||el(name).dataset.missing==='true';
 }
 dialog.oncancel=event=>{if(busy)event.preventDefault();};
 function clearImage(){
  screenshot=undefined;
  el('image').value='';
  el('remove').hidden=true;
  for(const key of ['thumbnail','review-image']){
   el(key).hidden=true;
   el(key).removeAttribute('src');
  }
 }
 el('remove').onclick=clearImage;
 el('image').onchange=async()=>{
  const file=el('image').files[0];
  clearImage();
  if(!file)return;
  lock(true);
  status.textContent='';
  let bitmap;
  try{
   if(!['image/png','image/jpeg'].includes(file.type)||file.size>12*1024*1024)throw Error();
   bitmap=await createImageBitmap(file);
   if(bitmap.width>8192||bitmap.height>8192||bitmap.width*bitmap.height>16*1024*1024)throw Error();
   // 仅预览并附上重绘后的像素，丢弃原路径、文件名、定位与其他图像元数据。
   const canvas=document.createElement('canvas');
   canvas.width=bitmap.width;canvas.height=bitmap.height;
   canvas.getContext('2d').drawImage(bitmap,0,0);
   const data=canvas.toDataURL('image/png');
   if(!data.startsWith('data:image/png;base64,')||data.length>32*1024*1024)throw Error();
   el('thumbnail').src=data;
   await el('thumbnail').decode();
   screenshot=data;
   el('thumbnail').hidden=el('remove').hidden=false;
  }catch{status.textContent='截图过大或无法读取，请裁剪后重新选择 PNG 或 JPEG。';}
  finally{bitmap?.close();lock(false);}
 };
 dialog.onclose=()=>{
  clearImage();
  form.reset();
  excluded.clear();
  for(const key of ['description','environment','operations','errors','path'])el(key).textContent='';
  snapshot=receipt=null;
 };
 el('cancel').onclick=()=>dialog.close();
 el('edit').onclick=()=>show('form');

 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  lock(true);
  try{
   const environment=await api('/api/feedback/environment');
   const fields=Object.fromEntries(['category','problem','steps','expected','actual','frequency'].map(key=>[key,el(key).value]));
   const now=Date.now();
   const {operations,errors,omissions}=diagnostics(history.filter(item=>item.project===getProjectId()&&now-item.at<=1800000)
    .map(({feature,code,durationMs,at})=>({feature,code,durationMs,relativeMs:at-now})));
   if(screenshot){
    el('review-image').src=screenshot;
    await el('review-image').decode();
    el('review-image').hidden=false;
   }
   snapshot={fields,operations,screenshot};
   el('description').textContent=description(fields);
   for(const [key,value] of Object.entries({
    environment:JSON.stringify(environment,null,2),
    operations:operations.length?JSON.stringify(operations,null,2):'',
    errors:errors.join('\n')
   })){
    const checkbox=el('use-'+key),preview=el(key);
    checkbox.dataset.missing=String(!value);
    checkbox.checked=!!value&&!excluded.has(key);
    preview.textContent=value||'缺少记录，将在清单中标明。';
    preview.hidden=!!value&&!checkbox.checked;
    checkbox.onchange=()=>{
     if(checkbox.checked)excluded.delete(key);else excluded.add(key);
     preview.hidden=!checkbox.checked;
    };
   }
   const identity=environment.dataLocation?.identity;
   const restricted=identity?.allowed===false;
   el('export').hidden=restricted;
   el('choose').hidden=restricted||identity?.interactive===false;
   show('review');
   status.textContent=restricted?'未能核对当前用户，请通过浏览器下载 ZIP。':omissions.join('。');
   el('export').textContent='导出到本机';
  }catch{status.textContent='无法读取本机版本，请检查本地服务后重试。';}
  finally{lock(false);}
 };
 el('export').onclick=()=>save('local');
 el('choose').onclick=()=>save('choose');
 el('download').onclick=()=>save('download');
 async function save(destination){
  if(busy&&!(destination==='download'&&chooser))return;
  chooser?.abort();
  const picker=destination==='choose'?new AbortController():null;
  chooser=picker;
  lock(true);
  if(picker)el('download').disabled=false;
  status.textContent=picker?'请选择本机文件夹。窗口未出现时可直接点“浏览器下载 ZIP”，60 秒后也会自动返回。':'正在生成反馈包…';
  try{
   const include=Object.fromEntries(['environment','operations','errors'].map(key=>[key,!excluded.has(key)]));
   if(destination==='download'){
    const {blob,name}=await api('/api/feedback/download',{...snapshot,include});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download=name;
    document.body.append(link);
    try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    status.textContent='已请求浏览器下载 ZIP，请在下载列表中核对。';
    return;
   }
   receipt=await api('/api/feedback/export',{...snapshot,include,destination},picker?.signal);
   if(picker?.signal.aborted)return;
   if(receipt.cancelled){status.textContent='已取消导出，可重新选择文件夹。';return;}
   el('path').textContent=receipt.path;
   show('result');
  }catch(error){
   if(picker?.signal.aborted)return;
   status.textContent=error.message+(destination==='download'?'':' 也可直接用浏览器下载 ZIP。');
   if(destination==='local')el('export').textContent='重试导出';
  }finally{if(!picker?.signal.aborted){chooser=null;lock(false);}}
 }
 el('open').onclick=async()=>{
  const current=receipt;
  try{
   await api('/api/feedback/open',{feedbackId:current.feedbackId});
   if(current===receipt)status.textContent='已打开所在文件夹。';
  }catch(error){if(current===receipt)status.textContent=error.message;}
 };
 el('copy').onclick=async()=>{
  const current=receipt;
  try{
   await navigator.clipboard.writeText(current.path);
   if(current===receipt)status.textContent='已复制路径。';
  }catch{if(current===receipt)status.textContent='请选中上方文件路径手动复制。';}
 };
 return {request,errorEntry};
}

import {loadBatchStyle} from './batch-workbench-style.js';
import {createBatchResumePanel} from './batch-workbench-resume.js';
import {createBatchRestylePanel} from './batch-workbench-restyle.js';
import {createBatchLayoutPanel} from './batch-workbench-layout.js';
import {createBatchArtDeliveryPanel} from './batch-workbench-art-delivery.js';
import {createBatchProgramDeliveryPanel} from './batch-workbench-program-delivery.js';

const $=id=>document.getElementById(id);
const endpoint='/api/batch-workbench';
const workbench='/batch-workbench';
const address=new URL(location.href);
const token=document.querySelector('meta[name="editor-token"]').content;
const oldEditor=new URL('/',address);
const editorPosition=new URLSearchParams();
const positionId=key=>{
 const value=address.searchParams.get(key);
 return address.searchParams.getAll(key).length===1&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)?value:null;
};
const canvas=positionId('canvas'),projectId=positionId('projectId'),pageId=positionId('pageId');
if(canvas){
 editorPosition.set('canvas',canvas);
 if(projectId)editorPosition.set('projectId',projectId);
 if(projectId&&pageId)editorPosition.set('pageId',pageId);
 if(projectId&&pageId&&address.searchParams.get('screenReview')==='1'){
  editorPosition.set('screenReview','1');
  const batch=positionId('batchId');
  if(batch)editorPosition.set('screenReviewBatch',batch);
 }
}
oldEditor.search=editorPosition.toString();
if(!canvas)oldEditor.searchParams.set('canvas',crypto.randomUUID());
$('batch-open-project').href=oldEditor.href;
 if(projectId&&canvas)$('batch-open-project').textContent=editorPosition.has('screenReview')?'返回原页整图审核':'返回工程画布';
const savedBatchesUrl=editorPosition.size?`${workbench}?${editorPosition}`:workbench;
$('batch-back').href=savedBatchesUrl;
document.querySelector('.brand').href=savedBatchesUrl;

const mode=$('batch-source-mode');
const paths=$('batch-files');
const labels=$('batch-file-states');
const save=$('batch-save');
const refresh=$('batch-refresh');
const include=$('batch-include');
const status=$('batch-status');
const detail=$('batch-detail');
const stateInputs=new Map();
let operationId=crypto.randomUUID();
let batchId=address.searchParams.get('batchId');
import {registerUpdateWindow} from './plugin-updates.js';
registerUpdateWindow(token,()=>({blocked:true}));
let pendingInputs=[];
let busy=false;

function element(tag,value,className){
 const node=document.createElement(tag);
 if(value!==undefined)node.textContent=value;
 if(className)node.className=className;
 return node;
}

function feedback(message='',failed=false){
 status.textContent=message;
 status.hidden=!message;
 status.setAttribute('role',failed?'alert':'status');
}

async function request(path='',body){
 const response=await fetch(path.startsWith('/api/')?path:`${endpoint}${path}`,{method:body?'POST':'GET',headers:{
  'Content-Type':'application/json','X-LayerScene-Token':token
 },...(body?{body:JSON.stringify(body)}:{})});
 const value=await response.json();
 if(!response.ok)throw new Error(value.error);
 return value;
}

const batchUrl=id=>`${workbench}?batchId=${encodeURIComponent(id)}${editorPosition.size?'&'+editorPosition:''}`;
const artDeliveryPanel=createBatchArtDeliveryPanel({request,element});
const programDeliveryPanel=createBatchProgramDeliveryPanel({request,element});
const layoutPanel=createBatchLayoutPanel({request,element,projects:()=>request('/api/projects'),
 onChange:()=>Promise.all([artDeliveryPanel.review(),programDeliveryPanel.review()])});
const resumePanel=createBatchResumePanel({request,element,onChange:()=>layoutPanel.show()});
const restylePanel=createBatchRestylePanel({request,element,onAdopt:batch=>Promise.all([resumePanel.show(batch),layoutPanel.show(batch)])});
let firstResumeEntry=address.searchParams.get('resumeEntryId');
const selectedPending=()=>pendingInputs.filter(input=>input.checkbox.checked);

function updateButtons(){
 save.disabled=refresh.disabled=busy;
 include.disabled=busy||!selectedPending().length;
}

async function run(action){
 if(busy)return;
 busy=true;
 updateButtons();
 feedback('正在核对素材…');
 try{await action();}
 catch(error){feedback(error.message,true);}
 finally{busy=false;updateButtons();}
}

function inputPaths(){
 return paths.value.split(/\r?\n/).map(path=>path.trim().replace(/^"(.*)"$/,'$1')).filter(Boolean);
}

function syncFileStates(){
 const entries=inputPaths().map((filePath,index)=>{
  const key=JSON.stringify([index,filePath]);
  const input=stateInputs.get(key)??element('input');
  input.maxLength=120;
  return {filePath,key,input};
 });
 stateInputs.clear();
 labels.replaceChildren();
 for(const {filePath,key,input} of entries){
  stateInputs.set(key,input);
  const label=element('label',filePath);
  label.append(input);
  labels.append(label);
 }
 if(!entries.length)labels.append(element('p','请先填写图片路径。','muted'));
 return entries.map(({filePath,input})=>({filePath,...(input.value.trim()?{businessState:input.value.trim()}:{})}));
}

paths.onchange=syncFileStates;
mode.value='files';
mode.onchange=()=>{
 const directory=mode.value==='directory';
 $('batch-files-input').hidden=directory;
 $('batch-directory-input').hidden=!directory;
};
syncFileStates();

async function showSaved(){
 $('batch-home').hidden=false;
 const {batches}=await request();
 const list=$('batch-saved-list');
 list.replaceChildren();
 if(!batches.length)list.append(element('p','暂无已保存批次。','muted'));
 for(const entry of batches){
  const item=element('article',undefined,'batch-saved');
  const link=element('a',entry.name);
  link.href=batchUrl(entry.id);
  const time=element('time',new Date(entry.updatedAt).toLocaleString('zh-CN'));
  time.dateTime=entry.updatedAt;
  const caption=element('p',undefined,'muted');
  caption.append(time,element('span',` · ${entry.workingDirectory}`));
  item.append(link,caption);
  if(entry.status==='unavailable')item.append(element('p',`原记录暂不可用 · ${entry.recordPath}`,'batch-warning'));
  list.append(item);
 }
 feedback();
}

function summaryLine(label,value){
 $('batch-record').append(element('dt',label),element('dd',value));
}

function renderMember(batch,item){
 const row=element('article',undefined,'card batch-member');
 row.append(element('h3',item.name));
 if(item.businessState)row.append(element('p',`业务状态 · ${item.businessState}`));
 const available=item.sources.find(source=>source.availability==='available');
 if(available){
  const image=element('img');
  image.alt=item.name;
  image.loading='lazy';
  image.src=`${endpoint}/${batch.id}/sources/${available.id}/image`;
  image.onerror=()=>{image.hidden=true;image.after(element('p','原图暂不可预览，请核对最新素材。','batch-warning'));};
  row.append(image);
 }
 const media=`${item.version.width} × ${item.version.height} · ${item.version.byteLength.toLocaleString()} 字节`;
 row.append(element('p',`登记版本 · ${media}`,'muted'),element('code',item.version.sha256));
 const issues=item.sources.filter(source=>source.availability!=='available');
 const origins=element('details');
 origins.open=!!issues.length;
 origins.append(element('summary',`${item.sources.length} 处来源${issues.length?` · ${issues.length} 处待核对`:''}`));
 const list=element('ul',undefined,'batch-source-list');
 const availability={available:'与登记版本一致',changed:'已变化',missing:'文件缺失',unreadable:'无法读取'};
 for(const source of item.sources){
  const li=element('li');
  const kind=source.kind==='attachment'?'附件保存位置':'本机原图';
  li.append(element('p',`${kind} · ${availability[source.availability]}`,source.availability==='available'?'muted':'batch-warning'),element('code',source.path));
  if(source.originalPath)li.append(element('p','宿主附件原路径','muted'),element('code',source.originalPath));
  if(source.currentSha256)li.append(element('p','当前 SHA-256','muted'),element('code',source.currentSha256));
  list.append(li);
 }
 origins.append(list);
 row.append(origins);
 return row;
}

function renderPending(batch){
 const list=$('batch-pending-list');
 list.replaceChildren();
 pendingInputs=batch.pending.map(file=>{
  const row=element('div',undefined,'batch-pending-row');
  const label=element('label',undefined,'batch-check');
  const checkbox=element('input');
  checkbox.type='checkbox';
  checkbox.checked=false;
  checkbox.disabled=!file.sha256;
  checkbox.onchange=updateButtons;
  label.append(checkbox,element('span',file.relativePath));
  row.append(label);
  const state=element('input');
  if(file.sha256){
   const business=element('label','业务状态（可选）');
   state.maxLength=120;
   business.append(state);
   row.append(element('code',file.sha256,'muted'),business);
  }else row.append(element('p','暂无法读取，请核对文件后刷新。','batch-warning'));
  list.append(row);
  return {file,checkbox,state};
 });
 $('batch-pending').hidden=!batch.pending.length;
}

async function renderBatch(batch){
 batchId=batch.id;
 const requested=address.searchParams.get('batchId')===batch.id&&firstResumeEntry;
 const current=new URL(location.href);
 const keepEntry=current.searchParams.get('batchId')===batch.id&&current.searchParams.get('resumeEntryId');
 const hash=['#batch-resume','#batch-layout','#batch-restyle'].includes(current.hash)||/^#batch-restyle-[a-f0-9-]+$/.test(current.hash)?current.hash:'';
 const restoreItem=current.searchParams.get('batchId')===batch.id&&current.searchParams.get('restoreItem');
 const layoutView=restoreItem&&current.searchParams.get('layoutView')==='adaptation'?'&layoutView=adaptation':'';
 history.replaceState(null,'',`${batchUrl(batch.id)}${keepEntry?`&resumeEntryId=${encodeURIComponent(keepEntry)}`:''}${restoreItem?`&restoreItem=${encodeURIComponent(restoreItem)}`:''}${layoutView}${hash}`);
 $('batch-home').hidden=true;
 $('batch-back').hidden=false;
 $('batch-name').textContent=batch.name;
 $('batch-record').replaceChildren();
 const source=batch.scope.kind==='directory'?
  `${batch.scope.directory}（${batch.scope.recursive?'包含子目录':'当前目录'}）`:
  batch.scope.materialsDirectory?`所选文件 · 附件目录 ${batch.scope.materialsDirectory}`:'所选本机图片';
 const count=batch.items.reduce((total,item)=>total+item.sources.length,0);
 summaryLine('素材范围',source);
 summaryLine('已保存',`${batch.items.length} 个处理项 · ${count} 处来源`);
 summaryLine('批次记录',batch.recordPath);
 if(batch.scopeError)summaryLine('目录核对',batch.scopeError);
 const style=loadBatchStyle(batch,{request,feedback,onLock:()=>restylePanel.show(batch)});
 $('batch-members').replaceChildren(...batch.items.map(item=>renderMember(batch,item)));
 renderPending(batch);
 detail.hidden=false;
 await Promise.all([style,resumePanel.show(batch,requested),restylePanel.show(batch),layoutPanel.show(batch),
  artDeliveryPanel.show(batch),programDeliveryPanel.show(batch)]);
 firstResumeEntry=null;
}

$('batch-create').onsubmit=event=>{
 event.preventDefault();
 return run(async()=>{
  const workingDirectory=$('batch-working-directory').value.trim().replace(/^"(.*)"$/,'$1');
  const scope=mode.value==='directory'?
   {directory:$('batch-directory').value.trim().replace(/^"(.*)"$/,'$1'),recursive:$('batch-recursive').checked===true}:
   {files:syncFileStates()};
  const batch=await request('',{operationId,...scope,...(workingDirectory?{workingDirectory}:{})});
  operationId=crypto.randomUUID();
  await renderBatch(batch);
  feedback('已保存批次。');
 });
};

async function showBatch(){
 const batch=await request(`/${encodeURIComponent(batchId)}`);
 await renderBatch(batch);
 feedback('已核对已保存批次与当前素材。');
}

refresh.onclick=()=>run(showBatch);
include.onclick=()=>run(async()=>{
 const files=selectedPending().map(({file,state})=>({relativePath:file.relativePath,sha256:file.sha256,
  ...(state.value.trim()?{businessState:state.value.trim()}:{})}));
 if(!files.length){feedback('请先选择要纳入的图片。',true);return;}
 const batch=await request(`/${encodeURIComponent(batchId)}/include`,{files});
 await renderBatch(batch);
 feedback('已更新并保存批次范围。');
});

$('batch-back').hidden=!batchId;
run(batchId?showBatch:showSaved);

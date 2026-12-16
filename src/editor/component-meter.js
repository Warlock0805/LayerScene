// 仅截取显式绑定的本执行者区间。日志正文、提示词、身份信息和返回图不写入计量文件。
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,mkdir,open,readFile,readdir,unlink,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const digest=data=>createHash('sha256').update(data).digest('hex');
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const number=value=>Number.isSafeInteger(value)&&value>=0;
const check=ok=>{if(!ok)throw Error('无可归属的连续计量区间');};
const keys=['input_tokens','cached_input_tokens','output_tokens'];
function counters(value){
 check(keys.every(key=>number(value?.[key]))&&value.cached_input_tokens<=value.input_tokens&&
  value.total_tokens===value.input_tokens+value.output_tokens);
 return keys.map(k=>value[k]);
}

async function checkedFile(path,limit=8*1024*1024){
 const stat=await lstat(path);check(stat.isFile()&&stat.size<=limit);
 return readFile(path);
}

async function taskBinding(path,sha256,role,attemptId){
 const bytes=await checkedFile(path);check(digest(bytes)===sha256);
 let task=JSON.parse(bytes);
 const folder=dirname(path);
 if(role==='alpha'){
  check(task.role==='alpha'&&validHash(task.packageSha256)&&typeof attemptId==='string'&&task.attemptId===attemptId);
  sha256=task.packageSha256;
  const parent=await checkedFile(join(folder,'task.json'));
  check(digest(parent)===sha256&&JSON.parse(parent).taskId===task.taskId);
  task=JSON.parse(parent);
 }else check(!attemptId);
 check(task.taskId===basename(folder)&&task.scope?.id&&typeof task.outputDirectory==='string');
 return {task,folder,sha256};
}

async function logFor(home,thread){
 check(/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/.test(thread));
 // UUIDv7 提供本线程创建日。仅匹配该日当前线程的唯一文件，不打开其他会话。
 const d=new Date(parseInt(thread.replaceAll('-','').slice(0,12),16));
 const folder=join(home,'sessions',String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0'));
 const files=(await readdir(folder)).filter(name=>name.startsWith('rollout-')&&name.endsWith('-'+thread+'.jsonl'));
 check(files.length===1);
 const path=join(folder,files[0]);check((await lstat(path)).isFile());
 return path;
}

async function boundary(path,thread){
 // 只取最近的完整宿主计数。没有准确边界时保留未知，不加载整段父会话。
 const handle=await open(path,'r');
 try{
  const {size}=await handle.stat(),start=Math.max(0,size-1024*1024);
  const {buffer,bytesRead}=await handle.read(Buffer.alloc(size-start),0,size-start,start);
  let right=buffer.lastIndexOf(10,bytesRead-1);
  while(right>0){
   const left=buffer.lastIndexOf(10,right-1)+1;
   if(start&&left===0)break;
   const bytes=buffer.subarray(left,right);
   if(bytes.subarray(0,100).toString().includes('"token_usage_record"')){
    const row=JSON.parse(bytes);
    if(row.type==='token_usage_record'){
     const p=row.payload;check(p.thread_id===thread&&p.turn_id&&p.response_id);
     return {offset:start+left,end:start+right,turn:p.turn_id,id:digest(p.response_id),counts:counters(p.thread_token_usage)};
    }
   }
   right=left-1;
  }
  check(false);
 }finally{await handle.close();}
}

async function interval(path,thread,first,last){
 check(first.turn===last.turn&&first.offset<last.offset&&last.end-first.offset<1024**3);
 const stream=createReadStream(path,{start:first.offset,end:last.end});
 const lines=createInterface({input:stream,crlfDelay:Infinity});
 const responses=new Set(),calls=new Set(),generations=new Map();
 let previous,latest;
 try{
  for await(const line of lines){
   if(!/^[^{]*\{[^{}]{0,110}"(?:token_usage_record|response_item|event_msg|turn_context|session_meta)"/.test(line))continue;
   if(!/token_usage_record|function_call"|custom_tool_call"|item_completed|turn_context|session_meta/.test(line.slice(0,180)))continue;
   const {type,payload:p}=JSON.parse(line);
   check(type!=='session_meta'&&(type!=='turn_context'||p.turn_id===first.turn));
   if(type==='token_usage_record'){
    check(p.thread_id===thread&&p.turn_id===first.turn&&p.response_id);
    const id=digest(p.response_id),now=counters(p.thread_token_usage);
    if(!previous)check(id===first.id&&now.every((v,i)=>v===first.counts[i]));
    else if(id===latest&&now.every((v,i)=>v===previous[i]))continue;
    else{
     const delta=counters(p.usage);
     check(!responses.has(id)&&now.every((v,i)=>v-previous[i]===delta[i]));
     responses.add(id);
    }
    previous=now;latest=id;
   }
   if(type==='response_item'&&['custom_tool_call','function_call'].includes(p.type)&&p.call_id)calls.add(digest(p.call_id));
   if(type==='event_msg'&&p.type==='item_completed'&&p.item?.kind==='image_gen.generation'){
    check(p.thread_id===thread&&p.turn_id===first.turn);
    const {generationId,status,result}=p.item;
    if(generationId&&status==='completed'&&typeof result==='string'&&result.startsWith('iVBOR')){
     const key=digest(generationId),hash=digest(Buffer.from(result,'base64'));
     check(!generations.has(key)||generations.get(key)===hash);
     generations.set(key,hash);
    }
   }
  }
 }finally{stream.destroy();}
 check(latest===last.id&&responses.size&&previous.every((v,i)=>v===last.counts[i]));
 const [input,cachedInput,output]=previous.map((v,i)=>v-first.counts[i]);
 check(cachedInput<=input);
 return {input,cachedInput,output,responses:[...responses],calls:[...calls],images:[...generations]};
}

export async function sampleUsage({action,packagePath,packageSha256,role,attemptId},env=process.env){
 try{
  check(['begin','end'].includes(action)&&['main','image','alpha'].includes(role));
  const {folder,sha256}=await taskBinding(packagePath,packageSha256,role,attemptId);
  const thread=env.CODEX_THREAD_ID;
  const path=await logFor(env.CODEX_HOME||join(homedir(),'.codex'),thread);
  const point=await boundary(path,thread);
  const key=digest(thread+'|'+point.turn),dir=join(folder,'usage'),locks=join(dirname(folder),'.meter');
  for(const d of [dir,locks]){
   await mkdir(d).catch(error=>{if(error.code!=='EEXIST')throw error;});check((await lstat(d)).isDirectory());
  }
  const who={sha256,role,attemptId:attemptId??null,key};
  const id=digest(JSON.stringify(who)),lock=join(locks,key+'.json');
  if(action==='begin'){
   // 同一线程、同一轮不能同时给多个任务记账。新轮使用独立边界，不接续中断前的计数。
   await writeFile(lock,JSON.stringify({id,point}),{flag:'wx'});
   return {status:'started'};
  }
  const active=JSON.parse(await checkedFile(lock));check(active.id===id);
  try{
   const data=await interval(path,thread,active.point,point);
   const window={...who,start:active.point.id};
   const file=join(dir,digest(JSON.stringify(window))+'.json');
   const record={...window,...data};
   await writeFile(file,JSON.stringify({record,sha256:digest(JSON.stringify(record))}),{flag:'wx'});
   return {status:'partial',input:data.input,cachedInput:data.cachedInput,output:data.output,toolCalls:data.calls.length};
  }finally{await unlink(lock);}
 }catch{return {status:'unknown',reason:'缺少可核对的独占会话区间，制作可继续。'};}
}

export async function readUsage(run,{packagePath,packageSha256}={}){
 if(!packagePath||!packageSha256)return [];
 const {folder,task}=await taskBinding(packagePath,packageSha256);
 check(resolve(task.outputDirectory)===resolve(run.outputDirectory)&&task.scope.id===run.confirmation?.confirmation_id&&
  (!task.contractSha256||task.contractSha256===run.contractSha256));
 const dir=join(folder,'usage');check((await lstat(dir)).isDirectory());
 const list=(await readdir(dir)).filter(name=>/^[a-f0-9]{64}\.json$/.test(name));
 const records=[];
 for(const name of list){
  const {record:r,sha256}=JSON.parse(await checkedFile(join(dir,name)));
  check(sha256===digest(JSON.stringify(r))&&r.sha256===packageSha256&&['main','image','alpha'].includes(r.role)&&
    [r.input,r.cachedInput,r.output].every(number)&&r.cachedInput<=r.input&&validHash(r.key)&&r.responses?.length&&
    r.responses.every(validHash)&&r.calls.every(validHash)&&r.images.every(p=>Array.isArray(p)&&p.length===2&&p.every(validHash)));
  check(validHash(r.start)&&name===digest(JSON.stringify({sha256:r.sha256,role:r.role,attemptId:r.attemptId,key:r.key,start:r.start}))+'.json');
  if(r.role==='alpha')check(run.members.some(m=>m.stages.some(s=>s.phase==='alpha'&&s.usage?.attemptIds.includes(r.attemptId))));
  records.push(r);
 }
 return records;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [action,packagePath,packageSha256,role,attemptId]=process.argv.slice(2);
 console.log(JSON.stringify(await sampleUsage({action,packagePath,packageSha256,role,attemptId})));
}

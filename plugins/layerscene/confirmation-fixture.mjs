import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';

const batchId='confirm-continue-01';
const sha256=value=>createHash('sha256').update(value).digest('hex');
const waitForReceiptMs=30_000;
const versionSchema={type:'string',pattern:'^[a-f0-9]{64}$'};
const requestSchema={
 requestId:{type:'string',format:'uuid'},nonce:versionSchema,batchVersion:versionSchema
};

function sessionFingerprint(meta){
 const session=meta?.['openai/session'];
 return typeof session==='string'&&session.length>0&&session.length<=256?sha256(session):null;
}

function tool(name,description,properties,required,extra={}){
 return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},...extra};
}

export async function createConfirmationFixture(path,resourceUri){
 if(typeof path!=='string'||!isAbsolute(path))throw new Error('确认并继续验收记录须使用本机绝对路径');
 const tasks=await Promise.all(['a','b'].map(async id=>{
  const file=`confirmation-${id}.txt`;
  const bytes=await readFile(new URL(file,import.meta.url));
  const numbers=bytes.toString('utf8').trim().split(/\r?\n/).map(Number);
  if(numbers.length!==2||!numbers.every(Number.isSafeInteger))throw new Error('验收文件须包含两行整数');
  return {id,file,version:sha256(bytes),numbers,answer:numbers[0]*numbers[1]};
 }));
 const batchVersion=sha256(JSON.stringify(tasks.map(({id,file,version})=>({id,file,version}))));
 const {DatabaseSync}=await import('node:sqlite');
 const db=new DatabaseSync(path);
 db.exec(`
  PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS batch(version TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS requests(
   task TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, nonce_hash TEXT NOT NULL,
   confirmed_session TEXT, confirmed_at INTEGER NOT NULL, send_state TEXT,
   received_session TEXT, started_at INTEGER, result INTEGER, completed_at INTEGER, completed_session TEXT
  );
 `);
 db.prepare('INSERT OR IGNORE INTO batch SELECT ? WHERE NOT EXISTS (SELECT 1 FROM batch)').run(batchVersion);
 if(db.prepare('SELECT version FROM batch').get().version!==batchVersion)throw new Error('验收文件版本已变化，请使用原文件核对原验收记录');
 const readRecords=db.prepare('SELECT * FROM requests');
 const readRequest=db.prepare('SELECT * FROM requests WHERE id=?');

 function transaction(run){
  db.exec('BEGIN IMMEDIATE');
  try{
   const value=run();
   db.exec('COMMIT');
   return value;
  }catch(error){
   db.exec('ROLLBACK');
   throw error;
  }
 }

 function snapshot(session){
  const asOf=Date.now();
  const rows=new Map(readRecords.all().map(row=>[row.task,row]));
  const view=tasks.map(({id,file,version,numbers})=>{
   const row=rows.get(id);
   if(!row)return {id,file,version,numbers,state:'ready'};
   const timedOut=asOf-row.confirmed_at>=waitForReceiptMs;
   const state=row.completed_at?'completed':row.started_at?'running':timedOut||['unknown','rejected'].includes(row.send_state)?'unknown':'waiting';
   const sameSession=row.confirmed_session&&row.received_session&&(!row.completed_at||row.completed_session);
   const identity=row.started_at?sameSession?'same-session':'nonce-linked':'pending';
   return {id,file,version,numbers,state,identity,requestId:row.id,confirmMethod:'canvas',confirmedAt:row.confirmed_at,
    sendState:row.send_state,startedAt:row.started_at,completedAt:row.completed_at,result:row.result,
    confirmedSession:row.confirmed_session,receivedSession:row.received_session,completedSession:row.completed_session};
  });
  const inFlight=view.some(task=>['waiting','running'].includes(task.state));
  return {batchId,batchVersion,maxImageCalls:0,session,tasks:view,nextTaskId:inFlight?null:view.find(task=>task.state==='ready')?.id??null};
 }

 function verifyRequest(args,session){
  if(args.batchVersion!==batchVersion||typeof args.requestId!=='string'||typeof args.nonce!=='string'||!/^[a-f0-9]{64}$/.test(args.nonce))
   throw new Error('回执与原验收请求不匹配');
  const row=readRequest.get(args.requestId);
  if(!row||row.nonce_hash!==sha256(args.nonce))throw new Error('回执与原验收请求不匹配');
  if(session&&[row.confirmed_session,row.received_session,row.completed_session].some(original=>original&&original!==session))
   throw new Error('回执聊天与原验收请求不匹配');
  return row;
 }

 function claim(args,session){
  if(args.batchVersion!==batchVersion||!tasks.some(task=>task.id===args.taskId))throw new Error('请重新核对验收批次的文件和版本');
  return transaction(()=>{
   const state=snapshot(session);
   if(state.nextTaskId!==args.taskId)return {state};
   const task=tasks.find(task=>task.id===args.taskId);
   const requestId=randomUUID(),nonce=randomBytes(32).toString('hex');
   db.prepare('INSERT INTO requests (task,id,nonce_hash,confirmed_session,confirmed_at) VALUES (?,?,?,?,?)')
    .run(task.id,requestId,sha256(nonce),session,Date.now());
   const receipt={requestId,nonce,batchVersion};
   const prompt=[
    `叠境零生图验收 · ${batchId} · ${requestId}`,
    `批次版本 ${batchVersion}，确认范围 ${task.file}，文件 SHA-256 ${task.version}。`,
    '仅在接收这条消息的当前聊天执行这项验收。生图额度为 0。',
    `先调用 layerscene_return_confirmation，参数 ${JSON.stringify({...receipt,stage:'started'})}。`,
    `开始回执成功后，计算文件中两行整数的乘积（${task.numbers.join(' × ')}）。`,
    `再调用同一工具，保留原参数，把 stage 改为 completed，并添加 result 为计算得到的整数。`,
    '回执成功后在聊天回复请求标识与结果。'
   ].join('\n');
   return {state:snapshot(session),dispatch:{...receipt,prompt}};
  });
 }

 function note(args,session){
  if(!['accepted','unknown','rejected'].includes(args.sendState))throw new Error('未知的宿主发送状态');
  return transaction(()=>{
   const row=verifyRequest(args,session);
   if(!row.send_state||row.send_state==='unknown'&&args.sendState==='accepted')
    db.prepare('UPDATE requests SET send_state=? WHERE id=?').run(args.sendState,row.id);
   return snapshot(session);
  });
 }

 function receipt(args,session){
  return transaction(()=>{
   const row=verifyRequest(args,session);
   if(args.stage==='started'&&args.result===undefined){
    if(!row.started_at)db.prepare('UPDATE requests SET started_at=?, received_session=? WHERE id=?').run(Date.now(),session,row.id);
   }else if(args.stage==='completed'&&row.started_at&&args.result===tasks.find(task=>task.id===row.task).answer){
    if(!row.completed_at)db.prepare('UPDATE requests SET completed_at=?, result=?, completed_session=? WHERE id=?')
     .run(Date.now(),args.result,session,row.id);
   }else throw new Error('请核对原任务、开始回执和计算结果');
   return snapshot(session).tasks.find(task=>task.id===row.task);
  });
 }

 const app={_meta:{ui:{resourceUri,visibility:['app']}}};
 const actions=[
  [tool('layerscene_read_confirmation','读取固定验收批次和已有请求',{},[],{...app,annotations:{readOnlyHint:true}}),(_,session)=>snapshot(session)],
  [tool('layerscene_claim_confirmation','原子领取画布明确确认的下一项零生图任务',
   {taskId:{type:'string',enum:['a','b']},batchVersion:versionSchema},['taskId','batchVersion'],app),claim],
  [tool('layerscene_note_confirmation_send','记录原请求的宿主发送状态',
   {...requestSchema,sendState:{type:'string',enum:['accepted','unknown','rejected']}},[...Object.keys(requestSchema),'sendState'],app),note],
  [tool('layerscene_return_confirmation','在实际接收零生图验收任务的聊天中登记开始与结果。只使用原消息给出的凭证和批次版本。',
   {...requestSchema,stage:{type:'string',enum:['started','completed']},result:{type:'integer'}},[...Object.keys(requestSchema),'stage'],
   {annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}}),receipt]
 ];
 return actions.map(([definition,run])=>[definition,(_origin,args,_api,meta)=>{
  if(Object.keys(args).some(key=>!Object.hasOwn(definition.inputSchema.properties,key)))throw new Error('验收工具不接受额外参数');
  return run(args,sessionFingerprint(meta));
 }]);
}

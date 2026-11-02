import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const args=process.argv.slice(2);
if(args[0]!=='queue'||args[1]!=='--thread'||args[3]!=='--message')process.exit(3);
const file=JSON.parse(args[4].split('\nLAYERSCENE_REQUEST_FILE_JSON\n')[1]);
const bytes=await readFile(file.path);
if(createHash('sha256').update(bytes).digest('hex')!==file.sha256)process.exit(4);
const envelope=JSON.parse(bytes.toString('utf8').split('\nLAYERSCENE_REQUEST_JSON\n')[1]);
if(envelope.context?.kind!=='host-operation'||envelope.targetThreadId!==args[2])process.exit(5);
const call=async(action,input)=>{
 const r=await fetch(envelope.management.origin+envelope.management.url+'/'+action,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${envelope.management.token}`},body:JSON.stringify({inputDigest:envelope.management.inputDigest,...input})});
 if(!r.ok)throw new Error('受控宿主认证失败');return r.json();
};
const claim=await call('claim',{});
if(claim.request.kind!=='projects.list')process.exit(6);
await call('result',{claimId:claim.claimId,status:'completed',result:{projects:[{projectId:'controlled-project',hostId:'local',projectKind:'local',label:'受控项目',path:'E:\\LayerScene'}]}});
process.stdout.write('accepted');

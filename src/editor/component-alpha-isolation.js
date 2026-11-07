import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {join,resolve,isAbsolute} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {pngSize} from './png.js';

const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=message=>{throw new ProjectError(message,409);};
export const canonicalAlpha=value=>JSON.stringify(value&&typeof value==='object'?(Array.isArray(value)?value.map(v=>JSON.parse(canonicalAlpha(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonicalAlpha(value[k]))]))):value);
const digest=value=>sha(canonicalAlpha(value));
const parent=(task,owner)=>({taskId:task.id,imageCoordinationId:task.imageCoordinationId,ownerId:owner.executorId,runId:owner.runId});
function assertOwner(owner){if(!owner||owner.state!=='held'||!owner.executorId||!owner.runId)fail('alpha须由原图片级owner持锁协调');}
export function assertAlphaReady({task,ready,owner,usedExecutors=[]}){
 assertOwner(owner);
 if(ready?.fork_turns!=='none'||ready.fresh!==true||ready.storage_verified!==true||!ready.executor||[owner.executorId,...task.executors,...usedExecutors].includes(ready.executor))fail('alpha需要全新fork_turns=none隔离执行者');
 const d=ready.delegation,result=d?.toolResult;
 const identities=result&&[result.task_name,result.agent_id].filter(value=>value!==undefined);
 if(d?.tool!=='collaboration.spawn_agent'||d.forkTurns!=='none'||!result||Array.isArray(result)||typeof result!=='object'||JSON.stringify(result).length>12000||!identities?.length||identities.some(value=>value!==ready.executor)||typeof d.evidence!=='string'||!d.evidence.trim()||d.evidence.length>2000)fail('alpha须保留绑定实际执行者的全新无历史委派返回');
}
async function checked(path,expected){const bytes=await readFile(path);if(sha(bytes)!==expected)fail('alpha冻结文件摘要不符');return bytes;}
async function install(path,bytes){try{await writeFile(path,bytes,{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;if(!Buffer.from(bytes).equals(await readFile(path)))fail('alpha既有冻结文件不同，禁止覆盖');}}
async function noLinks(path){let current=resolve(path);for(;;){try{if((await lstat(current)).isSymbolicLink())fail('alpha保存路径包含重解析链接');}catch(error){if(error.code!=='ENOENT')throw error;}const next=resolve(current,'..');if(next===current)break;current=next;}}
export async function freezeAlphaAttempt({task,work,ready,owner,directory,usedExecutors=[]}){
 assertAlphaReady({task,ready,owner,usedExecutors});
 if(work.phase!=='alpha'||work.component_id!=='C01'||work.permission_consumed!==true||!/^[-\w]{1,100}$/.test(work.attempt_id)||work.executor!==ready.executor)fail('alpha仅可绑定原账本已消费的唯一attempt许可');
 const frozen=JSON.parse(await checked(work.input_record_path,work.frozenInputSha256)),reference=frozen.reference_path;
 const args={prompt:frozen.prompt,referenced_image_paths:[reference],...frozen.tool_options};
 if(!isAbsolute(reference??'')||!isDeepStrictEqual(frozen,work.frozen_input)||typeof frozen.prompt!=='string'||!frozen.prompt.trim()||!isDeepStrictEqual(frozen.tool_options,{transparent_background:true})||!isDeepStrictEqual(args,work.toolArguments))fail('alpha须原样使用完整冻结参数及唯一中间图');
 await checked(reference,frozen.reference_sha256);
 const destination=join(directory,'alpha',work.attempt_id),returns=join(directory,'returns');await noLinks(destination);await noLinks(returns);await mkdir(destination,{recursive:true});await mkdir(returns,{recursive:true});
 const packet={schema:'component-alpha-task-v1',attemptId:work.attempt_id,executorId:ready.executor,parent:parent(task,owner),reference:{path:reference,sha256:frozen.reference_sha256},toolArguments:structuredClone(args),limit:1,save:{resultJsonPath:join(returns,`${work.attempt_id}.json`),pngPath:join(destination,`C01.${work.attempt_id}.candidate.png`),receiptPath:join(destination,'receipt.json')},governance:{writeScope:'own-return-only',ledgerOwner:owner.executorId,stopBeforeCall:true,pauseMarker:join(directory,'workflow','workflow-paused.json')}};
 const bytes=JSON.stringify(packet,null,2)+'\n',path=join(destination,'task.json');await install(path,bytes);
 return {path,sha256:sha(bytes),parent:packet.parent,executorId:ready.executor,delegation:structuredClone(ready.delegation),evidenceKind:'reported-tool-result',frozenInputSha256:work.frozenInputSha256,toolArgumentsSha256:digest(args),save:packet.save};
}
async function packetOf({task,owner,binding,work,preserveOnly=false}){
 if(!preserveOnly||owner?.state!=='released')assertOwner(owner);
 if(!binding||!isDeepStrictEqual(parent(task,owner),binding.parent))fail('alpha回执不属于原持锁owner与attempt');
 const packet=JSON.parse(await checked(binding.path,binding.sha256));
 await checked(work.input_record_path,binding.frozenInputSha256);await checked(packet.reference.path,packet.reference.sha256);
 if(work.attempt_id!==packet.attemptId||!isDeepStrictEqual(packet.parent,binding.parent)||packet.executorId!==binding.executorId||digest(packet.toolArguments)!==binding.toolArgumentsSha256)fail('alpha冻结任务包归属或参数不符');
 return packet;
}
export async function verifyAlphaStart(input){
 const packet=await packetOf(input);
 if(input.attemptId!==packet.attemptId||input.executor!==packet.executorId||input.packageSha256!==input.binding.sha256||input.observedReferenceSha256!==packet.reference.sha256)fail('alpha开始须核对冻结任务包并实际查看唯一中间图');
 return true;
}
export async function verifyAlphaReturn(input){
 const packet=await packetOf(input);
 if(input.receiptPath!==packet.save.receiptPath)fail('alpha只接收该attempt独立返回路径');
 await noLinks(input.receiptPath);await noLinks(packet.save.resultJsonPath);await noLinks(packet.save.pngPath);
 const receipt=JSON.parse(await readFile(input.receiptPath,'utf8'));
 if(receipt.schema!=='component-alpha-receipt-v1'||receipt.attemptId!==packet.attemptId||receipt.executorId!==packet.executorId||!isDeepStrictEqual(receipt.parent,packet.parent)||receipt.packageSha256!==input.binding.sha256||receipt.toolArgumentsSha256!==input.binding.toolArgumentsSha256||receipt.tool!=='image_gen.imagegen'||receipt.forwarded!==true||receipt.observedReferenceSha256!==packet.reference.sha256||receipt.resultJsonPath!==packet.save.resultJsonPath||receipt.pngPath!==packet.save.pngPath)fail('alpha短回执不属于原任务包、实际执行者或完整参数');
 const bytes=await checked(receipt.resultJsonPath,receipt.rawResultSha256),raw=JSON.parse(bytes);
 if(!raw||Array.isArray(raw)||Object.keys(raw).some(k=>!['image_url','output_hint'].includes(k))||typeof raw.image_url!=='string'||!raw.image_url.startsWith('data:image/png;base64,')||('output_hint'in raw&&typeof raw.output_hint!=='string')||digest(raw)!==receipt.resultFingerprint)fail('alpha完整原对象指纹或返回结构不符');
 const base64=raw.image_url.slice('data:image/png;base64,'.length).replace(/[\r\n]+$/,'');
 if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64))fail('alpha原PNG编码不符');
 const png=Buffer.from(base64,'base64');pngSize(png);
 if(sha(png)!==receipt.imageSha256||!png.equals(await checked(receipt.pngPath,receipt.imageSha256)))fail('alpha工具原PNG与独立保存图像摘要不符');
 return {component_id:'C01',phase:'alpha',attempt_id:packet.attemptId,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true};
}
// 此保存入口只写冻结包指定的三份原返回文件，不读取或修改图片级账本。
export async function saveAlphaReturn({packetPath,packageSha256,executorId,toolArguments,rawResult,observedReferenceSha256,forwarded}){
 await noLinks(packetPath);const packet=JSON.parse(await checked(packetPath,packageSha256));
 if(packet.schema!=='component-alpha-task-v1'||packet.limit!==1||packet.executorId!==executorId||!isDeepStrictEqual(packet.toolArguments,toolArguments)||packet.reference.sha256!==observedReferenceSha256||forwarded!==true)fail('alpha保存须绑定本执行者、原样参数及唯一中间图观察');
 const ownDirectory=resolve(packetPath,'..'),taskDirectory=resolve(ownDirectory,'..','..');
 if(!/^[-\w]{1,100}$/.test(packet.attemptId)||resolve(packetPath)!==join(taskDirectory,'alpha',packet.attemptId,'task.json')||!isDeepStrictEqual(packet.save,{resultJsonPath:join(taskDirectory,'returns',`${packet.attemptId}.json`),pngPath:join(ownDirectory,`C01.${packet.attemptId}.candidate.png`),receiptPath:join(ownDirectory,'receipt.json')}))fail('alpha保存入口只允许写入该attempt自身返回');
 if(!rawResult||Array.isArray(rawResult)||Object.keys(rawResult).some(key=>!['image_url','output_hint'].includes(key))||typeof rawResult.image_url!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+[\r\n]*$/.test(rawResult.image_url)||('output_hint'in rawResult&&typeof rawResult.output_hint!=='string'))fail('alpha须保存同次完整原对象与唯一PNG');
 const png=Buffer.from(rawResult.image_url.slice('data:image/png;base64,'.length),'base64');pngSize(png);
 const bytes=JSON.stringify(rawResult),receipt={schema:'component-alpha-receipt-v1',attemptId:packet.attemptId,executorId,parent:packet.parent,packageSha256,toolArgumentsSha256:digest(toolArguments),tool:'image_gen.imagegen',forwarded:true,observedReferenceSha256,resultJsonPath:packet.save.resultJsonPath,pngPath:packet.save.pngPath,resultFingerprint:digest(rawResult),rawResultSha256:sha(bytes),imageSha256:sha(png)};
 for(const path of Object.values(packet.save))await noLinks(path);
 await install(packet.save.resultJsonPath,bytes);await install(packet.save.pngPath,png);await install(packet.save.receiptPath,JSON.stringify(receipt));return receipt;
}

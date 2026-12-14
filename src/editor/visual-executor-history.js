import {DatabaseSync} from 'node:sqlite';
import {parentPort,workerData} from 'node:worker_threads';

const {path,targetThreadId,marker}=workerData;
const history=new DatabaseSync(path,{readOnly:true});
const matches=text=>typeof text==='string'&&(text===marker||text.startsWith(marker+'\n')||text.startsWith(marker+'\r\n'));
function hasDelegation(){
 const messages=history.prepare("SELECT item_json FROM thread_items WHERE item_type IN ('userMessage','functionCallOutput') AND instr(item_json,?)>0");
 for(const row of messages.iterate(marker)){
  const item=JSON.parse(row.item_json);
  const delegation=typeof item.output==='string'&&item.output.match(/^<codex_delegation>\s*<source_thread_id>([^<]+)<\/source_thread_id>\s*<input>([\s\S]*)<\/input>\s*<\/codex_delegation>\s*$/);
  if(delegation&&delegation[1]===targetThreadId&&matches(delegation[2])||
    item.content?.some(part=>part.type==='text'&&matches(part.text)))return true;
 }
 return false;
}
let found;
try{found=hasDelegation();}finally{history.close();}
parentPort.postMessage(found);

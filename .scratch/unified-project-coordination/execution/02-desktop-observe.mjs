import {createLocalCodexIdentity} from '../../../src/editor/local-codex-identity.js';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {writeFile} from 'node:fs/promises';
const codexHome=join(homedir(),'.codex'),threadId='01a1b40e-a7d4-7b20-9b74-a8a631366c26',projectId='ab321b9f-c672-447a-87b3-13efdb30a346',marker='UPC02_QUEUE_ONCE_20261107';
const native=createLocalCodexIdentity({codexHome,desktopPipe:process.env.CODEX_APP_TOOLS_PIPE_PATH,requireDesktopConnection:true});
const availability=await native.verifyAvailability({binding:{host:'local',threadId,projectId},connectionGeneration:0});
const history=new DatabaseSync(join(codexHome,'thread_history_1.sqlite'),{readOnly:true}),queue=new DatabaseSync(join(codexHome,'queue_1.sqlite'),{readOnly:true});
try{
 const events=history.prepare('SELECT item_id,turn_id,created_at_ms,item_type FROM thread_items WHERE thread_id = ? AND instr(item_json, ?) > 0 ORDER BY rollout_ordinal DESC LIMIT 8').all(threadId,marker);
 const turns=history.prepare('SELECT turn_id,status,started_at,completed_at FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 2').all(threadId);
 const queued=queue.prepare('SELECT id,thread_id,queue_order,created_at_ms,updated_at_ms FROM queued_items WHERE thread_id = ? ORDER BY queue_order').all(threadId);
 const observation={observedAt:new Date().toISOString(),availability,events,turns,queued};
 await writeFile(new URL('../evidence/02-desktop-observation.json',import.meta.url),JSON.stringify(observation,null,2));console.log(JSON.stringify(observation));
}finally{history.close();queue.close();}

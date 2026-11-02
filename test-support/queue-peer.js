import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const args = process.argv.slice(2);
if (args[0] === '--hold') await new Promise((resolve) => setTimeout(resolve, 30000));
if (args[0] !== 'queue' || args[1] !== '--thread' || args[3] !== '--message') process.exit(3);
let message = args[4];
if (message.includes('\nLAYERSCENE_REQUEST_FILE_JSON\n')) {
  if (message.length > 4000) process.exit(6);
  const file = JSON.parse(message.split('\nLAYERSCENE_REQUEST_FILE_JSON\n')[1]);
  const bytes = await readFile(file.path);
  if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) process.exit(7);
  message = bytes.toString('utf8');
  const request = JSON.parse(message.split('\nLAYERSCENE_REQUEST_JSON\n')[1]);
  if (request.requestId !== file.requestId || request.targetThreadId !== file.targetThreadId) process.exit(8);
}
const envelope = JSON.parse(message.split('\nLAYERSCENE_REQUEST_JSON\n')[1]);
if (envelope.context?.frozen && envelope.context.frozen !== '上下文'.repeat(20000)) process.exit(9);
if (envelope.targetThreadId !== args[2]) process.exit(4);
const res = await fetch(envelope.callback.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${envelope.callback.token}` }, body: JSON.stringify({ requestId: envelope.requestId, targetThreadId: envelope.targetThreadId, status: 'completed', response: envelope.text, source: { host: 'controlled-peer', interface: 'test queue peer', responseId: 'external-peer-response' } }) });
if (!res.ok) process.exit(5);
process.stdout.write('accepted');

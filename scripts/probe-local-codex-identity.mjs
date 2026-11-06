import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {createLocalCodexIdentity} from '../src/editor/local-codex-identity.js';

const option=name=>{const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1];};
const threadId=option('--thread'),projectId=option('--project');
if(!threadId||!projectId)throw new Error('需要明确 --thread 与 --project；此命令不会列出其他聊天');
const adapter=createLocalCodexIdentity({codexHome:resolve(option('--codex-home')??process.env.CODEX_HOME??join(homedir(),'.codex')),workspaceRoot:option('--workspace')??resolve('.'),allowedThreadIds:[threadId]});
const operationId=option('--operation'),digest=option('--digest');
const actual=operationId?await adapter.verifyIdentity({proof:{threadId,projectId},challenge:{operationId,digest,createdAt:Number(option('--created-at')),expiresAt:Number(option('--expires-at')),expectedSenderThreadId:option('--sender-thread')}}):await adapter.inspectThread({threadId,projectId});
console.log(JSON.stringify({status:actual?'verified':'unknown',identity:actual}));
if(!actual)process.exitCode=1;

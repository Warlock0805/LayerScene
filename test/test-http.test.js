import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fetchTestRoot} from '../test-support/test-http.js';

test('首次测试HTTP失败输出阶段白名单，保留Fetch原异常及其cause',async()=>{
 const messages=[],server=createServer();
 await assert.rejects(fetchTestRoot({server,origin:'http://127.0.0.1:6000/?token=private-test-marker',phase:'controlled-initial-root',diagnostic:message=>messages.push(message)}),error=>error instanceof TypeError&&error.message==='fetch failed'&&error.cause?.message==='bad port');
 assert.equal(messages.length,1);assert.deepEqual(JSON.parse(messages[0].slice('[test-http] '.length)),{phase:'controlled-initial-root',port:6000,listening:false,cause:{code:'unclassified',message:'bad port'}});assert.equal(messages[0].includes('private-test-marker'),false);
});

test('诊断回调失败仍抛出原Fetch异常',async()=>{
 await assert.rejects(fetchTestRoot({server:createServer(),origin:'http://127.0.0.1:6000/',phase:'controlled-diagnostic-error',diagnostic:()=>{throw new Error('controlled-diagnostic-error');}}),error=>error instanceof TypeError&&error.cause?.message==='bad port');
});

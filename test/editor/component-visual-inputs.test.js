import test from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

test('组件局部证据按需查看，恢复时校验预览和原始回执，区分损坏、归属、透明与内容问题',async()=>{
 const script=fileURLToPath(new URL('../../test-support/component-visual-inputs.py',import.meta.url));
 await promisify(execFile)(process.env.LAYERSCENE_PYTHON??'python',['-X','utf8','-B',script],{windowsHide:true});
});

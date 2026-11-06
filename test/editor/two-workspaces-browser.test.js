import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function browser(t,root){
 const profile=join(root,'browser-profile'),child=spawn(edge,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let port;for(let n=0;n<100;n++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await delay(100);}}
 assert.ok(port,'本机浏览器应建立隔离调试连接');
 const tabs=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json(),socket=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl),pending=new Map();let sequence=0;
 socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const p=pending.get(message.id);pending.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result);}};
 socket.onclose=()=>{for(const p of pending.values())p.reject(new Error('浏览器连接已关闭'));pending.clear();};
 await once(socket,'open');const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
 return {call,async close(){try{await Promise.race([call('Browser.close'),delay(1000)]);}catch{}socket.close();child.kill();},async evaluate(expression){const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text+': '+result.exceptionDetails.exception?.description);return result.result.value;}};
}


test('真实窄窗用键盘切换两个工作区、返回和继续输入，当前选择保持且查看不派发',async t=>{
 try{await access(edge);}catch{t.skip('本机未安装 Edge');return;}
 const root=await mkdtemp(join(tmpdir(),'ls-two-workspaces-browser-')),service=new ProjectService(join(root,'projects')),envelopes=[];
 const p=await service.create({name:'窄窗连续创作',width:720,height:1280});let b;
 t.after(async()=>{await b?.close();await delay(300);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});b=await browser(t,root);
 await b.call('Emulation.setDeviceMetricsOverride',{width:460,height:900,deviceScaleFactor:1,mobile:false});
 await b.call('Page.navigate',{url:origin});
 async function wait(expression){for(let i=0;i<150;i++){if(await b.evaluate(expression))return;await delay(30);}throw new Error('等待浏览器界面失败：'+expression+' '+await b.evaluate(`JSON.stringify({focus:document.activeElement?.id,notice:document.querySelector('#notice')?.textContent,panels:[...document.querySelectorAll('#workflow-panel>section')].filter(n=>!n.hidden).map(n=>n.id)})`));}
 await wait(`!!document.querySelector('#create-form')`);
 await b.evaluate(`localStorage.setItem('layerscene-last-project',${JSON.stringify(p.id)});location.reload()`);
 await wait(`document.querySelector('#visual-button')?.disabled===false`);
 await wait(`!document.querySelector('#project-onboarding').hidden`);
 await b.evaluate(`document.querySelector('#project-onboarding-later').click()`);
 await wait(`document.querySelector('#project-onboarding').hidden`);
 await b.evaluate(`document.querySelector('#add-text').click()`);await wait(`document.querySelector('.instance.selected')`);
 await b.evaluate(`document.querySelector('#visual-button').click()`);await wait(`!document.querySelector('#visual-drafts').hidden`);
 await b.evaluate(`const input=document.querySelector('#visual-requirements');input.value='暖色木质，保留奖励与领取';input.dispatchEvent(new Event('input'));document.querySelector('#visual-button').focus()`);
 await b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
 assert.equal(await b.evaluate(`document.activeElement.id`),'generation-button');
 await b.call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown'});
 await b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
 await b.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 await wait(`!document.querySelector('#component-generation').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#workspace-chat').textContent`),'组件制作聊天');
 await b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await wait(`document.querySelector('#workflow-panel').hidden`);
 assert.equal(await b.evaluate(`document.activeElement.id`),'generation-button');
 await b.evaluate(`document.querySelector('#visual-button').click()`);await wait(`!document.querySelector('#visual-drafts').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#visual-requirements').value`),'暖色木质，保留奖励与领取');
 assert.equal(await b.evaluate(`document.querySelector('#visual-advanced').open`),false);
 await b.evaluate(`document.querySelector('#assets-button').click()`);await wait(`!document.querySelector('#assets-management').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#assets-back').textContent`),'返回界面设计');
 await b.evaluate(`document.querySelector('#style-button').click()`);await wait(`!document.querySelector('#style-versions').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#style-back').textContent`),'返回界面设计');
 await b.evaluate(`document.querySelector('#style-back').click()`);await wait(`!document.querySelector('#visual-drafts').hidden`);
 assert.equal(await b.evaluate(`document.querySelector('#visual-requirements').value`),'暖色木质，保留奖励与领取');
 assert.equal(await b.evaluate(`document.querySelector('#workspace-chat').textContent`),'界面设计聊天');
 const visible=await b.evaluate(`(()=>{const panel=document.querySelector('#workflow-panel').getBoundingClientRect(),nav=document.querySelector('#workflow-navigation').getBoundingClientRect();return {panelLeft:panel.left,panelRight:panel.right,panelBottom:panel.bottom,panelHeight:panel.height,navRight:nav.right,width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth};})()`);
 assert.equal(visible.overflow,false,JSON.stringify(visible));assert.ok(visible.panelRight<=460&&visible.panelBottom<=900&&visible.panelHeight>200,JSON.stringify(visible));
 await b.evaluate(`document.querySelector('#visual-back').click()`);await wait(`document.querySelector('#workflow-panel').hidden`);
 assert.equal(await b.evaluate(`!!document.querySelector('.instance.selected')`),true);assert.equal(envelopes.length,0);
 assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('.properties')).display!=='none'`),true);
 await b.evaluate(`const form=document.querySelector('#text-form');form.elements.content.value='窄窗返回后继续编辑';form.requestSubmit()`);
 await wait(`document.querySelector('#notice').textContent.includes('已更新')`);
 assert.equal(service.current(p.id).pages[0].instances[0].content,'窄窗返回后继续编辑');
});

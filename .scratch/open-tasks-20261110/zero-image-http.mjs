import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const [method,path,bodyFile,outFile]=process.argv.slice(2);
if(!['GET','POST'].includes(method)||!path?.startsWith('/api/')||!outFile)throw Error('需要精确方法、公开API路径、请求文件和新证据文件');
try{await readFile(outFile);throw Error('证据文件已存在，停止覆盖');}catch(e){if(e.code!=='ENOENT')throw e;}
const home=await fetch('http://127.0.0.1:4325/'),html=await home.text();
const token=/name="editor-token" content="([a-f0-9]+)"/.exec(html)?.[1],cookie=home.headers.get('set-cookie')?.split(';')[0];
if(!token||!cookie)throw Error('当前服务认证不可用');
const body=method==='POST'?await readFile(bodyFile,'utf8'):undefined;
const response=await fetch('http://127.0.0.1:4325'+path,{method,headers:{Cookie:cookie,'X-LayerScene-Token':token,'Content-Type':'application/json'},body});
const raw=await response.json();
const value=JSON.parse(JSON.stringify(raw,(key,value)=>/token|authorization|bearer|secret|credential/i.test(key)?'[凭据省略]':value));
const result={at:new Date().toISOString(),method,path,status:response.status,value};
if(result.value?.project){const project=result.value.project;result.value.project={id:project.id,revision:project.revision,pageIds:project.pages?.map(p=>p.id),snapshotSha256:createHash('sha256').update(JSON.stringify(project)).digest('hex')};}
await writeFile(outFile,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result).slice(0,14000));

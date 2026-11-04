// Node.js 24.22.2 内置 Undici 的 constants.badPorts / util.requestBadPort。
// 仅用于选择可被 Fetch 访问的临时测试地址，不更改 Fetch 的保护规则。
const blockedPorts=new Set([
 1,7,9,11,13,15,17,19,20,21,22,23,25,37,42,43,53,69,77,79,87,95,
 101,102,103,104,109,110,111,113,115,117,119,123,135,137,139,143,161,179,
 389,427,465,512,513,514,515,526,530,531,532,540,548,554,556,563,587,601,
 636,989,990,993,995,1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,
 6566,6665,6666,6667,6668,6669,6679,6697,10080
]);

// 每次重选都创建新服务，避免复用在 close 时已释放的会话和定时器。
export async function startTestServer(createServer,{onRejectedPort=entry=>console.warn(`[test-server] 已关闭 Fetch 禁用临时地址 ${entry.origin}（${entry.attempt}/8）`)}={}){
 const rejectedPorts=[];
 for(let attempt=1;attempt<=8;attempt++){
  const server=createServer();
  let origin;
  if(typeof server.address!=='function')origin=await server.listen(0);
  else await new Promise((resolve,reject)=>{
   const listening=()=>{server.off('error',failed);resolve();};
   const failed=error=>{server.off('listening',listening);reject(error);};
   server.once('error',failed);server.once('listening',listening);
   try{server.listen(0,'127.0.0.1');}catch(error){server.off('error',failed);failed(error);}
  });
  origin??=`http://127.0.0.1:${server.address().port}`;
  const port=Number(new URL(origin).port);
  if(!blockedPorts.has(port))return {server,origin,rejectedPorts};
  if(typeof server.address!=='function')await server.close();
  else await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  rejectedPorts.push(port);onRejectedPort({port,origin,attempt});
 }
 throw Object.assign(new Error(`临时测试服务连续 8 次分配到 Fetch 禁用端口：${rejectedPorts.join(', ')}`),{rejectedPorts});
}

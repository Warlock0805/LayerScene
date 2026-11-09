const transportCodes=new Set(['ECONNREFUSED','ECONNRESET','ENOBUFS','EMFILE','ENFILE','EADDRNOTAVAIL','EACCES','ETIMEDOUT','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);

// 只记录临时根页的阶段及传输白名单，不输出请求或任意错误正文。
export async function fetchTestRoot({server,origin,phase,diagnostic}){
 try{return await fetch(origin);}catch(error){
  const cause=error.cause,code=transportCodes.has(cause?.code)?cause.code:'unclassified';
  try{diagnostic(`[test-http] ${JSON.stringify({phase,port:Number(new URL(origin).port),listening:server.listening===true,cause:{code,message:cause?.message==='bad port'?'bad port':code==='unclassified'?'unclassified Fetch failure':'socket or connection failure'}})}`);}finally{throw error;}
 }
}

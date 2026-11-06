const shellQuote=value=>process.platform==='win32'?"'"+value.replaceAll("'","''")+"'":"'"+value.replaceAll("'","'\"'\"'")+"'";

// 加载代码只携带固定文件身份；实际诊断和凭据始终从已核验信封取得。
export function diagnosticLoader({path,sha256,requestId,targetThreadId}){
 const reader=[
  "const fs=require('node:fs'),crypto=require('node:crypto');",
  'const bytes=fs.readFileSync('+JSON.stringify(path)+');',
  "if(crypto.createHash('sha256').update(bytes).digest('hex')!=="+JSON.stringify(sha256)+")throw Error('诊断信封摘要不符');",
  "const source=bytes.toString('utf8'),marker='LAYERSCENE_REQUEST_JSON\\n',index=source.lastIndexOf(marker);",
  "if(index<0)throw Error('诊断信封格式不符');const request=JSON.parse(source.slice(index+marker.length));",
  'if(request.requestId!=='+JSON.stringify(requestId)+'||request.targetThreadId!=='+JSON.stringify(targetThreadId)+"||request.context?.kind!=='host-diagnostic'||typeof request.diagnostic?.code!=='string'||typeof request.callback?.token!=='string')throw Error('诊断信封身份不符');",
  'process.stdout.write(JSON.stringify({code:request.diagnostic.code,token:request.callback.token}));',
 ].join('');
 const encoded=Buffer.from(reader,'utf8').toString('base64'),entry="require('node:vm').runInThisContext(Buffer.from('"+encoded+"','base64').toString('utf8'))";
 const options={cmd:'node -e '+shellQuote(entry),sandbox_permissions:'require_escalated',justification:'允许只读本次已冻结的LayerScene诊断信封并核对摘要吗？'};
 return '// LayerScene诊断信封 SHA-256 '+sha256+'\nconst loaded=await tools.exec_command('+JSON.stringify(options)+');const request=JSON.parse(loaded.output);const safeText=value=>text(typeof value==="string"?value.replaceAll(request.token,"[已隐藏凭据]"):value);const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;await new AsyncFunction("tools","text","image","ALL_TOOLS",request.code)(tools,safeText,image,ALL_TOOLS);';
}

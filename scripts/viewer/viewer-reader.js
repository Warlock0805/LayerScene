// LayerScene/1 的尾部是索引摘要、压缩长度和格式标识。只按需切片读取，不将整份工程装进内存。
async function readProject(file,progress){
 const check=ok=>{if(!ok)throw Error('文件格式不符或内容损坏，请重新选择完整的 .layerscene 工程。');};
 if(!globalThis.DecompressionStream||!globalThis.crypto?.subtle)
  throw Error('请在新版 Edge 或 Chrome 中直接打开本机 HTML 文件。');
 const maxIndex=32*1024*1024,magic='LayerScene/1',tail=file.size-36-magic.length;
 check(tail>0&&file.size<=4*1024**3);
 const footer=await file.slice(tail).arrayBuffer(),decoder=new TextDecoder('utf-8',{fatal:true});
 check(decoder.decode(new Uint8Array(footer,36))===magic);
 const length=new DataView(footer).getUint32(32),end=tail-length;
 check(end>0&&length>0&&length<=maxIndex);
 const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
 const sha=async blob=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
 const compressed=file.slice(end,tail);
 check(await sha(compressed)===hex(new Uint8Array(footer,0,32)));
 const reader=compressed.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 let size=0,json='';
 try{
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.length;check(size<=maxIndex);
   json+=decoder.decode(value,{stream:true});
  }
 }finally{await reader.cancel().catch(()=>{});}
 const {name,pages,blobs}=JSON.parse(json+decoder.decode(),(k,v)=>['__proto__','prototype','constructor'].includes(k)?undefined:v);
 check(typeof name==='string'&&name.trim()&&Array.isArray(pages)&&pages.length&&Array.isArray(blobs)&&blobs.length<=50000);
 let offset=0;
 const data=new Map(),used=new Set();
 for(const [key,n] of blobs){
  check(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key)&&!data.has(key)&&Number.isSafeInteger(n)&&n>0&&n<=imageLimit&&offset+n<=end);
  data.set(key,file.slice(offset,offset+n));offset+=n;
 }
 check(offset===end);
 function requireBlob(item,mime){
  const key=item.sha256,blob=data.get(key);
  check(blob&&(mime?['image/png','image/jpeg','image/webp'].includes(mime):blob.size<=textLimit));
  used.add(key);
 }
 for(const page of pages){
  const {instances,groups,assets,whole,source}=page;
  check(typeof page.name==='string'&&[page.width,page.height].every(v=>Number.isInteger(v)&&v>0&&v<=8192));
  check(Array.isArray(instances)&&instances.length&&instances.length<=2000&&Array.isArray(groups)&&Array.isArray(assets));
  requireBlob(page.list);
  for(const ref of [source,...(whole?[whole]:[])]){
   check(ref.mime);requireBlob(ref,ref.mime);
  }
  if(whole?.list){
   requireBlob(whole.list);
   for(const asset of whole.assets)requireBlob(asset,'image/png');
  }
  const versions=new Map();
  for(const asset of assets){
   requireBlob(asset,'image/png');
   check(typeof asset.versionId==='string'&&!versions.has(asset.versionId));
   versions.set(asset.versionId,asset);
  }
  const ids=new Set(),members=new Set();
  for(const group of groups){
   check(typeof group.name==='string'&&typeof group.id==='string'&&!ids.has(group.id));
   ids.add(group.id);
  }
  const groupIds=new Set(ids);
  for(const layer of instances){
   check(typeof layer.id==='string'&&layer.id&&!ids.has(layer.id)&&typeof layer.name==='string');
   ids.add(layer.id);
   if(layer.groupId!=null){check(groupIds.has(layer.groupId));members.add(layer.groupId);}
   layer.rotation??=0;
   check([layer.x,layer.y,layer.width,layer.height,layer.rotation].every(Number.isFinite)&&
    layer.width>0&&layer.height>0&&layer.width<=100000&&layer.height<=100000&&Math.abs(layer.rotation)<=3600);
   if(layer.type==='text'){
    layer.style??=defaultImageVersionTextStyle;
    check(typeof layer.style.fontFamily==='string'&&typeof layer.content==='string');
   }else{
    check(layer.type==='image'&&versions.has(layer.versionId)&&versions.get(layer.versionId).componentId===layer.componentId);
   }
   if(layer.progress?.sector)check(Number.isFinite(layer.progress.value)&&layer.progress.value>=0&&layer.progress.value<=1);
  }
  check(members.size===groupIds.size);
 }
 check(used.size===data.size);
 let count=0;
 for(const [key,blob] of data){
  check(await sha(blob)===key);
  if(++count%8===0||count===data.size)progress(count,data.size);
 }
 return {name,pages,data};
}

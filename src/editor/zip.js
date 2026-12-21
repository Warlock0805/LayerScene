import {crc32} from 'node:zlib';

// 已压缩的 PNG 直接写 STORE，路径统一 UTF-8。超出 ZIP32 时整包失败。
export function zipFiles(files){
 const data=[],index=[],names=new Set();
 let offset=0,indexSize=0;
 for(const [path,bytes] of files){
  const key=path.normalize().toLowerCase(),name=Buffer.from(path);
  if(!Buffer.isBuffer(bytes)||name.toString()!==path||name.length>65535||names.has(key)||
     path.split('/').some(p=>!p||/[. ]$|[\\:*?"<>|\x00-\x1f]|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)))
   throw new Error('压缩包文件名重复或无效');
  names.add(key);
  indexSize+=46+name.length;
  const size=30+name.length+bytes.length;
  if(names.size>=65535||offset+size+indexSize+22>=0xffffffff)throw new Error('压缩包过大，请分批导出');
  const header=Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt16LE(20,4);
  header.writeUInt16LE(0x800,6);
  header.writeUInt16LE(33,12); // 1980-01-01
  header.writeUInt32LE(crc32(bytes),14);
  header.writeUInt32LE(bytes.length,18);
  header.writeUInt32LE(bytes.length,22);
  header.writeUInt16LE(name.length,26);
  data.push(header,name,bytes);
  const entry=Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50);
  entry.writeUInt16LE(20,4);
  header.copy(entry,6,4);
  entry.writeUInt32LE(offset,42);
  index.push(entry,name);
  offset+=size;
 }
 const end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50);
 end.writeUInt16LE(names.size,8);
 end.writeUInt16LE(names.size,10);
 end.writeUInt32LE(indexSize,12);
 end.writeUInt32LE(offset,16);
 return Buffer.concat([...data,...index,end]);
}

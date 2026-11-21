import {lstat,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isAbsolute} from 'node:path';

export async function readEnvelope(path,digest,label){
 if(typeof path!=='string'||!isAbsolute(path)||!/^[a-f0-9]{64}$/.test(digest??''))throw Error(`${label}文件无效`);
 const file=await lstat(path);
 if(!file.isFile()||file.size>8*1024*1024)throw Error(`${label}文件无效`);
 const bytes=await readFile(path);
 if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error(`${label}摘要不符`);
 const marker='LAYERSCENE_REQUEST_JSON\n',source=bytes.toString('utf8'),offset=source.lastIndexOf(marker);
 if(offset<0)throw Error(`${label}格式不符`);
 return JSON.parse(source.slice(offset+marker.length));
}

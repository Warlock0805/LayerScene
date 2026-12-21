import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';

// 从中央目录读取 STORE 条目，再核对本地记录、UTF-8 路径和实际内容。
export function readZip(bytes){
 const result=new Map(),end=bytes.length-22;
 assert.equal(bytes.readUInt32LE(end),0x06054b50);
 let pos=bytes.readUInt32LE(end+16);
 for(let i=0;i<bytes.readUInt16LE(end+10);i++){
  assert.equal(bytes.readUInt32LE(pos),0x02014b50);
  assert.equal(bytes.readUInt16LE(pos+8)&2048,2048);
  assert.equal(bytes.readUInt16LE(pos+10),0);
  const n=bytes.readUInt16LE(pos+28),name=bytes.toString('utf8',pos+46,pos+46+n);
  const offset=bytes.readUInt32LE(pos+42),length=bytes.readUInt32LE(pos+24);
  assert.equal(bytes.readUInt32LE(offset),0x04034b50);
  assert.equal(bytes.toString('utf8',offset+30,offset+30+n),name);
  const start=offset+30+n+bytes.readUInt16LE(offset+28);
  const body=bytes.subarray(start,start+length);
  assert.equal(crc32(body),bytes.readUInt32LE(pos+16));
  assert.ok(!result.has(name));
  result.set(name,body);
  pos+=46+n+bytes.readUInt16LE(pos+30)+bytes.readUInt16LE(pos+32);
 }
 assert.equal(pos,end);
 return result;
}

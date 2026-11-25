import {crc32} from 'node:zlib';

// 只增加 PNG 文本块，使需要多个独立导入项的测试可以复用相同的像素尺寸。
export function labeledPng(png, label) {
 const payload=Buffer.from('Fixture\0'+label,'latin1');
 const chunk=Buffer.alloc(payload.length+12);
 chunk.writeUInt32BE(payload.length,0);
 chunk.write('tEXt',4,'ascii');
 payload.copy(chunk,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
 return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]);
}

import {readFile,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',exportId='66233285-dbb1-4e27-9d3d-3d9f9dbc8290',directory=resolve('E:/LayerScene/.runtime/editor-projects/'+projectId),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const archiveBytes=await readFile(resolve(directory,'exports',exportId,'project.layerscene.json')),archive=JSON.parse(archiveBytes),verified=[];
for(const file of archive.files){const source=resolve(directory,file.path);assert(source.startsWith(directory+sep));const bytes=Buffer.from(file.base64,'base64');assert.equal(bytes.length,file.size,file.path);assert.equal(sha(bytes),file.sha256,file.path);const current=await readFile(source);if(file.path==='project.json')assert(isDeepStrictEqual(JSON.parse(bytes),JSON.parse(current)));else assert.equal(sha(current),file.sha256,file.path);verified.push({path:file.path,sha256:file.sha256,size:file.size});}
const project=JSON.parse(Buffer.from(archive.files.find(file=>file.path==='project.json').base64,'base64'));
for(const version of project.versions){const file=archive.files.find(file=>file.path===`assets/${version.id}.png`);assert(file);assert.equal(file.sha256,version.sha256);}
assert(archive.qualifications.every(qualification=>!qualification.error&&qualification.qualification?.summary?.qualification?.all_qualified===true));
const result={verifiedAt:new Date().toISOString(),projectId,exportId,archiveSha256:sha(archiveBytes),fileCount:verified.length,files:verified,projectSnapshotMatchesSavedDisk:true,versionCount:project.versions.length,qualificationCount:archive.qualifications.length,allAssetOriginalBytesMatchMetadata:true,allSourceFileBytesMatchArchive:true,newImageCalls:0,scope:'逐文件解码核对完整可编辑备份全部原字节、摘要和尺寸，与现有工程原材料核对；工程JSON按保存快照语义比较，不修改或恢复任何文件'};
await writeFile(new URL('../evidence/07-alpha-single-backup-files-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({files:verified.length,versions:project.versions.length,qualifications:archive.qualifications.length,allSourceBytesMatch:true}));

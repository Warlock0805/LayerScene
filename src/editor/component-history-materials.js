import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {ProjectError} from './project-service.js';

export async function snapshotComponentHistoryMaterials(task,{taskDirectory,projectDirectory}){
 const files={},sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 async function visit(path){for(const entry of await readdir(path,{withFileTypes:true})){if(entry.isSymbolicLink())throw new ProjectError('前次材料包含链接，先核对原文件',409);const file=join(path,entry.name);if(entry.isDirectory())await visit(file);else if(entry.isFile())files[file]=sha(await readFile(file));}}
 for(const name of ['workflow','returns','evidence']){try{await visit(join(taskDirectory,name));}catch(e){if(e.code!=='ENOENT')throw e;}}
 for(const name of ['reference.png','approval.json']){const file=join(taskDirectory,name);files[file]=sha(await readFile(file));}
 await visit(join(projectDirectory,'generation','approvals',task.approval.id));
 await visit(join(projectDirectory,'generation','images',task.imageCoordinationId));
 for(const ref of task.references)files[ref.path]=sha(await readFile(ref.path));files[task.listing]=sha(await readFile(task.listing));
 return files;
}

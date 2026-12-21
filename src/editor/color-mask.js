import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {pngSize} from './png.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function checkedColorMask(service,id,version){
 const {recipe}=version;
 const {maskFile,recipeDigest,...parameters}=recipe??{};
 if(!Array.isArray(recipe?.regions)||!recipe.regions.length||sha(JSON.stringify(parameters))!==recipeDigest||
    version.parentVersionId!==recipe.baseVersionId)
  throw service.editError('配方或母版记录不符，请重连原件并核对配方。');
 const label='色区 '+recipe.regions.map((_,index)=>index+1).join('、')+' 的蒙版';
 const fail=reason=>{throw service.editError(label+reason+'，请重连原文件或重建蒙版。');};
 if(!validId(version.id)||maskFile!=='assets/'+version.id+'.mask.png')fail('路径无效');
 const mask=await readFile(join(service.directory(id),maskFile)).catch(()=>fail('缺失'));
 let size;
 try{size=pngSize(mask);}catch{fail('损坏');}
 if(size.width!==recipe.width||size.height!==recipe.height||size.width!==version.width||size.height!==version.height)
  fail('尺寸不匹配');
 if(sha(mask)!==recipe.maskSha256)fail('摘要不一致');
 return mask;
}

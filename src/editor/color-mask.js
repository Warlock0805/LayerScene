import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {pngSize} from './png.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

// 摘要仅覆盖配方输入，排除派生版本的本地文件名。
export function bindColorRecipe(recipe,base,mask){
 const bound={...recipe,baseVersionId:base.id,baseSha256:base.sha256,maskSha256:sha(mask)};
 return {...bound,recipeDigest:sha(JSON.stringify(bound))};
}

export function colorVersion(id,base,recipe,png,styleVersionId,createdAt=new Date().toISOString()){
 return {id,componentId:base.componentId,createdAt,mime:'image/png',origin:'recolor',
  recipe:{...recipe,maskFile:'assets/'+id+'.mask.png'},styleVersionId,reviewStatus:'pending',parentVersionId:base.id,
  width:base.width,height:base.height,sha256:sha(png),originalFile:'assets/'+id+'.png'};
}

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

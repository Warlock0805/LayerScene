// 确定性夹具的独立审核输入；由选择或审核步骤显式提交，生成回写不携带审核。
export function comparisonReview(candidate){
 return {candidateId:candidate.id,inputDigest:candidate.inputDigest,candidateSha256:candidate.effective?.sha256??candidate.sha256,actor:'user',reviewer:'独立确定性夹具对照者',observationMethod:'actual-image-comparison',items:Object.fromEntries(['layout','text','values','overlay','artwork','changeArea'].map(key=>[key,{status:'pass',evidence:`对照已知夹具确认 ${key} 的原内容及当前输出一致或符合明确变化范围`}]))};
}
export async function fillVisualReview(page){
 const node=id=>page.$?page.$('#'+id):page.elements.get(id);
 for(const key of ['layout','text','values','overlay','artwork','changeArea']){node('visual-review-'+key).value='pass';node('visual-review-evidence-'+key).value='独立对照确定性原图与当前实际候选，符合本项要求';}
 if(page.$)await page.click('#visual-record-review');else await page.click('visual-record-review');
}

export function controlledCanvasReview(context,candidateSha256,items={}){
 return {role:'independent-reviewer',method:'actual-image-comparison',reviewerId:'独立受控审核者',inputDigest:context.inputDigest,candidateSha256,
  sourceSha256s:context.canvasReview.images.map(image=>image.sha256),items:Object.fromEntries(context.canvasReview.checks.map(({id})=>[id,items[id]??{status:'pass',evidence:'受控对照结论'}]))};
}

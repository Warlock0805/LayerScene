import assert from 'node:assert/strict';

const expectedFinishPrompt=`按游戏内实际显示尺寸绘制。图标以清晰的轮廓和大色块为主，细节集中在能帮助识别的位置。同类控件统一光照方向、描边粗细和投影，不同材质保留各自的质感与反光规律。背景和次要装饰降低对比，让主操作、选中态和重要反馈清晰突出。文字和数值周围留出干净的阅读空间。

以本次创作要求和选定参考图为准，通用规则补充未指定的视觉细节。有无参考图都自动生效。细节修订时，规则只应用于指定目标或圈选区域。

在已有逐项审核的流程里，核对实际尺寸下的图标辨识度、光效层级和材质一致性。发现问题时，指出具体位置和原因，方便继续修订。`;

export function assertVisualFinishPrompt(prompt){
 assert.ok(prompt.endsWith('\n\n'+expectedFinishPrompt),'实际生图提示词末尾包含完整默认成品感规则');
 assert.equal(prompt.split(expectedFinishPrompt).length-1,1,'同一实际请求仅带一份完整默认规则');
}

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

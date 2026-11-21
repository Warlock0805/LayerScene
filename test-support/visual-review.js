import assert from 'node:assert/strict';

const expectedCompositionRules='按游戏内实际显示尺寸组织画面。保留场景识别所需的主要元素，用大色块和清楚的明暗关系表现远景。控件之间、文字和数值周围、主按钮背后留出干净的空间。装饰要服务于功能识别、风格表达或状态反馈，并集中在少数关键位置。省略与本次需求无关的建筑、道具、浮雕、粒子和光轨。主要高光留给主操作、当前选中态和重要反馈。优先用配色、材质、轮廓和字形体现参考风格。';
const expectedFinishPrompt=`${expectedCompositionRules}

图标以清晰的轮廓和大色块为主，细节集中在能帮助识别的位置。同类控件统一光照方向、描边粗细和投影，不同材质保留各自的质感与反光规律。

以本次创作要求和选定参考图为准，通用规则补充未指定的视觉细节。有无参考图都自动生效。保留布局时，按已确认的位置和尺寸重绘。局部修订时，这些规则只作用于指定目标或圈选区域。

在已有逐项审核的流程里，核对实际尺寸下的图标辨识度、光效层级和材质一致性。发现问题时，指出具体位置和原因，方便继续修订。`;

export function assertVisualFinishPrompt(prompt){
 assert.ok(prompt.endsWith('\n\n'+expectedFinishPrompt),'实际生图提示词末尾包含完整默认成品感规则');
 assert.equal(prompt.split(expectedFinishPrompt).length-1,1,'同一实际请求仅带一份完整默认规则');
 assert.equal(prompt.split(expectedCompositionRules).length-1,1,'构图、装饰和参考风格规则仅出现一次');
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

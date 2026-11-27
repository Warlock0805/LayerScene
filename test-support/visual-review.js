import assert from 'node:assert/strict';

const expectedFinishPrompt=[
 '以本次需求和选定参考为准，按游戏内实际显示尺寸绘制。',
 '有底图时，逐项保留未要求改动的功能入口、文案以及选中、完成和锁定状态。',
 '普通展示数值在对应功能处用可读的数字呈现，允许示例数字不同。进度条保留空、低、中、高、满等可辨识状态和表达实际差异的相对次序。同一状态内允许填充比例变化。提醒放在对应功能区域，可用红点、红色感叹号等样式，区域内的位置、数量和样式可以调整。本次要求或保留规则里明确指定的数值、比例或提醒，按要求执行。',
 '未要求重排的控件保留原顺序和位置。单改控件外观时在原槽位内完成，保持相邻入口完整。',
 '图标突出可辨认的功能主体。角色和场景主体先用清楚的轮廓和大色块组织形体，再刻画标志性特征和关键材质细节。',
 '远景用大色块和清楚的明暗关系交代远近，保留场景识别所需的轮廓和层次。控件之间及文字、数值和主按钮周围留出干净空间。',
 '主体保留体积明暗、结构转折和接触阴影。同类控件统一光照、描边和投影，各种材质保留实际尺寸下可辨的纹理、反光和边缘软硬。',
 '精简无关碎纹、多余叠框和重复亮边。装饰服务于功能识别、风格表达或状态反馈，集中在少数关键位置，省略无关建筑、道具、浮雕、粒子和光轨。',
 '主要视觉焦点保留细致刻画，最强高光优先服务主操作、选中态和重要反馈。',
];

export function assertVisualFinishPrompt(prompt,{layoutOnly=false}={}){
 const expected=layoutOnly?'按游戏内实际显示尺寸绘制。'+expectedFinishPrompt.slice(2).join(''):expectedFinishPrompt.join('');
 assert.ok(prompt.endsWith('\n\n'+expected),'实际生图提示词末尾包含适用的默认成品感规则');
 assert.equal(prompt.split(expected).length-1,1,'同一实际请求仅带一份默认规则');
 assert.equal(prompt.split('工具原生输出尺寸可与目标画布不同。').length-1,1,'同一实际请求说明一次目标画布适配');
 assert.doesNotMatch(prompt,/在已有逐项审核的流程里/);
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

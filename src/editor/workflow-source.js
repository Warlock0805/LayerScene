import {join} from 'node:path';

// 仅从安装侧核验通过的版本生成读取位置。任务和历史记录中保留可迁移的版本与摘要。
export const workflowPolicy='主对话和每个独立执行者先取本任务的 workflowSource。仅从返回的绝对路径读取本阶段规则及同目录清单内资料，逐文件核对摘要。禁止按名称查找或读取个人 Skill。缺失或不符时暂停相关操作，保留原回执。';

export function workflowSource({workflow,root}){
 const {name,version,fingerprint,stage,files}=workflow;
 return {name,version,fingerprint,stage,files,root,skillFile:join(root,'SKILL.md'),
  instruction:workflowPolicy+(Array.isArray(stage)?'识别只读 stage 列出的资料，production-quality.md 仅读取第一个二级标题前的内容。':'')};
}

export function workflowAudit({name,version,fingerprint,files}){
 return {name,version,fingerprint,skillSha256:files['SKILL.md'],source:'layerscene'};
}

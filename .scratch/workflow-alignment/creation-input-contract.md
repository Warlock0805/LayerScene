# 创作输入契约

截图修改与文字生成共用 `POST /api/projects/:id/visual-input`。后续多参考和局部修改沿用本契约，具体图片与版本在提交生成前冻结。

## 输入

```json
{
  "pageId": "实际页面ID",
  "width": 1280,
  "height": 720,
  "functions": "页面功能、元素、普通文案与数值",
  "visualRequirements": "配色、造型、材质与效果要求",
  "structureReferenceId": "截图入口已上传的结构参考ID",
  "creationControls": {
    "style": "change",
    "layout": "preserve",
    "layoutRequirements": "需要调整的位置、比例与组织关系"
  }
}
```

- `creationControls.style` 与 `creationControls.layout` 分别取 `change` 或 `preserve`，允许同时调整。
- 截图入口使用 `structureReferenceId` 指定实际原图。文字入口省略该字段，使用页面需求与目标尺寸。
- 修改风格时须填写 `visualRequirements`；保留风格时使用可读取的图片或已选风格依据，不要求重复描述原风格。
- `layoutRequirements` 是可选布局细化说明。修改布局且未填写时，按页面需求组织；保留布局时以原图的组织、相对位置和比例为依据。
- 保留布局须有截图或已采用候选；风格图片只提供外观依据。
- `savedStyleId` 指定票 07 提供的已保存风格。保留风格时可省略 `visualRequirements`；服务核验并冻结该风格的独立图片、说明及版本。同时存在截图时，风格沿用明确选择的已保存风格，布局按独立控制处理。
- 当没有截图且需要保留风格或布局时，保存操作可从本页已采用候选取得 `sourceCandidateId`，后续请求继续使用该具体版本。此字段由服务写入，客户端不能借此指定其他界面的候选。
- 当前整体创作中两项均保留会提示指定修改项或进入细节修改。后续局部目标契约可表达“整体两项保留，仅修改指定细节”，该提示不构成领域层的永久非法状态。

## 冻结与恢复

- `creationControls`、源图及 `sourceCandidateId` 进入输入摘要、批准快照和请求的 `context.input`。改变控制条件后需重新确认范围与预算。
- 请求以 `creationSourceCandidate` 保存所用候选 ID、实际原图路径及摘要；准备和领取调用时核对原图。布局与风格约束写入实际 `parameters.prompt`，所有实际参考路径进入 `referenced_image_paths`。
- 结果归属于发起时的持续界面身份、界面版本及父版本，历史输入恢复会还原控制条件。查看、恢复和采用均不追加图片调用。
- 旧工程未保存 `creationControls` 时保持其原始输入及摘要；截图语义沿用修改风格、保留布局，文字语义沿用按需求创作风格与布局。

## 后续扩展

票 05 为每张参考增加用途和范围，票 06 为局部目标增加源图、区域或对象及区域外保留要求；两者须与本控制条件一并进入冻结请求。风格选择的 `savedStyleId` 由票 07 提供，布局依据仍独立判断。


## 多参考用途与范围

票 05 在同一 `visual-input` 提交中使用以下可选字段：

```json
{
  "referenceBindings": [
    {"referenceId":"工程中实际图片ID","purpose":"layout","scope":"整个界面","notes":"标题在上，奖励图标居中"},
    {"referenceId":"另一张实际图片ID","purpose":"component","scope":"底部领取按钮","notes":"采用其金色圆角边框"}
  ],
  "referenceResolutions": []
}
```

- `purpose` 为 `layout`（布局）、`style`（整体风格）或 `component`（局部组件）；`scope` 为用户说明的适用范围，整体范围统一使用“整个界面”；`notes` 为可选参考要求。每次最多 20 项绑定，可为同一图片绑定不同用途。
- 图片上传时的工程分类与本次用途分开。任一已上传参考图都可在本次指定为布局、整体风格或局部组件依据。
- 不同用途分别生效；显式绑定的整体布局、整体风格参考作为对应控制项的主要图片依据。局部组件参考只影响指定范围，其余区域依照整体控制。整体布局或整体风格参考可分别满足对应保留项的图片依据要求；修改风格时已有“整个界面”的整体风格图片，也可省略重复的 `visualRequirements` 文字。
- 相同用途、相同范围（忽略空格和字母大小写）出现多张图片时，保存须提供唯一主参考选择：`referenceResolutions:[{"purpose":"style","scope":"整个界面","referenceId":"实际主参考ID"}]`。编辑器自动列出需要处理的选择；其他图片只补充不冲突的信息。图片内容仍存在无法按该优先关系确定的关键冲突时，实际执行要求先停止并说明冲突。
- 服务校验图片真实字节、摘要、尺寸及工程内路径，自动在每条绑定追加 `reference` 原文件快照。用户只指定图片、用途、范围、可选说明及必要优先选择，无需填写摘要或执行字段。
- 完整绑定、优先选择进入输入摘要、批准快照及 `context.input`；领取执行权前再次核验原图。实际路径进入 `parameters.referenced_image_paths`，关联用途、范围、要求和主参考关系进入 `parameters.prompt`。
- 保存重开及恢复历史候选同步还原绑定和优先关系；后续编辑不改写旧请求。磁盘保存失败时保留上次已保存输入，未保存参考草稿继续留在编辑器，不授予后续生成权。
- 与票 06 的 `detailTarget` 独立组合：参考绑定说明指定目标采用哪张图的特征，局部目标说明本次实际修改区域和区域外保留要求。两者共同冻结。

## 局部细节目标

文字与图片圈选沿用 `visual-input`：

```json
{
  "creationControls": { "style": "preserve", "layout": "preserve" },
  "detailTarget": {
    "kind": "region",
    "description": "只加厚底部领取按钮的边框，保留领取文字",
    "sourceCandidateId": "本界面的视觉稿候选ID",
    "region": { "x": 20, "y": 30, "width": 70, "height": 40 }
  }
}
```

- `kind` 为 `description` 或 `region`。文字描述只填写目标与修改意见；圈选同时提交相对原始图片的整数像素矩形，必须位于原图范围内。显示缩放由编辑器换算。
- `sourceCandidateId` 可明确选择本界面已有候选，无需先采用该候选；省略时使用本次结构原图或已采用视觉稿。其他界面候选不能作为局部源版本。
- 服务自动生成 `detailTarget.source`，包含 `kind`、`id`、`interfaceVersionId`、`file`、`sha256`、`width` 和 `height`，并写入 `preserveOutside: {content:true, layout:true, style:true}`。普通用户不填写这些执行字段。
- 局部目标保留整体风格与布局；省略 `creationControls` 时服务自动采用双 `preserve`。局部内的具体变化写入 `description`，外围内容、普通文字和数值、布局及风格均保留。
- 目标、原图与外围约束一并进入输入摘要、批准、实际提示词及冻结请求；原图路径进入 `referenced_image_paths`。新候选记录 `detailTarget` 与源 `parentVersionId`，历史恢复还原完整输入，比较和恢复不新增图片调用。等待期间较新的输入受到保护。
- `referenceBindings` 与 `detailTarget` 分别表达参考用途和修改目标；局部修改的原图及外围保留是边界约束。局部参考的 `scope` 应对应目标；参考图片不能扩大本次修改范围。

已装配图层沿用画布选择 → 右侧“通过 Codex 修改”。文字或布局通过 `/api/codex/requests` 形成独立候选；重新制作图片通过 `revision-proposal`、`approve-revision` 和组件执行入口。服务自动冻结 `detailTarget.kind: "layer"`、持续界面版本、`instanceId`、`targetVersion`、`sourceVersionId`、`targetSnapshot`、含旋转的对象边界与外围保留要求。图层目标保存于请求、制作批准及候选，默认 `instanceScope: "selected-instance"`；采用只更新所选实例，其他实例绑定保持原版本。同步仍通过“同步组件版本”预览影响对象并明确选择范围。

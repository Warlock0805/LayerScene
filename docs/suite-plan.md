# 按正式风格规划整套 UI

## 当前界面设计建议

界面设计工作区的“高级设置 → 设计建议（可选）”提供“获取设计建议（零图片）”。该入口读取当前页面和创作要求草稿。选定参考图时，Codex 实际查看参考原图并给出文字建议。该操作仅进行规划，保存与重开后可在相同页面查看。

公开提交为 `POST /api/projects/:projectId/suite-request`，正文为 `{phase:'design-advice',pageId,instructions,referenceBindings?,referenceResolutions?}`。服务校验当前工程的参考原图，冻结绑定的用途、适用范围、备注、主要参考、原图路径与 SHA-256，并与当前页面和要求共同计算 `inputDigest`。固定 `maxCalls:0`、`productionAuthorized:false`。相同冻结输入复用原请求，处理中或结果未知时只核对原记录。

修订建议沿同一入口提交，另含 `adviceRevision:{parentRequestId,instructions}`。服务从同一页面已完成的原请求冻结 `previousAdvice`，连同修改要求和本次参考图提交，返回可独立采用的完整修订版。原建议保留在历史记录中。

建议沿工程原 `planning` 绑定及 `/api/suite-codex` 的认证 callback 回流。完成信封保持原 `requestId`、`targetThreadId` 和真实 `source`。`result` 包含 `{projectId,pageId,inputDigest,advice}`。有参考绑定时，先对每张选定原图核对 SHA-256 并使用 `view_image`，然后按原绑定顺序在 `result.referenceObservations` 逐项填写 `{referenceId,purpose,scope,sha256,observed,usage}`。`observed` 记录实际可见的具体特征，`usage` 说明如何把这些特征用于指定范围，两项均为 1200 字以内。无法核对或查看图片时沿原请求回写失败和具体原因。服务核对每项对应的原图和用途范围后，将逐图建议并入结果。下述整套规划协议适用于 `pages` 与 `components` 阶段。

## 工作台操作

在顶部“定稿为项目风格”打开正式风格库，选择可用的具体正式版本，点击“规划整套 UI”。整套规划在常驻画布旁展开，显示该基准的真实组件原图。关闭面板返回当前画布，保留页面、选择和未保存表单。

页面范围支持两类来源：

- 已有页面列表：每行填写一个页面名称；可附上宽×高及内容说明，缺省尺寸使用表单中的默认宽高。
- 游戏说明：先保存说明，再点击“根据说明提出页面草案”。返回内容仍是待确认草案，可删除、补充或修改页面及尺寸。

保存页面草案后，点击“确认本次页面范围”冻结此次页面成员、尺寸、内容说明和具体正式风格。范围修订保存为新版本，并重新等待明确确认。历史规划继续保留，当前范围尚无适用清单时不会显示为已经完成。

“规划逐页组件 · 0次图片调用”将冻结范围发送到同一绑定聊天。重复点击、重开及服务重启续接原记录；处理中或结果未知时先查看原请求状态。“按当前要求提出规划修订”是明确的新分析操作，可在原请求已有确定结果后提交。失败和局部不明确时保留已保存的有效规划，额外状态只作为建议显示。

每页卡片展示复用合格原版、新增、已有状态版本或待明确成员。复用卡片使用所绑定版本的真实原图；新增及待明确项显示其实际状态。普通标题、按钮文案及动态数值独立列出。额外按下、禁用、选中状态须另行确认范围与预算；本规划没有图片派发权。

高级区域保留逐页五列权威清单及 JSON 修订，组件映射和状态建议与清单一起保存为新版本。局部修订无效时保留输入及其余有效页，具体问题在页面卡片下显示。导出提供每页五列 Markdown 和整套规划 JSON；JSON 包含范围、文字、具体组件版本、共用映射、状态建议、歧义、历史来源及零调用边界。清单可以独立交付，后续图片制作须单独批准范围、路线、预算与停止条件。

## 工程与公共接口

`project.suitePlanning` 保存 `scopes/scope`、`requests`、`versions/draft` 及稳定操作记录。页面范围属于规划，不创建真实画布页面或图片制作任务。画布撤销恢复保留整套规划；工程保存重开恢复相同具体正式版本和清单。

前缀 `/api/projects/:projectId/` 沿用编辑器本机来源、连接凭据及写入令牌。

| 方法与路径 | 输入或返回 |
| --- | --- |
| POST `suite-scope` | `{operationId,baseDigest?,styleVersionId,sourceMode:'page-list'或'game-description',description?,pages:[{id?,name,width,height,description?}]}`，保存待确认页面草案。已有范围修订必须给出当前 `baseDigest`。 |
| POST `suite-confirm-scope` | `{scopeDigest,confirmed:true}`，核对正式版本依赖并明确冻结当前范围。 |
| POST `suite-request` | `{phase:'pages'或'components',scopeDigest,instructions?,requestRevision?}`，保存稳定业务身份后投递原请求。组件阶段要求范围已确认；`requestRevision` 表示明确的新规划修订。 |
| GET `suite-state` | 当前范围、适用清单、历史版本、原请求及零图片调用状态。 |
| POST `suite-revise` | `{baseDigest,pages,mapping,stateSuggestions}`，按当前清单版本保存修订；映射支持原输入形式及已保存的规范形式。 |
| GET `suite-export` | 返回规划 JSON 和各页五列 Markdown；`?file=pages/01-components.md` 或 `?file=suite-plan.json` 下载具体文件。 |

同名操作标识配合异内容会被拒绝；页面范围版本变化后旧确认失效。共用映射对每页每行保持一一对应，复用只能指向该正式版本的具体合格组件及相同输出类型，并记录造型、功能、固定内容、颜色、材质、状态和实际视觉依据。服务从已核验的正式记录补入原图摘要、尺寸及来源五列规格，按具体版本汇集跨页使用关系。复用的 `sharedResources[].row` 直接取冻结的 `source.row`。逐页行保留该页编号和名称，从冻结的来源描述拼装，只追加本页该行逐字指明的普通文字排除。新增共用资源使用稳定 `sharedKey`，共用的五列规格须一致。

## 同聊天规划协议

规划使用现有 `createQueueTransport`、`createBridge` 与认证 HTTP 回写，命名空间 `/api/suite-codex`，绑定同一既有聊天。不得创建新聊天或独立 Codex 环境。规划信封没有图片许可；`maxCalls:0`、`productionAuthorized:false`。

冻结 `context` 含 `kind:'suite-plan'`、`protocol:1`、工程、阶段、范围摘要、页面列表、游戏说明、具体正式版本及摘要、精简风格快照、分析要求、此前清单摘要和 `inputDigest`。风格快照含原视觉参考、具体素材绝对路径、原图摘要、原始像素、原五列规格及规则；执行者须实际 `view_image` 并核对摘要后判断复用。

通过信封的 `callback.url` POST，头为 `Authorization: Bearer <该请求凭据>` 与 `Content-Type: application/json`。凭据仅由消息桥及独立认证存储持有，不进入工程、导出或页面证据。整套规划回写上限为 8 MiB，其余命名空间保持原默认限制。

```json
{
  "requestId": "原请求标识",
  "targetThreadId": "原绑定聊天",
  "status": "completed",
  "response": "实际规划说明",
  "source": {"host":"实际宿主","interface":"codex queue + authenticated HTTP callback","responseId":"实际回复标识"},
  "result": {
    "projectId":"context.projectId",
    "inputDigest":"context.inputDigest",
    "scopeDigest":"context.scopeDigest",
    "styleVersionId":"context.styleVersionId",
    "styleDigest":"context.styleDigest",
    "pages":[],
    "mapping":[],
    "stateSuggestions":[]
  }
}
```

`phase:'pages'` 的 `pages` 为 `{name,width,height,description?}` 数组；返回后仍待用户修订及确认。组件阶段按以下结构返回：

```json
{
  "pages":[{
    "pageId":"context.pages中原id",
    "rows":[{"id":"C01","name":"背景","description":"完整页面背景；排除标题“签到奖励”和说明“〈奖励说明〉”。","outputType":"单图","englishName":"background"}],
    "ordinaryTexts":[
      {"content":"签到奖励","classification":"fixed","owner":"独立文字层"},
      {"content":"〈奖励说明〉","classification":"uncertain","owner":"独立文字层"}
    ],
    "artworkTexts":[], "completions":[],
    "ambiguities":[{"componentIds":["C01"],"textContents":["〈奖励说明〉"],"question":"这个页面的奖励说明应填写什么文案？"}]
  }],
  "mapping":[{
    "pageId":"原规划页id", "componentId":"C01", "kind":"reuse",
    "sourceComponentId":"该正式版本原组件UUID", "versionId":"该正式版本具体素材UUID",
    "assessment":{"shape":"造型依据","function":"功能依据","fixedContent":"固定内容依据","color":"颜色依据","material":"材质依据","state":"已有状态依据","evidence":"实际原图与源规格对照"}
  }],
  "stateSuggestions":[{"pageId":"原规划页id","componentId":"C01","state":"disabled","reason":"具体适用建议","included":false}]
}
```

每页 `rows` 从 C01 连续编号，严格保持五列，输出类型限透明 PNG 或单图。`englishName` 匹配 `^[a-z][a-z0-9-]{0,119}$`，同页唯一。

普通文字为 `{content,classification:'fixed'|'variable'|'uncertain',owner:'独立文字层'}`。在本页相关图片描述中，用 `排除`、`不包含` 或 `去除` 起一个短句，并把完整文案直接列为其对象。排除列举在句末标点、分号或描述末尾结束。也可用逗号在视觉描述后引入同句的排除后缀。进入列举后，逗号与顿号、`和`、`与`、`及`、`以及` 一样连接对象，整段须由完整对象构成。对象为引号内原文、逐字匹配已列 `content` 的裸文本，或括号内的对象列表。

支持配对的中英文引号与括号，括号最多四层。Unicode 拉丁字母或数字及其组合附标之间的单撇号按词内标点读取，例如 `Boss's emblem` 和 `Café’s menu`。紧连汉字的单引号按引用边界读取，例如 `排除标题'领取'`。排除短句可写成 `排除标题“奖励”和按钮“领取”及动态数量“100”` 或 `不包含普通标题（签到奖励、补签记录）`。可在引号或括号前使用标签 `普通标题`、`标题`、`按钮文案`、`按钮`、`普通文字`、`文字`、`文案`、`说明`、`动态数值`、`动态数量`、`数值` 或 `数量`。包含句界标点或列举连接词的文案使用引号保护。裸排除项优先匹配完整原文字面，再匹配去掉标签后的文字。

同一描述的视觉部分若完整引用同一文案，或通过 `绘制`、`保留`、`包含` 直接写出或列举该文案，则该行的对应排除证据无效。视觉列举逐项核对完整字面和去标签文字。简单对象后接一个无嵌套或列举的括号备注时按完整前缀或原引号核对，例如 `保留签到奖励（居中）` 已明确保留 `签到奖励`。排除列举仍须整体满足短句格式。

艺术字和补全沿用[参考规划](reference-planning.md)的格式。歧义为 `{componentIds,question,textContents?}`，`componentIds` 是本页现有图片成员的非空列表。每条 `uncertain` 普通文字须由至少一条本页歧义逐字引用其 `content`，并指向至少一个在描述中明确排除该文案的图片组件。`textContents` 记录该问题涉及的具体文案，纯图形问题只使用 `componentIds` 与 `question`。服务核对已列文案、排除及引用之间的一致性，页面实际需要哪些文案由设计判断与验收确定。

新增及待明确映射为 `{pageId,componentId,kind:'new'|'uncertain',sharedKey,reason}`，不携带源组件版本；待明确项须有对应 `ambiguities`。已有状态版本可用 `kind:'state-variant'` 指向正式基准中的合格具体版本，并在 `assessment.state` 记录本页状态依据；额外状态写入 `stateSuggestions`。失败页可返回 `{pageId,status:'failed',error}`。服务先核对本轮有效页的共用规格，再按已确认范围顺序尝试回退。旧页须通过现行校验，且其同键资源须与已接纳页面的规格一致。回退冲突只记入该页局部失败，原快照留在来源版本。

人工修订若沿用内容、映射及状态建议均未改动的旧页，旧页可作为 `retainedPages` 保留，包含原清单和来源版本摘要。它不计入本轮有效页、五列 Markdown 和制作选页。仍依赖这些快照资源的关系与理由保存在 `retainedDependencies`。其 `resourceDigests` 绑定目标及所需资源的实际共用规格，复用项绑定具体素材版本、原图摘要、尺寸和来源五列规格。只有各资源摘要都匹配当前已校验资源、且所需资源可用时，历史依赖才可恢复到当前依赖与制作顺序。仅修订依赖理由仍沿用原来的资源绑定。整套 JSON 中的历史快照可追溯到原版本。

首次保存有效依赖即记录目标和全部必需资源的 `resourceDigests`。旧有效依赖缺少摘要时，从上一版可核对的有效资源或保留快照派生。同键资源规格改变或模型使用回退资源时，沿用已核对的旧绑定和理由。模型提交的新依赖在所有端点均来自本轮通过校验的页面时，绑定本轮冻结规格。高级 JSON 人工修订可在依赖项填写 `bindCurrent: true`，明确使用本轮已校验的新增目标和依赖资源。原依赖留在历史版本。

错误工程、范围、风格、输入摘要和范围外页面只保留拒绝候选；人工范围或清单修订后的迟到结果保留冲突候选。相同完成回写只应用一次。未知或处理中记录不创建替代请求；原认证记录独立保存，重启后原回写仍可核验。

## 验证边界

`test/editor/suite-plan.test.js` 通过公共工程服务、独立临时 HTTP、全部真实编辑器模块以及真实 queue 适配器验证两类输入、明确冻结与修订、逐页五列及具体版本共用映射、普通文字、局部歧义、状态建议、保存重开、文件导出、稳定请求去重、未知及认证恢复、错版本和跨页拒绝、迟到保护、保存失败恢复及侧栏输入保护。原图片生产、审核、外部聊天执行者和浏览器 DOM 使用明确受控的外部边界。

实际同聊天规划及奖励样本的真实素材观察由主代理在统一 `http://127.0.0.1:4325/` 执行。自动化结果不代替真实规划验收，也不证明新增图片质量；本功能的图片调用数为 0。

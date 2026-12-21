# 04: 单图识别共用彩色底图

**What to build:** 从聊天和订阅直连识别同图正常与纯灰实例，获得一份基础件定义、全部观察位置和准确的制作预算。

**Blocked by:** [03 实例置灰与独立交互](03-instance-presentation.md)

**Status:** ready-for-agent

**Resolution:** completed

[产品规格](../spec.md) · P0 · 用户故事 9、11、13、14、15、16、17、40

- [x] 同款彩灰双实例在两条入口均只列一个基础件，状态随各自观察框写回，保持原五列清单。普通文字、锁标等独立保留。
- [x] 识别天然银色、石雕和另有造型变化的样例不误合并。仅有灰态时可绑定确切的正常版本或补参考，缺依据时只标记相关项。
- [x] 批准界面展示实际基础件、复用、置灰实例和调用上限。明确的纯灰重复生成项在派发前被拦截，可回到原位置修订。只识别或复用均新增生图 0 次。
- [x] 从实际聊天核对新增的逐实例字段。宿主缺少字段时提示刷新，已保存工程仍可打开，相关写回不静默丢失。旧工作流和既有批准仍能核对。

## Comments

- 2026-12-21 · 隔离画布与本机插件夹具通过。image-version-restoration.test.js 的「聊天彩灰双实例」「订阅彩灰双实例」核对五列基础件、逐框状态、独立锁标、文字关联及零生图。project-dialogue-image.test.js 核对参考图标注与重开。两条识别通道均使用固定观察回执，未调用在线模型。
- 「纯灰独立行」「首框置灰」「置灰制作面板」核对原色待确认、返回原行、银色、石雕、破损件分列。正常参考位于重复框时制作使用正常框，原画布次序不变。batch-workbench-component-assets.test.js 的「工程画布成组冻结」核对确切审核 PNG 版本与摘要、置灰可点及新增 0 次，含子项 4 项通过。
- canvas-batch-component-production.test.js 的「批量观察纯灰」核对无任务目标。project-creative-batch.test.js 的「一键制作区分」核对 3 个实例、2 处置灰、1 个待确认、1 个基础件，冻结 C01 上限 6 次，实际使用 0 次。
- 随附组件版 black-white-pair-ui-assets-2026-12-21 和增量规则 component-reuse-v2 启用，历史版保留。image-version-edits.test.js 的「较高版本安装」核对缺少嵌套字段时提示重开聊天。实际聊天注册与参数仍待插件统一升级后复核。
- `npm run plugin:upgrade` 已将本机插件从 `0.1.23` 升至 `0.1.24`，旧版备份在 `E:/LayerScene/.runtime/codex-plugin-backups/upgrade-yVYZ3v/0.1.23`。`npm run plugin:check` 核对仓库、发布源和本机安装一致。
- 从目标聊天的 `ALL_TOOLS` 提取全部叠境工具名，经标准输入传给 `npm run plugin:verify`，20 个聊天工具名称匹配，另有 7 个面板专用工具。当前聊天中 `layerscene_component_observation` 仍显示 `instanceDetails?: unknown`，未公开 `placementId`、`grayscale`、`interactable`、`actionHint` 和 `restoreWhen`。逐实例字段待重开聊天或重启 Codex 后复验。
- 2026-12-21 · [0.1.25 宿主实测](../evidence/15/host-0.1.25.md)完成逐实例核对。新加载插件的子代理聊天实际调用 `probe`，两组样本的单图、系列和文字均保留位置、灰度及交互，四组错误输入均被拒绝。原主聊天仍缓存早期字段，需重开聊天或重启 Codex。旧宿主提示与恢复见 `image-version-edits.test.js`，历史规则、原批准和续作记录见[工单 15](15-mixed-workflow.md)。

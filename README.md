# 叠境 · LayerScene

在 Codex 中使用的游戏 UI 分层创作工具。通过上传图片或文字描述创作界面，将定稿界面的风格和组件用于整套资源规划、新界面制作与已有界面换风格。

## 项目文档

- [编辑器重构规格](.scratch/editor-refactor/spec.md)和[全量回归与实机验收](.scratch/editor-refactor/issues/36-editor-regression.md)涵盖图版、分层、批量制作及交付。
- [规格与任务适用关系](.scratch/spec-ticket-applicability.md)说明[基础产品规格](.scratch/layerscene/spec.md)与各阶段增量的关系。
- [工程画布使用手册](docs/editor.md#工程画布中的审核返修和交付)：查看图版分支、继续创作、编辑分层、确认屏幕适配和生成正式双包。产品约定见[叠境无限画布规格](.scratch/image-version-canvas/spec.md)。
- [叠境 Codex 插件](plugins/layerscene/README.md)：打开原工程画布、导入本机素材及恢复回执。
- [验收清单](docs/acceptance.md)：消息接入、生成、编辑、复用、导出及恢复的预期行为。
- [领域术语](CONTEXT.md)：组件、实例、风格与参考的统一含义。
- [文字与美术分离](docs/adr/0001-editable-ui-text.md)。
- [组件实例绑定素材版本](docs/adr/0002-component-instance-versions.md)。
- [修改整体外观](docs/scene-visuals.md)：保留当前页面内容与布局，审阅所选素材的新增范围、比较采用并恢复版本。
- [连续分层创作](docs/continuous-creation.md)：采用视觉依据、实际组件卡片、原批准复用及基于真实交付观察的自动装配。
- [重新设计界面](docs/scene-redesign.md)：冻结原内容、独立探索、确认布局与清单、采用及恢复分层版本。

历史资料包括[初版产品与实施计划](docs/product-plan.md)、[需求决策树](docs/decision-tree.md)和[早期网页输入接入验证](docs/integration-validation.md)。

## 当前能力

提供画布、页面、图层和真实组件缩略图库；支持独立普通文字及文字效果、布局编辑、撤销恢复、Codex 对象修改、参考分析、整体视觉稿、组件制作审核、具体版本复用和分层装配。可建立正式项目风格，规划整套 UI，创建同风格页面、转换上传界面风格，以及调整整体外观或重新设计布局。

支持原始组件、整屏预览和布局导出，以及完整本地工程备份与恢复。组件制作规则及执行资源随工具提供，可在组件面板检查和准备运行依赖，用户无需另行安装组件 skill。图片制作使用内置能力，真实调用须按确认的范围及预算执行。详见[组件制作](docs/component-generation.md)。

从独立网页或 Codex 聊天中的「@叠境」打开工程，默认进入当前界面的图版画布。节点详情提供来源、继续创作、对比与分层编辑。顶部「查看更多」集中查看版本和定位节点，底部办理屏幕尺寸适配与工程交付。入口及操作见[工程画布使用说明](docs/editor.md#工程画布中的审核返修和交付)。顶部「更多」提供「Codex 连接设置」和「项目与聊天」。从工程列表打开、自动重开上次工程或恢复备份均直接进入画布。主动发起需要 Codex 的操作时，才会提示准备所需绑定，确认后才派发任务。每个工程通过一个主聊天协调界面设计与组件制作，核验身份并保存绑定后承接已确认任务。使用方式及真实验收见[当前聊天接入](docs/current-session.md)与[专项矩阵](.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)。兼容路径见[用户连接与独立使用](.scratch/portable-codex-connection/README.md)。

仓库包含源码、文档和测试。本地 UI 工程、生成素材、运行数据及认证配置保存在本机，不随源码仓库交付；需要迁移创作成果时，使用编辑器的完整工程备份功能。

## 启动编辑器

需要 Node.js 22 或更高版本。在项目目录运行 `npm start` 或 `npm run editor`，两者均启动包含工程、图层、Codex 修改及参考图与组件清单的完整编辑器。打开 <http://127.0.0.1:4325/>。

产品服务由主代理统一维护，子代理沿用该地址进行验收。升级前保存已打开工程、保留工程目录与素材，再在相同地址重启；端口占用时先核对现有服务。工程目录及运行说明见 [编辑器](docs/editor.md)，聊天配置与测试说明见 [聊天通信](docs/message-bridge.md)。

### 开发版工作流维护

由主代理保存工程后在同一地址使用 `npm start -- --workflow-development` 启动开发版。打开「更多 → 随附工作流与图片依赖 → 开发版工作流维护」，核对当前版本、来源和变化文件。默认只读检查 `CODEX_HOME` 下 `skills` 中的 `black-white-pair-ui-assets`、`change-ui-style` 和 `open-canvas`。可用 `LAYERSCENE_WORKFLOW_SKILLS` 指向含这些目录的隔离副本。普通启动仅提供随附工作流检查。

1. 在对应工作流下选择「从本机同步」，将清单登记的文件复制到工具私有目录的 `workflow-candidates`。缺件时补齐来源文件，点击「重新检查」。
2. 点击「验证候选」。核对指纹、文件和引用、Python 与图片依赖、随附插件实际工具和参数、受控识别请求及历史恢复摘要。脚本变更需先经过代码审核并更新随附清单。实际聊天可用性由「插件与宿主」另行核对。
3. 来源修改后重新同步，运行依赖修复后可直接重新验证。选择「取消候选」可结束本次验证。候选与验证结论只供当前服务进程使用，重启后须重新同步和验证。已启用版本和原任务继续使用原规则。

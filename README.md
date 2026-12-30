# 叠境 · LayerScene

在 Codex 中使用的游戏 UI 分层创作工具。通过上传图片或文字描述创作界面，将定稿界面的风格和组件用于整套资源规划、新界面制作与已有界面换风格。

## 使用入口

- **Windows x64 插件用户**　先安装 Codex 桌面版，从 [GitHub Releases](https://github.com/Warlock0805/LayerScene/releases/latest) 下载以 `-Setup-x64.exe` 结尾的安装器。核对摘要后，用平时运行 Codex 的 Windows 账号双击安装器。首次安装请选择「安装到 Codex」，已有正式版请选择「立即升级」，同版本可选择「修复安装」。编辑器随当前 Windows 用户登录启动。详见[安装与恢复说明](docs/plugin-install-windows.md)。
- **离线查看工程**　下载[叠境查看器（HTML）](https://github.com/Warlock0805/LayerScene/releases/latest/download/LayerScene-Viewer.html)，用浏览器打开，再拖入 `.layerscene` 工程文件，即可查看整图、分层和图层参数。查看器可以重复使用，无需安装 Codex 或叠境。
- **源码开发者**　按[启动编辑器](#启动编辑器)运行本地服务。插件开发安装见[仓库来源注册](plugins/layerscene/README.md#首次安装)，制作发行附件见[构建与签名](docs/plugin-market-build.md)。
- **问题反馈**　在「更多 → 问题反馈」或错误详情中填写复现步骤，预览诊断信息，按需添加截图。点「导出到本机」或「浏览器下载 ZIP」，检查内容后自行发送。

### 升级到 0.1.36

如果 Codex 已显示「叠境」和 Open Canvas 技能，聊天却提示找不到 `layerscene_open_canvas`，请升级到 0.1.36。新版修复了 Windows 正式版的 MCP 启动路径，无需手动添加服务器。

1. 从 0.1.29、0.1.31 或 0.1.35 升级时，直接下载 [0.1.36 安装器](https://github.com/Warlock0805/LayerScene/releases/download/v0.1.36/LayerScene-0.1.36-Setup-x64.exe)。旧版内置更新器可能提示「MCP 入口不符」。
2. 保存工程，确认没有正在制作或待核对的任务，点击「立即升级」。若提示重启叠境服务，请先关闭已保存的画布，再确认继续。
3. 在 Codex 新建聊天，通过 `@` 选择「叠境」，发送「打开画布」。若仍找不到工具，请保存工作并重启 Codex。

### 旧版工程列表提示 503

- 0.1.29 或 0.1.31 启动时无法打开工程，但当前账号已能访问原目录时，安装器会检查服务归属、未保存内容、任务和备份。通过后会自动继续升级。
- 若提示「升级已暂停，原工程已保留」，可点「下次登录继续升级」。确认已安排后自行重启 Windows，用同一账号登录，等升级完成再打开 Codex。也可关闭窗口，重启后先手动运行安装器。
- 若没有自动继续，请重新运行安装器。若提示工程位置变化或目录仍不可用，请先接回原工程盘、检查目录和登录账号。保留工程、配置和安装记录，仍有问题请联系维护者。

## 项目文档

- [0.1.26 组件状态与插件分发验收记录](.scratch/component-states-and-plugin-delivery/acceptance.md)列出该阶段 19 张工单的结果及独立实装、升级回退的复验范围。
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

同款组件共用原色贴图，按实例设置置灰与点击行为。仅配色变化时自动选取母版在本机派生。外部修图后可将 PNG [导回当前实例或同步指定引用](docs/version-sync.md#导入手修版本)。[导出组件资源](docs/page-export.md)时自动附上布局与程序实现说明。实际生图按确认的范围与预算执行，详见[组件制作](docs/component-generation.md)。

从独立网页或 Codex 聊天中的「@叠境」打开工程，默认进入当前界面的图版画布。节点详情提供来源、继续创作、对比与分层编辑。顶部「查看更多」集中查看版本和定位节点，底部办理屏幕尺寸适配与工程交付。入口及操作见[工程画布使用说明](docs/editor.md#工程画布中的审核返修和交付)。顶部「更多」提供「Codex 连接设置」和「项目与聊天」。从工程列表打开、自动重开上次工程或恢复备份均直接进入画布。主动发起需要 Codex 的操作时，才会提示准备所需绑定，确认后才派发任务。每个工程通过一个主聊天协调界面设计与组件制作，核验身份并保存绑定后承接已确认任务。使用方式及真实验收见[当前聊天接入](docs/current-session.md)与[专项矩阵](.scratch/unified-project-coordination/evidence/06-acceptance-matrix.md)。兼容路径见[用户连接与独立使用](.scratch/portable-codex-connection/README.md)。

仓库包含源码、文档和测试。本地 UI 工程、生成素材、运行数据及认证配置保存在本机，不随源码仓库交付；需要迁移创作成果时，使用编辑器的完整工程备份功能。

## 启动编辑器

从源码运行需要 Node.js 22 或更高版本。在仓库根目录运行 `npm start` 或 `npm run editor`，然后打开 <http://127.0.0.1:4325/>。

产品服务由主代理统一维护，子代理沿用该地址进行验收。升级前保存已打开工程、保留工程目录与素材，再在相同地址重启；端口占用时先核对现有服务。工程目录及运行说明见 [编辑器](docs/editor.md)，聊天配置与测试说明见 [聊天通信](docs/message-bridge.md)。

### 开发版工作流维护

由主代理保存工程后在同一地址使用 `npm start -- --workflow-development` 启动开发版。打开「更多 → 随附工作流与图片依赖 → 开发版工作流维护」，核对当前版本、来源和变化文件。默认只读检查 `CODEX_HOME` 下 `skills` 中的 `black-white-pair-ui-assets`、`change-ui-style` 和 `open-canvas`。可用 `LAYERSCENE_WORKFLOW_SKILLS` 指向含这些目录的隔离副本。普通启动仅提供随附工作流检查。

1. 在对应工作流下选择「从本机同步」，将清单登记的文件复制到工具私有目录的 `workflow-candidates`。缺件时补齐来源文件，点击「重新检查」。
2. 点击「验证候选」。核对指纹、文件和引用、Python 与图片依赖、随附插件实际工具和参数、受控识别请求及历史恢复摘要。脚本变更需先经过代码审核并更新随附清单。实际聊天可用性由「插件与宿主」另行核对。
3. 来源修改后重新同步，运行依赖修复后可直接重新验证。选择「取消候选」可结束本次验证。候选与验证结论只供当前服务进程使用，重启后须重新同步和验证。已启用版本和原任务继续使用原规则。
4. 核对验证依据后点击「启用」。工具再次校验候选，把规则独立保存在私有目录的 `workflow-candidates/releases`。设置页显示当前版本和指纹。点击「切回」可恢复所示的上一已验证版本。启用和切回只影响后续新任务，重开开发版后继续生效。
5. 请保留已启用的版本目录和对应索引。缺件时从备份恢复匹配的文件，再核对原请求与剩余额度。已有工程仍可查看和保存。正式版随叠境升级，使用随附的已验证规则。

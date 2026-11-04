# LayerScene 当前工作流实现核对

核对日期：2026-11-03。

本文保存规格制定时的实现证据。目标行为与验收要求以[工作流与组件自动化规格](spec.md)为准；代码位置是该日期的定位依据，后续变更需重新核对。

## 现状对照

首页布局依据 `http://127.0.0.1:4325/` 的实际浏览器观察；功能面板、后端约束与任务处理依据该日期的工作区源码。证据范围不包含创建工程、提交生成或运行完整制作链，以下分别标注证据类型。

### 入口与信息呈现

| 对照项 | 当前情况 | 对工作流程的影响 | 证据 |
| --- | --- | --- | --- |
| 顶部操作 | 首页将创作、重设计、分层、组件制作、工程列表、撤销、保存、备份、导出和风格相关操作放在同一顶部区域，按钮换行为两行；未开工程时多数禁用但仍展示 | 难以区分导航、制作步骤和工程操作 | 首页实见；`public/editor/index.html:3`、`public/editor/style.css:11`、`public/editor/app.js:118` |
| 初始引导 | 首页首先显示工程名称与宽高表单；空画布提示添加文字或导入 PNG | 与从截图修改、从文字生成、直接分析图片三个工作起点衔接不明确 | 首页实见；空画布为静态证据：`public/editor/app.js:264`、`:313` |
| 视觉稿输入 | 需求、探索批准、候选修订三个阶段表单同时展开，包括范围、预算、停止条件、批准者、用途及授权依据等字段 | 用户需要理解整条制作流程及内部字段后才能开始 | 静态证据：`public/editor/visual-drafts.js:12`、`:22`、`:29` |
| 现有阶段衔接 | 已有采用视觉稿后转入分析、根据清单状态调整制作按钮的实现 | 可沿用相关业务能力，改进用户看到的阶段组织与引导 | 静态证据：`public/editor/visual-drafts.js:61`、`public/editor/app.js:409`、`public/editor/reference-planning.js:104` |

### 与已确认流程的能力差异

| 对照项 | 当前实现与差异 | 静态证据 |
| --- | --- | --- |
| 保存与选用风格 | 当前正式定稿依赖组件合格、装配完成及布局审核；风格库位于当前工程。需要覆盖组件制作前保存及跨工程主动选用的流程 | `src/editor/style-versions.js:39`、`:119`、`:122`；`public/editor/style-pages.js:107` |
| 风格、布局与参考范围 | 已有结构/风格角色、整图文字修订、实例外观修改和重设计等分立入口；未发现统一的风格/布局组合控制、整图圈选修改及逐参考图局部范围入口 | `public/editor/reference-planning.js:17`；`src/editor/reference-planning.js:55`；`public/editor/scene-visuals.js:4`；`public/editor/scene-redesign.js:14` |
| 界面版本 | 已有候选、修订父版本、清单历史与结果冲突保留；普通视觉稿修订和重新设计另存页面属于不同机制，旧视觉稿受当前输入摘要限制 | `src/editor/visual-drafts.js:70`、`:127`、`:141`；`src/editor/reference-planning.js:125`、`:143`；`src/editor/scene-redesign.js:97` |
| 多任务 | 当前视觉生成遇到工程内任意未结束视觉调用会拒绝新调用；分析按同页防重复。视觉生成与分析共用工程规划聊天，其实际执行并发尚未验证 | `src/editor/visual-drafts.js:153`；`src/editor/continuous-creation.js:163`；`src/editor/server.js:36` |
| 组件并发约束 | 已有同系列串行、不同系列最多两个在途任务限制，共享范围覆盖同一服务工程根下的工程 | `src/editor/component-generation.js:316`；`src/editor/component-request-store.js:37` |
| 组件复用 | 已有合格素材选择、预览和确认入口；候选为当前工程通用列表，未发现按当前组件筛选推荐的明确实现 | `public/editor/reference-planning.js:151`；`src/editor/continuous-creation.js:20`、`:23` |

### 组件 skill 接入与自动化

| 对照项 | 已查明情况 | 静态证据 |
| --- | --- | --- |
| 实际接入 | 服务调用本机 skill 的 Python 模块；图片调用和视觉判断由聊天执行者承担 | `src/editor/component-generation.js:22`；`src/editor/component-skill.py:162`；`src/bridge/queue-transport.js:76` |
| 识别与规格 | 分析指令要求看图、记录局部与视觉规格；服务核对参考归属、摘要、文字排除项和契约完整性 | `src/bridge/queue-transport.js:109`、`:118`；`src/editor/component-generation.js:289` |
| 提示词与失败反馈 | 已按阶段组装提示词，并向后续请求加入真实审核缺陷；冻结输入交给执行者原样调用 | skill `scripts/two_stage_workflow.py:635`、`:663`；`src/editor/component-generation.js:348` |
| 验收与重试 | 执行者完成实际视觉审核；脚本校验记录、控制阶段与额度，连续失败进入针对性检查 | `src/bridge/queue-transport.js:80`；skill `scripts/execution_ops.py:218`、`scripts/two_stage_workflow.py:476` |
| 规则更新 | 后续适配操作重新加载本机 skill；任务记录运行版本，版本变化会要求核对，既有冻结输入不会自动替换 | `src/editor/component-skill.py:189`；skill `scripts/local_runner.py:17`、`references/prompt-original-fast.md:7` |
| 用户填写 | 连续制作有范围与预算确认入口；其他面板仍呈现确认者、用途、制作要求等字段。视觉规格与审核记录主要由执行者提供 | `public/editor/reference-planning.js:44`、`:51`；`public/editor/component-generation.js:8` |
| 持续优化 | 已有单任务失败反馈及被动记录、指标和对照试验规则；已核对的调用链及指定文档中未发现跨任务经验归纳、策略验证与启用的完整产品机制 | skill `references/optimization-evaluation.md:3`、`:11`；`references/prompt-original-fast.md:42` |

上述 skill 内相对路径均以 `C:/Users/Administrator/.codex/skills/black-white-pair-ui-assets/` 为根。

## 安装与运行依赖

当前组件适配器默认从当前用户的 `.codex/skills/black-white-pair-ui-assets` 加载已安装 skill，并依赖 Python 及该 skill 的运行依赖（包括 Pillow）。当前电脑已存在该 skill。依据：`src/editor/component-generation.js:23`、`docs/component-generation.md:15`。

已核对的启动入口与脚本未提供安装或下载该 skill 的步骤；当前使用方式要求目标电脑具备对应本机依赖。依据：`README.md:23`、`package.json:5`、`src/editor/start.js:7`、`启动LayerScene.bat:60`。

## 版本与持久化的实现关注点

以下来自只读源码调查，供实施定位使用，不代表目标行为已经完成验收。

- 视觉稿候选已保存父版本、原请求及冻结输入，可作为恢复原输入的依据。当前旧候选选择受当前输入摘要限制；普通分析回写仍需核对界面版本归属。定位：`src/editor/visual-drafts.js:70`、`:127`、`:141`、`:176`；`src/editor/reference-planning.js:125`、`:143`。
- 参考图片上传保留原图、尺寸、摘要与工程相对路径；图片导入画布会创建组件和实例。风格资料的保存与跨工程选用需要区分这两种用途，并保留独立可用的图片及来源。
- 工程保存与撤销对附加业务记录的处理需要一并核对，避免画布撤销丢失制作进度、风格或经验记录。定位：`src/editor/project-service.js`。
- 当前适配器和便携工程校验均涉及 skill 位置与 Python 解释器，交付和恢复需使用同一工作流版本。定位：`src/editor/component-generation.js`、`src/editor/portable-skill.js`、`src/editor/component-skill.py`。
- 当前 skill 的版本指纹覆盖 `SKILL.md`、`scripts/*.py` 与 `references/*.md` 的原始内容；核对快照共 42 个文件、655,943 字节。其规则与可执行资源需作为一致版本处理。定位：skill `scripts/local_runner.py:17`。
- 页面切换、同修订任务轮询、输入保存失败后的后续动作需要保留既有编辑状态和失败语义。模拟 DOM 中直接调用按钮处理器不能证明按钮在真实页面可见、启用或可达。定位：`public/editor/app.js`、`public/editor/visual-drafts.js` 与现有编辑器测试支持代码。

## 证据边界

- 首页布局有实际浏览器观察；其余所列能力与缺口主要由源码及指定 skill 文档核对。
- 这份记录不证明真实图片生成、视觉质量、跨界面执行重叠、随附工作流安装或跨任务经验复用已通过验收。
- 后续验收应保留环境、输入、请求归属、真实产物和逐项结论，并与上述静态调查区分。


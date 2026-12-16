# 01: 随附工作流检查与恢复

**What to build:** 从「更多」查看随附工作流及运行条件。使用者可定位缺失的资源、准备依赖并回到原图版，已有工程在离线或缺少依赖时仍可编辑。

**Blocked by:** 无（可立即开始）

**Status:** ready-for-agent

**Resolution:** completed

[工作流内置与组件识别统一规格](../spec.md) · 用户故事 1、2、3、4、5、7、8

- [x] 在个人 Skill 目录为空和存在冲突版本的两套隔离环境中打开同一工程，组件工作流均指向相同的随附版本和指纹。移动安装目录后仍可核对。
- [x] 逐项显示工作流、规则完整性、解释器、图片依赖及可核实的宿主能力。无法核实的项目显示待核对，用户可从原操作查看具体原因。
- [x] 缺文件、文件摘要变化和解释器不可用分别给出受影响的操作和处理入口。用户能取消、修复后重查并返回原界面，重查不派发任务。
- [x] 在副本中断开宿主或破坏一项随附资源，核对其他可用操作、工程重开和保存。已有素材与原请求保持可读。
- [x] 核对随附资源的来源、必要文件和引用清单。分发内容排除个人配置、凭据、会话、用户工程、素材及账本。检查过程不写个人 Skill 目录，不启动独立 Codex 沙箱。

## Comments

### 2026-12-16 · 随附清单与隔离验收

- 以集成基线 `4488ff4e` 为准，画布组件沿用 `black-white-pair-ui-assets-2026-12-16-optimized`，七个组件版本及原清单保留。换风格来自 `change-ui-style` 的入口、5 份参考文档和 8 个脚本，含状态管理、校验、自检依赖和规则明确引用的兼容脚本。总指纹为 `55ceaa4d9e11fca38b6db0fd15879ae841051854c928701e93fc5145f20c7656`。插件规则来自仓库 `plugins/layerscene/skills/open-canvas/SKILL.md`，以 Git 文本 LF 核对。逐文件清单见 [bundled-workflows.json](../../../src/editor/bundled-workflows.json)，发布指纹及来源见 [component-runtime.js](../../../src/editor/component-runtime.js)。
- Node.js 24.22.2 执行 `node --test test/editor/bundled-workflows.test.js test/editor/runtime-settings.test.js test/editor/component-runtime.test.js test/editor/scoped-artifacts.test.js`，38 项通过。隔离安装、空目录和同名冲突目录下迁移后重开同一工程，版本和指纹一致。破坏换风格规则后仍可保存，重开可读同一导入批次与原图页面。另核对原请求交接、解释器缺失、资源缺失、摘要不符、伪造清单、恢复重查、原面板返回及键盘焦点。
- 在禁写 Python 字节码的环境执行 `python -X utf8 -B resources/style-workflow/change-ui-style-2026-12-16/scripts/adversarial_self_test.py`，52 项隔离校验通过。分发范围按清单核对，独立自动化仅使用临时端口和工程副本。
- 设置界面使用工程页自动化及真实 HTTP，插件字段使用受控工具清单。统一编辑器与实际安装插件的联调结果待实机核对。

### 2026-12-16 · 综合验收

`e3f593dc` 在统一编辑器实测「更多 → 随附工作流与图片依赖」。核对规则、解释器、图片处理、已安装插件及待核对的宿主能力。从原图版分别进入改图与分析，明确缺项并取消，焦点回到发起按钮。重查后返回，工程修订仍为 99，工程摘要一致。缺件、摘要变化及解释器修复沿用本票隔离回归。见[综合验收 A](../acceptance.md#实机证据)。

### 2026-12-16 · 版本 002afe86 审查待复核

依据[双轴审查](../review.md)，以下条目需补充验证。已有结果限于原记录中的样本和版本。

- 第 4 项，Standards S3 · 只损坏随附文档时，完整独立开发版的恢复也可能受阻。分别破坏两份文档，确认仅影响依赖该副本的操作。

### 2026-12-16 · 集成快照 `743125e9`

[双轴审查及修复验证](../review.md) · [增量验收](../acceptance.md#审查后复验)

- 第 4 项通过。`6fff5ceb` 的 `workflow-development` 分别移除随附文档和开发副本，完整副本仍能恢复，缺失的原绑定暂停。A2、C2 核对工程返回与摘要。

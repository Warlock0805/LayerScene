# 04: 组件聊天接收图片并形成可修订清单

Status: ready-for-agent

**Resolution:** completed

**What to build:** 用户从满意图片直接进入组件分析，按需准备组件制作聊天，得到可修订且可保存的组件与文字清单。

**Blocked by:** [03：首次准备界面设计聊天并开始任务](03-design-conversation-start.md)。

**规格：** [画布工作流与 Codex 接入](../spec.md)

**覆盖：** 用户故事 15–20、31–36；验收 A03 的组件职责部分、A06。

## 验收标准

- [x] 工程的第二类聊天只在需要时准备，同工程各界面复用该职责，分析请求不再进入设计职责。
- [x] 可使用当前选定视觉稿或已有满意图片；仅查看、切换工作区或选稿不自动开始分析。
- [x] 分析结果的源图标注、组件卡片及普通文字相互对应，增删、合并、拆开及复用选择可保存和重开。
- [x] 复用绑定具体合格版本，分析和清单修订不产生组件图片制作许可。
- [x] 返回结果属于提交时的界面版本；新的选择与编辑不被迟到分析覆盖。

## Comments

### 2026-11-06：组件分析职责与清单工作流

- 单张、批量及正式风格页面的组件分析统一路由到工程组件制作职责（`editing`），HTTP 路径保持。首次缺少职责聊天时，画布保留分析要求，提供工程、职责、范围及零次图片调用摘要，明确“准备聊天并开始”后核验绑定并沿原请求继续；同工程各界面复用该聊天。
- 分析阶段与图片制作阶段由操作入口判定。清单保存、查看、选稿及复用选择保持既有授权边界；分析草稿继续返回组件清单入口。任务交接资料包含现行双聊天分工 ADR。
- 自动化覆盖 18 个相关测试文件、267 项通过。包含新增 `component-analysis-workflow`，及既有 `design-conversation-start`、`continuous-workbench`、`continuous-reuse`、`batch-component-production`、`style-shared-list-editing`、`role-routing`、`pending-drafts`、`scoped-artifacts`、`host-routing`、`task-recovery`、`host-diagnostics`、`planning-scheduling`、`independent-connection`、`batch-readiness`、`portable-project`、`style-pages`、`data-migration`。新增切片先确认失败再修复；外部宿主、身份及回写为受控边界，未调用图片模型。
- 验证内容包括组件与文字清单及源图标注一致、增删合并拆开、具体合格版本复用、保存重开、迟到结果与人工编辑保护、首次准备及幂等派发、88 图共用组件职责和实际网页模块可读。原生宿主与实际图片分析的产品验收由主代理在统一产品地址继续，尚不填写 Resolution。
- 后续工作区创作可使用 `public/editor/business-operation.js` 区分分析入口及业务阶段。组件制作继续使用既有清单摘要、复用选择、预算批准和装配接口；分析摘要的零次图片调用不授予制作许可。

- 2026-11-06：最终应用及测试固定版本完整检查 1014/1014 通过，失败、跳过和取消均为 0。当前任务的公开行为、真实产品证据与适用限制见[集成实现与产品验收](../evidence/15-final-implementation-check.md)。清单实际修订与保存、两件逐项预算、上下文资源的独立验证、真实 PNG 交付及副本隔离按各自边界核对；本任务关闭不代替整屏质量、插件采用或任务 13 的完整体验验收。

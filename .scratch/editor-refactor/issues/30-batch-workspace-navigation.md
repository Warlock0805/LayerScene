# 30: 批次分析与工作区导航

**What to build:** 制作者选用视觉稿后，可在对应界面继续分析，切换工作区或重开时能找回选择、草稿和回执。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 1–3、31、34、37、39

- [x] 选用整张视觉稿并保存，切页、切换工作区、关闭再打开。核对工程、界面、图版与预览，查看或选用期间新增分析请求为零。
- [x] 明确开始分析后按批次逐项核对实际源图、请求与清单。重复点击和重复回执只生效一次，失败项可定位原因，迟到结果回到原界面。
- [x] 从任务或回执进入对应对象并返回。宽、窄窗口核对选择、视口、焦点与未提交输入，两个窗口的定位互相独立。

## Comments

2026-12-14 · 修复见 `dc6be9cf`，集成复验见 `013627df`。自动化使用 Node.js v24.22.2、临时工程与 HTTP 服务、受控执行者和独立 Edge 配置。产品服务复验由工单 36 汇总。

- 按实际候选摘要提交独立逐项审核，再提交人工对照与选用。保存并重开后，统一规则预览指向选用结果，另一界面的覆盖预览指向后来上传的原图。查看期间新增分析请求为零，明确开始后仅勾选的界面发出一次请求。
- 从「更多 → 组件分析 → 批量处理」勾选导入的两个界面。工作区曾返回提交时的成员状态，刷新后仍显示等待。复用核对回执后的批次视图，先到一份清单即可查看，相继返回后两份独立文字均可见。未选用项单独显示原因，重复开始只提交一次，切页后两次相同回执只保存原界面的一版清单。
- 画布批次路由匹配结果曾遮蔽原批次调度服务。分开命名后，HTTP 登记与查询保留完整原批准、同系列依赖和跨图复用，重复登记返回同一批次。画布批次准备与状态读取也通过。
- 工程列表重开先显示图版，进入工程分层后恢复选择、缩放、滚动位置与文字草稿。任务摘要可定位原请求并返回，迟到失败保留当前页焦点。独立 Edge 覆盖窄窗键盘切换、未提交输入、批次工作台返回及双窗口各自的界面与视口。

批量组件 50 项、工作区与任务定位 16 项、原批次调度与画布批次 2 项、Edge 4 项通过。冷重开预览补充来源断言后单独通过。合入分层及图版改动后，末条命令复验 9 项通过。

```powershell
node --test --test-reporter=tap test/editor/batch-component-production.test.js
node --test --test-reporter=tap --test-name-pattern='选用整屏视觉稿只保存|从工程列表切换再返回|工作台导航模块|两个主工作区共享当前|主工作区选择一次原图|切换制作面板后|素材管理保存的同页参考' test/editor/workflow-workspace.test.js
node --test --test-reporter=tap --test-concurrency=1 --test-name-pattern='图层选择与清空即时更新|已有原图页面选择文字|已有单张画布图片|创作中查看素材与风格|首页创建工程与新建页面|分析缺图引导|迟到的原任务失败|界面任务摘要关联原草稿|任务恢复面板区分排队与未知' test/editor/workflow-workspace.test.js test/editor/task-recovery.test.js
node --test --test-name-pattern='同系列前图确定缺件|原导入复用页接收切页' test/editor/component-image-coordination.test.js test/editor/canvas-batch-restyle.test.js
$env:npm_lifecycle_event='test:browser'
node --test --test-reporter=tap --test-concurrency=1 --test-name-pattern='从更多打开批次工作台|窄栏从分层编辑保存|真实窄窗用键盘|两个独立网页在同一工程' test/editor/two-workspaces-browser.test.js
node --test --test-reporter=tap --test-concurrency=1 --test-name-pattern='全新模块与服务冷重开恢复已保存选用|从更多打开组件分析|批量选用结果分析隔离|完整原批次确认|从工程列表切换再返回|选用整屏视觉稿只保存|窄栏从分层编辑保存|真实窄窗用键盘|两个独立网页在同一工程' test/editor/batch-component-production.test.js test/editor/workflow-workspace.test.js test/editor/two-workspaces-browser.test.js
```

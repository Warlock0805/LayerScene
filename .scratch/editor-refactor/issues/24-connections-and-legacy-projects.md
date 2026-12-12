# 24: 连接设置与历史工程

**What to build:** 用户从「更多」按需处理连接和既有工程，在保留原身份、原批准与历史资料的前提下接回旧批次，并从备份副本继续工作。

**Blocked by:** [07 工程重开与精确定位](07-reopen-and-locate.md)、[08 主界面布局与视觉统一](08-workspace-layout.md)。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 4、18、31、38、50

- [x] 未绑定聊天时可在网页和 Codex 右侧进行本地操作。主动发起依赖连接的工作才进入核对流程，取消或接续时保留原目标、要求、附件和选择。
- [x] 「更多」中可找到工程对话、项目与聊天、订阅、连接及图片与组件依赖设置。核对各自的连接、授权、绑定和制作批准，旧聊天和在途任务仍沿原身份接续。
- [x] 明确请求可打开批次工作台。接回旧批次或已有制作成果前预览来源、图版和界面对应关系，冲突可逐项核对。接回作为独立版本，明确选用后才成为当前版本。
- [x] 核对历史链接能直达原任务、分层、组件观察及交付回执。分别恢复旧工程和图版工程副本，验证原图、分支、清单、布局与历史回执可找回。缺证只限制相关正式交付。
- [x] 对隔离副本验证工程删除、恢复和备份选择。默认保留备份，单独确认后仅处理已核实归属的范围，外部副本、原始素材及其他工程不受影响。

## Comments

### 2026-12-12 连接、历史版本与副本验收

实现见 `cb9fd0c9`、`37a88946`，外部原件保护用例见 `1f028378`。在 `fdec45ff`、`74fa9273` 和 `a3aad9c7` 上依次执行三组定向检查，分别通过 38、18、10 项，计数包含子用例和复验。使用独立临时工程、自动分配端口的服务、隔离 Edge 和受控宿主。Codex 入口由插件与窄视口验证，授权、派发和回执由受控服务提供。

- `project-onboarding`、`pending-drafts`、`codex-plugin` 和 `host-routing` 验证未绑定时新建、保存、备份、恢复及附件导入，主动提交后才提示核对。取消或完成绑定后保留原界面、要求、来源和勾选范围，再次明确提交才派发。组件任务换绑后仍沿原聊天、原批准与原预算接续。
- `codex-canvas-open`、`project-dialogue-sharing`、`subscription`、`client-settings` 和 `runtime-settings` 验证从「更多」访问各项设置及旧聊天、返回原操作与本机授权隔离。`two-workspaces-browser` 在 1280 和 390 像素宽度切至第二个界面，打开批次工作台再返回，核对工程、界面及侧栏画布标识。
- `project-batch-attachment` 验证同名异图、同图不同状态、装配版次预览、回执链接及切回原工程分层。`canvas-restyle` 验证已有成果在两个业务状态间选择，仅在核对匹配关系后接回。预览后加入第三个状态，原提交受阻，重新核对并选择后保留为候选，明确采用才更新当前版。`canvas-skill-results` 验证原组件审核依据和清单，文件变更后须重新核对。
- `image-version-canvas`、`image-version-edits`、`image-version-restoration` 与 `image-version-adoption` 验证分层、原任务、旧清单观察及旧工程和图版工程恢复，核对原图、分支、布局及两版交付回执。`batch-workbench-component-assets` 直达原页回执后关闭返回，并核对双包缺件、错版与旧清单证据不足时受影响范围，保留历史事实。
- `project-reference-deletion` 覆盖移入已删除工程、恢复、永久删除默认保留备份及单独核对清理范围。确认后仅清理本机可核实归属的备份，逐字节检查外部原图、独立备份及其他工程备份，无法识别的档案保留。

在仓库根目录可复验新增路径。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-concurrency=1 --test-name-pattern='从更多打开批次|从编辑器接回|已有制作成果按相同源图|工程文件位置与名称' test/editor/two-workspaces-browser.test.js test/editor/project-batch-attachment.test.js test/editor/canvas-restyle.test.js test/editor/project-reference-deletion.test.js
```

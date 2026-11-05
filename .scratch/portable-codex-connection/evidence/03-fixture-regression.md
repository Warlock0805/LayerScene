# 工程角色路由夹具与完整回归

## 完整轮结果

冻结版本的完整轮于 2026-11-05 19:49:54（UTC+08:00）自然结束：84 个文件、935 项测试，931 通过、3 失败、1 超时取消、0 跳过，耗时 1,325,658.015 毫秒（22 分 05.66 秒），退出码 1。保留原始 TAP；后续修正采用受影响范围复验，分别列示结果。

| 原完整轮异常 | 证据与处理 | 受影响范围复验 |
| --- | --- | --- |
| 组件原请求跨重启场景 `fetch failed` | 该测试进程实际监听 `127.0.0.1:5060`，属于 Fetch 禁用端口；原双启动夹具改用已有 `startTestServer` | 原场景 1/1 通过，1,051.4419 毫秒；[原始输出](03-fixture-regression-safe-port.tap) |
| 连续工作台清理临时目录 `ENOTEMPTY` | 仅临时目录删除采用有界重试，保留全部业务断言 | 整文件 30/30 通过，31,099.944 毫秒；[原始输出](03-fixture-regression-continuous.tap) |
| 连续工作台迟到回包场景超时取消 | 草稿链中的真实分析由服务端内部派发；先延迟浏览器保存草稿响应，通过公开 GET 取得实际草稿 ID，再延迟该草稿的提交响应，沿原跨页断言继续；该场景增加 30 秒上限 | 同一整文件 30/30 复验覆盖，未取消或跳过测试 |
| 正式风格新增成员保存失败后的再次制作未形成批次 | 服务端补充可信本地回滚分类：证明尚未派发并持久保存拒绝结果后，原意图保留，用户另一次明确点击才创建新草稿；未知或已有请求引用继续核对原请求 | `daaf7eb` 局部轮中正式风格整文件 5/5 通过，原预算、失败回滚、停止条件、非法重传及备份导入断言保留 |

`runtime-settings.test.js`、`component-runtime.test.js`、`data-location.test.js`、`data-migration.test.js`、`portable-project.test.js` 均在本次显式清单内，其结果没有失败或取消。此完整轮可供 08/10/11 的既有功能回归引用。

## 源补修后的局部验证

`daaf7ebca23267ebbc2bb68a81e7f8813c9798eb`：`pending-drafts.test.js`、`style-shared-list-editing.test.js`、`continuous-workbench.test.js` 三文件 55 项，54 通过、1 失败，耗时 30,386.7282 毫秒；[原始输出](03-fixture-regression-scope-daaf7eb.tap)。草稿 20/20、正式风格 5/5 通过，连续工作台 29/30。新增异常是已有在途草稿被防重逻辑复用后，界面进入草稿列表、关闭原分析面板，原回包无法更新原功能；测试保留原预期，由后续源补修恢复原功能中的请求核对。

```powershell
node --test --test-force-exit --test-concurrency=3 --test-timeout=60000 --test-reporter=tap test/editor/pending-drafts.test.js test/editor/style-shared-list-editing.test.js test/editor/continuous-workbench.test.js
```

最终源提交 `445783f744c4bd438125d38a9e1e72558356c928` 的七文件联合验证为 **113/113 通过**，0 失败、0 取消、0 跳过，耗时 49,856.3228 毫秒；[完整原始输出](03-fixture-regression-final-linked.txt)。复用同一修复工作树已完成的运行结果，日志复制后通过 SHA-256 一致性校验。该轮包括完整连续工作台、正式风格、草稿、连续复用、批量本地复用、旧认证兼容和批量组件测试；上述原风格预算场景、原连续在途查看场景及浮层本地失败恢复均通过，全部原行为断言保留。

```powershell
node --test test/editor/continuous-workbench.test.js test/editor/style-shared-list-editing.test.js test/editor/pending-drafts.test.js test/editor/continuous-reuse.test.js test/editor/batch-local-qualified.test.js test/editor/routed-request-compatibility.test.js test/editor/batch-component-production.test.js
```

完整轮中的四项异常及源补修后发现的在途查看异常，均已有对应修正和通过的受影响范围验证。完整轮原始结果保持 931 通过、3 失败、1 取消，最终联动结果单独引用；未再次运行整仓完整轮。

## 修改范围

旧纯业务测试明确注入受控 `codex.routing:false`、测试聊天 UUID 和 transport，以独立验证原业务行为。工程角色路由测试使用生产默认路由，核对本工程规划聊天、持续界面编辑聊天及对应资料的实际投递目标。

`host-routing.test.js` 保留全部 31 个场景，覆盖单次创建许可、明确准备后单独开始、在途操作、迟到回包、预算、冷重开、排他归属和多工程隔离。受控宿主独立读取资料文件并计算 SHA-256，返回与绑定和资料清单对应的访问证据；测试通过公开请求状态等待实际接收回执。

旧界面测试通过真实“稍后绑定，先本地编辑”入口进入既有功能；新建工程后也明确选择。首次引导、角色绑定和其他新增功能测试继续采用各自的产品链路。

其他夹具调整包括原任务身份 UUID、页面状态模块的测试加载、明确完成引导后的业务请求计数，以及设置测试复用安全临时端口。原业务结果、外部调用次数、认证、输入保留和原文件字节等保护断言继续保留。

## 定向验证

- `d5462397633d1d55615592b0adc0cc08178a4203`：宿主路由 31/31 通过，耗时 19.58 秒。
- 合入完整功能源代码后，连接设置 11/11 通过，耗时 3.82 秒。
- 原任务身份恢复相关 8/8、组件面板 9/9、场景重制请求计数相关 3/3 定向通过。
- `9bb72c3b96ca5d390807e1920ab0e012375f314c`：批量删除排序 4/4 通过。完成真实工程引导后取操作前快照，继续核对排序不改完整工程数据、确认身份不变及提交只处理原成员。

## 验证边界

测试使用真实编辑器模块、临时 HTTP 服务和临时持久工程，外部宿主投递、身份核验与能力返回采用受控边界。完整回归结果用于证明这些公开接口和界面行为，不替代真实 Codex 客户端接入验收。

## 历史受控产物

首轮诊断中的正式风格共享预算场景通过；该版本的 `exportControlledProject` 在完整备份及导入断言后，会固定写入 `C:/Users/Administrator/.codex/visualizations/2026/11/03/01a1a013-9919-7d31-a81d-e7c3715b71ca/11-controlled-style-editing-backup.json`，更新了这份历史受控产物。原内容没有本任务备份。最终冻结完整轮中的该场景在批次断言处失败，未执行到导出写入。首轮汇总为 846 项、782 通过、64 失败，耗时 843,750.0416 毫秒；首轮临时原始日志已清理，不能据此补列精确起止时间。

最终测试 helper 将该输出写入 `f.root/controlled-style-editing-backup.json` 临时工程目录，完整备份及导入断言继续执行。

## 完整回归配置

测试基线：`f7fefc53769b8e083cca5bf55da1176fe6f9c3ab`。Node.js `v24.22.2`，Windows，2026-11-05 19:27:49（UTC+08:00）启动。枚举 `test` 下全部 84 个 `.test.js` / `.test.mjs` 文件，并发 4，单项超时 1,200,000 毫秒。

```powershell
$files = @(rg --files test | Where-Object { $_ -match '\.test\.(js|mjs)$' } | Sort-Object)
& node --test --test-force-exit --test-concurrency=4 --test-timeout=1200000 --test-reporter=tap @files *> .scratch/portable-codex-connection/evidence/03-fixture-regression.tap
```

完整原始输出：[03-fixture-regression.tap](03-fixture-regression.tap)。

源代码补修前在 `dc37b4679a9a3a43dd145fb85087dfdc3d8a8c1b` 启动的一轮因已确认的源代码变更中止，仅停止该轮测试进程树，保留[中止原始输出](03-fixture-regression-source-change-dc37b46.tap)用于核对；该日志不计为完整回归结果。

## 显式测试清单

```text
test/bridge-resume.test.js
test/chinese-commits.test.mjs
test/component-resume-queue.test.js
test/editor/analysis-closeout.test.js
test/editor/assets-management.test.js
test/editor/batch-component-production.test.js
test/editor/batch-image-import.test.js
test/editor/batch-local-qualified.test.js
test/editor/batch-readiness.test.js
test/editor/batch-resource-deletion.test.js
test/editor/batch-visual-creation.test.js
test/editor/batch-visual-overview.test.js
test/editor/bundled-workflow.test.js
test/editor/canvas-workbench.test.js
test/editor/client-settings.test.js
test/editor/codex-editing.test.js
test/editor/component-generation.test.js
test/editor/component-observations.test.js
test/editor/component-panel-state.test.js
test/editor/component-revision-workspace.test.js
test/editor/component-runtime.test.js
test/editor/component-scheduling.test.js
test/editor/component-skill-resume.test.js
test/editor/continuous-creation.test.js
test/editor/continuous-reuse.test.js
test/editor/continuous-workbench.test.js
test/editor/conversation-availability.test.js
test/editor/conversation-bindings.test.js
test/editor/data-location.test.js
test/editor/data-migration.test.js
test/editor/deletion.test.js
test/editor/disclosure-state.test.js
test/editor/export-browser.test.js
test/editor/export-panel.test.js
test/editor/generation-recovery-http.test.js
test/editor/host-routing.test.js
test/editor/http.test.js
test/editor/independent-connection.test.js
test/editor/instance-candidates.test.js
test/editor/layers-and-history.test.js
test/editor/local-folders.test.js
test/editor/management-recovery.test.js
test/editor/manual-binding.test.js
test/editor/page-deletion.test.js
test/editor/page-export-review.test.js
test/editor/page-export.test.js
test/editor/page-sorting.test.js
test/editor/pages-reuse.test.js
test/editor/pending-drafts.test.js
test/editor/planning-scheduling.test.js
test/editor/portable-project.test.js
test/editor/production-experience-http.test.js
test/editor/project-change.test.js
test/editor/project-onboarding.test.js
test/editor/project-reference-deletion.test.js
test/editor/project-save-contention.test.js
test/editor/project-service.test.js
test/editor/reference-planning.test.js
test/editor/resource-purge.test.js
test/editor/restyle-pages.test.js
test/editor/restyle-workflow.test.js
test/editor/role-routing.test.js
test/editor/routed-request-compatibility.test.js
test/editor/runtime-settings.test.js
test/editor/saved-styles.test.js
test/editor/scene-assembly.test.js
test/editor/scene-redesign.test.js
test/editor/scene-visuals.test.js
test/editor/scoped-artifacts.test.js
test/editor/scoped-references.test.js
test/editor/style-pages.test.js
test/editor/style-shared-list-editing.test.js
test/editor/style-versions.test.js
test/editor/suite-plan.test.js
test/editor/task-recovery.test.js
test/editor/text-effects.test.js
test/editor/text-layers.test.js
test/editor/unified-style-creation.test.js
test/editor/version-sync.test.js
test/editor/visual-drafts.test.js
test/editor/workflow-workspace.test.js
test/message-roundtrip.test.js
test/request-page.test.js
test/test-server.test.js
```

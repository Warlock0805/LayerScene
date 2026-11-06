# 新工程起点实施与验证

## 工程退役入口

`ProjectService.previewProjectRetirement(id)` 核对工程目录、文件身份、保存状态、修订和字节摘要，并记录关联备份的文件名与摘要。`ProjectService.retireProject(id, input)` 仅接受独立维护实例，在工程与备份范围一致时先保存工程失效记录，再复用既有永久删除路径和备份校验。工程未结束任务仅记录数量，原任务状态不改写。

失效记录位于指定数据根的 `.purged-projects/<projectId>.json`。旧工程打开、恢复、迟到保存、请求恢复和同源备份导入均受其保护。原请求认证及连接单保留，连接单回写不能发布旧绑定。新工程可以继续保存、重开及备份恢复。

## 实际数据处理

主代理已记录真实产品原入口的准备操作及截图，保存工程并停止核实后的原服务，执行当前冻结计划，处理 8 个工程和 3 份关联备份。处理结果中的旧工程列表为空，关联失效记录持久保留。

服务已在原地址恢复。真实浏览器创建验收工程 `80b241b8-8aa7-442b-ad55-7d6efc693da4`，添加普通文字“新工程验收文字”、保存并刷新重开，内容保持且可编辑。公开 HTTP 旧工程打开返回 409，工程外保留的 UI 参考图仍可读取。迟到连接回写与原请求拒绝由上述公开边界的受控行为测试覆盖。

实际证据：[范围计划](retirement-plan.json)、[处理结果](execution/retirement-result.json)、[HTTP 及范围核验](execution/task-01-runtime-check.json)、[重开截图](execution/fresh-project-reopened.png)及[操作基线与调用账目](execution/run.md)。

生成当前处理计划：

```powershell
node scripts/retire-projects.mjs --root E:\LayerScene\.runtime\editor-projects --plan E:\LayerScene\.scratch\usability-and-integration\retirement-plan.json
```

先核对计划，保存已打开工程并停止产品服务及相关派发和写入，再执行同一计划：

```powershell
node scripts/retire-projects.mjs --root E:\LayerScene\.runtime\editor-projects --plan E:\LayerScene\.scratch\usability-and-integration\retirement-plan.json --execute --confirmed --writers-stopped
```

工具拒绝仍在监听的产品服务、重解析根路径、变化的工程及备份、新出现的计划外工程。整组预检通过后逐工程执行；中断后使用原计划续跑。计划文件独占建立，已有计划不会被覆盖。清理范围为计划工程及经归属和摘要核对的关联备份，无法识别的备份保留并计数。

执行后恢复 `http://127.0.0.1:4325/`，验证旧入口与迟到回写拒绝、新工程创建保存重开，以及范围外资料保留。

## 自动化验证

- TDD 首轮：新增行为测试因缺少 `retireProject` 失败，完成入口后通过旧工程失效、新工程保存重开及备份恢复验证。
- TDD 次轮：冻结计划测试因缺少 `previewProjectRetirement` 失败，完成冻结后验证工程和备份变化均阻止退役。
- `node --test test/editor/fresh-project-baseline.test.js`：3 项通过，覆盖 CLI 当前计划、冻结范围、旧请求与连接回写拒绝、新工程保存重开和备份恢复。HTTP 验证使用动态测试地址，未启动真实产品服务。
- 关联回归：`resource-purge`、`project-reference-deletion`、`portable-project`、`manual-binding`、`project-service`、`project-save-contention` 与首两项新基线测试合计 68 项通过，覆盖现有删除门禁、受阻续跑、备份摘要与链接保护、连接核验、原图版本及 Windows 原子保存。
- `node --check scripts/retire-projects.mjs` 与帮助入口通过。

普通测试使用独立系统临时目录，按平台审批在允许文件操作的上下文执行；没有启动独立 Codex 或修改 Windows 沙箱账户。

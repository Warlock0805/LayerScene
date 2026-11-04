# 04 素材与参考图管理验证

## 实现边界

- `public/editor/assets-management.js` 承接参考 PNG 导入、原图查看、来源、用途/范围/主要关系保存，以及组件具体版本库、独立 PNG/艺术字导入、原合格版本复用与导入素材放置。
- 页面原图继续在主工作区绑定；参考材料上传不改变当前原图。独立 PNG 导入保持当前页面，艺术字记录完整文字归属；普通文字仍为独立文字层。
- `referencePlanning.pageReferenceUsages[pageId]` 保存同页参考用途，`POST reference-usage` 经真实原图校验、工程修订检查和串行保存；分析将用途/主要关系纳入身份及冻结上下文，创作保存可消费相同来源。
- 原 `place-version` 保留合格交付证据门槛；`place-imported-version` 明确放置导入素材，保留待审核身份，原文件摘要与尺寸校验后创建独立布局实例。二者均绑定具体版本。
- `restyle-pages.js` 只选用主工作区当前原图或工程内已有结构参考，沿用原转换内容、正式风格、逐项确认与审阅。

## 红绿证据

确认测试边界为真实编辑器模块 → 临时工程真实 HTTP → 工程状态、界面反馈与文件；只替代外部 Codex 返回。遵循 tdd/SKILL.md 及 tests.md、mocking.md。

1. 素材上传/用途：新增测试先因“素材管理提供参考导入”断言失败；接入模块、静态路由及用途保存后通过。
2. 独立素材：新增测试先因“导入素材有独立放置入口”断言失败；保留独立审核身份的放置路径后通过，核对艺术字、具体版本、独立布局、原字节、重开与损坏阻止。
3. 分析消费：新增测试先因冻结上下文缺少 referenceBindings 失败；用途进入连续分析身份与实际冻结上下文后通过，主图和局部参考分别保留，重开面板不派发。
4. 材料格式、损坏/缺失依赖和切页读取验证具体反馈与原用途保持；PNG 仍沿用 25 MB、8192 边长、3200 万像素及原解码规则。
5. 素材管理 → 创作默认选用的实际界面断言在未接入 02 前因缺少选用字段失败；合入稳定集成 `b40685d` 后通过，实际保存相同用途和主要关系，参考原文件数量保持。
6. 用途保存写入受阻保留原记录、当前草稿与修订；恢复目录后明确重试保存。
7. 返回画布的删除核对场景先因旧核对仍显示失败，关闭面板取消该次核对后通过，原材料保留。
8. 导入素材放置保存失败先复现内存实例数由 1 变为 2；新路径在失败时移除本次实例与操作记录并恢复适用修订，成功持久化后才登记该步编辑历史。真实 UI/HTTP 证明失败后内存/画布/重开均仍为 1；恢复目录后同一 operationId 重试只新增一个实例，原素材、文字归属、批准与任务保持。原 `place-version` 实现保持。

Windows 沙箱初次测试遇临时工程写入 EPERM；授权提权执行普通 Node 测试后得到上述真实红绿结果，未初始化独立 Codex 或沙箱账户。

## 已通过验证

- `node --test test/editor/assets-management.test.js test/editor/pages-reuse.test.js test/editor/scoped-references.test.js`：18/18（新增测试为前三例时）。
- `node --test test/editor/assets-management.test.js test/editor/restyle-workflow.test.js test/editor/resource-purge.test.js`：18/18。
- 七份相关测试组合（assets-management、scoped-references、pages-reuse、continuous-creation、project-reference-deletion、restyle-workflow、resource-purge）：55/55；保留原批准、未知任务、原图摘要、跨页独立实例及恢复保护。

## 装配与后续接入

- `initAssetsManagement({root,api,getProject,getPage,updateProject,onBack,onPurge,onBatchDelete,canEdit,notice})` 返回 `open/close/render/referenceList/versionList`；app 通过统一 `openPanel` 打开并登记 panelControllers。新增模块同步 HTTP 静态路由与 editor-page 真模块装载。
- 15 在 `assets-references` 的材料卡片与 `component-library` 的具体版本卡片接入统一删除；现有 `reference-presence`、`library`、永久删除和批量删除入口保留。`onPurge(kind,id,refresh)` 和 `onBatchDelete(kind,mode)` 为现有协调点。
- 02 的参考上传迁出及共享用途默认载入已在稳定集成 `b40685d` 中验收；03 持有 reference-planning 的参考管理迁出，保留已有材料消费。分析消费测试使用唯一按钮 `continuous-adopt`，03 集成后继续核对整条分析界面链路。
- 11 接续 `restyle-pages.js` 的结构参考选用和原转换审阅流程；材料管理已在本票集中。

## 稳定集成复验

基于 root 指定的稳定集成 `b40685d46f8bbda2ba377c9fefac0a4a0bd4c10c` 补充实际创作消费、用途写入失败恢复、返回画布核对取消，以及导入放置写入失败保护。七文件组合中本票 7 项和其余 49 项行为断言均通过；其中连续制作两项在 Windows 临时目录清理阶段出现 ENOTEMPTY，未改动该模块，单独与本票组合重跑 16/16 通过，见 [最终恢复验证日志](04-final-recovery-tests.log)。先前基于同一稳定集成的 57/57 组合已通过。

## 待主代理产品验收

固定地址 `http://127.0.0.1:4325/` 的真实布局、较小窗口、原图链接、键盘/焦点、返回与滚动尚待 root 实测。自动化 DOM 不替代此证据。本票尚未填写 completed。

## root 产品验收

固定 4325 地址，独立工程副本导入 panel.png，导入自动创建一个可编辑实例；点击“放置导入素材”增加第二个独立实例并保存。刷新重开后两层仍在，素材标为“导入原图 · 待审核 · 使用 2 处 · 复用 0 处”，未冒充合格版本；绑定原图保留。操作不调用外部服务。入口、返回焦点与滚动可达性通过实际浏览器观察；具体参考用途和保存失败通过联合81项测试核对。

[导入素材、独立使用与审核状态](screenshots/04-imported-material-normal.png)

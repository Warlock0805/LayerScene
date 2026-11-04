# 工程操作与完整备份恢复证据

## 实现范围

- 顶部“备份与恢复”始终可用。首页与工程工作台使用同一个 `portable-project` 面板及唯一的 `project-archive-file` 文件选择器；无工程时呈现导入副本与工程前置条件，有工程时保留完整备份、依赖和历史来源核对。
- 无工程面板暂存于 `portable-home`；关闭、Escape、成功导入或打开工程时归还原工作台容器。返回工程列表恢复顶部按钮焦点，工程内关闭仍返回原画布。
- 顶部撤销与恢复在工程打开后可用；工程列表状态禁用编辑历史、保存、页面导出和项目与聊天管理，并显示适用条件。工程操作不改变原保存、撤销、删除、永久清理或聊天服务契约。
- 完整备份用于恢复可编辑工程，页面导出交付原始组件、预览和布局；独立副本保留历史来源并沿用既有聊天与历史执行隔离。

## 红绿循环

已读取 `C:/Users/Administrator/.codex/skills/tdd/SKILL.md`、`tests.md` 与 `mocking.md`。测试沿规格已确认的真实界面模块 → 真实 HTTP → 工程服务边界运行；临时工程使用动态端口，外部请求仅受控替代。

1. `node --test --test-name-pattern='无工程从顶部唯一备份入口' test/editor/portable-project.test.js`：初次失败于顶部备份按钮禁用（`true !== false`），实现无工程承接后通过。
2. 在同一用户路径增加连续打开入口的行为检查：失败于第二次打开后表单不可达；按编辑器实际可见状态选择承接容器后通过。
3. 无工程导入、统一面板备份下载与导入、工程列表加载期间选择保护三项通过。坏包保留文件选择和可见错误，返回后同一表单可以继续；成功仅创建一个独立副本，原工程不变，外部派发为零。

## 回归结果

2026-11-04，在本票工作树与集成基线 `f1e4750` 上运行：

| 命令 | 结果 |
| --- | --- |
| `node --test test/editor/portable-project.test.js test/editor/export-panel.test.js test/editor/workflow-workspace.test.js` | 34/34 通过 |
| `node --test test/editor/deletion.test.js test/editor/project-service.test.js test/editor/project-save-contention.test.js test/editor/conversation-bindings.test.js test/editor/host-routing.test.js test/editor/page-export.test.js test/editor/page-export-review.test.js` | 67/67 通过 |
| `node --test test/editor/project-reference-deletion.test.js test/editor/analysis-closeout.test.js` | 21/21 通过 |
| `node --check public/editor/app.js`、`node --check public/editor/portable-project.js`、`git diff --check` | 通过 |

新增副本链路通过实际界面完成：顶部唯一入口导入 → 添加文字 → 撤销 → 恢复 → 保存 → 返回工程列表 → 冷重开 → 页面导出 → 认证读取交付文件 → 返回画布。核对导出布局保留独立普通文字、图片交付与原 PNG 字节一致，原工程状态未改变。

既有回归覆盖备份凭据排除、历史工作流与冻结批准、独立副本聊天归属、未知原请求不重投、缺失依赖、保存失败与 Windows 读占用、工程删除恢复、在途阻塞、永久清理冻结范围，以及页面导出迟到结果保护。

## 装配边界

- `app.js` 只新增顶部历史按钮适用状态、首页标题、`openPanel`／`closePanel` 对无工程备份面板的承接及 Escape 关闭；工程导入仍调用原 `/api/project-import`。未新增浏览器模块或服务路由。
- `index.html` 开放顶部备份按钮，首页改为文字指引，并增加无工程承接容器。
- `portable-project.js` 持有唯一导入控件，`open({project:null})` 表示无工程导入；默认仍读取当前工程。
- `conversation-workbench.js`、`export-panel.js`、工程服务和原删除保护保持既有契约，已通过相应回归。
- 不修改六功能内部装配，也不改任务 14 的任务中心初始化与删除受阻后任务中心定位段。

## 主代理实际浏览器验收

2026-11-04，集成提交 `d7cf0f4`，固定产品地址 `http://127.0.0.1:4325/`：

- 有工程时顶部唯一表单可准备完整备份，显示本机保存完成并提供下载；下载的验收备份用于后续实际导入。
- 返回首页后显示“尚未打开工程”，保存、历史、导出及聊天操作按条件禁用，顶部备份仍可用；首页没有第二个文件选择器。
- 从返回按钮按 Tab 到文件选择器，使用原生空格键激活并选择验收备份，成功导入“统一工作台验收-20261104 · 恢复副本”。源验收工程仍在工程列表中。
- 副本保留两个页面，选择第二页显示 `panel.png` 原图，保存并刷新重开仍可见；项目与聊天显示首次实际提交后建立。
- 正常 1280×720 与模拟 1024×768 视口中的文件选择、说明与返回可见可达；工程内及首页关闭备份面板后焦点均回到顶部入口。模拟结束后已还原视口。
- 实际浏览器没有提交外部图片或聊天任务。真实服务的错误、历史、导出字节和原工程保护仍由上文 122 项自动回归证明。

截图：[无工程备份表单与文件焦点](screenshots/16-home-backup-1024.png)、[恢复副本原图及顶部返回焦点](screenshots/16-restored-copy-normal.png)。

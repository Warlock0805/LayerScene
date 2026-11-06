# LayerScene 工程数据范围

核对时间：2026-11-06 12:11:56（北京时间）。

本记录来自只读调查，未执行删除或服务变更。实际处理前须重新核对目录、工程清单及运行状态；授权依据见[新工程基线](../../docs/adr/0007-fresh-project-baseline.md)。

## 当前产品位置

`http://127.0.0.1:4325/api/data-location` 返回工程根为 `E:\LayerScene\.runtime\editor-projects`，备份目录为其下的 `.backups`，来源为 `environment`，状态为 `ready`，待切换目录为 `null`。当前根由 `LAYERSCENE_EDITOR_ROOT` 指定。

工程根实际解析路径与上述路径一致，本次递归盘点未发现符号链接。整个工程根共有 257 个文件、176,630,064 字节；8 个工程目录共有 198 个文件、170,278,737 字节。

## 工程清单

| 工程 | 绝对目录 | 页面数 | 文件数 |
| --- | --- | ---: | ---: |
| test test | `E:\LayerScene\.runtime\editor-projects\035c7ac6-fba7-49ce-9693-41364cdbc907` | 9 | 104 |
| 原图图层验收-20261105 | `E:\LayerScene\.runtime\editor-projects\14f069ff-4cc0-4602-a2a0-c4623f5d304d` | 2 | 4 |
| 风格定稿 · 恢复副本 | `E:\LayerScene\.runtime\editor-projects\347f87d0-6c87-4efa-889e-8a877e526702` | 3 | 19 |
| 统一工作台验收-20261104 | `E:\LayerScene\.runtime\editor-projects\618b422f-79d6-4bc6-bcd5-65ae0d3128b5` | 2 | 2 |
| 统一工作台验收-20261104 · 恢复副本 | `E:\LayerScene\.runtime\editor-projects\62d7c327-242b-4ed0-af05-f16ff6071576` | 7 | 15 |
| 受控验收·跨页组件版本同步 · 恢复副本 | `E:\LayerScene\.runtime\editor-projects\727b310d-2f58-42a6-8d6d-215821e48599` | 2 | 17 |
| 批量创作 · 恢复副本 | `E:\LayerScene\.runtime\editor-projects\c5c2cfb0-9741-4135-94f2-86941bd97c75` | 3 | 13 |
| 受控验收·跨页组件版本同步 · 恢复副本 · 恢复副本 | `E:\LayerScene\.runtime\editor-projects\d08836dc-4afc-4d29-b157-b0ed5ef993fa` | 2 | 24 |

名称含“验收”的这些工程属于当前产品工程，与根外的自动化测试夹具分开处理。工程内部素材、参考图、生成结果、导出、副本记录及待用草稿均是工程数据组成部分。

## 备份清单

以下 3 个文件共 581,245 字节，均识别为 `layerscene-editable-project` 版本 1，容器摘要复算有效。

| 绝对路径 | 来源工程 ID |
| --- | --- |
| `E:\LayerScene\.runtime\editor-projects\.backups\LayerScene-1bfde460-75a8-49f5-a77c-8fd47ad2fc19.layerscene.json` | `727b310d-2f58-42a6-8d6d-215821e48599` |
| `E:\LayerScene\.runtime\editor-projects\.backups\LayerScene-b23973ab-d704-4a0e-aced-70d4987c4066.layerscene.json` | `d08836dc-4afc-4d29-b157-b0ed5ef993fa` |
| `E:\LayerScene\.runtime\editor-projects\.backups\LayerScene-ee67600a-1709-408d-89ed-15f53efbb054.layerscene.json` | `618b422f-79d6-4bc6-bcd5-65ae0d3128b5` |

浏览器另存到其他目录的备份没有统一登记，本次未扫描无关目录；该清单仅证明当前产品登记位置的实际存量。

## 工程承载的资源

当前已保存风格、组件版本及制作经验保存在各工程中；跨工程列表读取其他工程，导入时将需要的数据复制到目标工程。当前未发现独立配置的全局风格库或素材库。因此删除这 8 个工程，也会删除它们承载的风格、组件与制作经验。

工程内保存上传图片的副本，外部原始图片的完整路径无法从工程可靠还原。外部原始输入不通过推测来源路径处理。

## 服务及关联状态

- 服务监听 `127.0.0.1:4325`，进程 PID `25528`，命令为 `node src/editor/start.js`，启动于 `2026-11-05 20:19:47 +08:00`。
- 只有 `test test` 已加载；接口 revision 为 `130`，`editorDirty:false`，与磁盘一致。其余工程本次未打开。
- `test test` 有 9 条组件分析 `unknown`、1 条聊天创建 `creating`，以及 2 个 `ready` 待用草稿。未知状态不能视为已完成，服务子进程情况也不能证明外部聊天已结束。
- 根内附属记录：`.purged-projects` 14 个文件，`.host-operations` 13 个，`.routed-requests` 6 个，`.planning-requests` 9 个，`.component-requests` 13 个，`.suite-requests` 1 个。其中宿主操作含 1 条 `prepared`；组件请求目录包含队列消息文件。
- `C:\Users\Administrator\AppData\Local\LayerScene\.connection-orders\79d75bf6-236d-42bd-a633-e70079db7c7b.json` 为 1 条 `awaiting-return` 连接单，`projectId` 和 `dataRoot` 明确指向 `test test` 及当前产品根。

实施时先阻止相关旧工程提交、派发与写入，使关联连接和请求按工程身份失效，保留必要的拒绝迟到回写记录，再按已核对的绝对路径处理工程及备份。关联状态按工程范围处理，不能将全部宿主配置作为工程备份清空。

## 范围边界与依据

源码、规则、文档、测试夹具、`.git`、`evidence`、`.scratch` 及工程根外的 `.runtime` 目录不属于上述产品工程与备份清单。目录名称含“备份”或包含测试用 `project.json`，不构成删除依据。Codex 聊天记录同样不在此次工程数据删除范围。

只读依据：[数据根选择](../../src/editor/data-location.js)、[工程目录规则](../../src/editor/project-service.js)、[备份保存](../../src/editor/local-folders.js)、[备份核验](../../src/editor/project-backup-removal.js)、[工程清除门禁](../../src/editor/project-purge.js)、[未结束任务判定](../../src/editor/resource-presence.js)、[跨工程风格](../../src/editor/saved-styles.js)、[制作经验](../../src/editor/production-experience.js)、[连接单位置](../../src/editor/manual-binding.js)及当前产品只读接口。

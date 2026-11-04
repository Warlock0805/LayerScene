# 工程与上传参考图删除恢复验收

日期：2026-11-03。产品地址：http://127.0.0.1:4325/。

## 交付行为

- 工程列表中每项可删除，页内确认显示工程名称及可恢复范围；取消保持原工程。删除后退出正常列表，已删除工程中可恢复，原工程目录及素材保留。
- 当前界面创作与分层的参考卡片提供“删除参考图”；上传界面转换风格提供“删除所选原图”。两处均有页内确认、取消及已删除参考图恢复入口。
- 已删除参考图退出新的分析和转换来源选择；冻结任务、正式风格及历史成果仍可读取同一原PNG。删除工程保留具体聊天占用，恢复沿用原聊天。
- 陈旧修订、进行中或未知任务拒绝受影响删除；重复操作保持幂等。恢复状态随保存和服务重启保持。

## 自动化证据

新增回归先复现两个接口404及前端缺少删除入口，再验证公共HTTP、实际前端模块、冷重开、原图字节、任务拦截、历史读取、陈旧修订、幂等及聊天占用隔离。

执行：node --test --test-force-exit test/editor/project-reference-deletion.test.js test/editor/conversation-bindings.test.js test/editor/host-routing.test.js test/editor/restyle-pages.test.js test/editor/continuous-workbench.test.js test/editor/deletion.test.js test/editor/page-deletion.test.js test/editor/portable-project.test.js

结果：80/80通过，0失败。所有自动化使用临时工程与随机测试端口。

## 实际产品证据

独立样本工程“工程与参考图删除 · 验收34”（4fa7c105-31ca-4634-87a3-e5e0856fcd07）通过同址浏览器操作创建，两个入口分别上传本仓库panel.png。实测参考图删除、取消、已删除状态刷新保持、恢复、选择列表更新、返回画布和保存；工程删除、取消、刷新、已删除工程恢复和重开，两参考图及原始尺寸保持。升级后同址重开与工程删除再次验证。样本最后位于已删除工程，原12工程保持正常列表。

证据目录：C:/Users/Administrator/.codex/visualizations/2026/10/30/01a18b5e-80fa-7bb1-8a3f-2d5ebe268797/resource-deletion/

- reference-delete-confirm.png / .ax.txt：参考图删除确认和恢复说明。
- deleted-project-reopened.png：删除工程刷新后的恢复入口。
- deleted-project-final.png / .ax.txt：升级后工程列表与恢复入口。
- preservation/upgrade-preservation.json：升级前12工程与21张原PNG摘要。
- preservation/final-verification.json：当前工程原字节及原PNG逐项核对结果，两份测试参考图与原fixture摘要一致。

升级前保存现有工程，保留原始素材，同址更新服务。原12工程JSON及21张素材原PNG与升级前摘要完全一致；测试参考图保留原字节。新增图片调用0、聊天创建0。实际验收使用独立样本，未删除用户原工程或原图片。

## 范围

本次是产品内可恢复删除；原PNG、工程存档、预算、原始返回及历史引用保留。永久磁盘清理不属于本次交付。与本次无关的用户DOCX保持原字节。

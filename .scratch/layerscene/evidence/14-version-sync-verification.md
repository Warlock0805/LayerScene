# 指定范围组件版本同步验证

- 基线：`integration/layerscene` 的 `5263de09db1852d5a312284fff83e434b30ef7be`。
- 来源分支：`ticket/14-version-sync`；工作树：`.worktrees/14-version-sync`。
- 范围：公共预览与执行接口、具体合格版本复检、逐实例显式范围、冲突和失败结果、统一历史、单件恢复、重传与保存重开，以及实际编辑器脚本入口。

## 最终定向验证

```text
node --test test/editor/version-sync.test.js test/editor/pages-reuse.test.js test/editor/instance-candidates.test.js test/editor/canvas-workbench.test.js test/editor/http.test.js test/editor/style-versions.test.js test/editor/export-panel.test.js test/editor/scene-visuals.test.js test/editor/scene-redesign.test.js
```

2026-11-01，69/69通过，失败0、跳过0，耗时32966.2309ms。完整输出见同目录 `14-version-sync-targeted.log`。7份受影响JavaScript语法检查及 `git diff --check` 通过。

其中同步7项验证两页四实例、预览后新实例排除、准确勾选范围、全字段布局保持、范围外原绑定、原图字节及生产记录保持、HTTP凭据、逐项冲突与失败、原图缺失恢复、锁定、异步合格来源读取期间撤销、并发同操作重传、保存失败重试、服务重启后旧范围冲突、结果定位、恢复已有版本、顶部历史、保存重开与迟到工程隔离。

TDD先实际观察到公共预览方法缺失、HTTP路由404与编辑器入口缺失，随后分别实现对应行为；非法空对象选择先触发TypeError，再改为明确的400输入错误。

## 运行边界

全部测试使用独立临时工程及 `listen(0)` 随机本机端口。普通沙箱初次创建工程的持久化返回EPERM；平台升级后上述测试通过。没有启动独立Codex环境或产品服务，没有访问生产工程、真实消息队列或真实生图。同步测试的图片和原skill审核通过受控适配器提供，DOM为受控边界；原图与工程文件读写真实执行。交叉组的整体外观用例按既有实现执行原skill实际本地审核事务。

## 实际验收

主代理在 `http://127.0.0.1:4325/` 使用已有木牌v1→v2，选择新测试页指定实例并排除原奖励页，核对布局、范围外绑定、恢复及保存重开，新增图片0。实际验收尚未记录，票14保持开放。

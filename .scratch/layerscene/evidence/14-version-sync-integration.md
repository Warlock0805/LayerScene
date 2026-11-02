# 指定范围组件版本同步集成验证

- 集成分支：`integration/layerscene`。
- 集成基线：`359598c`；固定来源：`5b82ac9c45baa0ae0149086cb7c9c151935c9709`。
- 合并提交：`6f58e1a6d9e332a6561d323a765dfd79e04390cc`，以 `--no-ff` 合入，自动合并成功。
- 已保留基线的复用用途统计、装配用途记录、组件库显示及任务13实际验收关闭记录。`src/editor/scene-assembly.js`、复用和装配测试及任务13验收文件与基线一致；`public/editor/app.js` 的新增差异仅为版本同步接线。

## 独立审核与来源验证

冻结同组件的具体源版本和目标版本；预览与执行均复检原图摘要和原skill合格交付。预览准确列出页面、实例和层级，初始全部未勾选，新增实例不自动纳入已冻结范围。执行仅切换勾选实例的版本绑定，布局和范围外对象保持；目标版本前提覆盖布局、绑定、锁定、分组、层级及修改后撤销，逐项报告成功、冲突和失败。

成功部分共用一次编辑历史，既有版本恢复另记一次操作；同操作并发或保存失败重试保持幂等，保存重开保留绑定及结果。实际编辑器脚本覆盖返回画布、结果定位、失败恢复和迟到工程隔离。

来源树独立运行 `version-sync`、`pages-reuse`、`instance-candidates` 三组测试，21/21通过，失败0、跳过0，耗时4720.9801ms。来源原有69/69交叉验证见 `14-version-sync-verification.md` 与 `14-version-sync-targeted.log`。

## 根工作区定向验证

```text
node --test test/editor/version-sync.test.js test/editor/pages-reuse.test.js test/editor/instance-candidates.test.js test/editor/scene-assembly.test.js test/editor/canvas-workbench.test.js
```

2026-11-01，52/52通过，失败0、跳过0，耗时10361.8343ms。覆盖新增版本同步7项，以及多页面复用、既有版本恢复、装配用途和常驻画布历史。7份受影响JavaScript语法检查、`git diff --check 359598c HEAD` 通过。

测试使用独立临时工程与随机本机端口；图片、原审核与DOM使用受控边界，工程和原图读写实际执行。普通沙箱来源验证因临时工程持久化EPERM失败，经平台批准升级后来源及根测试通过。未启动独立Codex环境或产品服务，未访问真实工程、消息队列或生图。

## 产品验收边界

任务14保持开放。主代理继续在 `http://127.0.0.1:4325/` 使用已有木牌v1→v2，选择新页面指定实例、排除原奖励页，核对布局、范围外绑定、恢复及保存重开；新增图片调用为0。实际验收由对应产品证据另行记录。

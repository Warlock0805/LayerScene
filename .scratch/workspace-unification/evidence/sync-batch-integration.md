# 指定范围同步与批量制作集成验证

## 集成范围

- 集成基线：`f844758`。
- 13 固定交付：`2f5ed2b`；合并提交：`0da92da`。
- 08 固定交付：`02ac65ff2787c2f5a17111bb68ea6339df62f8a2`；合并提交：`06672af`。
- 两次按上述顺序合并，均无冲突，使用中文提交说明并保留项目提交钩子。

组件版本同步内嵌在组件制作中，定位同步前版本沿共用对象版本比较与恢复，并保留跨页返回的原制作上下文。批量制作按实际适用清单显示前置条件，批次异步打开后聚焦可见返回动作，轮询保持用户焦点。

共享装配继续保留 11 的统一创作模式与风格分析／制作包装、12 的 `settingsSession`／`resultContext` 与候选原批准、13 的逐图 `productionSettings`／`onSaveProduction`／`onReturn`，以及 09 的制作经验上下文。

## 本轮验证

[核心联合日志](sync-batch-integration-core.log)：36 项通过，0 失败。

```text
node --test --test-reporter=spec test/editor/version-sync.test.js test/editor/component-revision-workspace.test.js test/editor/batch-component-production.test.js
```

| 范围 | 通过数 | 验证行为 |
| --- | ---: | --- |
| 指定范围同步 | 9 | 两页准确冻结范围、明确勾选、陈旧与锁定保护、幂等保存、重开审阅、历史结果定位及跨页返回 |
| 对象版本修订与恢复 | 7 | 候选比较采用、恢复、保存失败重试、独立额度、普通文字、目标冲突及跨页隔离 |
| 批量组件分析与制作 | 20 | 两种来源、实际清单前置与混合就绪、初始焦点和轮询、逐图完整设置及经验返回、迟到读写、恢复、原批准及独立交付 |

[上下文联合日志](sync-batch-integration-context.log)：8 项通过，0 失败。

```text
node --test --test-reporter=spec --test-name-pattern='绑定原图换风格在唯一分析|组件制作内查看当前清单|未批准且无候选|共享设置默认沿用|批量受控返回保持候选|批次打开及共享与单图设置|创建工程和页面进入同一六功能|工作台导航模块由真实服务' test/editor/unified-style-creation.test.js test/editor/production-experience-http.test.js test/editor/batch-visual-creation.test.js test/editor/workflow-workspace.test.js
```

| 范围 | 通过数 | 验证行为 |
| --- | ---: | --- |
| 正式风格制作 | 1 | 绑定原图的独立页面在唯一分析与制作界面逐项核对内容、复用和布局 |
| 制作经验 | 1 | 当前清单匹配、原任务采用、启停回退与原制作上下文返回 |
| 批量视觉设置和结果 | 4 | 共享与单图设置焦点、无批准与候选的禁用原因、各图尺寸策略、受控候选明确选用及备份归属 |
| 工作台导航 | 2 | 六功能可达及返回、键盘焦点移动、无业务自动提交 |

以上命令显式限定七个测试文件，使用真实编辑器模块、真实 HTTP 工程服务、临时工程及 `listen(0)`，仅外部图片与聊天返回受控。相关普通 Node 验收使用提升权限避开既知 Windows 沙箱临时存储限制；未启动独立 Codex 环境。五个本轮变更的 JavaScript 模块语法检查通过；合入日志空行尾部空白规范后，`git diff --check f844758` 通过。

## 证据适用范围

本轮共 44 项通过。其余既有证据按 [08 验证](08-scoped-version-sync.md)、[13 验证](13-batch-analysis-production.md) 与 [风格创作模式集成验证](style-creation-mode-integration.md) 保留适用结果；本轮按共享装配影响补验上述范围。

08 和 13 的真实浏览器布局、较小窗口、焦点、键盘与滚动继续由 root 在 `http://127.0.0.1:4325/` 验收，当前不填写 `Resolution: completed`。本轮未启动产品服务或浏览器，未读取真实运行目录中的原请求、队列或凭据，未调用真实图片生成或聊天创建。

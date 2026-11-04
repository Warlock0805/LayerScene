# 固定版本完整回归验证

2026-11-04，代码版本 `13f19f9e2cb2a209a0c6354fbc004dcffe85843b` 的默认 `npm test` 自然结束，退出码 0：584 项通过，失败、取消、跳过及待办均为 0，耗时 `770625.4625 ms`。运行期间没有修改代码，结束后 HEAD 仍为该版本，工作树干净。

该版本包含集成分支 `c5c063edc6025b74887831924c0f3e27eec1dfa8` 的历史备份兼容修复及本次测试夹具修复。此结论不覆盖随后新增的复用装配页面阶段显示修复；后续产品变化须另行关联适用检查。

## 环境与范围

- 工作树：`E:/LayerScene/.scratch/worktrees/workflow-final-regressions`。
- Node.js `v24.22.2`，Python `3.11.3`，Windows；使用普通 Node/Python 测试进程，测试工程与 HTTP 服务独立，HTTP 端口由 `listen(0)` 分配。
- 命令：`npm test`，即仓库既有 `node --test`；没有添加强制退出、跳过、名称筛选或并发限制参数。
- 运行采用平台批准的普通进程权限；没有启动独立 Codex 环境，没有修改产品服务、实际工程、聊天或图片调用。
- 差异检查：`git -c core.whitespace=cr-at-eol diff --check 14114f4 HEAD` 通过；参数与现有测试文件的换行格式一致。

## 失败定位与修复

原固定版本 `34e14e4` 的默认回归为 580 项、571 通过、9 失败。原日志只读保留于 `C:/Users/Administrator/.codex/visualizations/2026/11/03/01a1a013-9919-7d31-a81d-e7c3715b71ca/workflow-ticket20-npm-test-34e14e4.log`。

| 原失败 | 原因及本次修复 | 最终全套证据 |
| --- | --- | --- |
| `reference-planning.test.js` 面板入口 | 独立面板 DOM 替身缺少 `querySelector`，补齐其浏览器查询行为。 | 完整日志第 400 行通过。 |
| `saved-styles.test.js`、`scoped-references.test.js` 清理 | 提交回执后请求的排队状态仍可能异步持久化；夹具通过原请求 GET 等待持久化，检查服务关闭完成后再删除独立临时根目录，Windows 忙碌清理至多重试 5 次、间隔递增基数 100 ms，最终错误仍抛出。 | 完整日志第 420、472 行通过。 |
| `style-versions.test.js` 正式版本、`task-recovery.test.js` 大图片恢复 | 页面替身只按短暂空闲返回，响应头收到后正文解析及工程载入尚未结束；夹具跟踪正文读取，并按可见工程画布与实际恢复入口等待，有界等待失败保留地址和页面提示。 | 完整日志第 502、526 行通过。 |
| `message-roundtrip.test.js` 三项、`request-page.test.js` 断连恢复 | 操作系统偶发分配 Fetch 禁用端口。桥接夹具使用已有 `startTestServer`，兼容异步桥接监听和关闭，沿用禁止端口检查、关闭后重建及 8 次上限，未知监听错误保持原错误。 | 完整日志第 581–583、585 行通过。 |

本次产品行为文件没有为通过上述断言而修改。页面断言、任务归属、预算、交付和持久化预期均保留。

## 红绿与完整检查

| 检查 | 结果 | 原始记录 |
| --- | --- | --- |
| 独立参考面板原检查 | 12 项中 11 通过，1 项稳定复现缺少 `querySelector`。 | [参考面板红色记录](final-regressions/reference-red.log) |
| 其余原失败覆盖文件的修复前检查 | 55 项中 54 通过，1 项复现 `scoped-references` 的 `ENOTEMPTY` 清理失败。其余偶发失败以原固定全套日志为据。 | [修复前定向记录](final-regressions/baseline-targeted-elevated.log) |
| 新增真实 HTTP 延迟正文检查 | 旧夹具返回时编辑器仍隐藏，4 项中 1 失败；该检查只延迟 HTTP 响应正文，仍执行真实编辑器模块与工程 HTTP。 | [页面就绪红色记录](final-regressions/editor-ready-red.log.gz) |
| 原失败覆盖 7 文件及 `test/test-server.test.js` | 71/71 通过，`20152.5958 ms`。 | [定向绿色记录](final-regressions/targeted-green.log) |
| 加入异步桥接端口重选验证后的服务专项 | 5/5 通过，`669.3386 ms`；覆盖关闭完成后重选、原监听错误保留及页面就绪。 | [服务专项记录](final-regressions/server-green.log) |
| 最终固定版默认完整回归 | **584/584 通过**，`770625.4625 ms`，退出码 0。 | [完整原始日志](final-regressions/13f19f9-npm-test.log) |

完整日志中的原九项失败全部通过，新增就绪与异步桥接检查也纳入了完整集。一次早于最后历史锁名补丁的 `a3fe500` 过程回归按主代理要求主动停止，其部分日志在独立工作树输出目录中保留并标注停止，不作为完整回归结论。

71 项定向检查的完整命令：

```text
node --test test/test-server.test.js test/editor/reference-planning.test.js test/editor/saved-styles.test.js test/editor/scoped-references.test.js test/editor/style-versions.test.js test/editor/task-recovery.test.js test/message-roundtrip.test.js test/request-page.test.js
```

追加服务专项命令：`node --test test/test-server.test.js`。完整日志 SHA-256：`270e1a340e80a8c79c6aba199fc368e4ad6c3022bb3c4ef2b60612c7a2801587`。

## 证据边界

页面自动化替代浏览器表面并执行真实编辑器模块与 HTTP，外部图片和宿主返回采用受控边界；完整回归不能替代真实浏览器、实际图片质量及图片工具执行重叠证据。票 20 的真实迁移、A01–A15 关联、随后页面阶段修复及最终审查继续由各自证据记录，本记录不关闭票 20。

# 07：隔离透明回退协议验证

日期：2026-11-07。实现提交：`3b27016`；合入集成 `0957e66` 后的验证版本：`16b2155`。实施工作树：`E:/LayerScene/.scratch/worktrees/upc-07`，分支 `codex/upc-07`，起始基线 `fe804ec`。

## 软件边界

- `src/editor/component-alpha-isolation.js`：全新无历史委派绑定、不可覆盖最小包、完整冻结参数与唯一中间图、原 owner/runId、专用返回保存、原对象规范指纹与原 JSON/PNG 摘要、接收核验。
- `src/editor/component-generation.js`：新图片协议的 alpha 许可前校验，原锁及暂停核对，一次开始、原 owner 接收、保存受阻与 unknown、合法新执行者重试、迟到保全和原事务恢复。新 attempt 保存 `alphaProtocol`，历史已在途的未标记 alpha 保留原冻结接收方式。
- `src/editor/component-phase-limits.js`、`reference-planning.js` 与 `component-skill.py`：批准的可选逐件阶段上限进入同一原契约，同时受原总上限约束；历史缺省保持。受控 `direct:1/solid:1/alpha:2` 在 solid 不合格时只用两次原预留结束，不能继续第二次 solid 或进入 alpha。
- `docs/component-alpha-isolation.md`：主协调者代建、限定包交接、专用保存与短回执、原 owner 接收审核和阶段上限协议。

## TDD 证据

公开 seam 由主代理确认：隔离协议的准备、冻结、开始、保存和接收；通过工程生成公开接口验证原阶段上限与 attempt 状态。

| 行为 | 红灯 | 绿灯 |
| --- | --- | --- |
| 最小冻结包与实际委派归属 | 独立模块未实现，公开导入失败 | 委派缺失、错执行者、重复身份拒绝；合法 `task_name` 与 `agent_id` 结构绑定后可冻结 |
| 同次完整对象与 PNG 双摘要 | 接收公开接口未实现 | 正确原对象与原 PNG 接收；错 owner、被改对象与冲突文件拒绝 |
| 专用执行者只保存自身返回 | 保存入口未实现；被改保存路径可写到冻结位置之外 | 保存入口限制该 attempt 的三份原返回文件，幂等恢复同内容，拒绝越界与覆盖 |
| 原批准更小阶段上限 | 实际原契约为默认 `2/3/3`，与批准 `1/1/2` 不符 | 原契约冻结 `1/1/2`，solid 失败停止，预留仍为 2 |
| 新 alpha 不接受隔离布尔声明 | 无实际委派的 advance 未被拒绝 | 许可消费前拒绝；随后唯一包、原锁、开始与接收链通过 |
| 断连恢复同一 alpha 包 | 原预留已成功但外层断连后恢复缺少隔离包 | 从原 operation 恢复同 attempt 和包，`dispatchGranted:false`，余额不重置 |
| 历史在途接收兼容 | 旧 alpha 被新包门禁拒绝 | 原冻结接收及交付继续，保留原次数与历史输入 |

受控工程链还验证：重复 advance 不再次授予许可；重复 alpha 开始被拒绝；保存失败只补存同一对象；alpha 质量失败后使用全新执行者和新 attempt，复用同一合格 solid；旧 alpha 迟到只保全，不覆盖当前 attempt；未知调用跨重开不重派；原图级 owner 保持。

## 回归结果

1. `node --test test/editor/component-alpha-isolation.test.js test/editor/component-generation.test.js test/editor/component-image-coordination.test.js test/editor/component-skill-resume.test.js test/editor/reference-planning.test.js`：96 项，95 通过，1 项为原制作入口测试仍断言旧文案“页面布局合格”，实际产品已为“整屏布局合格”。该命令读取测试文件时保留旧断言。
2. 两处断言同步当前产品文案后，`node --test --test-name-pattern='统一制作入口串联' test/editor/component-generation.test.js`：1/1 通过；合入最新集成后再次 1/1 通过。产品文案和流程没有为此改变。
3. `node --test --test-name-pattern='合格solid原样冻结|原alpha预留成功|图片级alpha在许可' test/editor/component-generation.test.js`：3/3 通过。独立 alpha 模块最终复验：3/3 通过。
4. 合入最新集成后，`node --test test/editor/component-alpha-isolation.test.js test/editor/unstarted-batch-retirement.test.js`：35/35 通过，覆盖集成的永久停止与原执行权保护。
5. 相关 JS 语法检查、Python AST 解析和 `git diff --check` 通过。

以上使用临时工程、受控图片对象及观察记录；独立 HTTP 测试仅使用 `listen(0)`，没有启动产品服务或打开浏览器。初次临时工程检查遇到 Windows 文件写入权限限制后，按平台正常审批执行同一测试，未启动或修改独立 Codex 环境。

## 真实验收边界

本次软件实施的实际图片工具调用为 0，没有创建真实运行图片 owner，没有改动产品运行工程、原奖励任务、原图片调用账本或专项样本预算。主代理登记的真实 teal direct 证据属于任务 03，保留其原归属。

任务 07 的实际 alpha 验收尚待：在原已批准专项中实际出现 direct 质量失败且 solid 合格后，由全新执行者执行真实 alpha，保全同次原返回、原 PNG 和真实视觉审核，再由原 owner 完成交付与工程回流。专项继续遵守原质量事实、额度和停止条件；任务 07 保持开放。

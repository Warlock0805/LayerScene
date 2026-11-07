# 连续分析提交前核验与原身份恢复

日期：2026-11-07。实施范围：`continuous-creation.js`、桥提交前边界及对应公开行为测试。交付前同步集成 `1fdbfe5`。

## 行为

桥在创建原请求记录、分配回写凭据和调用 transport 之前，对目标解析、输入准备、准备结果核验的实际异常登记进程内可信标记。该标记来自 WeakMap 中的原错误对象，HTTP 字段或普通错误上的 `delivery`、`submissionFailure` 属性不能替代它。

连续分析将此类明确未派发的拒绝保存为 `blocked_before_dispatch`，保留原请求 ID、阶段、拒绝时间、输入摘要与冻结提交输入。宿主诊断完成后，重新采用同一分析范围会再次走原桥门禁，使用同一 ID 和冻结输入；桥的既有去重继续生效。并发、服务冷重开、原结果回写和后续再次采用均不新增分析身份或重复派发。诊断仍未通过时保持拒绝及零派发。

没有可信标记的异常继续为 `unknown`。即使桥镜像缺失，也不会自动重提；同页未决未知记录还会阻止通过修改要求创建新身份。记录创建后的错误不能取得提交前拒绝证明。

既有 `reserved` 原登记的恢复路径保持。补丁前已经保存的 unknown 不自动回填证明；具体历史事件须由原协调者独立核对原始前置拒绝和原桥事实，再决定是否通过既有请求入口沿原 ID 接续，接收未知仍保持原记录。本实施者没有操作正式 violet 请求或其回写。

## 红绿验证

公开 HTTP 红测：受控宿主 `verifyPreparedRequest` 拒绝本次资料读取，原连续分析已持久保存而桥尚无请求记录。修改前为 `unknown !== blocked_before_dispatch`；修改后同一 ID 在诊断后只派发一次，并发和冷重开幂等，原结果正常应用。

未知保护红测：缺少桥镜像的原 unknown 在修改要求时会触发新提交。修改后明确拒绝新身份，并保留原记录。外部自报拒绝字段也不能取得可信预检标记。

桥边界验证分别覆盖 `resolve-target`、`prepare-request`、`verify-prepared-request`；记录创建后的异常保持无可信预检证明。

```text
node --test test/editor/continuous-creation.test.js test/editor/continuous-workbench.test.js test/editor/continuous-reuse.test.js test/bridge-resume.test.js
tests 76 / pass 76 / fail 0
```

完整输出见 [02-analysis-preflight-recovery-tests.txt](02-analysis-preflight-recovery-tests.txt)。初轮日志保存在 [02-analysis-preflight-recovery-initial-tests.txt](02-analysis-preflight-recovery-initial-tests.txt)：75/76，唯一失败为旧测试仍期望“页面布局合格”，实际既有 UI 文案为“整屏布局合格”；按 root 确认同步两处测试断言后通过，产品文案保持。

同步集成后，合法拒绝阶段及时间的持久记录校验、原 ID 恢复、unknown 保护和桥可信边界专项 3/3 通过，输出见 [02-analysis-preflight-recovery-synced-tests.txt](02-analysis-preflight-recovery-synced-tests.txt)。`git diff --check` 通过，冻结 `resources/` 没有改动。所有测试使用临时工程和随机测试端口，图片调用 0。

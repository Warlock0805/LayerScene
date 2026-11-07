# 已完成任务的恢复历史展示

日期：2026-11-07。范围：`public/editor/task-recovery.js` 与完整原候选恢复链的 UI 验证。

任务进入 `completed`、`closed`、`failed` 或 `stopped` 终态后，任务中心按当前结果展示状态，原恢复核对、账本核对动作和问题、协调及制作投递状态放入默认折叠的“原请求与恢复依据”。这些记录明确标为历史，持久化原始数据保持。进行中任务继续显示当前恢复提示与操作入口。

## 验证

原测试完整经过候选保全、已过期原锁核对、同 owner 官方 resume、原候选审核、旧版本交付和 owner 释放。公开摘要已为 `completed / view_result` 时，修改前 UI 红测仍在默认可见内容中发现：

```text
原成果已保存 … 原锁已过期，等待同一 owner 使用官方恢复后审核。
```

修改后，同一测试通过：默认内容按已保存成果展示；历史记录可以展开查看；继续按钮不出现；返回画布有效；公开摘要中的 `continuation` 与修改前原始记录逐值一致。

```text
node --test --test-name-pattern="已替换的原候选经completed" test/editor/task-continuation.test.js
tests 1 / pass 1 / fail 0

node --test --test-name-pattern="任务中心一次继续展示" test/editor/task-continuation.test.js
tests 1 / pass 1 / fail 0

node --test test/editor/task-recovery.test.js
tests 23 / pass 23 / fail 0
```

完整任务中心回归输出见 [05-completed-recovery-ui-tests.txt](05-completed-recovery-ui-tests.txt)。验证使用临时工程、随机测试端口及真实编辑器模块；正式工程、原 PNG、产品服务与正式浏览器由 root 保持。本次图片调用 0，冻结 `resources/` 没有改动。

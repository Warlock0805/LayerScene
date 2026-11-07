# 原恢复核验的安全续窗

日期：2026-11-07。范围：`task-continuation.js` 的原核验挑战、原 callback 回执与队列协议提示。图片调用为 0，使用临时工程、受控时间和 `listen(0)`。

## 恢复行为

同一次“继续”的 `operationId` 保持不变。有效挑战重复读取保持幂等；未发放接续授权且挑战过期或连接代次改变时，服务重新冻结当前核验时间窗、连接代次与新摘要，并记录核验轮次和旧摘要。

原 request、task、owner、runId、attempt、冻结输入、批准和工作流必须一致，原 callback 认证完整且范围未暂停。续窗不调用 `continueCoordination`，不再投递业务或核对信封，不增加图片许可。旧摘要失效；原生核验器继续只接受新窗口内的实际工具事件。

任务中心原 `continue-task` 可直接返回新挑战。正在执行的原协调者通过原 callback 提交已过期核验时，服务返回 `application.reverificationRequired:true`、`resumeGranted:false` 和 `application.continuation.challenge`。协调者据此实际重新核对原执行者，再沿原 callback 提交；已有工具记录不能沿用。

`ownerContinuationGrantedAt` 一旦持久保存，接收未知、有效期结束、暂停与冷重开均不产生第二次授予。暂停或其他阻塞状态的保存继续保留该记录。核验或账本检查期间超过有效期也不能发放接续授权。

## 红绿证据

公开 HTTP 测试位于 `test/editor/task-continuation.test.js`，队列协议测试位于 `test/task-recovery-queue.test.js`。

| 用例 | 修改前红测 | 修改后 |
| --- | --- | --- |
| 过期未授权的原挑战续窗 | 新旧 digest 相同，`notStrictEqual` 失败 | 同 operation、新 digest、并发只一轮、冷重开幂等、新证明后唯一授权 |
| 原 callback 直接重核 | 返回 409，预期 200 的新挑战回执 | 返回新挑战及 `reverificationRequired`，旧摘要拒绝，尚无授权 |
| 核验期间跨过有效期 | 返回 200，预期 409 | 保留未授权状态 |
| 队列重新核验说明 | 缺少 `reverificationRequired` | 消费直接回执中的新挑战后实际重新核对 |

同时验证：连接代次变化后原证明不获授权；已发放授权在发送未知、过期、暂停与冷重开后不重授；暂停和冻结输入冲突阻止续窗。新增五项 HTTP 安全测试及队列测试均通过。

完整恢复回归命令与原始输出保存在 [05-reverification-tests.txt](05-reverification-tests.txt)：

```text
node --test test/editor/task-recovery-native.test.js test/editor/task-continuation.test.js test/editor/task-recovery.test.js test/editor/generation-recovery-http.test.js test/task-recovery-queue.test.js
tests 66 / pass 66 / fail 0
```

交付前同步集成 `00e4448efb95f3ac2d13c38e1488f42501a71cbe`，同步后六项专项再次通过，输出见 [05-reverification-synced-tests.txt](05-reverification-synced-tests.txt)。`git diff --check` 通过，冻结 `resources/` 没有本轮改动。

客户端连接测试使用临时工程内的独立连接配置目录和受控程序身份，不读取或修改用户客户端连接设置。正式工程、产品服务、原图级账本、原 PNG 和原 callback 均未由本实施者操作。

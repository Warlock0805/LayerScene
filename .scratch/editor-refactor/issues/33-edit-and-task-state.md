# 33: 编辑冲突与任务状态保护

**What to build:** 并发编辑和任务状态变化时，保留本地输入、最新保存内容以及在途结果的归属。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 15–17、34–37、42、43

- [x] 拖拽期间由另一窗口修改同一对象并保存。核对冲突提示、最新值和本地操作，取消或重试后重开，未编辑字段保留最新值。
- [x] 等待派发时尝试删除及重做删除，核对阻止原因与原任务定位。解除占用后重新判断，迟到回执仍按原请求处理。
- [x] 模拟无法关联有效请求的执行者消息，核对提示、任务状态、用量与结果归属，其他请求进度保持独立。
- [x] 换图遇到冲突后分别取消、重试与切换目标。核对旧冲突状态和临时选择的清理，重开仅目标实例采用已确认的素材版本。

## Comments

### 2026-12-14 隔离工程验收

- `76bd241a` 在拖动中通过独立 HTTP 请求修改并保存同一图层的坐标和宽度。旧窗口收到冲突，取消后重开仍读到最新保存值。重新核对并应用横向移动后，纵坐标和宽度保留并发提交的修改。多选删除同样须先核对新修订。
- 六次并发换图返回一次成功、五次修订冲突，素材目录仅新增成功版本的 PNG。取消冲突、切换实例后重新选择图片，核对预览并确认，重开后仅目标实例更换。原选版本已移除时须先重选。
- 受控九图批次在两名额占满时完成本地登记。删除预览能定位并聚焦对应工程任务。直接删除和重做均返回 409 并标出原请求。停止批次后可继续重做。
- `cead4260` 与 `21cc44d7` 覆盖回合时间无效、回合缺失、执行者委派消息仍在和相似标记属于其他执行的情况。原执行有历史证据时保留占用，确认时重新核验。并发查看共享正在进行的查询。迟到回执、其他请求及原用量按原执行分别核对。

合并集成改动后在 `8862aa33` 复验八项重点场景，全部通过。占用与本机身份 72 项通过。分层、历史、删除串行回归通过 77 项，另两项按历史内存测试要求分别启用并通过。换图撤销范围滚动后堆占用减少 15.9 MiB。九图测试使用受控交接与临时工程。

```powershell
node --test --test-concurrency=1 test/editor/image-occupancy.test.js test/editor/local-codex-identity.test.js
node --test --test-concurrency=1 test/editor/image-version-layered.test.js test/editor/layers-and-history.test.js test/editor/page-deletion.test.js test/editor/batch-resource-deletion.test.js
node --test --test-concurrency=1 --test-name-pattern='工程分层旧窗口|工程分层换图冲突|工程分层并发更换|九图等待名额时保护|并发查看同一占用|提交时重新核对原主聊天' test/editor/image-version-layered.test.js test/editor/current-session.test.js test/editor/image-occupancy.test.js
$env:LAYERSCENE_IMAGE_VERSION_PERF='history'
node --expose-gc --test --test-name-pattern="换图超出撤销范围" test/editor/image-version-layered.test.js
node --expose-gc --test --test-name-pattern="4K 多界面连续调整" test/editor/layers-and-history.test.js
```

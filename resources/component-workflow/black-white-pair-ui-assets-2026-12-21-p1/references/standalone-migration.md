# 验收迁移与未派发恢复

这些入口只处理明确指定的图，不自动发现或迁移生产批次。调用前确认唯一写入者已在无在途本地事务的边界；保全已返回对象，未知调用保留未知。全局 skill 更新不授予接管主线程锁的权利。

## 验收迁移

execution_ops.py 与 local_runner.py 均提供 plan-acceptance、adopt-acceptance、review-standalone。全部请求绑定运行器的 output；命令行 execution_ops 请求另含 output。

1. plan-acceptance：只读。可传 archive_paths 显式文件绑定数组；返回原契约摘要、完整 scope、正式件/候选/指定归档、旧 verdict/composition、缺件与预留数。不会移动、删除、恢复或重新生成任何文件。
2. adopt-acceptance：传 contract_sha256、原样 scope、authorization={path,sha256} 和当前 owner/run_id/fencing_token。authorization 是已经存在的真实用户授权记录；文件哈希证明引用未变，不替代用户授权本身。只新增本图验收版本文件，旧账本/契约/锁归属/生成次数/原 PNG 不变。完全相同请求可幂等返回；不会重置已有复核。
3. review-standalone：按 qualification 的事件字段提交实际单件观察，使用最新 previous_sha256。旧充分证据可引用，不要求再做区域组合；旧观察不充分的部分必须补看。恢复归档或撤回成品属另一事务，迁移不执行。

已采用新版本的旧身份在当前 saved 候选审核时，可提交 schema=standalone-policy-review-v1、standalone_review（上述单件事件，artifact_sha256 绑定候选）及 output。solid/single 的内容审核不需要三项透明检查，direct/alpha 需要。所有 checks 都实际通过才可提交，程序补齐固定 content 字段；新阶段仍使用原冻结输入。已 reviewed 的事务恢复必须沿用相同记录，不覆盖既有审核。

旧 composition 历史只保留，不改写；迁移记录绑定旧历史摘要，迁移后旧记录另有改变会要求核对，不静默忽略新失败。比较优化前后须用同一验收版本重新计算基线，规则调整释放的合格件单列，不能当成模型成功率提升。

## 已知未派发转阻塞

block-undispatched 仅将当前 call_reserved 转为 blocked_needs_user，使其他独立组件可继续。传 component_id、phase、attempt_id、evidence={path,sha256} 及当前锁身份。已有返回、候选、外部执行者仍活跃、未知是否派发或摘要不符均不得使用。

证据 JSON schema=undispatched-observation-v1，包含 output、component_id、phase、attempt_id、contract_sha256、input_sha256、dispatch_state=not_started、executor_stopped=true、executor、具体 reason、tool_evidence={path,sha256}。执行者记录必须能核对未调用和结束事实，不能由预留年龄、许可文件缺失或本地没找到 PNG 推断。自动校验仅核对绑定与结构，不认证外部平台调用数；回执 actual_calls 保持 null。

事务保留预留、许可文件、计数、冻结输入和全部历史；不退款、不重排、不取消后端调用、不生成第二份许可。没有足够证据时仍走原未知调用核对/阻塞流程。普通通用写入不能伪造这条状态跃迁。已过期锁先按 workflow_ops 的官方恢复规则处理，不能改时间或绕过 fencing。

# 工程主聊天规格审查

审查版本：`f94054323d6f7f462a942920f50f12ee4fe85a72...efb46c086121d567cfbe7f05afdd179d54454590`，已包含最终恢复增量与完整提交清单。

1. **[P1] 独立副本重复占用宿主容量。** 规格 `spec.md:132`：“独立备份的执行权隔离”；`:98`：“共同核对实际宿主资源”。`src/editor/host-image-capacity.js:27-36` 将副本保留的历史 owner、inFlight 与原工程一起计数。公开复现：一张图开始后备份并导入独立副本，相同 imageId 计为两个 running，available=0；副本快照不会随原任务完成更新，后续设计和制作持续阻塞。建议按 portableRecovery 排除历史执行记录，保留副本新任务的实际占用。

2. **[P2] 未调用的旧方向持续占位。** 规格 `spec.md:142`：“未受影响任务继续”。`src/editor/direction-replacement.js:43-46` 只保存替换；图级结束依赖 `src/editor/server.js:166-169` 后续 callback。图片协调者实际开始、初始化但尚无任何调用许可时，整图替换成功仍留下 running 和未结束区间（`src/editor/host-image-capacity.js:30-32`）；重复两次可堵满容量。建议替换事务核对无在途、无待审返回后完成原图收尾并唤醒独立任务。

3. **[P2] 已替换候选无法恢复过期原锁完成审核。** 任务 `issues/09-direction-replacement.md:17`：“已发出的调用照实接收、保存并审核到原 attempt 与原版本”。`src/editor/task-continuation.js:80-81` 拒绝已替换候选的锁恢复，`src/editor/component-generation.js:401` 又统一阻止 resume。公开复现：accept-return 后替换方向、原锁过期、冷重开，受控 completed 核验成功仍 resumeGranted=false，候选永久停在 saved_pending_review。建议允许同 owner、同候选的受限官方锁恢复，继续禁止新生成。

复现：`evidence/review-spec-capacity.test.mjs` 两项及 `evidence/review-spec-replaced-candidate.test.mjs` 一项，最终版本均按预期失败；仅使用独立临时工程、随机端口和受控外部边界，图片调用为 0。前两项日志见 `evidence/review-spec-capacity-efb46c0.log`。

未发现可确认的额外范围扩张。已明确开放的真实宿主、alpha、并发及在途组合验收保持原状态，不计作实现缺陷。

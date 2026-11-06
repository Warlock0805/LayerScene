# 正式制作范围与页级首放契约验证

源码与测试快照：批量及共享正式风格夹具 `6a85097`；连续制作、复用、页级收尾与任务恢复夹具 `e7d74d3`；页级首放消息与文档契约 `3a9b8fc`。产品的范围审阅、执行身份、目标版本和人工编辑门禁保持。

## 范围审阅输入

确定性夹具在原正式确认步骤提交覆盖、六项保留和原文字底板依赖。完整成员范围使用 `full`；所选子集或仍有待观察成员的范围使用 `partial`，保持相应未完成状态。共享正式风格夹具的原装配确认也显式提交这些要求。

统一制作入口的 UI 用例明确选择完整覆盖与文字底板。完成后记录原请求集合，再核对重复打开保持同一集合，并独立核对组件制作请求仍为一条；原页级收尾继续作为独立请求存在。

| 运行命令 | 结果 | 原始记录 |
| --- | --- | --- |
| `node --test --test-force-exit --test-name-pattern="正式路由全复用批量\|正式路由混合新增批量\|批量本地复用拒绝失效原图\|批量制作草稿返回冻结\|正式批量制作HTTP必须" test/editor/batch-local-qualified.test.js test/editor/batch-readiness.test.js` | 5/5，退出 0，9934.3973 ms | [批量运行](review-fixtures-batch.log) |
| `node --test --test-force-exit test/editor/continuous-creation.test.js test/editor/continuous-reuse.test.js test/editor/page-closeout.test.js` | 39/39，退出 0，26341.1655 ms | [连续制作与收尾](review-fixtures-continuous.log) |
| `node --test --test-force-exit --test-name-pattern="一次批次业务确认冻结\|原批次两个成员\|多界面组件状态在画布\|多成员原草稿通过" test/editor/component-production-workflow.test.js test/editor/task-recovery.test.js` | 4/4，退出 0，9456.0462 ms | [协调与恢复](review-fixtures-coordination.log) |
| `node --test --test-force-exit --test-name-pattern="统一制作入口串联原批准" test/editor/component-generation.test.js` | 1/1，退出 0，16017.6626 ms | [制作入口链路](review-fixtures-generation.log) |

## 页级首放消息契约

`page-closeout` 消息明确原组件制作职责、`result.pageCloseout` 的原图身份与页面摘要、布局/审核/缺口三类回写，以及具体成员版本、目标快照和独立文字关联。原批准与原装配记录明确为新页首次放置的具体合格版本，在当前没有对应实例时显式提供 `restoreMissing:true`；已有人工撤销仍须另有明确恢复授权。无法判断时保留缺口并核对原记录。

`docs/scene-assembly.md` 同步解释这一现有字段语义。原装配应用和权限实现保持。消息契约测试经真实受控队列进程验证，原组件协调与制作接续继续使用原请求。

```powershell
node --test --test-force-exit test/local-callback-queue.test.js test/component-resume-queue.test.js
```

结果：3/3，退出状态 0，557.2966 ms；[完整运行记录](review-closeout-contract.log)。

上述运行使用独立临时测试服务、已知 PNG 和受控外部宿主。真实宿主回写、图片质量及完整套件结论由各自原始验收记录单独说明。

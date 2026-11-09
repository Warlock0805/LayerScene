# 两次原制作后的单次透明续作软件验证

## 范围

测试边界为已批准公开工程服务、HTTP、真实编辑器模块和原Python工作流事务；外部图片与宿主使用受控替身。产品服务、真实宿主与图片由主代理验收。

## 逐片红绿

每片先运行对应测试，再完成该片实现；没有预先批量编写全部测试。

| 片段 | 可核对的红 | 可核对的绿 |
| --- | --- | --- |
| 原两次历史公开方案 | 新HTTP入口404，1项失败 | 原两次返回、唯一solid审核、预算2+1=3与历史保持，1/1通过。 |
| 独立批准与并发请求 | 新入口返回旧approval schema，1项失败 | 新schema、独立kind、重复批准及并发唯一request/task，1/1通过。 |
| 唯一fresh alpha及失败终结 | 新kind落入原solid后继阶段预算而409，1项失败 | 独立alpha1、原solid、完整参数、拒绝旧owner、质量失败无重试，1/1通过。 |
| 保存恢复与合格补根 | 交付解析未识别新批准，原根qualified为0，1项失败 | 初始保存中断同身份、return-blocked同次补存、暂停延后、合格补根与冷重开，1/1通过；追加明确装配、独立文字及正式导出亦通过。 |
| 正式编辑器入口 | 根solid结束记录没有审阅入口，1项失败 | 审阅2/2与谱系3、明确批准后task仍为1、单独开始后task为2、返回画布，1/1通过。 |
| 完整历史与停止保护 | 篡改原direct接收摘要仍返回200，1项失败 | 逐次原返回/审核与权威账本一致，13种状态和归属变化、源图/清单及完整返回字节变化均拒绝，1/1通过。 |
| 冻结方案与预算 | 批准后修改historicalBudgets仍允许开始200，1项失败 | 批准与开始前重新核对完整方案摘要，漂移409且零新投递，1/1通过。 |

原根方向替换后的迟到合格alpha保全、合法恢复和冷重开保持画布，独立测试1/1通过。原材料逐文件摘要与独立PNG字节核对均沿公开结果执行。

原冻结账本在总额度耗尽时保留next alpha/not_initialized与can_finish=false；服务任务及图片级回执已经failed与workflowEnded。新检查按该真实状态只读核验，不更改原契约。

## 相关回归

执行：`node --test --test-concurrency=3`，文件范围为`component-solid-alpha-single`、`component-alpha-single`及其UI/workflow、`component-alpha-intermediate`及其UI/workflow、`component-fallback-successor`、`component-successor-workflow`、`component-alpha-isolation`、`component-production-workflow`、`component-execution`及`bundled-workflow`的测试。

固定软件提交`136821ba6e30758a5cd420bed17c2d97949bcc66`的最终汇总：121项，119通过、2失败，1313155ms；新增文件8/8通过。完整失败段与汇总见[原始失败记录](01-regression-failures.log)。首次运行的其余通过输出保留在执行会话9258；此文件不补造未持久化的完整stdout。

定向原样复跑两项：1通过、1失败。批次确认本次通过，首次500的底层原因仍未复现，不能据复跑通过推断为瞬态。首次可见响应为bridge的`本地服务暂时无法处理请求。`，没有额外底层异常信息。

暂停测试在当前实现稳定失败：qualified为0，taskContract、taskAttempt及versionContract均为null，deliveredVersionId存在。以同一普通Node进程的只读module hook加载集成基线`d3ca38f64f4dc1425e900807996f255d9d12c124`的src/test-support源码，仍为同一0≠1；基线两项结果1通过、1失败。见[当前诊断](01-production-current-diagnostic.log)、[基线诊断](01-production-baseline-diagnostic.log)及[只读诊断加载器](production-diagnostic-loader.mjs)。该加载器只用于隔离测试的内存探针，没有修改产品源码，也没有建立独立Codex环境。

基线`deliveredComponentVersion`要求真实contract及attempt；旧暂停测试使用controlledDelivery替身跳过原工作流，因此虽有版本却不能作为权威合格交付。合法修复应使此公开HTTP测试完成原Python事务的初始化、许可、原返回与实际审核替身，再完成暂停后的交付；可复用同文件221行起的真实事务测试形状。保持真实交付证据要求，由主代理安排同一全新修复者处理。

## 集成与独立复核

实施前基于b94019b创建独立工作树；交付前已同步d3ca38f、d3eceef及4081106，中文实现提交与同步提交均经过项目提交钩子。当前产品源码保持固定136821b。独立首次审查及后续结论见[审查记录](01-review-initial.md)。

补充静态检查指出旧fallback入口只检查自身批准，存在同scope不同原批准的反向互斥疑点。主代理已通知：同一全新修复者经正常HTTP双root复现，独立Spec确认P2；其回归与修复证据在主代理后续整合中承接。本次121项没有该补充场景，不能用119通过覆盖该缺口。

## 真实验收边界

上述结果仅证明受控软件行为。实际Codex宿主、正式浏览器、真实唯一alpha与实际单件质量、原奖励页面完整交付由主代理追加；此处不作真实图片合格或业务任务06完成声明。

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

最终汇总待本次完整回归结果。

## 真实验收边界

上述结果仅证明受控软件行为。实际Codex宿主、正式浏览器、真实唯一alpha与实际单件质量、原奖励页面完整交付由主代理追加；此处不作真实图片合格或业务任务06完成声明。

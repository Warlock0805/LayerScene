# 组件制作、复用与装配验证

实现提交：`93f4697`。任务 12 组合基线 `43d48af2df7cf699444a142d0644d64168db8331` 通过 `cef80e2` 合入；完成前又通过 `8f0271d` 合入任务 15 集成 `0544022c309dd249ab0e0a17931e38eee5c765a4`。

## 当前操作链路

唯一导航“组件制作”先打开制作记录与运行依赖，再载入同一清单的制作审阅。用户在 `continuous-production-review` 审阅实际成员、具体合格版本复用、新增件逐件额度、原路线和停止条件，通过 `continuous-create` 明确执行。

制作沿既有 `continuous-create`、随附组件工作流、原批准与原请求进入单件审核及入库。制作记录由装配状态轮询通知同一记录视图更新；相同任务状态保持现有输入与展开状态。任务中心定位原请求时，只读显示该原任务及其装配记录。

装配区消费当前清单的批次，保留暂停后续提交、采用实际登记布局和布局审核。布局源图、具体版本、普通文字归属及页面摘要继续由既有 HTTP 应用服务验证。保存新的清单后，正常制作视图独立审阅该清单，历史请求仍可从任务中心定位。

## 红绿证据

验证边界按已确认的 tdd 约定：真实编辑器模块 → 真实 HTTP 工程服务 → 可见反馈、工程状态和原始交付文件。临时服务器使用 `listen(0)`，外部聊天与图片返回受控；组件工作流审核使用随工具交付的实际运行库。

| 切片 | 红 | 绿 |
| --- | --- | --- |
| 同一成员预算执行 | [06-red.log](06-red.log)：实际制作根仍有第二套确认表单 | [06-green-first.log](06-green-first.log)：逐件额度、停止条件、批准保存、返回焦点与重开通过 |
| 原批准、工作流审核与布局 | [06-workflow-red.log](06-workflow-red.log)：审核交付后制作记录视图未更新 | [06-workflow-final.log](06-workflow-final.log)：实际工作流审核入库、原批准复用、回写认证、布局采用、普通文字、保存重开与原字节通过 |
| 具体原版复用与清单布局 | [06-reuse-red.log](06-reuse-red.log)：新清单仍显示旧清单布局合格 | [06-reuse-green.log](06-reuse-green.log)：零调用复用、普通文字、冷重开及新清单布局隔离通过 |
| 当前页面制作记录 | [06-page-scope-red.log](06-page-scope-red.log)：目标页面混入其他页面记录 | [06-page-scope-green.log](06-page-scope-green.log)：正常制作记录按页面与当前界面版本隔离 |

## 回归结果

- [06-regression-green.log](06-regression-green.log)：9 个相关测试文件，124/124 通过。覆盖清单修订和选择、逐件预算、独立失败、原工作流依赖、复用质量门槛、装配归属和页面摘要、迟到返回隔离、画布返回、原任务只读与恢复保存。
- [06-workflow-final.log](06-workflow-final.log)：实际工作流审核和只读账本专项，2/2 通过。合格背景沿实际领取次数显示零剩余额度，保留原账本核对记录。
- [06-integrated-green.log](06-integrated-green.log)：合入任务 12 后，制作、复用、只读任务、批量创作和统一工作台 7 文件组合 91/91 通过。
- [06-final-integration.log](06-final-integration.log)：合入任务 15 后，组件制作、统一工作台、任务中心与只读制作记录 4 文件组合 65/65 通过。
- [06-regression.log](06-regression.log) 记录首次 123/124：一项行为通过后在清理临时工程时遇到 `ENOTEMPTY`。夹具关闭服务后等待已开始的装配、候选操作与保存完成，随后取得上述 124/124 结果。
- [06-integrated-first.log](06-integrated-first.log) 与 [06-integrated-drain.log](06-integrated-drain.log) 记录批量视觉保存失败恢复场景在清理临时工程时遇到 `ENOTEMPTY`。夹具关闭服务后等待已开始的领域操作与保存，并对临时目录的 Windows 短暂清理占用进行有界重试；[06-batch-cleanup-green.log](06-batch-cleanup-green.log) 的该场景及上述 91 项组合均通过。
- [06-broad-partial.log](06-broad-partial.log) 是中止的宽范围诊断，未完成全套。未改动的历史引擎测试改由上述必要范围和实际工作流专项覆盖；该日志不作为全套通过依据。

## 后续接入接口

- `planningPanel.openProduction(options)`、`closeProduction()`、`listState()` 保持 03 的同一清单与草稿契约；制作字段和成员选择仍在同一模块维护，13 可通过该接口定位单页清单制作审阅。
- `initComponentGeneration` 保留 `open({taskId,requestId})`、`close()`、`refresh()`，新增 `observe()`：只根据已接收的工程快照更新可见记录，不提交业务和恢复核对。普通记录按当前页面、当前界面版本显示；原任务定位沿原身份只读显示。
- `initSceneAssembly` 新增可选 `onState()`，在读取并接收工程快照后通知制作记录视图。实际装配继续调用既有 `assembly-state`、`advance-assembly`、`apply-assembly` 和 `review-assembly`；其中 `advance-assembly` 在本面板仅用于明确暂停。
- `app.js` 的必要装配只有该状态通知；打开顺序保持 `singleGenerationPanel.open()` → `planningPanel.openProduction()` → `assemblyPanel.open()`。服务静态路由与模块装载顺序保持现有实现。


## root 实际产品界面

基于fd886da，固定4325地址，独立验收副本、1024×768：唯一制作界面显示清单前置条件、只读制作记录及装配审核；缺少清单时不出现第二套制作提交，依赖和未完成原因可辨。首次焦点在可见返回画布，Escape返回制作导航。非空实际批准、原工作流审核、零调用复用和装配重开由上文受控外部返回的真实UI/HTTP测试证明，浏览器未发起真实外部任务。

[制作界面](screenshots/06-production-1024.png)

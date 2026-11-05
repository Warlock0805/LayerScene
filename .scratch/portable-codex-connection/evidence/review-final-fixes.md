# 草稿恢复、绑定发布与原请求保护验证

## 适用范围

修复源码提交：`0071aad`、`f434a9d`、`3e0d919`、`445783f`。最终恢复分类与原请求核对界面的交接基线：`445783f744c4bd438125d38a9e1e72558356c928`，包含集成基线 `e7f2517`。

验证使用真实编辑器界面模块、临时 HTTP 服务与独立工程持久文件。测试服务使用 `listen(0)`；外部 Codex 返回只在既定宿主/投递边界受控替代。没有启动产品服务、独立 Codex、真实聊天、真实消息或图片调用。

## 修复与独立预期

| 范围 | 实际行为与保护 | 验证 |
| --- | --- | --- |
| 草稿异步恢复 | 继续、确认、开始与结果核对冻结工程、页面及界面代次。离开面板、切页、回首页或换工程使原等待失效并隐藏恢复条；晚到结果继续属于原草稿和原请求。 | 确认等待切到 B 后保留 B 的输入与面板；A 草稿仍可回 A 单独审阅。开始等待离开时原请求仅派发一次，B 不接收 A 的结果提示。继续等待离开后旧审阅不替换当前列表。 |
| 工程绑定代次 | 管理结果保存原证据后，发布前及工程原子替换的同步窗口均核对冻结的工程绑定代次和本机连接代次。 | 同 Codex 项目更换规划绑定后，旧代次 `threads.inspect` 返回 409；新规划绑定保持，编辑空槽保持，原结果可核对且不重发。其他持续界面准备不因角色绑定增加而改变工程绑定代次。 |
| 本地合格素材复用 | 服务依据当前真实成员、具体素材版本及 `checkedQualifiedVersion` 的原图摘要/交付审核证据判定全复用。批量服务的同一权威判定用于草稿预检、正式执行及前端准备提示；实际本地装配继续执行，新增外部工作保留连接、身份、角色与能力门禁。 | 无绑定的正式路由下，`continuous-create`、`style-page-create` 及多页 `batch-components/advance` 的全复用零预算草稿完成本地批次及装配；原批准、任务和外部投递数量不增。混合新增成员仍在登记前 409；原图摘要失效、核对期间页面变化同样拒绝。客户端预算 0 与自报 `members` 不构成免预检依据。 |
| 原功能返回 | 利用草稿原路径、原输入与原范围恢复具体业务入口。整套规划返回原要求；批量视觉返回原批次总览；整体外观返回原 `proposalId`；批量组件返回原 `reviewId` 与成员选择。 | 较新提案与较新单项总览存在时，仍恢复原图片范围、要求、逐件及总预算、停止条件。恢复后由用户单独开始；原 `scopeDigest`、`batchId`、`reviewId`、成员和预算保持原记录，没有准备阶段业务投递。 |
| 原请求认证兼容 | 保留规划、整套、组件原持久钩子，新请求保存统一路由认证；统一记录不存在时恢复原命名空间记录。并存记录的请求、聊天、工程、输入摘要及认证摘要冲突时明确拒绝。 | 旧三个命名空间记录重开后使用原凭据核对原请求；错凭据 403，冲突身份 409，原结果保持，外部投递为 0。原同风格 HTTP 重启回写测试恢复通过。 |
| 草稿结果保存 | Windows 临时读占用仅对同一已写入临时文件的原子替换作有限重试，不重新派发业务。保存失败的底层错误保存在内部 `cause`，普通界面继续使用不含凭据的提示。 | 一次 `EPERM` 后最终记录为 `submitted` 且无错误，重试使用同一临时文件，原请求只派发一次。持续 `EACCES` 后原提交意图与已接收的 `requestRefs` 仍在；新服务读取为原请求未知，重复提交只核对而不重发。 |

## 红绿依据

- 在 `fda2ed4` 基线，确认等待时切工程会把 A 的原修改要求写入 B；新增断言由失败转为通过。
- 原工程绑定更换后旧关联结果返回 200 并发布；新增断言预期 409，修复后通过且 `resultReceived=true`、`bindingSaved=false`。
- 正式路由的全复用零预算草稿原返回 409；使用同一真实合格素材和 HTTP 输入，修复后为已提交的本地批次。混合成员与失效原图反例同时通过。
- 整套规划和批量视觉恢复原本均未打开对应功能；两个真实模块测试分别断言实际面板、原要求/原总览，修复后通过。
- 原同风格重启回写在 `fda2ed4` 服务上复核得到 403；三个旧命名空间认证恢复的新测试同样先得到 403。恢复原持久契约后，两类测试均通过，错误凭据和冲突身份仍被拒绝。
- 多页全复用真实制作入口原停在 `waiting` 并进入聊天准备；权威本地判定接入后为 `submitted`，正式批量端点也独立通过。整体外观原提案与批量组件原总览恢复均由实际错误入口/较新范围的失败断言转为通过。
- 一次文件忙的受控原子替换原返回“原请求提交结果待核对”；同一文件有限重试后直接得到已保存的原结果。持续失败反例仍保全唯一原请求，不作为新草稿重发。

## 验证记录

适用定向文件：`pending-drafts.test.js`、`management-recovery.test.js`、`continuous-reuse.test.js`、`style-pages.test.js`、`batch-readiness.test.js`、`independent-connection.test.js`、`routed-request-compatibility.test.js`、`host-routing.test.js`。

`2852839` 基线八文件联合检查：116/116 通过。后续补齐范围增加 `batch-local-qualified.test.js`、`batch-component-production.test.js`、`scene-visuals.test.js` 及 `codex-editing.test.js`；后者继续保持服务重启后原对象请求显示待核对、保留原最后确认状态且不重发的既有契约。

最终批量及持久化联合检查：`batch-local-qualified.test.js`、`batch-component-production.test.js`、`batch-readiness.test.js`、`pending-drafts.test.js` 共 68/68 通过，包括原完整批量文件中的制作与逐图分析场景。整体外观原提案恢复、对象请求重启待核实、旧批量制作入口三个关联定向场景亦通过。

执行命令：

```text
node --test test/editor/batch-local-qualified.test.js test/editor/batch-component-production.test.js test/editor/batch-readiness.test.js test/editor/pending-drafts.test.js
node --test --test-name-pattern='整体外观草稿恢复原提案|服务重启后持久排队请求显示待核实|组件处理范围按当前页面选择' test/editor/scene-visuals.test.js test/editor/codex-editing.test.js test/editor/batch-component-production.test.js
```

原完整批量场景曾取得 `stage=submitted` 同时返回错误的真实 HTTP 证据，定位到业务已接收后的最终草稿保存失败；当时没有保留底层错误码，具体 Windows 临时占用原因仍为推断。受控 `EPERM`/`EACCES` 红绿验证证明重试与原请求保全行为；后续真实失败可通过内部 `cause` 继续区分原因。

草稿主记录的保存、审阅和提交沿用同一服务内的排他队列；请求关联记录只读取主草稿并独立写入各原请求引用。原子替换重试持有原队列操作且复用同一快照与临时文件，不引入旧快照重新写入窗口。

客户端真实打开预填、用户手动发送、真实身份回写及固定产品地址现场验收仍以对应任务的实际证据为准；本记录只证明上述受控行为。

## 本地制作回滚后的明确重新开始

正式风格制作在进入聊天准备及业务派发前，会先建立本地批准与装配批次。该事务保存失败且完整回滚时，原草稿仍已登记提交意图；此前统一显示为结果未知，导致用户修复保存条件后再次明确点击制作也无法继续。

`3e0d919` 在服务端的本地创建边界比较完整工程快照。仅原工程对象完整回滚、尚未进入 `prepareBatch` / `advance`、没有原请求引用且 `rejected` 记录成功持久化时，才证明本次业务未派发。原草稿、请求 ID、提交意图、输入、逐件预算和停止条件保留。原功能保持可见，用户再次明确点击才保存新的草稿与新提交意图。原草稿重复提交仅核对其原记录。

实际界面测试先得到 `unknown` 而预期 `rejected` 的失败断言，修复后通过。第一次强制本地保存失败没有增加批准或外部投递；恢复保存后第二次明确点击建立实际装配批次，`C01=2`、`C02=3`、总预算 `5` 及停止条件保持。既有风格共享预算用例的原断言全部保留；其自生成导出备份写入该测试的临时工程目录。

三项反例同时通过：已登记原请求引用的异常仍为结果未知；失败分类本身不能持久保存时，重开读取原提交意图且不会重投；客户端回写中自报 `notDispatched` 或 `dispatchStatus` 不改变原请求的未知状态，也不产生新草稿或重复投递。

补修后的六文件联合验证为 **81/81 通过，0 失败，0 跳过**，耗时约 44.7 秒：

```text
node --test test/editor/style-shared-list-editing.test.js test/editor/pending-drafts.test.js test/editor/continuous-reuse.test.js test/editor/batch-local-qualified.test.js test/editor/routed-request-compatibility.test.js test/editor/batch-component-production.test.js
```

该结果覆盖原风格完整文件、本地素材复用、批量制作、原请求认证兼容和草稿安全边界。此前主代理的完整 935 项运行结果为 931 通过、3 失败、1 取消；本次补修未重复该完整轮次，各验收夹具后续复验由对应证据单独记录。

## 恢复浮层与原请求核对

`445783f` 将恢复浮层和原功能的开始动作统一为同一结果分类与缓存更新。已持久的 `rejected` 原记录，包括另一标签已完成拒绝后返回的 `reused:true`，均显示原本地失败结果并保留原制作表单，关闭及清除旧开始入口，使旧按钮句柄失效。下一次由用户在原功能明确开始才形成新草稿；旧提交意图继续只核对。未知原记录同样不能进入成功回调。

两项真实界面红绿测试分别复现“本地回滚后浮层仍显示”和“原记录已拒绝但旧浮层提示已提交”。修复后均通过，验证了原预算 `C01=2`、`C02=3`、停止条件、失败原意图及零重复投递；重开后的原记录仅提供核对，提交成功提示保持准确。既有跨工程、离开界面及晚到返回保护同时通过。

在途重复点击的原连续用例也取得独立红绿依据：去重得到原提交记录后，旧实现进入审阅并切换到草稿工作台，停止原分析面板轮询。修复后在原功能核对原请求，保留输入、未保存清单及轮询；在途或未知结果不新建草稿、不重投，也不标记为未派发。已经持久为 `submitted` 且无外部请求引用的本地范围复用，按实际草稿终态继续读取原业务范围，避免将统一查询中的“无引用”提示误作未知投递。

最终七文件联合检查 **113/113 通过，0 失败、0 取消、0 跳过**，耗时约 49.86 秒，包括 `continuous-workbench.test.js` 完整 30 项及 `style-shared-list-editing.test.js` 完整 7 项。原连续用例的业务断言保持不变。

```text
node --test test/editor/continuous-workbench.test.js test/editor/style-shared-list-editing.test.js test/editor/pending-drafts.test.js test/editor/continuous-reuse.test.js test/editor/batch-local-qualified.test.js test/editor/routed-request-compatibility.test.js test/editor/batch-component-production.test.js
```

原始结果保留于实施工作树的 `.scratch/review-floating-final-regression.log`，由验收证据维护者复制归档。此前六文件 81 项及恢复浮层补充后的 83 项通过属于对应阶段结果；最终适用的联合结论为上述 113 项，不替代此前完整 935 项运行的历史结果。

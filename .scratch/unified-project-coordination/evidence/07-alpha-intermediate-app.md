# 合格中间图独立透明续作的应用验证

代码候选：`49b99e8`，已同步集成基线 `94efc0289ea873ac1522522498183ea142523e57`；应用实现提交为 `4c094e1`、`a2219ab`。新冻结版本为 `black-white-pair-ui-assets-2026-11-08-alpha-intermediate`，运行时登记指纹 `bf5cea194aff54cdd81131eb0aaa01e678dd85066f367ab6648526c234217b54`。

## 范围与行为

应用提供独立的 `/api/projects/:id/alpha-intermediate` 查看及 `proposal`、`approve`、`start` 接口。服务从已结束的第一后继任务读取权威合格solid，核对两代原任务、批准、源图、清单、组件身份、原返回、审核、图片级owner/run、缺件终态及文件摘要。新增批准固定为direct0、solid0、alpha2；历史direct1/1、第一后继3/3与本期最多2分别记录，累计上限6。同根其他活跃批准或超出本次两代历史的执行期须先核对，不开放旧solid额度。

新任务使用独立批准、请求、契约、图片级身份和原返回目录。首alpha通过真实Python `inspect` 及 `assertAlphaReady`，冻结全新无历史委派依据、最小专用包和唯一许可。`initialize-alpha-intermediate` 纳入原操作日志及初始化恢复。仅实际质量失败可进行第二次alpha；超时回补由最终冻结版本拒绝，未知与保存失败保持同一原attempt。

补缺关联的 `predecessorTaskId` 指向根direct任务，`intermediateTaskId` 指向合格solid所在第一后继，`successorTaskId` 指向本期透明续作。装配范围逐边校验并追溯根批次。暂停后已发出的合格PNG原版入库并延后应用，合法恢复只应用同一保存版本。

## 公开验证

所有测试使用独立临时工程、随机HTTP端口和真实Python工作流事务。外部宿主委派、图片返回及视觉观察为明确受控夹具；安全账本、许可、预算、候选接收和审核提交均运行实际实现。

| 验证 | 结果 |
| --- | --- |
| `node --test test/editor/component-alpha-intermediate.test.js` | 7项通过，0失败；约530秒。 |
| 完整编辑器DOM冷恢复补测：`node --test --test-name-pattern '准备保存中断' test/editor/component-alpha-intermediate.test.js` | 1项通过，0失败；覆盖入口可见、并发点击、反馈、返回原画布。 |
| 旧路径兼容：`node --test --test-name-pattern '独立后继从solid\|solid合格透明提前交付\|后继两次alpha均内容失败' test/editor/component-fallback-successor.test.js` | 3项通过，0失败。 |
| 本次JavaScript文件语法检查及限定文件 `git diff --check` | 通过。 |
| `git diff --exit-code e5c5dab -- resources/component-workflow/black-white-pair-ui-assets-2026-10-27 resources/component-workflow/black-white-pair-ui-assets-2026-11-07-successor` | 通过，两个旧冻结版本内容保持原字节。 |

七项公开流程覆盖：

1. 任意PNG及原direct任务不具备合格中间图续作资格。
2. 合法两代历史可审阅并明确批准新增alpha2、累计6，原任务、图片级记录与旧批准保持。
3. 实际制作面板审阅与批准反馈；首alpha拒绝沿用owner或缺失委派；最小包只引用唯一合格solid；同次受控原对象保存、Python审核、独立版本入库；补缺到根C01；通过具体 `qualified-version` 装配与独立“继续”文字；保存、完整工程备份导出与冷重开；两代全部材料SHA保持。
4. 初始桥认证保存中断后，冷重开沿同批准、requestId、task及图片级身份接续；并发和重复开始只投递一次；竞争新批准与旧solid预算重新消费被拒绝。
5. 原工具已开始后保存受阻，只补存同次返回；真实失败后使用另一全新执行者；两次耗尽由原owner纯收尾并释放，缺件和旧材料保持。
6. 原批次暂停、合格solid漂移及原direct完整对象漂移分别阻止审阅、批准或首许可；unknown保持同一attempt、一次消耗和唯一请求。
7. 原批次暂停后迟到合格返回保全到原版本；恢复沿根批次只应用同一补缺版本，原两代失败记录保持。

TDD切片保留的关键红绿事实：独立HTTP入口由未实现的404转为规范资格拒绝409；首alpha正向切片定位图片执行桥的普通生成误分类，最小修复后通过完整隔离与交付路径。全套预算、未知、暂停及存储边界通过后再形成此验证记录。

## 验收边界

本记录证明软件接入、受控协议、实际DOM到API、真实Python事务及受控合格版本的补缺装配保存导出重开行为。专项真实图片调用为0/2；真实宿主全新执行者、实际图片工具、原PNG质量与真实样本最终装配仍由主代理按正式批准及07/06验收单独取证。产品4325服务与真实工程均由主代理维护，本工作树未启动或修改产品服务。

# 07 待提交草稿实现与验证

草稿由本地工程服务保存到工程目录下的 `.pending-drafts/`，独立于浏览器标签页。每份记录保留稳定身份、原业务输入、页面与原选成员、明确就绪范围、来源和版本摘要、批准引用、绑定代次、阶段及更新时间；连接凭据不进入草稿。

公开入口为“项目与聊天”中的“待提交草稿”。继续先显示原输入与变化说明，确认审阅后返回原功能，由用户单独点击“开始原操作”。打开工程、恢复标签页、完成绑定和普通刷新均不派发草稿。取消只改变草稿状态，原素材、批准和历史保留。批量推进只使用明确的 `readyPageIds`，原选成员与未就绪项保持记录。

## 公开接口

- `GET /api/projects/:projectId/pending-drafts`：查看本工程草稿与已登记原请求。
- `POST /api/projects/:projectId/pending-drafts`：保存 `{id?,operation:{path,input},role,scope?:{pageIds,selectedPageIds,readyPageIds},approvalRefs?}`；已有身份不能改成另一业务输入。
- `GET /api/projects/:projectId/pending-drafts/:draftId`：核对原草稿及其真实请求索引。
- `POST .../:draftId/review`：读取变化；`{confirmed:true,readyPageIds?}` 确认审阅及就绪范围，返回 `draft.revision`。页面已删除或批准依据变化时不能直接继续。
- `POST .../:draftId/submit`：`{confirmed:true,revision}` 单独开始，复用03只读预检。
- `POST .../:draftId/cancel`：取消尚未登记提交的草稿。

浏览器控制器公开 `save(path,input,options)`、`review(draftId)`、`submit(path,input,options)` 和 `refresh(projectId?)`。批量准备可先保存，再明确冻结就绪范围并打开审阅；`review` 不提交业务。

提交前创建排他 `.intent` 文件并保存原请求关系，两个标签争用同一草稿只获得一次派发资格。真实桥接请求在外部投递之前记录到草稿的请求索引；保存失败即停止。登记后服务中断、确认丢失和未知投递均沿原请求核对，不自动重投。登记成功后无法确认是否已派发的草稿保持未知。

## 验证结果

2026-11-05，在独立临时HTTP服务、临时持久工程以及执行全部真实编辑器模块的页面测试边界中验证，外部Codex消息与图片返回均由受控边界替代。

- 草稿专项10项通过：服务重开、页面来源/版本及绑定变化、删除页面、取消、持久化失败、凭据保护、跨标签唯一提交、登记中断、异步预检期间来源变化、原请求核对、批量原选与就绪范围及预算保护。
- 两个真实编辑器模块标签分别继续同一草稿，审阅后返回原功能且恢复原修改意见；单独开始只产生一次受控外部投递。
- 01手动绑定、02设置、03路由、04有限等待、07草稿、09资料访问与13工程引导组合74项通过。资料门禁保留默认待核实行为，受控成功场景显式提供宿主访问证据。
- 先验证缺少草稿HTTP接口与UI接入的失败，再分别实现持久保存与真实UI恢复链路；后续迭代验证中断及范围保护。

运行命令：

```text
node --test test/editor/pending-drafts.test.js test/editor/scoped-artifacts.test.js test/editor/role-routing.test.js test/editor/manual-binding.test.js test/editor/client-settings.test.js test/editor/management-recovery.test.js test/editor/project-onboarding.test.js
```

另一次包含旧批量业务fixture的扩展检查为51/87通过、36项失败，主要在已有fixture未声明受控直连时被03默认绑定门禁阻止。已在不含07的03工作树复验两项同类失败，均为相同409；旧fixture适配交由对应回归任务，不能把该次检查写为全部通过。

## 验证边界

本票没有启动产品服务，尚未在统一产品地址 `http://127.0.0.1:4325/` 做实际浏览器视觉验收；真实客户端打开、真实开聊、发送和生图均未执行。05真实更换工程项目与14总览联动由对应任务及12串联；本票已有公开服务及持久状态验证绑定与原选范围变化。上述未验证项不填写完成Resolution。



# 批量聊天准备与就绪范围实现证据

日期：2026-11-05。

## 实现范围

`src/editor/batch-readiness.js` 持久保存本次原选页面版本、持续界面身份、真实项目、编辑角色、连接及工程绑定代次、每项选择与稳定原操作。多个版本按持续界面去重；未选界面不预建。总览分别显示创建、关联、复用及就绪数量；准备初始化沿用03，原结果保存、未知核对及单次创建许可沿用04。

各项结果独立保存。绑定已落盘且业务所需预检通过才显示就绪；`pending-save`、失败、未知和未核验均不计入。前台停止或30秒到期保留原操作，不宣称外部操作已取消。确定失败项可重新核对并明确准备；未知及待保存项恢复原操作。重开、重复确认和多标签不会重建成功项。

`public/editor/batch-readiness.js` 提供统一总览。批量制作入口先通过07保存原输入与批准引用，再打开本次所选范围；草稿列表也可进入同一总览。准备完成后，用户明确勾选已就绪的原页面版本，保存独立业务范围，回到原草稿审阅。只有再次明确开始才提交；晚到成功不会扩大既有选择。来源、版本、成员、绑定、连接代次或批准依据变化后必须重新核对。

## 公开接口

- `GET /api/projects/:id/batch-readiness`：列出本工程原总览。
- `POST /api/projects/:id/batch-readiness`：`{pageIds,choices?:[{interfaceId,action,threadId?}],retryFailed?}`，创建或复用冻结总览；无外部副作用。
- `GET /api/projects/:id/batch-readiness/:batchId`：查询并恢复原结果；待保存只保存同一原结果。
- `POST .../:batchId/confirm`：`{confirmed:true,digest}`，一次明确确认冻结选择，逐项沿用稳定原操作准备。
- `POST .../:batchId/reconcile`：`{reconcile:true}`，未知创建仅使用同一原创建的稳定核对；不领取新创建许可。
- `POST .../:batchId/scope`：`{confirmed:true,readyPageIds}`，只允许当前就绪且来自原选页面的显式范围，独立保存。
- 草稿审阅沿用07的 `batchReadinessId`；正式开始前服务再次核对总览、明确范围和当前聊天。原 `operation.input` 保持。实际提交另带 `submissionMetadata.batchReadinessId`；正式多页组件制作的原HTTP入口也核对该总览及原选成员映射，不能省略就绪范围。批量导入、规划分析及纯本机操作不要求预建编辑聊天。

## 验证

已确认的边界为真实编辑器模块、临时HTTP服务和独立临时持久目录；Codex元数据、身份、权限与投递结果在服务配置的外部边界受控替代。测试没有连接真实聊天。

红绿切片首先观察到总览接口404、失败项不能重新准备、缺少真实界面入口、在途停止等待无效以及查询后复用目标被替换、异步来源变化仍发布范围、迟到响应覆盖新总览和直接制作入口跳过总览等失败，再补对应实现。专项 `test/editor/batch-readiness.test.js` 覆盖去重、混合复用/关联/创建、十项八成两项失败/未知、原结果待保存、冷重开、重复确认、跨标签、未知稳定核对、晚到不扩范围、页面版本变化、实际界面总览到单独开始及前台停止等待。实际组件制作专项先经真实HTTP分析、执行开始回写、清单与预算批准，再从真实批量制作入口准备两项，明确仅选一项后单独开始；仅向该项编辑聊天派发一份组件任务，两个原批准及调用上限保持。独立规划分析专项确认没有编辑聊天时仍按规划角色提交，且不建立批量准备总览。

最终基线已合入集成 `d80b0bf23d89acbe7bb30990f2609b6ff915a14a`，保留04原操作历史、05候选原子发布、06聊天可用性、07草稿、09资料门禁及13引导修订。专项14项、完整联合124项全部通过。联合命令：

```text
node --test --test-concurrency=1 --test-timeout=30000 test/editor/batch-readiness.test.js test/editor/pending-drafts.test.js test/editor/scoped-artifacts.test.js test/editor/conversation-availability.test.js test/editor/conversation-bindings.test.js test/editor/manual-binding.test.js test/editor/project-change.test.js test/editor/role-routing.test.js test/editor/client-settings.test.js test/editor/management-recovery.test.js test/editor/project-onboarding.test.js
```

总览额外核对30秒期限、键盘焦点循环和返回草稿审阅焦点；确认前其他入口改变同一界面的原创建时拒绝转用该许可，并要求重新核对。

固定产品地址 `http://127.0.0.1:4325/` 的最终界面验收由主代理维护；本票不启动产品服务。

## 真实接入限制

生产缺少受信身份、聊天元数据及资料访问契约时继续安全阻止对应准备和业务。受控结果证明的是状态、HTTP、持久化及界面行为，不证明真实客户端可用。未打开真实Codex新聊天、发送真实消息、调用图片、删除用户聊天或启动独立Codex及Windows沙箱环境。本证据不宣告真实接入或任务全部验收完成。

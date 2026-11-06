# 首次聊天准备与原任务续交核心证据

## 实现范围

每工程保存 `conversationBindings.planning`（界面设计）和 `conversationBindings.editing`（组件制作）两个职责槽。持续界面身份保存在 `interfaces`，用于冻结页面、版本及回写归属。同工程多个页面复用职责聊天；工程副本保留来源但建立独立空绑定。

`pending-drafts/:draftId/prepare-start` 将工程、职责、原输入、范围及批准预算与一次明确确认一起保存。绑定的真实身份和工程保存通过后，工程应用服务续交原请求。提交资格使用持久原请求意图保护；重复确认、回写、保存恢复和服务重开核对原操作。

固定宿主诊断由已确认准备操作自动投递到真实绑定聊天。诊断只读冻结资料、获取实际工具目录及必要原图，并认证回写；服务器从限定线程的原生接收事件、固定代码调用、配对工具返回、同轮实际命令及文件指纹核对证据。工具目录只证明工具契约可用，图片执行结果与质量由正式任务另验。

`start.js` 接入动态本机项目与线程元数据核验。只查询本次明确线程，按权威项目根核对归属，不依赖固定线程白名单或源码工程。诊断按绑定与客户端代次保存证据，资料新增或变化时自动补充读取。画布关闭后，服务器继续核对已确认准备并续交原任务。

## 公开业务入口

- `POST /api/projects/:id/pending-drafts`：保存原输入和职责。
- `POST /api/projects/:id/pending-drafts/:draftId/review`：返回工程、职责、原输入、范围与预算摘要。
- `POST /api/projects/:id/pending-drafts/:draftId/prepare-start`：以 `{confirmed:true,revision}` 确认准备与原任务开始。
- `GET /api/projects/:id/pending-drafts/:draftId`：核对原准备、原请求和恢复状态。
- `POST /api/projects/:id/conversations/diagnostics`：以 `{role,confirmed:true,context}` 明确发起同样的只读诊断，供真实宿主验收。
- `GET /api/projects/:id/conversations/diagnostics/:operationId/instructions`：读取本次服务器冻结代码。
- `GET /api/projects/:id/conversations/diagnostics/:operationId`：核对实际原生完成记录。

正式操作只接受本机已认证编辑器。宿主回写使用原操作独立凭据；HTTP 自报身份、文件指纹或能力不构成原生证据。

## 自动化验证

最终定向回归共 177 项通过，记录见 `../execution/task-03-core-tests.log`。覆盖首次自动续交、错误身份、重复确认、重复回写、保存受阻、重开、停止准备、准备中手动修改页面、工程隔离、职责复用、后台续交及原生证据契约。宿主和图片执行边界使用受控结果；固定队列消息保全使用真实子进程适配。

15 个测试文件：`design-conversation-start`、`host-diagnostics`、`local-codex-identity`、`local-codex-probe`、`conversation-bindings`、`conversation-availability`、`pending-drafts`、`host-routing`、`role-routing`、`batch-readiness`、`project-change`、`project-onboarding`、`independent-connection`、`data-location`、`data-migration`，均位于 `test/editor/`。

首次准备入口、工程职责复用、诊断消息文件保全及画布关闭后的后台续交具有失败测试后通过的记录。原有逐界面聊天用例改为验证工程共用职责，同时保留页面身份、具体版本及回写隔离的独立预期。

## 实际宿主验收

实际宿主接收、固定诊断执行、首视觉稿、结果回传及采用路径由任务 13 统一记录。当前默认首绑定入口通过 `codex://` 预填新聊天，用户仍需在 Codex 选择项目并发送说明；工具尚未取得可靠的当前宿主聊天上下文。用户明确选定的已有项目和聊天可以由本机元数据核对，但验收脚本向既有目标投递原连接单不代表默认产品入口已经提供自动候选选择。

任务 03 保持开放，真实宿主链路与首次入口的适用验收项完成后再判断关闭。

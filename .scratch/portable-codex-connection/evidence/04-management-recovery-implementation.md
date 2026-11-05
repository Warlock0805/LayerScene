# 管理等待与原结果恢复实现证据

## 范围与公开接口

本实现覆盖04的管理等待、停止等待、客户端重新检查、原操作核对、创建结果保全和同结果恢复。操作使用真实编辑器模块、真实临时HTTP服务和临时持久目录；Codex打开、身份核验、消息传输及客户端检查在外部边界受控替代。

- 手动连接沿用01：`GET /api/projects/:id/manual-binding`；明确打开为 `POST /begin {confirmed:true}`；`POST /retry {}`仅保存原待保存结果；`POST /cancel {}`停止原连接单。停止页面等待使用独立界面动作，不调用cancel。
- 重新连接仅调用02的 `GET /api/client-connection`，展示真实分项检查结果及失败原因；不调用打开、设置保存、创建或业务接口。
- 管理记录沿用 `GET /api/host/operations/:operationId`；取得原结果但绑定落盘失败时返回 `state:'pending-save'`。修复保存条件后查询该原地址仅保存同一已核验结果，既不重建也不重新核验外部身份。
- `POST /api/projects/:id/conversations/reconcile` 继续接受 `{role,pageId?,creationOperationId,operationId}`。同一原创建统一使用持久的 `reconciledOperationId`，未登记时由原操作身份派生稳定核对标识；重复核对复用同一管理消息。核对操作不能领取创建许可，原冻结项目归属变化时拒绝转投。
- 手动连接单公开操作增加 `bindingGeneration`、`inputDigest`、`updatedAt`、`resultReceived`、`bindingSaved`，保留02的 `connectionGeneration`；宿主管理操作同样增加恢复字段以及 `createdAt`。摘要和状态可供核对，凭据与完整工具结果留在私有存储。

## 界面与状态

“停止等待”“重新连接”“核对原连接单”“核对已记录操作”“核对原创建”分别执行各自操作。前台管理等待期限为30秒；到期展示待核对，保留原操作，并可返回画布。停止或到期不表示外部取消，也不认定用户已手动发送。晚到结果仍按原操作核验和保存。绑定完成后返回原功能，由用户单独开始业务。

创建结果先以私有记录持久保存，绑定落盘失败明确返回pending-save。同结果重复回写幂等，冲突返回409；未知创建不能补领单次创建许可。前台停止不撤销原批准、不新增业务和图片预算。

## 验证

专项测试：`test/editor/management-recovery.test.js`，8项通过。覆盖未知预填的30秒期限、停止受控延迟HTTP等待、返回原画布及保留输入、浏览器重开同单、冻结身份查询、创建保存失败与服务冷重开、仅保存原结果、核对去重、迟到成功、冲突结果、单次许可及独立客户端重新检查。

联合回归：管理恢复、manual-binding、role-routing、client-settings、conversation-bindings真实模块与HTTP测试。合入02/03公开接口后46项通过；后续集成变更需要对应复验。

## 验证边界

自动化服务使用测试入口分配的临时端口，不启动产品服务；固定产品地址`http://127.0.0.1:4325/`的最终界面复验由主代理维护。未执行真实Codex开聊、用户手动发送、真实身份回写、真实消息或图片调用，未启动独立Codex或Windows沙箱环境。受控身份核验不证明生产身份契约可用；本证据不宣告任务完整验收结束。

宿主绑定异步写入期间的可见性将随公共候选发布保存接口的集成补充针对性验证，当前证据不替代该项检查。

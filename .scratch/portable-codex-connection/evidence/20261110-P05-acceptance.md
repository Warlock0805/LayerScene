# 更换工程 Codex 项目验收

日期：2026-11-10。实施分支：`codex/ot-p05-20261110`；输入基线：`1c15370e727f01ad49293ada5c40b8175c164d61`；环境：Windows、Node.js `v24.22.2`。本票独立软件实施阶段沿已确认的公开工程 HTTP、编辑器页面模块和持久工程边界验证，宿主事件由隔离样本提供。该阶段产品服务未重启，真实聊天创建、消息发送及图片调用均为零；后续root获准真实验证单列于最终验收。

## 当前候选入口与身份来源

- 公开“项目与聊天 → 更多选项 → 更换 Codex 项目”调用 `POST /api/projects/:id/manual-binding/begin`，用途为 `project-change`；第二次明确点击才请求打开 `codex://threads/new` 预填连接说明。兼容核验要求目标项目真实聊天收到包含原操作与摘要的原生userMessage；本轮实际通过正式桌面创建及Codex队列送达同原说明，具体动作见最终验收。
- 生产 `src/editor/start.js` 已把 `createLocalCodexIdentity().verifyIdentity` 注入连接单服务。因此 [2026-11-05 实现记录](05-project-change-implementation.md) 当时“默认缺核验契约”的限制不能直接描述当前代码。
- 本机目录 `readProjectCatalog`、`readProjectThreads` 只提供选择器；`verifyIdentity` 读取本机原生项目、根目录、聊天归属及挑战有效窗口内包含原操作 ID、摘要的原生接收事件。项目名、连接单回写凭据或正文自报 ID 均不能单独核验候选。
- `current-session.begin` 对已选项目的工程拒绝其他项目选择器；选择已有主聊天也限定工程已选项目。本票未新增跨项目当前聊天入口，主聊天接续证据不计作项目更换证明。
- 兼容更换成功原子保存新项目与候选 `planning` 职责，清空当前 `editing`，旧两职责进入历史。它没有替候选生成 `current-session-open-v1` 证明；两个内部职责统一主聊天的就绪条件仍须单独核对。

## 缺陷与修复验证

候选回写通过后、用户确认前，原实现仅检查本地绑定排他与影响摘要，未重新检查候选实际项目归属。隔离 SQLite 样本中，候选聊天从目标项目移出后，公开确认接口仍返回 `200` 并发布旧身份。

新增测试 `原生候选回写后移出项目时确认保留原归属，恢复原身份后仅保存同一更换结果` 使用生产 `createLocalCodexIdentity` 及真实 HTTP，未替代内部模块：

1. 创建本票临时工程和隔离的 Codex 原生项目/聊天/接收事件 SQLite 文件。
2. 未存在原生接收事件时，同一连接单回写返回 `403`；补入属于原挑战窗口的样本事件后，仅得到待确认候选，原项目保持。
3. 将隔离样本中的候选移出项目，再确认。红灯：预期 `403`，实际 `200`。
4. 修复后，在发布锁内沿原回写证明只读复核候选身份；复核包含冻结项目与宿主、原操作与摘要以及原候选名称/聊天身份。归属变化或核验不可用时返回 `403`，原绑定、页面与候选返回保持。
5. 恢复隔离样本的同一候选身份后，原确认保存成功；冷重开保留新项目与原项目历史，打开边界总计一次。

此样本证明生产核验适配器与项目更换服务契约的衔接，不证明真实桌面已接收连接说明或真实用户项目已更换。

## 软件验证结果

专项基线 14 项通过；新增红灯后，修复版本专项 15 项通过。

```text
node --test test/editor/project-change.test.js test/editor/manual-binding.test.js test/editor/conversation-bindings.test.js test/editor/current-session.test.js test/editor/role-routing.test.js test/editor/local-codex-identity.test.js test/editor/management-recovery.test.js
```

结果：187 项通过，0 失败。临时工程位于本工作树 `.scratch/p05-test-tmp`，测试使用 `listen(0)`；普通沙箱禁止本机临时端口连接后，经平台自动审批运行同一隔离检查。未启动独立 Codex 环境或改变沙箱账户。

| 验收条件 | 已核对证据 | 当前边界 |
| --- | --- | --- |
| 真实候选合法来源 | 生产注入及原生适配器静态链；隔离原生索引与公开 HTTP 联合样本 | 正式桌面创建、同原说明经队列成为原生userMessage、同原返回补存已实证，见最终验收 |
| 原项目、候选、职责、在途影响与明确确认 | 专项页面模块、公开 preview/confirm；影响变化拒绝；原子写盘窗口 GET 保持原绑定 | 固定地址真实预览与明确确认完成；候选独立挑战及双职责另列证据 |
| 新代次与历史、返回原功能、业务单独开始 | 专项成功、幂等、冷重开、页面返回与输入保护 | 候选同thread双职责保存及冷开完成，未自动开始业务 |
| 页面、原图、组件、版本与历史 | 专项非空素材导入后原图字节、页面、组件、版本、原绑定历史保存重开保持 | 真实确认前后完整顶层仅revision/bindings变化，原内容及已有成果保持；不扩写不存在的具名savedStyles样本 |
| 原在途/未知、批准预算及迟到冲突 | 专项原请求转 unknown → 更换预览 → 冷重开 → 原 Bearer 回写；冲突候选不覆盖新文字，原请求重入不重发，新业务走新绑定 | 外部传输与返回为受控；不外推真实业务或图片质量 |
| 失败、旧代次与并发保护 | 专项缺核验、取消、保存失败、连接代次变化、影响变化、跨工程占用、写盘并发与新候选原生归属漂移 | 软件边界通过 |
| 真实界面及冷重开 | 真实页面模块模拟 DOM + 公开服务 + 临时工程冷重开通过 | 固定4325实际浏览器与产品冷开已补证，见最终验收 |

## 真实项目更换与最终验收

root在用户明确批准的独立工程`4097515c-3aca-4862-b3d5-45cd7a7c2ddf`，从源项目“叠境 · LayerScene”更换到真实候选“叠境测试”（`ed5dcd3b-4390-4d60-969f-cdf5b98e8743`）。源主聊天独立核验及双职责先保存至revision114，证据：[原完成](../../open-tasks-20261110/source-main-original-completion-02.json)、[源职责复用](../../open-tasks-20261110/source-main-reuse-planning.response.json)、[源快照](../../open-tasks-20261110/local-qa-snapshot-114.json)。

真实浏览器两次明确操作建立唯一原连接单`1e7739f1-b6e3-4f95-acb0-463a10e4dde2`。候选主聊天`01a1c4c5-8897-7e72-88d6-7a0f28e1bea6`由正式桌面工具创建；初始转交为functionCallOutput，兼容单缺原生userMessage按门禁403拒绝。随后经批准，Codex队列将同一原连接说明送至同一聊天，原生userMessage独立核验通过，root沿完全相同的原返回补存HTTP200，状态awaiting-confirmation。实际不是用户在Codex手动键入，也没有放宽兼容身份门禁。见[原身份说明送达](../../open-tasks-20261110/candidate-original-identity-delivery.json)及[同原返回补存](../../open-tasks-20261110/candidate-original-completion.json)。

浏览器“核对候选与影响”实际展示源、候选、源双职责和候选主聊天，在途及未知均0，明确说明新请求、原请求、素材、版本和预算的各自归属。点击“确认更换为候选项目”后，revision115保存候选归属，源双职责进入projectHistory；没有单独开始业务。见[影响预览截图](../../open-tasks-20261110/browser-project-change-preview.jpg)及[现场完整链](../../open-tasks-20261110/browser-acceptance.md)。

[成果保护比较](../../open-tasks-20261110/candidate-project-protection.json)显示确认前后只有revision和conversationBindings变化，其他全部顶层键相同；页面、组件、版本和visualDrafts摘要逐项一致，原素材、输入、编辑历史与已有审核未改写。不存在的savedStyles正式具名版本未被扩写为迁移样本。

候选经独立`candidate-main-zero-20261110-01a1c4c5`挑战完成HTTP200/ready；另一职责复用遇到兼容planning历史缺currentSession的409后，最小补修`73529226c3036a99a2ac9afe014d5e8bfb82b102`合入`2faff3e3ba43f5bcc4864c7c4c124e41fe4fb0fe`，仅允许同工程、同当前归属及具备独立当前证明的同身份复用。沿原ensure取得200/bound，两职责独立binding、同一候选thread保存至revision117；没有创建新聊天或新身份通知。证据：[当前挑战完成](../../open-tasks-20261110/candidate-current-complete.response.json)、[editing复用](../../open-tasks-20261110/candidate-main-reuse-editing-02.response.json)、[最终持久快照](../../open-tasks-20261110/local-qa-snapshot.json)。

产品同4325重启后冷开同副本Page1，目标普通文字仍为“原始文字”，位置24/24、尺寸240×80及原样式保持，见[冷开文字截图](../../open-tasks-20261110/browser-candidate-main-preserved-text.jpg)。补修交付89/89及合并后5+12共17项窄回归通过，详见[合并验证](../../open-tasks-20261110/merge-validation.md)。原在途、未知、迟到、取消及保存失败按前述受控链适用，未写为本次现场故障。

八项适用条件现已成立，任务填写`Resolution: completed`、保留Status。上述现场补齐逐项表的真实候选、浏览器、统一主聊天及成果保护边界；原实施阶段零调用历史保留，真实图片质量不作为本票证明。

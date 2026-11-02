# 同风格页面规划的明确失败修订

## 固定源码

`c8e227f3bb0c18882e2e40a8b6488a6519e0e520`，分支 `ticket/17-style-page`。改动限于同风格页面协调、共用后续UI、专属测试与 `docs/style-pages.md`；消息桥终态逻辑、图片批准及原工程范围保持原规则。

## 当前行为

主流程分别读取消息请求状态与其应用结果。已完成但被拒收或存在冲突时，显示具体原因及“修订本次规划 · 0次图片调用”；旧工程只有 `referencePlanning.requests[].application` 的记录同样可读，不把消息完成当成已有可用清单。

明确修订继续使用 `POST /api/projects/:id/style-page-analysis`，传 `{creationId,revisionId,baseRequestId?}`。`revisionId` 为稳定的安全标识（UUID可用），`baseRequestId` 可绑定当前已失败原请求。只有明确 `failed`，或 `completed` 且 `application.status` 为 `rejected/conflict` 时，才可建立同一creation/page与冻结需求/正式版本下的新分析。pending、submitting、queued、running、unknown及尚无明确拒收结论的请求只核对原状态。普通analysis续当前请求，不自动重投。

同一修订标识重传或重开只读取既有新请求。所有原记录和终态保留，新 `context.analysisRevision` 记录修订标识、前request/inputDigest和失败原因，新inputDigest独立。已有有效plan拒绝通过该入口替换；已被明确修订的旧结果及等待期间目标变化继续按冲突保留，不写入当前规划或覆盖用户编辑。

`mappings[].assessment` 的实际请求text与文档明确为1至4000字string，使用“造型、功能、固定内容、颜色、材质、状态、适用依据”七项标签文本，不能使用object字段字典。运行校验对类型或长度不符给出带组件编号的具体原因，原拒收结果保留。

## 受控验证

红灯复现：首次认证回写以assessment object被明确拒收后，旧实现收到修订参数仍只保留一次投递，无法建立新分析。加入明确修订后，新增三项回归通过：

- 公共认证HTTP：拒收 → 明确修订 → 同creation/page与新inputDigest → 正确回写；同revision幂等，普通续读不重复排队，旧terminal更换payload仍409，保存重开一致，有效plan不能替换。
- 公共协调模块：pending/unknown拒绝修订；确定failed/conflict允许人工修订；原结果迟到和修订期间目标编辑均保留为冲突，用户编辑保持，全部分析历史保存。
- 真实前端模块与HTTP：兼容原记录只有消息application的状态，显示拒收及assessment具体原因和明确按钮；没有用户点击时不新投递，点击后仍在同页，待新回写通过前没有可用清单。

固定源码上的同风格页面、公共参考规划、连续工作台、画布工作台与HTTP五组 **58/58通过，0失败，约10.54秒**。日志 `17-style-pages-plan-revision.log`；三份相关JavaScript语法及差异空白检查通过。

测试使用普通Node、独立临时工程、`listen(0)`随机端口与受控外部传输/返回。未操作产品运行态、统一4325、浏览器、真实队列或图片生成；实际原规划修订与真实视觉验收由root执行。

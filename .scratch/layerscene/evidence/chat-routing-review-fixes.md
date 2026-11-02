# 聊天工作台上下文与工程修订一致性

基线：`integration/chat-routing@94a2ef3352218c5fd56b66598a6d1234fde35c5e`。适用规格：聊天归属与阶段路由、用户故事67–74及任务30–33。验证日期：2026-11-02。

## 已验证行为

| 用户行为 | 实现与可核对结果 |
| --- | --- |
| 选择Codex项目后继续编辑 | `conversations?editorContext=1` 返回归属与同一时点的完整工程快照。编辑器经 `acceptProject` 核对内容后同步修订；画布节点、选择和未提交文案保留，可直接进入导出或删除页面。原查询格式保持兼容。 |
| 等待聊天时切页或切工程 | 反馈、取消和宿主管理操作归属按工程及页面保存。取消仅终止当前作用域等待的业务提交，原创建登记保持；另一作用域绑定成功后只提交原请求一次。关闭聊天面板时，同工程后台绑定完成仍安全同步工程修订。 |
| 查看和恢复对象修改请求 | 当前请求、提交状态、草稿和图片范围审阅状态按工程及页面保存。可见记录过滤至当前作用域，全局请求数组继续保留并只读轮询；返回原页面恢复原输入和请求。新增草稿存储与既有请求数组共同使用，旧记录及 `sending` 提交未知项保留且不重投。 |
| 识别实际已选项目 | 下拉框默认实际绑定的本机Codex项目；尚未确认的选择按工程保存。目录刷新及旧工程迟到响应保留当前工程新选择；目录仍只展示真实local项目。工程列表页禁用聊天入口，打开工程后恢复可用。 |
| 等待期间继续修改文字 | 迟到工程快照遵守原修订顺序及编辑延迟保护；已经应用的新文案和未提交字段保留，不通过直接覆盖修订号隐藏对象变化。 |
| 新聊天核对项目归属 | 同一单次创建许可直接返回正式身份、只读目录不可用时，可对该精确新聊天原生归入冻结项目。完整创建和归属回执保存于原私有操作；额外证据仅接受原许可、同聊天/宿主/项目，关联已有或未知创建不能使用该路径。见[宿主协议](31-host-routing-interface.md#新建聊天的原生项目归属证据)。 |

## 验证

测试使用真实编辑器脚本与公共HTTP工程服务、临时目录、随机回环端口及受控宿主边界。真实浏览器导出使用独立临时Edge配置。凭据及私有管理消息未写入本证据。

新增回归均位于 `test/editor/host-routing.test.js`，共7项，覆盖上表完整交互链路。红灯证据包括：聊天设置后的导出预检仍被禁用、实际绑定项目下拉为空、跨页出现原请求输入、关闭面板后跨页导出修订失同步，以及错误原生归属项目被接受；对应修复后均通过。

最终定向组一：68项通过，失败0、跳过0。

```text
node --test --test-force-exit test/editor/host-routing.test.js test/editor/conversation-bindings.test.js test/editor/codex-editing.test.js test/editor/page-deletion.test.js test/editor/export-panel.test.js test/message-roundtrip.test.js test/component-resume-queue.test.js
```

定向组二：39项通过，失败0、跳过0，其中包括独立Edge实际绘制与返回画布。

```text
node --test --test-force-exit test/editor/canvas-workbench.test.js test/editor/continuous-workbench.test.js test/editor/instance-candidates.test.js test/editor/export-browser.test.js
```

两组共107项不同测试。修改的6个运行脚本语法检查通过；`git -c core.autocrlf=false -c core.whitespace=cr-at-eol diff --check` 通过。验证对象是本工作树源码，真实4325宿主验收继续以任务33记录为准。

## 审查边界

Spec轴的3项P2及实际界面记录的首页入口、项目默认选择均由上述行为覆盖。Standards轴硬规范违规为0；服务最终归属守卫与宿主候选过滤仍分别承担占用检查，两处枚举职责不同，本次保留现有结构。以后扩展归属槽时须同步核对两处规则。

本证据不关闭任务30–33。实际新聊天与原生项目归属工具回执由主代理保全；本工作树仅实现协议及确定性验证，未操作产品服务、真实聊天或图片调用。

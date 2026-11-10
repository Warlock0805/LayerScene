# 原连接说明本地到期与工程隔离验收

日期：2026-11-11。实施基线：`05b1b377fd52e9be43a6d4d2cad75ac8d2ab2f06`。分支：`codex/ot-p12-handoff-review-fix-20261111`。

手动连接和项目更换的原连接说明按公开响应中的 `expiresAt` 设置本地到期处理。到期清空说明并收起展开区域；项目更换同时清空候选影响和确认入口，显示原操作已过期。定时器按浏览器最大延迟分段等待，每段重新核对当前时钟。更新响应、取消操作和切换工程清理旧计时器；新工程查询失败时也会先清空上一工程的两类说明与提示。

到期处理只更新页面，不增加服务查询；原表单、工程与业务请求保留。后端身份核验、保存门禁和原请求认证沿用既有实现。

## 红绿证据

接缝沿已确认的页面模块公开 DOM 与 HTTP：运行真实 `createConversationWorkbench`，使用既有编辑器 DOM 替身及真实临时 HTTP 服务，独立控制页面和服务时钟，并模拟浏览器长延迟溢出。全部服务经 `listen(0)` 分配临时地址。

| 场景 | 红灯 | 绿灯 |
| --- | --- | --- |
| 手动打开失败与结果未知 | 到期后说明仍可见，`false !== true`，2 项失败 | 停止轮询后仍自动清空，显示过期且 HTTP 次数不变，2 项通过 |
| 更换项目失败、未知与可信候选 | 两种状态仍提示发送或未知，候选确认仍可见，3 项失败 | 本地到期清空说明、候选与确认，原项目保持，3 项通过 |
| 切换工程且新工程查询失败 | 手动卡片仍显示旧说明，1 项失败；更换卡片已通过 | 两卡片均先清空，旧到期回调不修改新工程状态，2 项通过 |

补充回归覆盖超过 `2147483647` 毫秒的有效期，以及两入口取消后明确新建的说明不受旧到期回调影响。测试中的新建与取消仅发生在隔离样本。

## 定向回归

运行前创建独立临时目录，并设置 `TEMP` 与 `TMP`：

```powershell
$env:TEMP=(Resolve-Path .scratch/portable-codex-connection/evidence/20261111-P12-handoff-review-fix-tmp).Path
$env:TMP=$env:TEMP
node --test test/editor/manual-binding.test.js test/editor/project-change.test.js test/editor/current-session.test.js test/editor/project-onboarding.test.js test/editor/client-settings.test.js test/editor/conversation-bindings.test.js
```

结果：**158 项通过，0 失败、0 取消、0 跳过**。保留无原单响应清空行为后，最后重新运行手动连接及项目更换两文件：**51 项全部通过**。`git diff --check` 通过。真实红灯、绿灯与回归输出见 [测试日志](20261111-P12-handoff-review-fix-tests.log)。

交付前合入集成提交 `e7fcca4ce4e9b98e0740369d3b2dc90ef63bc2fb`；其相对实施基线仅增加集成审查记录，产品与测试文件一致，以上结果继续适用。

## 验收范围

本记录证明隔离自动化中的页面到期和工程隔离行为；固定产品地址的原连接单接续与现场候选验收由主代理维护，本记录不替代该现场验收，也不关闭 P12。

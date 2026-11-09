# 首次 HTTP 失败的阶段诊断

## 基线与原始失败

独立分支已同步 `8d09556171829f2185146dbf42e051fd45f2e490`。根完整回归第06轮仍按其固定源码运行，原记录 `full-regression-06.log` 保留。

该轮有两项 `TypeError: fetch failed`，日志没有底层 cause 或请求阶段：

- `component-fallback-successor.test.js`：后继两次 alpha 内容失败耗尽预算、原 owner 收尾的公开链；序号339，6.6152ms。
- `component-generation.test.js`：透明审核预览拒绝错误候选摘要、坏预览和跨任务路径；序号370，8835.843ms。

两项先以原样精确命令各复跑一次，未增加重试、修改端口或连接池：

```text
node --test --test-name-pattern='后继两次alpha均内容失败耗尽新增预算后，原owner无需新执行者即可收尾并保留缺件' test/editor/component-fallback-successor.test.js
node --test --test-name-pattern='透明审核预览拒绝错误候选摘要、损坏预览和跨任务路径，失败不产生素材或调用' test/editor/component-generation.test.js
```

分别1/1通过142205.5ms、1/1通过19672.9ms。原失败未复现，底层原因仍未决，不能据此声明根因已修复。

## 排序假设与探针

在新增诊断前向主代理说明四项可证伪假设：

1. 临时端口被 Fetch 禁用：首次根页请求应报告 `bad port`，端口应命中禁用集合。
2. Undici 复用已关闭连接或快速重用地址：服务仍监听，cause 应报告 socket 关闭或重置。
3. 服务创建与关闭边界竞争：失败时服务已停止监听，cause 应为拒绝连接或关闭。
4. 全量资源压力：cause 应出现系统 socket 资源不足、地址不可用或超时等代码。

主代理完成说明后，仅为两处首次根页 `fetch(origin)` 添加 `fetchTestRoot` 诊断包装。URL、请求参数、响应读取、业务断言、端口分配及全局 Fetch 连接池保持；每次请求仅执行一次，原异常直接抛出。即使诊断回调失败，也保持原 Fetch 异常。

诊断仅输出固定 phase、端口、服务 listening、白名单 cause.code 和固定 cause 消息。不输出 URL、查询、headers、凭据、callback、工程正文或任意错误正文。未知代码记录为 `unclassified`，后续可根据真实复发继续定位。

```text
node .scratch/reward-solid-alpha/evidence/01-http-initial-probe.mjs
```

有界探针在临时工程中移除制作/Python准备，仅保留对应服务器构造和首次 HTTP 根页请求：5轮，每轮两种构造各10个独立服务，共100次请求。100/100通过，0次捕获，阶段探针耗时1225ms；未扩轮。它不模拟完整全量资源状态，也不证明任一假设成立。

## 诊断边界验证

```text
node --test test/test-http.test.js
```

2/2通过122.3ms：受控真实 Fetch `bad port` 拒绝可输出固定白名单、保留原 TypeError 与 cause，查询标记不进入诊断；诊断回调自身失败时仍抛原 Fetch 异常。该受控输入仅验证诊断机制，不指称历史失败原因。

两个接入文件的 `node --check` 及 `git diff --check` 通过。产品 `src/public/resources/scripts` 保持原源码，真实工程、素材、检查器产物和根完整失败记录保持。后续完整回归若复发，可按此次诊断捕获真实阶段与 cause，再据实处理；当前交付仅保全诊断能力。

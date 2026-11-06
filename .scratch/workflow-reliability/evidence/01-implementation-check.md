# 宿主身份拒绝反馈检查

日期：2026-11-06。分支：`codex/wr-task-01`。基线：`863ce39110b387085d74b5477f60066445d4ed71`。

## 行为与实现

生产身份适配器遇到无法确认的本机聊天、原生入站或原操作时返回 `null`。原连接单接收路径会拒绝该回写，但仍保留 `awaiting-return`；用户检查后得到“尚未收到回写、确认手动发送”的错误继续指引。

`src/editor/manual-binding.js` 现在将缺失、身份字段不完整或原操作不符的核验结果保存为 `identity-rejected`，并保留原返回和连接单。公开画布据此显示具体身份核验问题；重复检查、再次打开准备入口及服务重开均沿用原记录，未创建真实绑定或再次打开客户端。该状态不改变可信身份、工程代次、跨工程限制和保存保护。

修改的公开测试为 `test/editor/manual-binding.test.js` 的“原生身份无法核验时保留原连接单并显示核验未通过，重复检查不要求重发”。测试从画布连接入口开始，经真实 HTTP 工程服务接收外部身份核验替身的 `null`，再从可见卡片及重开后的公开接口核对原状态。只有外部原生身份验证和系统打开客户端使用受控替身。

## 红绿证据

1. 首次普通受限 Node 测试未进入业务断言：回环连接报 `EACCES`，不计为红灯。
2. 经平台批准运行普通 Node 临时端口测试后，修复前公开断言失败：实际 `awaiting-return`，独立预期 `identity-rejected`，退出状态 `1`。
3. 最小实现后，同一测试 `1/1` 通过，退出状态 `0`。
4. 相关公开回归 `49/49` 通过，失败、跳过、取消均 `0`，退出状态 `0`，耗时 `10574.3001 ms`。

相关回归命令：

```text
node --test test/editor/manual-binding.test.js test/editor/host-diagnostics.test.js test/editor/local-codex-identity.test.js test/editor/pending-drafts.test.js
```

测试使用自身工作区 `.scratch/test-temp` 作为 `TEMP/TMP`，临时工程、SQLite 与队列记录由测试夹具隔离；独立服务器使用临时端口，不打开浏览器。不运行 `npm start`，不初始化独立 Codex 环境。

本次检查应用文件 SHA-256：`9999172074195ea29eeb601d489f8f882e55a558c44fb6701b88155e8df980d1`。测试文件 SHA-256：`3d8b672040eef1f7d27167ebeecada70a01c632cea7ff021f2e500fcf8ce8410`。`git diff --check` 通过。

## 适用边界

这是拒绝与恢复行为的自动化证据，不证明平台接受跨聊天授权、真正职责操作者身份或真实两 PNG 批次回流。没有发送真实职责消息、调用图片工具、启动产品服务或操作 `.runtime` 用户工程。真实接入依照 [宿主契约与核验步骤](01-host-return-contract.md)单独记录，任务 01 与 R01 保持开放。

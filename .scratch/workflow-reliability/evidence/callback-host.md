# 回写来源的原生宿主身份

固定源码与测试版本：`53e4345f38e9ecedbfcdc4cfe6736d3c54e3f6da`。

业务队列消息明确 `source.host` 使用实际 Codex 原生宿主的 `hostId`。执行者先核对原生工具或运行时元数据与冻结 `envelope.conversation.hostId` 一致，再填写已核验值；本机 `local` 及其他真实宿主标识均按相同规则处理。Windows 机器名、OS hostname 与工作目录不作为该字段的身份依据。元数据缺失或不一致时保留同次结果，由原协调者核对原请求。

服务端 `src/bridge/server.js` 的回写宿主、请求、目标聊天及凭据验证保持生效。该修复只明确消息契约，结果沿同一请求和原 callback 回写，不重新领取或制作。

```powershell
node --test --test-force-exit test/local-callback-queue.test.js test/component-resume-queue.test.js
```

固定版本结果：退出状态 `0`，`3/3` 通过，`0` 失败、取消或跳过，耗时 `1493.8555 ms`。完整输出见 [运行记录](callback-host-directed.log)。受控队列消息覆盖分析、组件与页级收尾，并保留本机及其他冻结宿主身份；组件协调与制作接续仍使用原请求。实际宿主的运行结果由独立验收记录说明。

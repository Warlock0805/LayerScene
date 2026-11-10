# 宿主诊断命令候选解析验证

基线：`de14cba8cec8879f0e41b059097d6e75ba06a48f`。

边界：公开 `createLocalCodexIdentity().verifyProbe`；使用独立临时 SQLite、当前聊天挑战文件及 rollout，不读取真实宿主凭据。

## 行为与修复

同回合较晚的无关 PowerShell 显示命令包含原生换行，其双引号片段无法按 JSON 字符串解析。`nativeCommand` 现在对解析失败返回 `null`，候选循环继续核对其他命令。冻结命令、精确代码、文件摘要、图片、身份和窗口核验条件保持既有逻辑。

新增回归先验证仅有不可解析无关命令时返回 `null`；再加入合法 PowerShell 封套的冻结命令及较晚无关命令，验证返回 `verified`，且原生命令标识为 `frozen-command`。

## 红绿证据

- 红：`node --test --test-name-pattern="宿主探测跳过同回合" test/editor/local-codex-identity.test.js`，退出 1，1 项失败。预期 `verified`，实际 `undefined`（原结果为 `null`）。失败位于新用例最终状态断言。
- 绿：`node --test test/editor/local-codex-identity.test.js test/editor/host-diagnostics.test.js`，退出 0，71 项通过、0 失败。最终完整日志：`probe-parse-green.log`。
- 首次默认沙箱运行中，adapter 61 项通过；host-diagnostics 的临时工程写入和本地测试回写受环境限制失败。对同一普通 Node 测试提权后全部通过，未运行独立 Codex 环境。

真实产品核验由主代理沿原诊断执行；本工作树未启动产品服务、投递真实消息或执行真实诊断回写。

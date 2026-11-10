# 集成合并与定向验证

日期：2026-11-10。集成分支：`codex/open-tasks-integration-20261110`。原始发布基线：`1c15370e727f01ad49293ada5c40b8175c164d61`；任务协调基线：`62c9aa2b755d715d1389f92c63b7250bc48ffc4a`。

## 合并记录

以下合并均使用中文说明与 `--no-ff`，提交钩子正常执行，无合并冲突。每次核对交付分支、实际文件范围及暂存区；既有用户修改和 root 协调状态未纳入合并提交。

| 任务 | 交付分支 tip | 集成合并 SHA | 合并后适用验证 |
| --- | --- | --- | --- |
| P05 | `b6d275a0c17ec01f2b063a89efa3b6ef1a4d5ec4` | `8268304f49126573323bae5d66559523c726e53b` | `project-change`、`manual-binding`、`local-codex-identity` 三文件 89/89 通过 |
| W08 | `d1d320f36b42f1e770708d3965069b85bb48912f` | `b13c0dafcc27b1bb482206e3b9c9068cbf1a9d08` | 七份变更文档的 174 个本地链接全部可解析 |
| P04 | `3b603dc07e1c2f7dbae5533eca0f32520caa3454` | `661989589874248a0d380ea111d1d4ee602e87bd` | 纳入下述 163 项联合检查；新增管理恢复链通过 |
| P06 | `73df9d754eab2e7ecda3b1b4d234ddda1aad5f7e` | `89e5278814d6f35bcdc287418dd1b3b7c813235f` | 纳入下述 163 项联合检查；原生移动、冷重开与缺项检查通过 |
| P02 | `50e6d1e3f831e1264c32e5e4fb40c1d17ea72448` | `9d17ce33b399c5c63316da8fe66346ca405e77ab` | `client-settings.test.js` 14/14 通过，含 Windows 系统只读程序核验 |
| U07 | `8384ba3f955528187dd14a672826fb0e13c6e0c9` | `0998e93133ecc37a63dd3f82a206662a91a09b8a` | 任务与验收记录的 22 个本地链接全部可解析；本票产物 14/14 复核沿交付证据复用 |
| U02 | `ffaca232a55352022636139bf0fb25f4b0a27f54` | `848c13603d14ecb9323776c9bdb95600381acdd2` | 两个插件测试文件共 9/9 通过；未安装插件 |
| P13 | `13876fbdf925e78fe438570ebb04188ca4d9538e` | `843daf10115ee416ac187e752cd97bba2022a037` | `project-onboarding.test.js` 17/17 通过，与上述两个插件文件串行合计 26/26 |
| P07 | `ba3020a1eecbdd88ddf07bab57600b60c1148785` | `72588411d9ef1abca005f86de0bf4a7c5427f6c2` | `pending-drafts.test.js` 31/31 通过 |
| U09 | `747de57df90c19d915dc5e0271ae200daf2f6b74` | `4c7224c1996b36b77d214a01a37dbf52dc1ce1e8` | 两份文档的 17 个本地链接全部可解析 |
| P09 | `b2e9ba4545b473325d93e099f9a2cd9c4f89832e` | `379cd04d4c1e839fb0853671254af12bcac1d77e` | `scoped-artifacts.test.js` 11/11 通过，含公开预检、发送前资料变更拒绝及界面返回 |
| U05 | `82b11d305d5fbb53977a952da9e564b92e4fc20f` | `272bb7f81218038eb9e7d0e0de71965eb542b402` | `screenshot-restyle-workflow.test.js` 3/3 通过，含冻结六规则、未知不重投与迟到候选保护 |
| U15 | `fa85bc96278442564ca5f5b5376a0c7178900f65` | `619b3212c2229e5538f1ffd9833a3d4b3409bca2` | 两份文档的 8 个本地链接全部可解析 |
| U14 | `6b393eba70daa259ade6c22fef6b7be89b841ff0` | `057082fd04156503f4e144f6f5cbe65457d2bbdf` | `layout-adjustment.test.js` 1/1 通过，验证默认美术保留要求与用户修订保持 |
| U16 | `ba850065c2f2a74f8ba1f700b333ebed7e9aa881` | `c03b75921ee3c78b65d39fe850c15ccaf21b576b` | `visual-drafts` 与 `export-browser` 的三条变化链 3/3 通过，含真实无头 Edge 矩形组合与实际源图摘要 |
| U10 | `02a4bdc8f61b0be7d101711743cdedbd39668b07` | `bee4be0685d4c73648048981e7a9c19eef7efeea` | 三份 Markdown 的 17 个本地链接全部可解析，两份 JSON 解析通过；98/98、生成核心 65/65 及真实源复用沿交付证据复用 |
| 审查整理 | `3e68696d4b53e0a33944f09ace90d5bf3c3cddc5` | `84ebed1ae4d072db9deee620b64424d0344c2da1` | `pending-drafts.test.js` 31/31 通过，三个异步边界沿统一纯函数保持；语法与差异检查通过 |
| 原生挑战路径核验 | `4d36872a35d0861efda58c01048b3c328316cdd4` | `8044ca5d441b959a59a515906c18e38b49b8ef88` | `local-codex-identity.test.js` 60/60 通过，等价 Windows 分隔符通过，不同文件与非绝对路径拒绝 |
| 更换项目后主聊天复用 | `73529226c3036a99a2ac9afe014d5e8bfb82b102` | `2faff3e3ba43f5bcc4864c7c4c124e41fe4fb0fe` | `current-session` 精确五项 5/5、`conversation-bindings.test.js` 12/12 通过，合计 17 项 |
| 原生命令解析异常隔离 | `e21bd308990ec3e319a04afdb68b14f5ca88a5cd` | `a5dd39ba64e4ca5e616611f68090094bc9f1c534` | `local-codex-identity.test.js` 与 `host-diagnostics.test.js` 合计 71/71 通过 |
| P12 | `460bdb6cef1fd3e960458da96b051ff0eb789487` | `21a59e45d7da97e41b8a58262da23070996fc835` | 三份 Markdown 的 59 个本地链接全部可解析，静态证据 JSON 解析通过；交付静态 47 项核对沿原回执复用 |
| 插件入口凭据更新 | `f8f48607aa2be405fcdf175a364d898b5586a392` | `4c0430d83b0fa2e0f250a187562ac76ed5cd962b` | `codex-plugin-credentials`、`codex-plugin`、`codex-plugin-panel` 三文件 14/14 通过 |
| 当前聊天连接时效 | `c3b0e28cf823639b36c8fa425d7974a3a9fcfe30` | `3c19afad9c88a7c5e0dc433562736d7a8fc733ba` | `current-session` 四条续期链 4/4、`role-routing.test.js` 10/10 通过，合计 14 项 |

每次合并差异及相应批次均执行 `git diff --check`，通过。W08、U07 保持各自已成立的完成条件；其他任务的真实宿主、产品浏览器、质量或并发未验项仍按各票保留，不由定向测试数量替代。

## 联合检查及通知等待边界

在集成 `89e5278814d6f35bcdc287418dd1b3b7c813235f` 上执行：

```text
node --test test/editor/current-session.test.js test/editor/management-recovery.test.js test/editor/conversation-availability.test.js test/editor/local-codex-identity.test.js test/editor/project-change.test.js
```

首次结果为 **163 项中 160 通过、3 失败，退出 1**。三项均在 `current-session.test.js` 的 `waitNotice` 报告“未收到原请求通知”，尚未进入业务终态后的只读与领取断言：

- `业务completed后的已排队通知仅GET且不能首次领取，原结果保持`
- `业务failed后的已排队通知仅GET且不能首次领取，原结果保持`
- `业务unknown后的已排队通知仅GET且不能首次领取，原结果保持`

同一代码随后精确复跑：

```text
node --test --test-name-pattern='业务(completed|failed|unknown)后的已排队通知' test/editor/current-session.test.js
```

结果 **3/3 通过，退出 0**。再完整单跑 `node --test test/editor/current-session.test.js`，结果 **61/61 通过，退出 0**。期间没有修改业务或测试。其余四个文件在首次联合运行中均通过。

这些结果证明同一集成代码在上述精确与完整单文件复跑中通过；首次联合检查的三项等待失败记录仍有效。多代理并行测试负载是候选解释，根因未确认；不得将后续通过改写为首次联合 163/163 通过，也不据此宣称并发时序问题已修复。

## 环境与验收范围

合并后检查使用 Windows 普通 Node 测试进程、独立临时工程和测试端口。测试临时目录限定在 `.scratch/open-tasks-20261110/merger-*-test-tmp`；未启动独立 Codex 环境或初始化沙箱账户。

P05 首次在普通受限环境运行三文件时，34 项因创建临时工程写盘 `EPERM` 失败，55 项通过；该次没有取得对应业务通过结论。使用独立工作树内临时目录并经平台批准运行同一普通测试后，89/89 通过。后续需要回环 HTTP 或系统只读核验的相关专项沿同一允许边界执行。

本记录的合并后验证没有启动、重启产品服务，没有创建真实聊天、发送真实业务、调用图片或安装插件。U05 源码节点为 `272bb7f81218038eb9e7d0e0de71965eb542b402`；U15 合并仅含文档；后续 U14 在 `057082fd04156503f4e144f6f5cbe65457d2bbdf` 更新前端默认美术保留要求。U16 在 `c03b75921ee3c78b65d39fe850c15ccaf21b576b` 更新同面板的冻结源版本摘要，与 U14 默认文案共存；该前端文件语法检查通过。后续 U10 仅含任务、日志与样本证据，`src`、`public`、`test` 相对 U16 节点无差异，未重跑其生成核心大集。产品统一地址仍由 root 维护为 `http://127.0.0.1:4325/`，实际加载版本与浏览器结果沿 root 现场记录核对。各票旧固定版本、真实样本、交付前回归与本记录的合并后专项分别保留适用范围，不累计为一次完整全仓回归。

审查整理仅修改草稿准备比较逻辑及对应证据；三处调用与原拒绝提示、提交意图登记门禁保持。该阶段产品源码节点为 `84ebed1ae4d072db9deee620b64424d0344c2da1`，root 随后冻结产品与测试目录执行全套回归。完整结果及后续获授权的身份核验增量见下节。

## 冻结全套与身份核验增量

root 已报告冻结源码 `84ebed1ae4d072db9deee620b64424d0344c2da1` 的完整回归结果：121 个测试文件、1461/1461 通过，`sourceUnchanged:true`。该结论适用于身份路径补修前的冻结代码。

后续真实同一原挑战在 Windows 原生事件中使用重复反斜杠路径，原字符串比较把同一绝对文件判为不同目标。独立修复仅修改 `src/editor/local-codex-identity.js` 与对应测试：先要求绝对路径，再复用既有 `pathKey` 比较规范路径；原线程、项目、宿主、摘要、时间窗及原生回执结构核验保持。正式提交为 `4d36872a35d0861efda58c01048b3c328316cdd4`，合并为 `8044ca5d441b959a59a515906c18e38b49b8ef88`。

修复交付前的增量证据为身份适配器 60/60、`current-session` 与 `local-codex-probe` 关联 63/63，以及同一真实原挑战的只读核验摘要；合并后独立运行 `node --test test/editor/local-codex-identity.test.js`，60/60 通过，失败、取消、跳过均 0。该组包含重复反斜杠及正斜杠的等价文件、不同文件重复分隔符、非绝对路径、重复及冲突回执等保护。合并差异与工作区空白检查通过。

新源码 `8044ca5d441b959a59a515906c18e38b49b8ef88` 的本次合并后证据是上述 60 项窄回归，不宣称已重跑完整 1461 项。产品重启、沿同一原结果补存和现场验证仍由 root 负责；本合并代理未启动产品、发送消息或执行回写。真实核验摘要由 root 保存在 `.scratch/open-tasks-20261110/source-main-identity-diagnosis.json`，未随这次两文件修复提交。

## 更换项目后主聊天复用增量

后续两文件补修在 `assertExclusiveBinding` 中处理同工程同一当前归属的兼容连接单历史：历史无 `currentSession`、其角色及界面与原槽匹配、宿主／项目／聊天与当前绑定完全一致，且当前绑定具备本次独立核验证明时，允许沿同一主聊天准备另一职责。历史记录保持原样；跨工程、其他界面、普通聊天跨角色共享及伪造证明仍受原门禁保护。

交付前关联 89/89 结果沿修复代理证据复用。合并 `2faff3e3ba43f5bcc4864c7c4c124e41fe4fb0fe` 后执行：

```text
node --test --test-name-pattern='更换项目后接入|当前主聊天缺失职责|普通聊天已承担|当前聊天模式始终拒绝跨工程|同一真实核验当前聊天分别接续' test/editor/current-session.test.js
node --test test/editor/conversation-bindings.test.js
```

结果分别为 5/5、12/12 通过，失败、取消、跳过均 0。新增链经过项目更换、同候选独立接入、另一职责复用、原连接单与项目历史保持及冷重开；相关排他与并发保护通过。合并差异空白检查通过。本次新源码的合并后结果为上述 17 项窄增量，不将 `84ebed1a` 的 1461 项全套或 `8044ca5d` 的 60 项适配器结果改记为新源码完整回归。真实原操作复验、保存和同地址重启由 root 处理，合并代理未执行这些动作。

## 原生命令解析异常隔离增量

原生探测读取同回合多条命令时，无关命令的显示封套可能无法按已观察的 PowerShell 编码解析。本次为 `nativeCommand` 解码边界增加异常捕获，无法解析的单条命令返回 `null`，不会中断后续冻结命令核验；原命令、回合、原生证据及结果摘要匹配要求保持。公开 `verifyProbe` 回归先确认只有坏命令时拒绝，再确认同回合合法冻结命令存在且较晚坏命令出现时，只认定该合法命令。

合并源码 `a5dd39ba64e4ca5e616611f68090094bc9f1c534` 后执行 `node --test test/editor/local-codex-identity.test.js test/editor/host-diagnostics.test.js`，结果 71/71 通过，失败、取消、跳过均 0。合并差异及工作区空白检查通过。证据说明随 `.scratch/probe-parse-evidence.md` 交付；本次仅适配器两行异常边界、公开回归及该证据三个文件。旧冻结全套结果及前两轮增量各自保持原适用版本；当前源码只声明本次 71 项合并后窄回归通过。root 负责同地址升级与原诊断查询，合并代理未发送新诊断、执行真实回写或操作产品服务。

## P12 综合文档整合

P12 在 `21a59e45d7da97e41b8a58262da23070996fc835` 仅合入四份任务与证据文档。合并后逐条检查三个 Markdown 文件的 59 个本地链接，全部可解析；静态证据审计 JSON 可解析；合并差异与工作区空白检查通过。产品与测试目录相对 `a5dd39ba64e4ca5e616611f68090094bc9f1c534` 无差异，当前全套运行期间没有合入待调度的插件源码。

本票第 2、3、6 项继续开放，未添加完成 `Resolution`。清洁配置设置后接入的同一完整现场链尚未成立；原草稿 `p07-local-cancel-20261110` 在项目更换前已经取消，文字表单与就绪预检不能证明该草稿在更换后重审并唯一提交。历史兼容联合测试、当前主聊天及真实现场证据按各自版本和样本引用，本次文档合并没有新增产品测试或外部动作。root 的授权账本、任务状态、映射同步及原用户文件保持各自未提交状态。

## 全套基线后的插件与连接时效增量

root 已确认 `a5dd39ba64e4ca5e616611f68090094bc9f1c534` 完整回归 1468/1468 通过，测试会话 `13065` 退出 0，`sourceUnchanged:true`；最终回执与日志摘要已由 root 核对，纯证据提交为 `c1414bc64c67aff7ba6389e90a63c62800e24560`。root 随后正式解除源码冻结，授权先插件凭据补修、后连接时效补修；该全套结论不外推到下述新源码。

插件最终交付 `f8f48607aa2be405fcdf175a364d898b5586a392` 已同步 `60adf28e`，合并前核对其生产 `server.mjs` 及新增凭据测试相对原交付 `5b4edef9` 字节相同。实际五文件为一个插件源码、一个公开测试及三份独立证据。只读 GET 收到 403 后最多读取一次同一本机入口凭据；凭据发生变化时重查同一资源一次。POST 继续只发送一次，错误及未知分别反馈。合并 `4c0430d83b0fa2e0f250a187562ac76ed5cd962b` 后运行三个插件文件，14/14 通过，失败、取消、跳过均 0。

随后合并连接时效补修 `3c19afad9c88a7c5e0dc433562736d7a8fc733ba`，实际七文件：统一预检接入已有 `inspectBinding`、公开续期入口及其文档与回归。过期主聊天独立阻止开始，资料与可用性事实保持；复用编辑职责从规划原接入记录准备、核验并保存续期，缺少新原生证据时拒绝，双绑定和原输入保持。合并后执行：

```text
node --test --test-name-pattern='公开业务预检独立阻止过期主聊天|编辑职责从界面沿规划原接入续期|会话续期经全新原生挑战|连接代次变化后新原生挑战' test/editor/current-session.test.js
node --test test/editor/role-routing.test.js
```

结果分别 4/4、10/10 通过，失败、取消、跳过均 0。`host-operations.js`、`server.js`、`conversation-workbench.js` 语法与合并差异检查通过。交付前五组 139/139 及同步后新增两例 2/2 保留在本票证据，本次不重记为合并后全套。P06 没有完成 `Resolution`，真实固定地址反馈及原生续期等待 root 核对。合并代理未启动产品、操作真实插件缓存、打开真实身份挑战或投递业务；原用户两文件保持未暂存。

## U02 单文字真实回流文档整合

交付分支 `codex/ot-u02-live-proof-20261110` 最终提交为 `6014fcafb47eae6f2207bdd144d600dbda6354fd`，包含集成基线 `244c4889be9798c09326c66abac204a8a5173a17`；文档提交为 `01589b4f`。以中文非快进合并 `1f048b66f7c5935daaa1b5421055397ac714f9c0` 整合后，相对原集成只改变 U02 票据及其验收页两份 Markdown。

合并后独立检查两份 Markdown 的 30 个本地链接，全部可解析；完成请求、采用差异、冷重开、再次读取及原授权账本五份 JSON 可解析且关键断言通过：唯一原请求为 completed，页面内容唯一差异为授权实例的 content，revision117→119，冷重开保存字节完全一致且原请求记录1条，文字请求1/1、图片0。合并差异空白检查通过。真实 MCP 工具、原生主聊天与本地完整编辑器证据各自保留适用边界；实际 MCP Apps 面板仍待验，U02 保持开放，未添加完成 Resolution。

本次仅文档整合与现有证据静态复核，没有新增或重跑产品测试。原用户会话计划与奖励当前状态两文件合并前后 SHA256 相同，暂存区为空；产品服务及真实宿主动作由 root 维护。本次合并代理未执行产品或外部操作。

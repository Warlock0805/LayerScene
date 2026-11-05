# 现有Windows客户端本地桥接核实

核实日期：2026-11-05。记录时间：08:11 UTC（北京时间16:11）。范围为现有客户端程序包、无聊天的只读目录调用，以及自动创建聊天的调用边界。未实施产品功能。

## 分项结论

| 能力 | 证据类型 | 结论 |
| --- | --- | --- |
| 外部Node进程连接现有桌面工具管道 | 真实请求 | 已完成一次`tools/list`，请求未携带工作聊天标识；返回58项工具，包含`list_projects`、`list_threads`、`create_thread` |
| 无聊天读取现有桌面项目目录 | 真实请求 | 已完成一次`taskProject/list`，返回4个项目；包含用户指定的“叠境测试”。宿主签名、请求随机数及执行环境绑定检查通过 |
| 普通用户独立启动LayerScene后的连接发现 | 未验证 | 本次管道地址及验签公钥由当前宿主进程环境提供，执行环境标识来自经核对的现有桌面子进程。未证明从桌面快捷方式启动LayerScene、关闭当前聊天或客户端重启后仍能发现连接 |
| LayerScene无聊天自动创建并绑定 | 静态定位，未运行创建 | 桌面工具包装要求真实执行器聊天上下文；独立创建入口尚未建立。未借用开发聊天、伪造聊天/回合身份或调用`create_thread` |
| Windows复用桌面共享App Server连接 | 静态定位 | 当前程序包的默认共享daemon路径显式要求`process.platform !== win32`；不满足条件时选择stdio。不能将其他平台的共享socket路线直接用于本机 |

本次证明的是特定版本、当前宿主环境下的真实只读能力，不是通用外部集成支持承诺，也不关闭任务01或整份规格。

## 程序文件身份

目标仅限当前已安装客户端：

`C:/Program Files/WindowsApps/OpenAI.Codex_26.1013.4894.0_x64__2p2nqsd0c76g0/app/resources/app.asar`

- ASAR长度：582072504字节；索引JSON长度：5852962字节；原始索引遍历得到21073个文件条目。
- ASAR SHA-256：`bbec1d64e135b718a154b31655bb8ad9a39472bac1b2cabba991a9d97a339dd8`。
- `package.json`中的包名为`openai-codex-electron`，版本为`26.1013.40934`，入口为`.vite/build/early-bootstrap.js`。包内版本与Windows安装路径版本分别保留，不将其混为同一字段。

| 精确成员路径 | SHA-256 | ASAR声明摘要核对 |
| --- | --- | --- |
| `package.json` | `f124325a0bd4c8b6dc152f1f417bc806b333c2179a07619b0205012422195e43` | 一致 |
| `.vite/build/preload.js` | `a3e622f8d80a83e58fb3cfcc640fa7e14e6461cccdae9ef7d7b0c821dde256b7` | 一致 |
| `.vite/build/main-C4DYk222.js` | `c8a2af504b21314fa6a64ad1b4ec83dbad80033ede902caf9978fd9c74a2c175` | 一致 |
| `.vite/build/application-network-startup-DB1VeU3v.js` | `c338bbdde151467554d63beea59206848ca38a68abe16b0477d983a172c67578` | 一致 |

REA对`package.json`及`preload.js`进行了选择性静态分析：完整父证据ID为`ev_4a4eae10f0f5ae01f9ff7948a82b10e851e12d38d1dc29ffa23482c2c6950af4`，摘要证据ID为`ev_bc5c8fb31229079e358edffc6d7981612812e969673f3373e7fa922c5cd07e0b`。仅选择两项源码，其余成员关系未分析；未执行程序包代码。整个归档盘点发现8项unpacked原生文件与ASAR声明摘要不一致，按`record-and-continue`保留为不可信观察；不使用这些原生文件建立本报告的协议结论，也不据此断言原因或恶意修改。所选脚本的逐项摘要一致不等于发行签名验证。

## 静态调用依据

以下位置为UTF-8解码后字符串字符偏移，便于同摘要文件复核，不是文件行号或字节偏移。

| 文件与字符偏移 | 观察到的实现 | 适用边界 |
| --- | --- | --- |
| `main-C4DYk222.js`约2692348 | 项目管理器发送`project/list`并按`nextCursor`分页 | 证明当前发行物具有该请求实现，实际只读探测使用下述桌面桥接口，未直接调用此请求 |
| 同文件约307430 | `Moe`建立桌面工具管道、生成Ed25519密钥对、返回验签公钥；Windows管道名具有随机部分 | 静态路径不是实际可连接地址；实际请求只使用宿主已提供地址，未扫描或猜测管道 |
| 同文件约309794 | `Poe`处理`taskProject/list`并签署`domain/request/catalog`；`tools/list`返回工具描述；`tools/call`转入桌面工具分发 | 工具目录与执行工具为不同操作，本轮未执行`tools/call` |
| 同文件约3542869 | `c1e`检查现有桌面执行器ready及相同environmentId，再从项目管理器读取本机项目 | 该目录依赖已就绪桌面执行器，尚未证明所有首次启动、离线、禁用执行器状态均可用 |
| 同文件约3543210附近 | `taskProject/assign`先检查聊天真实执行环境，再调用项目成员归属服务 | 本轮未执行；不能以知道projectId代替创建后归属核验 |
| `application-network-startup-DB1VeU3v.js`约263225 | 共享daemon分支要求非Windows等条件；否则选择stdio | 仅对应本版本分支，不推断所有版本或其他专用传输均不存在 |

另定点读取安装包中的`plugins/openai-bundled/plugins/codex-app-tools/server.mjs`，不启动它：

- 约24845行起，`createCodexAppToolsMcpServer`从宿主交互或执行器元数据取得`threadId`；缺失时抛出`Codex app tools require thread metadata from the executor.`。
- 约24860行起，工具执行带`callerSource`、`threadId`、`turnId`和`callId`进入`tools/call`。工具目录读取不携带这些执行字段。
- 约24990行起，管道地址由`CODEX_APP_TOOLS_PIPE_PATH`提供；传输为4字节little-endian长度头及JSON，帧上限8MiB。

不能通过编造上述调用身份，把面向执行器的工具包装当作已经支持第三方无聊天创建的接口。

## 两次真实只读探测

执行者为独立普通Node程序，经平台审批在当前宿主执行；没有启动Codex、App Server、daemon或沙箱初始化。没有调用本会话`list_projects`或其他宿主工具代替外部请求。

1. 向宿主提供的精确管道发送一次`tools/list`，`params={threadStartKind:"all"}`。核对JSON-RPC响应ID，取得58项工具。结果摘要SHA-256为`d4381cc70d866df238e6da3091ddc2de85c9699de7f8abcf32d6920bee6a89e8`。
2. 定点核对既有桌面执行器进程的父进程和可执行文件路径，读取其明确声明的`--environment-id`。向同一管道发送一次`taskProject/list`，携带该真实环境标识及新生成的32字节随机数；未传聊天标识。用宿主已提供的SPKI公钥验证Ed25519签名，再核对`codex.taskProject.list.v1`域、原请求随机数及请求/目录中的环境标识一致。

项目目录返回4项，目标项目ID为`ed5dcd3b-4390-4d60-969f-cdf5b98e8743`，名称核对为“叠境测试”，根目录字段为非空绝对路径数组。签名载荷SHA-256为`2ac330b5469347fe3db0746fd22c6c771d755d4a3edbc3a69832c302ebcb52a2`。

未输出或保存管道实际地址、验签公钥原文、执行环境标识、其余项目名称/路径或完整目录载荷。公钥用于验证签名，不是登录令牌；未读取、复制或使用私钥和账号凭据。摘要与校验结果用于本次检查记录，不构成可供离线重新验签的完整原始证据包。

## 后续所需证据

自动创建仍需证明三个独立问题：

1. **连接发现与生命周期**：普通用户正常启动LayerScene时，通过明确授权的宿主接入取得地址及身份；不依赖某个开发聊天的继承环境。客户端重启后更新连接，失联显示准备状态。
2. **无聊天创建入口**：使用真实应用身份或明确受支持的宿主创建契约，创建属于所选项目的聊天并取得真实标识；不能伪造调用元数据，也不把目录成功当作创建成功。
3. **本地持久绑定**：保全原创建结果并核实真实项目归属，绑定保存失败或结果未知时核对原操作；返回原功能后仍由用户单独点击开始业务。

内部接口适配涉及支持版本、发现方式和维护成本，应先在方案中明确。当前保留用户要求的自动创建目标，未将辅助发送或手动绑定改为最终流程。

本轮未修改产品代码、权威规格、任务状态、ADR或客户端文件，未创建聊天、发送消息、消费图片预算或重启产品服务。

## 固定IPC与插件新聊天入口

后续核对仍限当前同一客户端程序包及精确入口。

### 固定IPC的真实归属

`application-network-startup-DB1VeU3v.js`字符偏移约277288的`Fc`在Windows返回固定管道`\\.\pipe\codex-ipc`。没有启动客户端提供的路由管理器或创建管道，而是用普通管道客户端连接该精确入口，调用Windows只读`GetNamedPipeServerProcessId`核对服务进程，随后关闭连接。

实际结果：服务PID为30300，进程名为`ChatGPT.exe`，可执行文件为本报告目标版本安装目录中的`app/ChatGPT.exe`。本次未使用继承的App Tools管道地址、未提供工作聊天ID，发送的协议请求为0。该结果证明可以定点发现并连接当前桌面的固定IPC，不证明它提供工程管理接口。

`src-DsLVGakC.js`约1548209处的`v1`与约1552500处的`S1`表明这条IPC用于聊天所有者发现、后续回合、审批、排队及状态协调。已读取的处理器注册中没有新建聊天或项目目录处理器；没有向该入口发送猜测的方法名。该文件SHA-256为`28a0918f01c50b0eb17676e894998ad7182f119d978adf0467ccaac3583f259c`，与ASAR声明一致。

### 新聊天链接的项目参数

`bootstrap-cdWF4rWM.js`约476227处的`gD`实际读取`projectId`，返回`kind:newThread`及项目字段；其SHA-256为`a8fdd0feea4448d66037df9f264aade773f1405299bbccf2418544e4b619b41b`，与ASAR声明一致。`main-C4DYk222.js`约3676731处处理该类型时解析项目，再导航到首页，传入`prefillPrompt`等状态。未发现此处理器发送初始消息或向外部返回正式聊天标识。

因此，“该版本链接解析器支持项目ID”是新增静态事实；“链接已完成自动创建和绑定”仍未成立。本轮未打开该链接。

### 插件从侧栏发起新聊天

本轮实际打开[Plugin Extensions官方说明](https://developers.openai.com/plugins/build/extensions)：侧栏应用可以独立打开，扩展消息发送支持向当前聊天或新聊天发消息。它是宿主承载的MCP App能力，不是普通localhost网页默认拥有的接口。

当前发行物存在以下对应实现，均仅静态读取，所列成员SHA-256与ASAR声明一致：

| 成员路径 | SHA-256 | 观察 |
| --- | --- | --- |
| `webview/assets/app-initial-5851df3f6cb1.js` | `c70d95da34ba7e5962a559dbf68d0102d10b4b47b877f5d9933629bb5a1f3a10` | 约7284968处声明`openai/message`，包含`target:active/new`与可选`send`布尔字段 |
| `webview/assets/message-submission-43662f2770ed.js` | `257b0f144197a607cf5d53ac16b3deea0d4f12a1c6528d4f9356b24cd04918b1` | 新聊天消息提交检查视图是否允许创建，携带真实用户手势及独立入口信息，调用`createMcpAppThread` |
| `webview/assets/new-thread-d4f2d24be932.js` | `69a1ed5c31ae27cb146a4da43ce4cf7a222a22e0e9e0ea2f7f98f9f3d297b0c0` | 存在实际创建及首条消息提交逻辑；App Server分支明确使用`workspaceKind:projectless`，不能直接当作指定项目内创建 |

这为“LayerScene连接助手插件→宿主新建临时准备聊天→使用真实调用上下文创建所选项目的正式工作聊天→回写绑定”提供了候选依据。临时准备聊天是可见的额外聊天，并非已经通过测试的隐藏实现细节。其插件安装、宿主能力、真实创建、正式项目归属、回写及临时聊天生命周期都未实测。方案详见[连接助手候选方案](../connection-helper-proposal.md)。

固定IPC归属核对与上述源码阅读没有创建聊天、发送消息、调用图片、修改客户端配置或安装插件。没有据此更新权威规格或任务完成状态。

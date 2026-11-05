# Codex客户端设置实施与验证

日期：2026-11-05

## 已实施范围

- 顶部“Codex连接设置”可从首页及工程到达；展示程序位置、带来源的版本信息、核验时间与连接代次，自动发现失败可填写程序完整路径并验证保存。
- 九项能力分别显示已核实、尚未验证或不可用：打开客户端、新聊天预填、登录状态、真实聊天身份、消息投递、图片读取、生图契约、工程文件访问、结果回写。
- 客户端选择保存在当前用户私有目录的 `client-connection.json`，原子保存；程序检查失败、版本不兼容、不可达和保存失败保全原有效配置。
- 重开重新核验程序元数据；普通复查、版本变化与暂时能力未知保留连接代次，可信程序身份或明确权限身份变化才更新代次。
- 弹窗隔离背景、约束键盘焦点并恢复原入口；返回保持本地工程和待保存路径输入。
- 工程备份和独立恢复使用自己的本机连接，配置身份不在HTTP状态中展示。

## 只读系统边界

生产发现仅查询当前系统 `codex://` 注册命令，不扫描其他目录。Windows程序检查仅读取指定文件的产品版本、产品名和有效发布者签名，不执行所选程序。

“打开客户端”通过的条件包含：产品为Codex、有效OpenAI或Microsoft发布者签名，以及注册命令中的exe与被核验程序完整路径一致。选择未注册到 `codex://` 的程序不会声称该选择已能用于打开；不猜测程序URL参数。其余能力没有证据时均为尚未验证。

2026-11-05在本机当前受限进程执行实际只读发现，返回 `{"discovered":null}`，仅证明在该进程可见的注册边界未发现可解析程序。该次注册探测未取得真实客户端程序身份、版本、登录或绑定成功证据。没有运行Codex CLI、启动独立Codex环境、初始化沙箱、读取凭据或数据库、修改客户端或系统配置。

## 受控联合验证

使用全部真实编辑器模块、真实HTTP服务和临时私有配置；仅程序发现和文件身份/兼容证据由受控系统边界提供。自动化服务使用临时端口，不维护或打开产品服务。

TDD采用已确认的设置界面、HTTP与持久存储seams，逐片先红后绿。入口缺失、接口不兼容未拒绝、暂时未知错误增加代次分别有失败结果，再补足对应实现。

`node --test test/editor/client-settings.test.js test/editor/manual-binding.test.js test/editor/runtime-settings.test.js test/editor/data-location.test.js test/editor/data-migration.test.js`：75项通过。02的10项设置测试覆盖发现、手动选择、保存重开、版本变化、分项未知、不兼容与不可达、保存失败保全、未知配置版本保全、连接代次、焦点返回、备份及另一用户独立恢复。

已在任务01实现上验证设置联动：真实设置界面保存→唯一绑定入口首次提示→再次点击→受控打开一次→可信签名身份回写→项目与规划聊天原子保存→返回原工程并保留输入。版本复查保留连接代次，同单重复核对与重复回写不重开、不派发业务。已保存程序的打开能力失效时保留失败连接单，恢复设置本身不重开；用户停止原单并再次两次点击后才发起新单。可信身份改变后旧单回写被409拒绝，既有记录保持且显示saved-unverified。

## 验收限制

任务01完整路径的配置联动已完成受控联合验证。真实新聊天打开、项目选择、手动发送及可信回写没有执行；受控程序身份和能力结果不能替代真实客户端证据。当前记录不声明任务02全部验收完成。


## 公开边界

- `GET /api/client-connection`：以现有编辑器令牌或cookie认证，无body；只发现和核验，不打开客户端、聊天或消息，不生成业务。检查会原子更新已有私有配置的核验时间。返回 `status`（`unconfigured`、`partial`、`unavailable`）、`message`、`client`（程序位置、`version`与`versionSource`，或null）、九项 `capabilities`（各自的 `status` 为 `verified`、`unknown`、`unavailable` 及 `detail`）、`saved`、`generation`、`checkedAt`。检查失败通过实际状态和恢复提示表达；认证与并发冲突沿用HTTP错误。
- `POST /api/client-connection/program`：以现有编辑器提交令牌认证，body为 `{executable: 程序完整绝对路径}`；验证通过后原子保存。检查失败不替换原配置。
- `createClientConnection(options)`：`discover`、`inspectProgram`为只读系统边界，测试仅替代这些边界，生产读取指定注册和文件元数据。`inspectProgram`可返回经可信适配确认的 `permissionIdentity`，普通能力结果从已核实变为未知不构成权限变化。
- `getConnectionGeneration()`：公开异步只读getter，返回当前用户已保存配置的连接代次，未配置为0；不打开、不发送、不重新核验或发布配置。已知的可信身份与权限变化通过 `check()`、`select()` 原子发布后反映到代次。
- `prepareOpen()`：有已保存程序选择时重新核验其打开能力；必须确认该exe是当前系统注册的Codex目标。尚未保存扩展设置时沿用任务01已有系统打开契约，不把其他未知能力变为初次打开前提。
- `requireCapability(id)`：执行当前检查，只有指定分项明确为 `verified` 才通过；不会用“打开客户端”代替身份、消息或图片能力。
- `createManualBinding` 接收 `getConnectionGeneration`，连接单及摘要冻结 `connectionGeneration`；回写和正式发布前均核对。规划绑定持久保存该代次。`inspect`在代次改变时保留已保存绑定并返回 `savedBinding:true`、`bound:false`、`bindingStatus:'saved-unverified'`。


## 指定已安装程序的元数据

2026-11-05已对指定文件 `C:/Program Files/WindowsApps/OpenAI.Codex_26.1013.4894.0_x64__2p2nqsd0c76g0/app/ChatGPT.exe` 完成只读元数据核实：

| 字段 | 已读结果 | 含义 |
| --- | --- | --- |
| ProductName | Codex | 可执行文件产品名称 |
| ProductVersion | 155.0.8059.80 | 程序文件版本 |
| CompanyName | OpenAI OpCo, LLC | 可执行文件公司字段 |
| Authenticode | Status=Valid；OpenAI发布者 | 指定文件的有效签名证据 |
| Windows包版本 | 26.1013.4894.0 | 安装包标识中的包版本 |
| ASAR应用package.json版本 | 26.1013.40934 | 任务01已有ASAR应用元数据证据中的应用版本字段 |

程序文件、Windows包及应用package.json版本分别记录。生产 `inspectCodexProgram` 读取ProductVersion并返回 `versionSource:'program-file'`；设置显示“程序文件版本”，同时显示“应用版本尚未核验”。本设置检查接口未读取ASAR应用package.json，不把155.0.8059.80作为已核验的Codex应用版本或应用兼容版本。可信受控适配可明确返回 `versionSource:'application'`，设置据此显示“应用版本”；来源未声明时显示来源尚未核验。

本次补修只增加版本来源传递、私有保存与设置文案，未增加目录扫描、ASAR解析或外部接口。版本字段不参与连接身份和权限代次判断，也不提供应用兼容结论；能力仍按各动作证据分别显示。指定文件的产品与签名证据不替代系统打开契约、登录、真实身份回写或业务能力验证。

在 `d80b0bf23d89acbe7bb30990f2609b6ff915a14a` 集成基线上执行 `node --test test/editor/client-settings.test.js test/editor/manual-binding.test.js`，24项通过。版本来源测试先因HTTP缺少 `versionSource` 失败，再通过真实设置界面验证程序文件版本与明确应用版本分别显示，真实聊天身份继续为未知；原绑定相关测试均通过。

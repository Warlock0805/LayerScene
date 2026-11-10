# 跨项目资料访问验收

日期：2026-11-10。任务：[连接09](../issues/09-scoped-artifacts-access.md)。代码基线：`1c15370e727f01ad49293ada5c40b8175c164d61`；分支：`codex/ot-p09-20261110`。

## 软件结果

当前任务资料从安装目录与工程受验证位置解析。新交接包含现行 `docs/adr/0008-current-chat-coordination.md`；原请求仍通过 `verifyFrozen` 核对原 manifest，不补写历史交接。首次预检在宿主访问核验返回后重新检查资料类型和 SHA-256，期间缺失或变更时返回具体文件和恢复动作。

已确认的两个行为差项及红绿结果：

| 行为 | 修复前 | 修复后 |
| --- | --- | --- |
| 公开预检等待宿主核验时安装协议改变 | `preflight.ready` 错误返回 `true`，新增断言失败 | `ready:false`，资料 `blocked`，列出摘要变化及重新检查动作，投递0次 |
| 画布填写修改要求，宿主访问从拒绝转为允许后正式提交 | 交接中缺少现行工程主聊天 ADR，新增断言失败 | 交接包含安装目录的 ADR-0008；原输入保留、返回画布，正式请求仅投递1次并持久为 `queued` |

前两次沙箱内试跑分别因临时目录原子保存 `EPERM`、本机随机端口访问 `EACCES` 未进入行为断言。随后在已授权的普通测试进程中使用隔离临时工程完成上述红绿循环；未启动独立 Codex 环境。

## 验证

```powershell
$env:TEMP=(Resolve-Path '.scratch/p09-test-tmp').Path
$env:TMP=$env:TEMP
node --test --test-timeout=30000 --test-concurrency=1 test/editor/scoped-artifacts.test.js test/editor/role-routing.test.js test/editor/manual-binding.test.js test/editor/host-diagnostics.test.js test/editor/current-session.test.js
```

111/111通过，失败0、取消0。测试使用真实编辑器模块、临时HTTP服务、临时文件及持久工程；Codex身份、可用性、资料访问和投递边界为受控返回。界面验证由 `openEditorPage` 执行真实前端模块及HTTP请求，属于受控浏览器边界，不是产品浏览器现场证据。

跨磁盘核对单独执行：

```powershell
node .scratch/portable-codex-connection/evidence/20261110-p09-cross-volume-controlled.mjs
```

使用当前E盘工作树的真实安装资源及C盘真实临时工程、选定PNG，经公开 `/api/projects/:id/conversations/preflight` 核对中文和空格路径、资料摘要；HTTP200、`ready:true`、投递0次。完整绝对位置与manifest见[受控跨盘回执](20261110-p09-cross-volume-controlled.json)。临时工程随后删除，回执保留当时路径。脚本要求安装和临时工程位于不同磁盘；运行时无需修改个人临时目录设置。该结果证明软件解析，不证明Codex宿主访问。

## 逐项核对

| 票内验收项 | 已证 | 待验及边界 |
| --- | --- | --- |
| 1 四类位置及解析来源 | manifest分列installation/data/project/codexWorkspace；参考、稳定数据迁移和独立副本通过受验证索引定位 | 真实跨项目宿主仍待验 |
| 2 初始化及业务准确交接 | manual-binding/current-session及本票正式业务测试通过；manifest冻结绝对路径、版本和摘要，现行ADR从安装目录交接 | 不以受控binding中的项目名代替真实归属 |
| 3 中文、空格、跨盘及升级历史 | C/E跨盘公开预检、当前安装位置切换、原冻结路径与摘要保持均通过 | 真实跨项目访问仍单列 |
| 4 提交前存在、来源、摘要及访问 | 本机核对、未知/拒绝宿主返回、逐文件宿主返回绑定、首次及发送前核验期间变更均通过 | 当前运行宿主的不同工作上下文实际读取尚无证据 |
| 5 缺失/变更/权限受限局部阻止 | 具体资料和恢复动作、输入保留、返回、无关参考缺失不阻止局部文字操作、未授权时0投递通过 | 固定产品地址浏览器现场待root核对 |
| 6 副本与旧历史保护 | 独立恢复及数据迁移用当前索引；旧素材、manifest和指纹保持，索引损坏拒绝通过 | 不扩写为新副本获得旧执行权 |
| 7 真实临时资料及受控宿主 | 11项本票测试加关联测试、跨盘公开预检覆盖上述软件行为及投递次数 | 没有新增真实聊天、消息或图片调用 |
| 8 真实不同工作上下文宿主限定访问 | 无本票适用证据 | 保留未验；同目录主聊天专项和受控跨盘结果均不替代 |

## 真实最小缺口与root接手

当前 `server.js` 已将资料检查连接到真实宿主诊断适配；不能沿用旧实现记录中“没有生产适配”的历史描述作为当前代码结论。诊断证据须与当前工程、职责binding及连接代次匹配，并覆盖当前manifest每个路径和摘要。新增ADR属于新资料范围，已有宿主证据若未覆盖该文件，按现有机制继续待核对。

仍缺一个已存在、真实归属可核验的Codex项目及聊天，其实际工作位置与产品安装目录不同；还缺与其对应的已有LayerScene隔离工程、一个明确选定素材的实际路径和本次限定访问证据。root已确认当前没有此样本。没有这些身份和对象，不能生成合格的原生跨项目证据。

root选定样本后，最小资料范围为该次产品预检返回的 `artifacts.files`：安装目录的 `AGENTS.md`、`CONTEXT.md`、ADR-0003、ADR-0006、ADR-0008、`docs/codex-editing.md`，以及当前工程中那一张明确选定素材；取实际manifest绝对路径及摘要，不从聊天工作目录找同名文件。`project.json`仅为可变位置提示，不伪造冻结指纹。可用零图片流程核对实际读取、原生宿主证据及一次原请求；若需要给既有聊天发送只读诊断消息，仍须具备该动作的明确授权，本票没有新增该许可。

产品浏览器验收由root在 `http://127.0.0.1:4325/` 完成：保留一条局部修改输入，打开“项目与聊天”核对业务能力，检查待核对资料及恢复动作，返回画布核对输入保持；实际访问证据补齐后，检查同一范围的正式交接与唯一请求。当前未启动、重启产品服务或打开新的产品验收地址。

本票软件差项及可独立执行的受控验证已完成；真实宿主跨项目访问和固定产品浏览器现场条件保持未验，票不填写完成Resolution。

## 集成版本复验

已将集成 `843daf10115ee416ac187e752cd97bba2022a037` 同步到本票分支，中文合并提交为 `3b8e8a9bc288f7531068abfee09bcc41b9613dc2`。本票实现无冲突；影响资料交接的共享变化为ADR-0003/0006正文更新、当前会话恢复状态、项目更换候选复核及工程引导入口。

```powershell
node --test --test-timeout=30000 --test-concurrency=1 test/editor/scoped-artifacts.test.js test/editor/current-session.test.js test/editor/project-change.test.js test/editor/project-onboarding.test.js
node .scratch/portable-codex-connection/evidence/20261110-p09-cross-volume-controlled.mjs
```

沿上述隔离临时目录配置完成定向复验，104/104通过，失败0、取消0。跨磁盘回执已按集成后当前ADR字节更新，仍为HTTP200、`ready:true`、投递0次。原111项结果属于此前代码基线，当前104项结果证明本次共享边界联动；真实宿主与产品浏览器缺口保持。

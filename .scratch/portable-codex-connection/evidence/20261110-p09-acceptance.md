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
| 1 四类位置及解析来源 | manifest分列installation/data/project/codexWorkspace；参考、稳定数据迁移和独立副本通过受验证索引定位 | 真实不同E盘工作目录已限定读取安装六规则及副本选定PNG，见最终验收 |
| 2 初始化及业务准确交接 | manual-binding/current-session及本票正式业务测试通过；manifest冻结绝对路径、版本和摘要，现行ADR从安装目录交接 | 不以受控binding中的项目名代替真实归属 |
| 3 中文、空格、跨盘及升级历史 | C/E跨盘公开预检、当前安装位置切换、原冻结路径与摘要保持均通过 | C/E跨盘受控；真实跨目录E盘读取另列 |
| 4 提交前存在、来源、摘要及访问 | 本机核对、未知/拒绝宿主返回、逐文件宿主返回绑定、首次及发送前核验期间变更均通过 | 两职责真实原诊断verified，文字预检同editing绑定ready:true |
| 5 缺失/变更/权限受限局部阻止 | 具体资料和恢复动作、输入保留、返回、无关参考缺失不阻止局部文字操作、未授权时0投递通过 | 固定4325实际待核对、恢复动作、通过及原输入返回已补证 |
| 6 副本与旧历史保护 | 独立恢复及数据迁移用当前索引；旧素材、manifest和指纹保持，索引损坏拒绝通过 | 不扩写为新副本获得旧执行权 |
| 7 真实临时资料及受控宿主 | 11项本票测试加关联测试、跨盘公开预检覆盖上述软件行为及投递次数 | 没有新增真实聊天、消息或图片调用 |
| 8 真实不同工作上下文宿主限定访问 | 候选cwd与安装目录不同，两职责精确七文件及图片读取均verified | 仅限定资料与所选PNG；imageGeneration为catalog，不代表实际生图 |

## 真实访问核验要求

当前 `server.js` 已将资料检查连接到真实宿主诊断适配；不能沿用旧实现记录中“没有生产适配”的历史描述作为当前代码结论。诊断证据须与当前工程、职责binding及连接代次匹配，并覆盖当前manifest每个路径和摘要。新增ADR属于新资料范围，已有宿主证据若未覆盖该文件，按现有机制继续待核对。

限定资料为实际manifest中的安装目录 `AGENTS.md`、`CONTEXT.md`、ADR-0003、ADR-0006、ADR-0008、`docs/codex-editing.md`，以及当前工程明确选定素材；取绝对路径及摘要，不从聊天工作目录找同名文件。`project.json`仅为可变位置提示，不伪造冻结指纹。真实访问按下文独立批准的零图片诊断取证，不扩大业务许可。

## 集成版本复验

已将集成 `843daf10115ee416ac187e752cd97bba2022a037` 同步到本票分支，中文合并提交为 `3b8e8a9bc288f7531068abfee09bcc41b9613dc2`。本票实现无冲突；影响资料交接的共享变化为ADR-0003/0006正文更新、当前会话恢复状态、项目更换候选复核及工程引导入口。

```powershell
node --test --test-timeout=30000 --test-concurrency=1 test/editor/scoped-artifacts.test.js test/editor/current-session.test.js test/editor/project-change.test.js test/editor/project-onboarding.test.js
node .scratch/portable-codex-connection/evidence/20261110-p09-cross-volume-controlled.mjs
```

沿上述隔离临时目录配置完成定向复验，104/104通过，失败0、取消0。跨磁盘回执已按集成后当前ADR字节更新，仍为HTTP200、`ready:true`、投递0次。原111项结果属于此前代码基线，当前104项结果证明本次共享边界联动；随后真实宿主与浏览器补证见下节。

## 真实跨目录访问与最终验收

独立批准的候选主聊天`01a1c4c5-8897-7e72-88d6-7a0f28e1bea6`工作目录为`E:\P0021\art\UI\备份`，与安装`E:\LayerScene`不同。独立副本`4097515c-3aca-4862-b3d5-45cd7a7c2ddf`的planning原诊断`probe-00a82c11222d39bf1b75433848b61efa5018a14fe5862c62739ad4ac1bbc23f5`、editing原诊断`probe-abc9c06eafbda279ddcefffd8672cb669eb159539acf69da5d3af776bb3224f0`均GET200、state:verified。两职责分别绑定当前独立binding，六安装规则/协议及选定奖励参考PNG七个绝对文件路径与原字节摘要核对，原生imageRead实际成立。

证据：[planning原诊断](../../open-tasks-20261110/cross-project-planning-diagnostic-state-02.json)、[editing原诊断](../../open-tasks-20261110/cross-project-editing-diagnostic-state-01.json)。初始pending-native来自同回合无关命令解析异常；`e21bd308990ec3e319a04afdb68b14f5ca88a5cd`合入`a5dd39ba64e4ca5e616611f68090094bc9f1c534`后只查询同一原诊断，没有重投。冻结命令、身份、文件摘要、图片读取和时间窗核验门禁保持，交付及合并后适配器61+宿主诊断10共71项分别通过，见[合并验证](../../open-tasks-20261110/merge-validation.md)。

[文字预检](../../open-tasks-20261110/target-text-preflight.response.json)于`2026-11-10T10:00:42.130Z`返回HTTP200、ready:true，editing binding为`3a00c535-cf7b-4819-a4df-175b447ab56b`，真实availability为available/idle；manifest精确覆盖当前六安装文件，任务资料与宿主访问均ready。诊断额外覆盖所选PNG；文字操作不因不需要的参考扩大提交范围。

固定4325实际浏览器填入限定文字要求后进入“项目与聊天→核对业务能力”，先显示六文件待核对与恢复动作；两条原诊断verified后再次核对，六能力、任务资料及宿主访问均显示已验证。返回原功能时`codex-instruction`完整原文保持，没有点击提交，目标文字仍为“原始文字”。现场事实见[root浏览器记录](../../open-tasks-20261110/browser-acceptance.md)。正式交接与唯一业务投递沿111/104项受控验证，票内不要求为现场补证新建业务。

八项适用验收成立，任务填写`Resolution: completed`。真实访问是E盘不同目录，C/E跨盘继续按受控证据分类；imageGeneration的verified仅为native-tool-catalog，不是图片执行或质量结果。原阶段零调用历史保留，不把后续获准只读诊断写成此前发生的动作。

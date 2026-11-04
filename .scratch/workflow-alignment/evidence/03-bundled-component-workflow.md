# 随附组件工作流实施证据

日期：2026-11-03。

## 交付与版本

- 随附版本为 `black-white-pair-ui-assets-2026-10-27`，规则入口、必要 Markdown 参考与 Python 脚本共 42 文件、655,943 字节；逐文件原始字节与源 skill 一致。
- 规则总指纹为 `b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24`。`manifest.json` 列出逐文件 SHA-256，运行时同时核对完整成员、逐文件内容和已验证总指纹。
- 执行适配、只读档案读取与恢复使用同一随附版本。新任务冻结版本、指纹及规则入口，恢复信封沿用该记录；档案结果报告实际读取的版本和指纹。原 Python `layerscene-runtime.json` 校验保持原算法与原规则字节。
- 组件面板提供依赖检查和准备入口；已有兼容 Python/Pillow 直接复用，工具准备在 `.runtime/component-runtime/` 创建专属 venv 并安装已验证 Pillow。Pillow 10.3.0 是支持基线，更新版通过所需能力自检后可使用。
- 依赖问题在提交和原事务登记前阻止受影响操作，返回具体原因和处理路径；已有 PNG、工程保存和重开仍可使用。图片许可、内容审核和质量失败继续由原协议区分。

## 确定性验证

运行环境为 Windows，Node.js `v24.22.2`、Python `3.11.3`、Pillow `10.3.0`。实际能力探测通过 PNG 编解码、裁区、alpha 通道与直方图、深浅底合成和 LANCZOS 检查。

测试先观察到公开检查与准备入口 404、缺依赖提交未拒绝、规则损坏后误登记新事务、档案或恢复缺少版本返回等失败，再补齐对应行为。测试边界为编辑器/Codex 操作经工程应用服务形成的可观察工程状态、原执行记录和交付文件。

- 相关既有回归：`node --test test/editor/component-generation.test.js test/editor/component-skill-resume.test.js test/editor/portable-project.test.js test/editor/generation-recovery-http.test.js`，72 项通过。覆盖原契约、冻结参数、预算、超时与未知返回、审核保存、原版本保护、便携档案及恢复。
- 合并集成 `ecfc876f9b2125b6c1829a4b876d6dddae06e4c4` 后：`node --test test/editor/bundled-workflow.test.js test/editor/component-panel-state.test.js test/component-resume-queue.test.js test/editor/workflow-workspace.test.js`，21 项通过。
- 同次合并后：`node --test --test-name-pattern='组件运行依赖缺失|随附规则变化|未安装个人组件|原skill预留唯一attempt' test/editor/component-generation.test.js`，4 项通过。
- 受控无个人 skill 环境：临时 `HOME` 与 `USERPROFILE` 中确认 `.codex/skills/black-white-pair-ui-assets` 不存在，沿公共工程服务完成单件初始化、唯一预留、受控图片返回接收、审核记录提交、画布绑定、同版本档案读取和保存重开。独立 PNG 字节及摘要保持一致，档案读取不授予派发。
- 依赖缺失：使用不存在的解释器，通过公开检查返回具体问题；准备失败仍可保存重开。提交被阻止，原批准、已有素材及操作记录保持，已有 PNG 可读取。
- 工具准备：在外部进程边界使用受控替身，验证缺 Pillow 到工具专属运行目录准备完成的状态链；兼容的新 Pillow 直接复用个人环境。该证据证明管理和反馈逻辑，尚未实际联网安装依赖。
- 所有自动化 HTTP 服务均使用独立临时工程与 `listen(0)`；面板脚本联动使用模拟 DOM。未启动产品服务或产品浏览器。
- 原始 42 文件在提交前重新逐字节核对一致，Git 对随附目录设置 `-text` 保留混合换行原字节。`git -c core.whitespace=cr-at-eol diff --check` 通过。

## 真实验收状态

真实组件图片调用、实际单件视觉审核和产品浏览器操作链尚未验证。受控图片返回与受控审核记录不证明真实图片质量，模拟 DOM 不证明实际入口可见性。任务未记录 `Resolution: completed`。

主代理在统一产品地址 `http://127.0.0.1:4325/` 按已批准的具体样本、成员、路线、调用上限与停止条件继续验收：

1. 保存已打开工程并在同一地址使用集成代码，创建隔离验收工程，核对组件面板入口、检查结果、准备操作和返回画布后的草稿。
2. 沿既有聊天进行批准范围内的真实单件制作，核对任务版本及指纹、内置图片参数、原返回保存、实际内容和透明审核、结果绑定与重开。
3. 读取同件合格档案，确认版本、指纹、源审核与交付 PNG 可对应；已有个人 skill 不参与定位。
4. 需要实际准备依赖时仅使用工具自有运行目录；记录联网安装及重新自检结果。基础 Python 缺失时应明确阻塞，已有成果继续可读可保存。

验收记录保留工程、原请求、聊天、界面、任务、样本、原调用、审核及产物位置，分别注明通过、失败、阻塞或未验证。

## 组件分析的规则依据验证

2026-11-03，组件分析准备会先核对随附文件集，再把 `skillFile`、`version`、`fingerprint` 与规则根目录冻结到新分析 `context.workflow`，共同进入 `inputDigest`。分析队列指令从该精确入口及同目录组件识别参考读取规则。该步骤只读取和验证规则资源，Python/Pillow 检查继续用于实际需要本地执行的步骤。

公开 HTTP 和实际受控 Node 队列边界先复现分析上下文缺少版本，再验证新请求携带发布版本及总指纹、消息明确指向冻结入口、缺 Python 时仍可分析、认证结果和保存重开保留原冻结上下文。旧分析夹具的原输入与规则记录逐项保持，原记录不补写当前版本。

合并集成 `0947302` 后运行 `node --test test/editor/reference-planning.test.js test/editor/continuous-workbench.test.js test/editor/bundled-workflow.test.js test/editor/workflow-workspace.test.js`，43 项全部通过。`git -c core.whitespace=cr-at-eol diff 0947302 --check` 通过。此前扩展回归 52 项中 51 项通过，连续成员自动装配的保存出现已记录的 Windows `EPERM`；该装配场景保留原验收记录，未纳入本次分析规则修复。

真实规划聊天读取随附文件的行为由主代理继续核对：发起新的 0 图片调用补充分析，核对新 `context.workflow`、实际读取路径及分析回写；已发出的分析请求保留其原冻结输入。本次测试使用受控分析返回，没有创建真实聊天、图片调用或独立 Codex 环境。

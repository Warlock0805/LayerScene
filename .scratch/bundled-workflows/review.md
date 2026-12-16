# 创作工作流双轴审查

审查范围为 `codex/bundled-workflows` 的 `4488ff4e..002afe86`，共 109 个提交、122 个文件、413 个差异块，增加 11,032 行、删除 599 行。原问题及引用行号对应 `002afe86`，各轴的「修复与验证」按其实际提交记录。下文的规格指[工作流内置与组件识别统一规格](spec.md)。[验收项索引](acceptance.md)按工单原始顺序编号，两轴各自保留原编号。

证据来自提交差异、调用路径和文中列出的内存反例。实机截图及隔离测试沿用对应工单的原记录。本次审查没有执行制作或真实模型调用。

## Standards

共 6 项。前 4 项有仓库规则依据，后 2 项为工程判断。最严重的是 S1，重开同一历史制作请求可能替换原指纹。

核对依据包括 `AGENTS.md`、`README.md`、`docs/agents/` 的领域、工单与标签规则、`CONTEXT.md`、ADR 0001、0002、0004、0009、0011–0016。工程判断采用 Fowler《重构》第 3 章的代码异味，仓库明文约定优先。

### 有明确规则依据的问题

#### S1 · 高 · 重复打开同一份历史组件成果会改写原工作流

- **规则**　`docs/adr/0004-bundled-component-workflow.md:7` 要求“任务保留其规则版本、冻结输入和历史结果，升级与恢复遵循相应版本约束”。`docs/adr/0016-bundled-creative-workflows.md:11` 要求“历史工程的查看、保存与已交付素材不依赖新版规则。”
- **画布路径**　`src/editor/canvas-component-production.js:89–95,325–339` 在确定是否有原请求前执行 `const authority=await readAuthority(outputDirectory,materialsRoot)`。根据 `src/editor/component-production-workflow.js:8–14`，未传原记录时解析当前启用版。相同目标、修订、目录和契约产生相同 `requestId`，新记录写入 `workflow:authority.workflow`，已有记录只保留 `if(previous)record.registeredAt=(await readRecord(previous)).registeredAt`，随即 `await persist(name,record)`。重复打开可经 `src/editor/canvas-skill-results.js:376–379` 到达此处，`src/editor/canvas-component-observation.js:825–826` 会复用原清单修订。
- **批量路径**　`src/editor/batch-workbench-resume.js:131,154–158` 登记原契约、批准与清单时未保存工作流。随后 `src/editor/batch-workbench-component-assets.js:198,225–232` 在 `archives` 中也以两个实参调用 `readAuthority`，因而每次重查都依赖当前规则。新制作的 `activeAuthority` 已在同文件第 120 行传入 `scope`。
- **影响与建议**　在 A 版关联历史结果，切到 B 版再关联同一项，画布可能以 B 的指纹覆盖 A。B 缺件时原本可用的归档也可能显示待核对。首次登记保存可核对的验证版本，复查先定位原记录并传入 `readAuthority`，复用现有请求时拒绝改绑。无法确认原制作版本时，分别记录本次复核依据和原制作依据。补测 A 关联、B 重开、B 缺件三个状态，比较原请求指纹和原件可见性。

#### S2 · 高 · 聊天和批量回接丢弃普通文字排除要求

- **规则**　`docs/adr/0001-editable-ui-text.md:3,5` 要求“底板生成时排除由文字层承载的文案”，并“在对应清单及规格中体现”。`docs/adr/0016-bundled-creative-workflows.md:7` 规定“两条通道共享业务规则”。
- **代码**　`src/editor/canvas-recognition.js:181–200,214` 对相交文字生成 `description:bound` 与 `excludes:omitted`。但 `src/editor/canvas-component-observation.js:522` 只调用 `validateCanvasAnalysis({components,ordinaryTexts:texts},{...scope,submittedList:true},message=>{throw invalid(message)})`，忽略返回值。第 878、894–895 行继续保存原始 `result.rows` 和 `bindObservations(result,…)`。批量入口 `src/editor/canvas-component-batches.js:128` 同样调用 `observations.publish`。
- **核对**　内存样例为 100×40 按钮底板，文字“领取”位于 [20,10,80,30]，层序 1，底板层序 0。原始包含项为“按钮底板和领取文字”，排除项为“外框”。`validateCanvasAnalysis` 返回“外框；排除独立文字（领取）”。按回接路径把原始值交给 `validateObservations` 和 `confirmListReview`，制作确认仍保留“按钮底板和领取文字”和“外框”。确认使用内存工作流替身，未发起制作。
- **影响与建议**　同一文案可能进入底板制作要求并另有文字层，后续改字会暴露底图旧字。应在回接时核对五列原文及观察是否满足独立文字归属，冲突时指出成员和文字并要求修订后重交，保持已登记文件与摘要一致。对增量回接同时核对保留的普通文字。

#### S3 · 中 · 已验证开发版的恢复仍依赖另一版本的全部文件

- **规则**　`docs/adr/0016-bundled-creative-workflows.md:11` 要求“排队、暂停和待回执的任务继续使用原依据，无法核对版本时仅暂停依赖它的执行。”
- **代码**　`src/editor/workflow-development.js:178–191` 已按原版本和指纹命中 `index.history`，但在核对该副本前先执行 `const base=await bundled.requireBundledWorkflow(name)`，后续只用 `base.files` 核对文件名及脚本摘要。`src/editor/component-runtime.js:120–131,145–162` 会读取并散列整套当前随附文件，包括已被开发版替换的文档。
- **影响与建议**　独立开发版 A 拥有完整且已验证的文档和脚本，若随附版对应的某个不同内容的 Markdown 文件缺失，按原指纹恢复 A 也会在检查 A 之前失败。分离可信发布清单核对与实际文件核对。保留对随附清单指纹、允许路径和脚本摘要的约束，依据原绑定检查 A 实际使用的文件。补测只损坏随附文档和只损坏 A 副本两种情形。

#### S4 · 中 · 工单 13 的关闭结论漏掉已审核旧满条的复核分支

- **规则**　`docs/agents/issue-tracker.md:30–32` 规定“尚有未通过或未验证的验收项时不填写 `Resolution:`。” `.scratch/bundled-workflows/issues/13-review-legacy-bars.md:9,14,17` 已标 `**Resolution:** completed`，并勾选“区分已有满条可复用、需要重制、待核对”。`.scratch/bundled-workflows/acceptance.md:23` 记为 1–6 项全过。
- **反例**　使用 `test/editor/image-version-restoration.test.js:2012–2029` 同结构的历史数据，亮段 [5,6,26,16]、`fillBounds` 为 [5,6,75,16]、描述“包含 100% 满条，排除金框”，且素材已审核。内存运行 `componentPlacements` 选择宽 70 的满条，`legacyBars` 却返回 `status:'review'`。`src/editor/restoration-details.js:100,123` 识别旧审核依据，`src/editor/legacy-bars.js:17–21` 只认 `const full=!!item?.fill&&!item.question`。`src/editor/component-inheritance.js:338–342` 只有 `item.status==='full'` 才能转为可复用。底槽明确、无重复框、无人工替换时，`public/editor/canvas-component-observation.js:595` 允许勾选，可能将已审核满条重新列入重制范围。
- **建议**　在取得对应素材的审核、身份和摘要后，复核页与还原共用同一个满条判定，覆盖相同旧格式的已审核、未审核两组。将完整旧审核样例接到复核入口，核对勾选状态和保存结果，修复复验前调整工单和验收索引。这里的分支重复也属于可能的 Repeated Switches，按同一问题计一次。

### 工程判断

#### S5 · 中 · 可能的 Duplicated Code，局部识别合并文字时静默保留旧样式

`src/editor/canvas-component-observation.js:524–525` 与 `src/editor/canvas-recognition.js:239–240` 各自用 `old.content===item.content&&isDeepStrictEqual(old.referenceBBox,item.referenceBBox)` 排重，再把其余新文字追加到原列表。若回接仅补齐原先缺失的字体、描边或层序，文字和框不变，两个分支都会丢弃新依据。可将合并规则集中到一个函数，保留明确手调值，补齐旧记录缺项，对同位置冲突提供核对提示。用同一文字同一框仅新增描边的用例对照聊天和订阅结果。

#### S6 · 低 · 可能的 Duplicated Code，五列清单校验启动逻辑重复

`src/editor/component-analysis-rules.js:43–48` 与 `src/editor/canvas-component-production.js:102–110` 分别组装 `'scripts','workflow_guard.py'` 和 `'validate-list',path,...(allowEmpty?['--allow-empty']:[])`，重复设置 35 秒超时、UTF-8 环境及子进程选项。以后调整空清单参数或超时需要两处同步。保留各阶段独立的版本解析与错误提示，只提取接收已核验目录、解释器和清单参数的执行函数，避免共用函数默认选择当前版。

### 修复与验证

下表以 `743125e9` 的合并内容为准。实施提交对应受控测试记录，`f8be4416` 的复查为静态审查。用例文件位于 `test/editor/`，列名省略 `.test.js`。现场证据编号见[增量验收](acceptance.md#审查后复验)。

| 原编号 | 实施与验证快照 | 结论与范围 |
| --- | --- | --- |
| S1 | `a1762e43`、`87d6243d` · `canvas-skill-results` | 历史契约在画布与批量重开时沿用首次复核版本。`f8be4416` 复查发现首次关联前原版缺失仍可能丢失摘要。补验连续登记两次、关联返回 409、恢复后使用原版，两项通过。首次核对版本与原制作依据分别记录。 |
| S2 | `238944c4`、`51e0e106` · `image-version-restoration`、`progress-fill` | 聊天和批量共用的边界检查核对原文字、五列与观察。`f8be4416` 复查发现 0、1 误命中 100%。补验数字、百分比、尺寸与明确包含独立文案的正反例，六项定向通过。 |
| S3 | `6fff5ceb` · `workflow-development` | 独立开发副本按受信文件表校验。随附版不同内容的文档缺失时副本仍能恢复，副本自身缺失时暂停。 |
| S4 | `aa1d76d5` · `image-version-restoration` | 复核和还原沿用同一审核判定，旧格式已审核满条可复用，重复重制被拒绝，未审核仍待核对。工单 13 补记 D2、E2、H。 |
| S5 | `238944c4` · `image-version-restoration` | 双入口对同文同框补描边并保留颜色。复查确认局部回接与识别共用合并规则，冲突返回 409。 |
| S6 | `e450e9f4` · 插件系列空差异与旧条复核用例 | 共用 `runListGuard` 执行五列清单校验，分析和制作分别核对版本与报错。工程建议单列，不重复计算验收项。 |

### 关联回归

`f8be4416` 的整组测试发现解释器选择与重启恢复失败。`ffc6a798` 修复常量赋值，`6f2e220f` 在隔离归档通过运行设置、工作流验证及随附资源 36 项。此项单列于[跨提交回归汇总](acceptance.md#跨提交回归汇总)，原审查的编号和统计按 `002afe86` 保留。

## Spec

共 8 项，含 6 项实现偏差、2 项部分实现，未发现可确认的范围外功能。最严重的是 S1，缺少完整内沿依据的亮段仍可能进入满条制作。核对范围包括规格、工单 01–18、验收索引、ADR 0016、编辑器重构规格与工单 36、领域术语及提交记录。

### 实现与要求不符

#### S1 · 高 · 缺少内沿依据的亮段可被当作满条提交制作

规格第 123 行「填充主观察框采用满值时的底槽内沿位置和尺寸。」「无法判断端点或空槽对应外观时标记待核对。」

`src/editor/progress-fill.js:26–32` 在没有 fill 和 progress 时直接返回。`src/editor/canvas-recognition.js:174–180,196–200` 对普通识别只凭名称或 fillBounds 就补入 100% 满条描述。制作确认和契约校验分别在 `src/editor/batch-workbench-list-review.js:153–154` 和 `src/editor/canvas-component-production.js:198–199,253–259` 仅拦截具有 fill 的疑问或规格偏差。

内存核对中，100 × 15 源图的「进度填充」只有 [4,2,24,12] 亮段和「右端内沿无法判断」疑问，调用 validateCanvasAnalysis 仍返回「可见亮段；按 100% 满条制作填充，保留两端，排除底槽与文字」，保留原 20 像素宽度且没有 fill。后续制作拦截失效为静态判断。建议新识别缺完整测量及实例进度时保留为待核对，确认与发起均按同一判定拦截，历史记录继续按原含义读取。

#### S2 · 高 · 批次可把其他请求的清单算作本次识别已通过

规格第 92 行「由原请求定位规则版本、摘要和随附资料。核对已加载工具与参数，按工程、界面、图版和清单修订接回结果」。

`src/editor/canvas-component-batches.js:46–59,88–107,154–168` 读取图版的当前清单，却返回本批次冻结的 analysisTarget。仅显式指定目标层或排除项时才检查 chatRequestId。`src/editor/component-series.js:68–83` 核对文件、件数和前图引用，未将普通整图清单与当前批次的请求和指纹关联。图版已有旧版清单时，切换版本并为同图新建整图批次，独立页可在本批尚未 publish 时就通过校验。另一批随后发布的新修订也可替换旧批总览中的清单。

建议批次逐页保存已接回的请求、修订、观察版本及工作流指纹。明确复用旧清单时单列原依据，切换修订要求重新核对。

#### S3 · 高 · 继承布局后，新识别的重复实例在装配时被丢弃

规格第 130 行「同外观同状态的资源共用一个素材版本，每个实例独立记录位置、尺寸、层序和关联。」第 62 行「我希望同一满条素材的不同实例保留各自的显示进度与方向」。

`src/editor/project-component-restoration.js:176,314–346,355–358,385–408` 遇到继承模板一律向 appendInstances 传入空 boxes，随后按英文名每个成员只保留一份新层。若继承后新增的组件在目标图出现三处，即使分析返回两个合法 repeatBoxes，模板没有这个成员时 fresh 也只插入主层。模板已有重复层时只切换素材并复制主实例的关联，旧的进度、裁切和位置继续使用。重建模式能展开实例，但不沿用原模板。

建议按成员与实例分别合并，保留已有人工变换和手动替换，生成新增位置并逐实例应用进度、归属和层序。回归覆盖模板没有该组件及原有实例数量变化的两种情况。

#### S4 · 高 · 批量组件制作在外部契约初始化之后才决定执行版本

规格第 102 行「新请求提交时绑定，重试、重开、续作、回执和审核使用同一依据。」工单 `issues/17-workflow-release-switch.md:14`「已提交、暂停和待回执的任务保持原批准、指纹及输入。」

`plugins/layerscene/canvas-component-batches.mjs:13` 约定整批确认后逐图初始化，再调用 start 关联。此时 `src/editor/canvas-component-batches.js:88–92,168–175` 才调用 production.binding() 取运行时当前版本。此前返回的是分析版本，制作目标 `src/editor/canvas-component-production.js:188–203` 没有冻结制作指纹。若按 A 版批准并初始化，第一次 start 前启用 B 版，`canvas-component-production.js:249–272` 会通过批次记录解析 B 并将其记入制作请求。工单 15 的切换用例发生在已登记第一张之后，覆盖不了这一窗口。

建议在交付初始化依据前冻结本批次的制作版本及指纹，首次 start 同样按冻结版本核验。规则确需变化时先展示差异并核对原批准。

#### S5 · 中 · 历史已审核满条的复核与还原判定分歧

规格第 138 行「区分『已有满条可复用』『需要重制』与『待核对』。」工单 `issues/13-review-legacy-bars.md:17`「已是满条、缺底槽、依据冲突和重复复核均有明确结果。」

`src/editor/restoration-details.js:99–103,123` 认可有 fillBounds、明确满条说明、已审核且没有疑问的早期满条。`src/editor/legacy-bars.js:16–21` 仅认可新版 fill，`src/editor/component-inheritance.js:335–342` 因此无法改判这类旧件可复用。用户重新填入相同完整范围并保存时，`legacy-bars.js:47–60` 会移除原素材关联并转成重制。

内存核对中，同一旧件的原亮段 [4,2,24,12]，满条 [4,2,96,12]，描述为「按100%满条制作」。componentPlacements 在 qualified 为真时取完整 92 像素宽度，legacyBars 返回 review。既有测试 `test/editor/image-version-restoration.test.js:2012–2030` 只核对还原。建议复核时在取得对应素材及审核证据后共用历史满条判定，保留手动替换保护。

#### S6 · 中 · 单页参考图制作的后续返修无法经原插件取得授权

规格第 93 行「文字方向试做、带参考图制作、系列规划、清单操作、历史复核、续作和正式交付共用随附规则与脚本」。插件 `plugins/layerscene/skills/open-canvas/SKILL.md:119`「仅 `dispatch.maySubmit:true` 允许按对应输入实际提交一次。」「返修须沿该清单与已确认的剩余额度按随附规则登记。」

`src/editor/canvas-restyle.js:529–539,569–574` 在同页同需求版本有任何历史调用时就返回 maySubmit:false，包括已经明确失败或被驳回的结果。即使去掉这条分支，动态预算也会与首次冻结的 used、remaining 不同。两次已批准额度第一次失败后，sync 可显示还剩一次，原插件 begin 却无法登记返修。直接在外部脚本登记不能满足插件约定的派发条件。现有 `test/editor/canvas-restyle.test.js:129–148` 只覆盖实际可用一次的场景。

建议将重复 begin 与用户明确请求的返修分开，返修绑定前次已核实结果和唯一操作 ID。按冻结上限与原账本重新计算剩余额度，未知调用继续阻止重发。

### 缺失或仅部分实现

#### S7 · 中 · 旧条有重复位置或空值时无法完成逐项复核

规格第 123 行「可见亮段及显示进度属于实例，独立保存。」第 138 行「用户逐项勾选，核实关联底槽和两端位置。」

`public/editor/canvas-component-observation.js:594–595,628–665` 禁止勾选带 repeatBoxes 的旧条，且要求亮段宽高为正、value 大于零。`src/editor/legacy-bars.js:19,35–40` 同样拒绝重复位置和空亮段，甚至将明确的 null 亮段回退为旧观察框。即使用户已有可核实的其他同素材实例，也无法保存这些成员。建议按实例核对内沿及方向，沿用 `progress-fill.js:19` 的零值与 null 约定，缺证据的实例保持待核对。

#### S8 · 中 · 换风格候选的历史恢复验证实际只核对了组件工作流

规格第 117 行「检查资源范围、引用、文件摘要、脚本依赖、插件兼容性、识别请求及历史恢复回归。」工单 `issues/16-developer-workflow-sync.md:17`「检查成功能核对候选版本、内容指纹和验证依据。」

`src/editor/workflow-development.js:107–139,288–306` 为三类候选共用 analysisRegression。候选替换只在所请求的 name 等于 release.name 时生效，内部构造的请求全是组件分析和组件制作。同步 change-ui-style 后，候选文件虽经过摘要和引用核对，但 history 证据与该候选及旧换风格任务无关，仍可据此标记 passed。

建议按候选类型增加相应的受控请求与旧版本重开对照，记录候选和历史各自命中的版本。组件回归单列为公共检查。

### 修复与验证

`f8be4416` 静态复核确认八项原触发路径均有修复，S3 的人工删除回归由后续提交补验。下表使用各次定向验证记录，合并快照为 `743125e9`。

| 原编号 | 实施与验证快照 | 结论与范围 |
| --- | --- | --- |
| S1 | `75306194` · `progress-fill`、`image-version-restoration` | 仅亮段的经验填充保留疑问，C02 制作确认返回 409，C01 可继续。聊天缺测量须列疑问。复查核对批量审核与制作入口的同类判定。 |
| S2 | `8f22ac48` · `canvas-batch-component-production` | 逐页保存请求、修订、摘要、观察版本及指纹。另一整图批次未发布时无制作目标，新批接回后旧批须重新核对。 |
| S3 | `541f0727`、`1d586b5b`、`1b5b0557`、`61238d2a` · `image-version-restoration` | 扩增到底槽三处并新增逐实例填充。I 验证受控重制保持层序。复查发现未选成员手动删除的重复层可被补回。补验删除中间一处、保留第三处 y=43、整组删除后保存重开仍为零处，明确重建恢复三处。没有原始装配依据时无法仅凭成员缺席判定整组删除。 |
| S4 | `8f22ac48` · `canvas-batch-component-production` | 准备时提供并冻结制作依据。外部初始化后、首次登记前切换版本，仍按原指纹登记。 |
| S5 | `aa1d76d5` · 旧亮段两项 | 旧格式满条结合审核、身份及摘要确定复用，保留人工替换保护。对应 Standards S4。 |
| S6 | `9f7fc169`、`a203dde8` · `canvas-restyle`、`workflow-development` | 受控失败后按原批准余量明确返修。未知、重复操作均不另发，缺少返修参数时提示。B2 核对真实插件的试做取消与回查。 |
| S7 | `6ca08c39`、`da382a2a` · 旧条复核用例与 H | 重复位置可逐处复核，保留零值、方向、归属及层序，第二处建议按正确序号回填。 |
| S8 | `6fff5ceb`、`a203dde8` · `workflow-development` | 换风格候选使用自身资料组装试做，并按原指纹重开旧请求。缺单页返修或批量指纹参数时验证失败。C2 现场只验证组件流程。 |

### 独立验收缺口

[工单 14](issues/14-remake-selected-bars.md) 第 4 项要求“使用可核实的合格样本预览并另存新稿”。[工单 18](issues/18-workflow-acceptance.md) 第 4 项要求“只复核 C16，逐项检查其余 47 项和原稿”。根据 `acceptance.md:71–73`，缺少已审核的战役新版 C16 满条，与其余 47 个原件装配、另存重开及真实质量均待核验。这两项共用一个实物缺口，独立于上述代码问题。真实模型识别、换风格和改图质量仍未验证。

`743125e9` 的 I2、I3 分别在完整稿和人工删除稿上复验 47 项历史绑定及合成 C16，详见[增量验收](acceptance.md#审查后复验)。两项实物验收保持开放。

Standards 共 6 项，原最严重为 S1 历史请求重开后可能改绑当前版本。Spec 共 8 项，原最严重为 S1 缺少内沿依据的亮段仍可能进入满条制作。

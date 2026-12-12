# 25: 重复入口与旧实现清理

**What to build:** 制作者在日常创作中只看到适用入口。历史工程和明确请求仍可完成原有工作，已有等价替代且无调用的重复实现退出维护。

**Blocked by:** [03 删除与重做保护](03-delete-redo-protection.md)、[11 版本历史与审核整合](11-version-history-and-review.md)、[23 多画幅适配与正式双交付](23-screen-adaptation-and-dual-delivery.md)、[24 连接设置与历史工程](24-connections-and-legacy-projects.md)。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 18、29、38、40、43、49、50

- [x] 分别核查旧绑定引导、单件资源永久清理窗口、旧换风格与审核入口、W06 专用已有素材交付。记录各自的用户入口、历史链接、插件和恢复副本调用情况，以及保留或替代依据。
- [x] 沿新入口验证按需绑定、资源引用预览与确认、历史候选审核和原回执访问。对仍在使用的调用保留兼容路径，切换前后核对目标、结果与返回位置。
- [x] 用已有素材隔离样例检查 W06 的图片、独立普通文字、布局、预览和交付。区分专用模式与通用零生图复用，缺少等价能力或退役依据时保留原能力并记录限制。
- [x] 仅在调用迁移完成、替代路径验收通过且无剩余调用时移除重复实现。复查已支持的旧工程、插件与链接仍可使用，现行说明和回归场景与保留行为一致。
- [x] 核对清理范围限于重复入口和实现。原始素材、用户工程、备份、历史制作与验收证据保持原样，历史决策仍可追溯。

## Comments

### 2026-12-12 入口与调用核查

依据重构规格、ADR 0001、0002、0011 至 0015，核对 `public/editor` 的入口和地址恢复、`src/editor` 的服务与存档、`plugins/layerscene`、测试及装载清单。实现见 `c678aaa6`、`659e457a`，合入 `0a2ea05c` 后的兼容回归见 `8c4799e9`。

| 范围 | 用户入口、历史链接与插件 | 恢复副本与处理依据 |
| --- | --- | --- |
| 绑定引导 | 普通打开和插件画布地址直接进入画布。主动提交依赖连接的操作才提示准备身份，手动操作在「更多 → 项目与聊天」。插件未调用首次引导。 | `/onboarding` 仍支持查询和保存旧选择，`/manual-binding` 与待提交草稿仍有调用。恢复工程隔离原聊天和稍后选择，原工程迁移可保留选择。保留接口和按需提示。 |
| 单件永久清理 | 「已删除界面」和「管理素材与参考 → 已删除素材」共用选项、引用预览与确认。旧窗口仅有静态脚本登记和测试预载，未发现编辑器、插件、历史定位链接或副本打开流程调用其构造函数。 | 统一窗口识别 `resourcePurges` 中的 `removing`，锁定原成员并沿用 `preview-resource-purge` 和 `purge-resource` 的原确认。保留服务与共用遮罩，只移除闲置窗口、静态登记、预载及专属参数和样式。 |
| 换风格与审核 | 日常从「查看更多 → 候选历史」审核。按当前界面的实际记录显示「整图审核」和历史兼容中的「界面换风格候选」。已有 skill 成果接回会定位候选。插件仍生成 `canvasRestyleBatch`、`screenReview=1`，原批次、任务和回执需继续可达。 | 旧清单第 1 至 4 版在原工程和恢复副本重新登记可沿用原调用。多页审核、原采用版与返修、交付定稿各有原范围，保留旧定位和回接路径。 |
| W06 已有素材交付 | 显式 `mode: "existing-assets"` 使用 `ui://layerscene/existing-assets-v1.html`，按原工程、主聊天双职责、冻结七层布局及完整备份交付。插件只加载配对摘要通过的文字与整屏渲染代码，保留此前两组校验值。 | 通用零生图复用可按成员在本地建立装配，未覆盖专用交付契约。副本可编辑，原请求和交付标识留在原工程。保留专用模式。历史依据见 [W06 最终验收](../../workflow-reliability/execution/reward-takeover-20261109/25-final-acceptance.md)。 |

### 验收

- 单进程在临时工程、随机回环端口、受控宿主和隔离 Edge 中验证。合入工单 21 后的范围回归 31 项通过（含子用例），合入工单 26 后重点复验 9 项通过。新增代码、说明与回归范围经 `git diff --check` 和文件清单核对。工程原件、素材、旧备份及历史证据未参与写入。
- `project-onboarding`、`independent-connection`、`batch-local-qualified`、`continuous-reuse` 验证按需准备、返回保留要求、备份恢复、切换项目重审、两窗口仅派发一次及未绑定本地零预算装配。
- `resource-purge` 与 `batch-resource-deletion` 覆盖单项与多项、引用阻塞、取消返回焦点、重开及旧单件原操作重试。旧版中断用例在移除窗口前后均通过。
- `canvas-restyle`、`canvas-batch-restyle`、`project-style-sample`、`codex-plugin`、`image-version-adoption` 核对空白页隐藏无关入口、原页正式候选、切页回写、旧链接定位和关闭、返修与重复采用、恢复副本两版交付回执及返回选中项。
- `codex-plugin-panel` 与 `codex-plugin` 使用等同布局的已有 PNG 样例。原整屏摘要覆盖新增的单图层下载逻辑，导致已核对面板缺少预览。按整屏片段校验后，修改过的文字渲染器仍被拒绝。Edge 从面板绘制 640 × 480 预览，三处文字框均有白色字形。核对两件合格 PNG、底图、蒙层的版本与文件摘要，三条普通文字、七层顺序及位置、九份交付文件、原回执和冷重开。完整备份恢复后独立修改数值并保存重开，原值保留。受控宿主只接收设计、装配和整屏审核，新增图片调用为零。未使用真实 Codex 派发。

合入后重点复验命令如下。

```powershell
$env:npm_lifecycle_event='test:browser'
node --test --test-concurrency=1 --test-name-pattern='正式工程服务将两件已有|原界面可查看失败|统一永久删除核对可继续|首次主动开始分析|多版待审从|连接单等待|普通保存及另存保留历次|原导入复用页|正式路由全复用批量' test/editor/codex-plugin.test.js test/editor/canvas-restyle.test.js test/editor/batch-resource-deletion.test.js test/editor/project-onboarding.test.js test/editor/project-style-sample.test.js test/editor/independent-connection.test.js test/editor/image-version-adoption.test.js test/editor/canvas-batch-restyle.test.js test/editor/batch-local-qualified.test.js
```

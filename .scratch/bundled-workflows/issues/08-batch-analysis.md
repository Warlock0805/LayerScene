# 08: 批量识别与系列去重

**What to build:** 在批量工作台逐图识别并核对系列差异，能看清每页新增、状态变化和共用素材的来源。

**Blocked by:** 07 聊天识别回接

**Status:** ready-for-agent

[工作流内置与组件识别统一规格](../spec.md) · 用户故事 18、19、24、27

- [x] 无个人 Skill 时按系列顺序检查基准图与后续序号图，另用无关界面验证不同系列的边界。每图保留独立清单和图版归属。
- [x] 对相同主体、颜色、材质、固定画面文字、装饰和状态核对是否复用。状态变化保留独立成员，共用项能追溯来源和实例位置。
- [x] 后续页面没有新增或变化时保留可验证的空差异清单，显示零件数，不创建制作任务或占用生图额度。
- [ ] 运行逐图及系列校验，核对每图行数与实际件数。缺失清单、范围冲突或歧义明确指向受影响的页和成员。
- [ ] 从总览进入单页后再返回，保存重开仍可核对相同的成员、来源、重复项和待确认项。

## Comments

### 2026-12-16 · 组件批次与系列核对

- 在 `e78205c9` 集成基础上，以 Node.js 24.22.2、临时工程、`listen(0)` 和隔离安装的插件 stdio 验证。使用 `layerscene_batch_component_production` 的 `prepare`、`state` 和 `layerscene_component_observation` 的 `publish`，核对同一随附版本、阶段文件摘要、来源图版和每页冻结请求。四页按 activity、activity2、activity10、other 排序，前三页同系列，另一页同名组件独立登记。
- 受控观察核对主体、颜色、材质、固定画面文字、装饰和状态。选中状态单独一行，重复底板记录两处本图位置，来源可定位到基准图 C01。逐图五列校验、统计与系列校验得到 1、1、0、1 件。空差异图仅有表头和分隔行，制作目标为空，整批批准为空、制作请求零项。另测独立图 2 行 2 件、缺图阻止登记、旧合集定位到文件和 C01、越界、错误复用、指定层、中文排除和原来源变化。
- 通过编辑器页面测试从总览进入空差异单页，返回后定位具体来源。服务重启后核对成员、重复框、问题、修订和原请求。使用合成图及受控观察，真实模型与生图调用均为零。固定地址实机与真实宿主能力由综合验收另行记录。
- `node --test --test-concurrency=2` 运行 `test/editor/` 下 `canvas-batch-component-production.test.js`、`component-production-plugin.test.js`、`bundled-workflows.test.js`，20/20 通过。版本合并后用 `--test-concurrency=1` 和 `--test-name-pattern="安装插件聊天|旧条复核分析限定|增量识别仅提交|聊天组件观察工具|较高版本安装|隔离安装的叠境插件"` 运行 `image-version-restoration.test.js`、`image-version-edits.test.js`、`codex-plugin.test.js`，11/11 通过。`6ba9273f` 复验 `node --test --test-name-pattern="插件系列" test/editor/canvas-batch-component-production.test.js`，5/5 通过。

### 2026-12-16 · 版本 002afe86 审查待复核

依据[双轴审查](../review.md)，以下条目需补充验证。已有结果限于原记录中的样本和版本。

- 第 4 项，Spec S2、Standards S2 · 普通整图批次可能用其他请求的清单通过校验，回接还可能丢失普通文字排除项。核对旧清单、另一批次先回写和文案冲突时的逐页反馈。
- 第 5 项，Spec S2 · 另一批发布新修订后重开原总览，需仍能定位原请求的成员、来源、修订和指纹。

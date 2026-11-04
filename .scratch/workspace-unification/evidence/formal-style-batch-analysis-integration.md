# 正式风格完整清单与批次分析恢复集成验证

## 集成范围

- 集成基线：`e1af3c68510e434d8f98968040cf477b7f55093c`。
- 11固定交付：`adae670d2094cc82b6819f726fb0a6ede2a9bc2f`；合并提交：`6270bf4`。
- 13固定交付：`66cd04a7a537bd3d5e09d73d13244f142a01dbf1`；合并提交：`94380c7`。
- 按上述顺序集成，使用中文提交说明及项目钩子。

正式风格新页和上传换风格进入完整 `reference-planning` 清单与逐件制作表单，实际计划沿 `stylePages.creations[].plan` 读取、修订、确认与执行。保留 `stylePageDraft`、`componentOrigins`、`pageId`／`baseDigest`、批次独立 `inputKey` 和 `onState`，使卡片、五列、来源边界、普通文字、具体版本与预算仍对应同一实际清单。

共享装配冲突兼容保留10的分析／制作阶段观察和装配状态、13的 `analysisSettings`／`onSaveAnalysis` 保存优先与上下文透传。批次设置进入完整常规模块并关闭正式风格补充区；正式模式在共用表单旁提供必要确认和装配审核。`createAssemblyBatch` 的可选 `persist` 默认仍为 `true`，正式事务按交付契约使用同次保存。

13进一步恢复服务持久的规范分析来源、方式和要求，逐图展示实际统一或覆盖摘要；未提交勾选与排序按工程、批次和功能隔离，较新服务冻结范围优先于旧本地草稿。

01导航与选择上下文、10空清单守卫、12候选待选与原批准、07／08焦点和09／13返回逻辑沿集成基线保持。

## 本轮验证

[核心联合日志](formal-style-batch-analysis-integration-core.log)：15项通过，0失败。

```text
node --test --test-reporter=spec --test-name-pattern='正式风格目标使用完整|上传换风格完整清单|正式风格新增成员|批次成员源步骤只保存|批次统一设置和逐图来源|批次补充核验保存|完整批次分析草稿|统一补充核验逐图|分析总览逐图展示|全新模块与服务冷重开|补充核验统一规则冷重开|未提交范围与排序|清单卡片和五列表共用新增合并保存|明确开始原图分析' test/editor/style-shared-list-editing.test.js test/editor/batch-component-production.test.js test/editor/continuous-workbench.test.js
```

| 范围 | 通过数 | 验证行为 |
| --- | ---: | --- |
| 正式风格完整清单 | 4 | 新增／合并／修订与普通文字、保存重开、保存失败保护确认、实际成员复用与制作、补充核验及迟到结果、逐件2／3次预算和事务保护 |
| 批次完整分析设置 | 5 | 统一与逐图完整表单、保存不派发、明确成员提交、来源覆盖、补充核验、原清单与标注、保存受阻和跨图隔离 |
| 逐图摘要与真实冷重开 | 4 | 生效摘要、selected规范来源、逐图original覆盖、recheck规则和原请求、未提交范围与排序、较新服务冻结优先 |
| 普通清单与单张分析 | 2 | 卡片及五列共用修订、保存重开、明确分析与原请求复用 |

[共享上下文日志](formal-style-batch-analysis-integration-context.log)：10项通过，0失败。

```text
node --test --test-reporter=spec --test-name-pattern='恢复版本禁用|同步预览完成后保留|批量受控返回保持候选|批次候选待选迟到|首次保存重新设计草稿|新分层版本经逐件|图层选择与清空即时|组件制作内查看当前清单|批量制作逐图使用完整|绑定原图换风格' test/editor/component-revision-workspace.test.js test/editor/version-sync.test.js test/editor/batch-visual-creation.test.js test/editor/scene-redesign.test.js test/editor/workflow-workspace.test.js test/editor/production-experience-http.test.js test/editor/batch-component-production.test.js test/editor/unified-style-creation.test.js
```

覆盖07／08原生禁用焦点与会话保护2项，12候选待选和跨批次隔离2项，10首次保存及完整合格分层版本采用2项，01选择上下文1项，09经验返回1项，13完整逐图制作预算和返回1项，正式风格新表单与原图换风格装配1项。

本轮共25项通过，显式限定十个不同测试文件。沿真实编辑器模块、临时HTTP服务、工程和文件验证；冷重开场景销毁旧编辑器模块并重启临时服务，外部图片与聊天返回受控。独立服务使用 `listen(0)`，普通Node验收使用既定提升权限避开Windows沙箱临时存储限制。

十个变更JavaScript模块语法检查和 `git diff --check e1af3c6..HEAD` 通过。11既有85项组合、30项正式专项和4项事务证据见 [正式风格共享清单验证](11-shared-list-editing.md)；13六项冷重开专项见 [批次分析恢复验证](13-analysis-submission-unification.md#逐图生效摘要与冷重开)。本轮按最终共享冲突与组合影响补验上述范围。

## 产品验收

11和13保持待验，10和12的既有关闭记录保持。root在固定 `http://127.0.0.1:4325/` 保存工程并重启后端后，先核对批次规范来源冷重开、逐图摘要与勾选，再使用11受控备份恢复独立副本，核对正式风格完整清单、逐件预算和实际窗口、滚动、键盘与焦点。

本轮未启动产品服务或浏览器，未调用真实图片生成、聊天创建或读取真实运行请求及凭据；现有未跟踪截图和临时目录保持。

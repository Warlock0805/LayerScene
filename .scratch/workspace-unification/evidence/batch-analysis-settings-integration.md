# 批次完整分析设置与首次设计保存集成验证

## 集成范围

- 集成基线：`ac9dc31`。
- 10 固定交付：`17cd4d6b40a7835899e56b5006f3c6f663cbf2a9`；合并提交：`70b48f3`。
- 13 固定交付：`560c72e`；合并提交：`eeb0c58`。
- 按上述顺序合入，中文提交说明与项目钩子保留。

10 的首次重新设计保存允许尚无设计页面和清单的有效草稿，并向统一创作反馈保存成功。共享保存函数保留12批次候选的保存与批准限制。

13 的统一及逐图分析设置进入完整 `reference-planning` 表单，保存回原批次；实际分析由批次唯一开始动作对明确成员提交。新增 `POST /api/projects/:id/batch-components/analysis-settings` 保存统一规则或逐图覆盖。普通单张明确分析、来源归属和清单补充核验继续沿原规则。

装配冲突兼容保留10的分析阶段观察，新增 `onSaveAnalysis` 优先使用完整分析表单并透传批次设置；12的 `batchResult`、候选原批准与待选回调、07／08焦点、09经验和逐图返回继续有效。

## 本轮验证

[核心日志](batch-analysis-settings-integration-core.log)：7项通过，0失败。

```text
node --test --test-reporter=spec --test-name-pattern='批次成员源步骤只保存|批次统一设置和逐图来源|批次补充核验保存|完整批次分析草稿|统一补充核验逐图|明确开始原图分析|首次保存重新设计草稿' test/editor/batch-component-production.test.js test/editor/continuous-workbench.test.js test/editor/scene-redesign.test.js
```

| 范围 | 通过数 | 验证行为 |
| --- | ---: | --- |
| 批次分析设置 | 5 | 统一／逐图完整表单、真实HTTP设置保存与明确成员提交、原清单及标注补充核验、草稿与迟到保存隔离、保存受阻、无清单单项暂停及幂等原请求 |
| 普通单张分析 | 1 | 明确开始原图分析，重开与轮询复用原请求，无组件生图授权 |
| 首次重新设计保存 | 1 | 无设计页面和清单时保存成功，源页清单不充当新设计清单 |

[共享上下文日志](batch-analysis-settings-integration-context.log)：10项通过，0失败。

```text
node --test --test-reporter=spec --test-name-pattern='批量受控返回保持候选|批次候选待选迟到|恢复版本禁用|恢复版本等待期间用户|恢复保存失败与同一|恢复等待期间返回|同步预览完成后保留|组件制作内查看当前清单|批量制作逐图使用完整|绑定原图换风格' test/editor/batch-visual-creation.test.js test/editor/component-revision-workspace.test.js test/editor/version-sync.test.js test/editor/production-experience-http.test.js test/editor/batch-component-production.test.js test/editor/unified-style-creation.test.js
```

| 范围 | 通过数 | 验证行为 |
| --- | ---: | --- |
| 批次候选待选 | 2 | 原批准内候选比较与修订、草稿返回总览统一采用、跨批次迟到隔离 |
| 恢复与同步焦点 | 5 | 原生禁用失焦、比较、安全重试、主动移焦、离开及新会话、同步预览与执行 |
| 制作经验 | 1 | 当前清单匹配与原任务采用、启停回退、返回原制作上下文 |
| 批次逐图制作 | 1 | 完整成员预算，经经验返回保持本图设置和批次返回，再沿原总览批准与执行 |
| 既有风格包装 | 1 | 绑定原图的正式风格分析、制作、内容复用与布局核对 |

本轮共17项通过，显式限定八个不同测试文件，使用真实编辑器模块、临时HTTP工程服务、可见反馈与工程结果。临时服务使用 `listen(0)`，外部图片与聊天返回受控；普通Node验收使用既定提升权限避开Windows沙箱临时存储限制。

八个变更JavaScript模块语法检查与 `git diff --check ac9dc31..HEAD` 通过。10首次保存的17项既有回归见 [10证据](10-redesign-appearance.md)；13五项专项及66项相关回归见 [13证据](13-analysis-submission-unification.md)。本轮按新增路由与共享装配补验上述组合。

## 产品验收

11与13继续保持root当前重新打开的待验状态，12的实际验收关闭状态保持。13新增评论及交接说明已对应当前待验口径。11的正式风格共用清单与逐件制作后续交付继续按其任务实施。

新增分析设置后端路由需由root在此稳定点交付后，按既有保存工程要求于固定 `http://127.0.0.1:4325/` 重启服务，再核对完整批次设置、来源、补充核验及返回。10首次保存与13新路径的产品观察由root完成。

本轮未启动产品服务或浏览器，未调用真实图片生成、聊天创建或读取真实运行请求及凭据；现有未跟踪截图和临时目录保持。

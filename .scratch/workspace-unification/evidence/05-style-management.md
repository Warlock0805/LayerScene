# 风格管理实施与验证

## 实施边界

- `style-button` 打开 `style-versions`，其中 `saved-style-management` 承接提前保存、查看已保存风格、跨工程浏览与明确导入。正式版本的质量核对、定稿和选用继续使用原正式风格服务。
- 提前保存只读取当前页面明确选定的视觉稿和所勾选风格参考，不变更视觉稿选择，不提交分析、图片请求或聊天创建。
- 保存名称、配色、造型、材质、效果、来源与独立风格图片；草稿与查看选择按工程及页面保存在本机，关闭重开与切页恢复各自输入。
- 跨工程浏览只读来源磁盘快照；明确导入后在目标工程独立保存图片与来源记录。导入不替换当前创作输入，失败保留查看选择和现有风格。
- 修复风格保存失败时风格库和工程修订仍被发布的问题；失败恢复原内存状态，同一操作可重试并保持幂等。
- 整套 UI 规划继续通过正式风格进入，保留页面范围确认、共用映射、修订、导出和独立制作批准。

## 接入契约

- `initSavedStyleManagement({root,getProject,getPage,acceptProject,api,onUse})` 提供 `open()`、`close()`、`selection()`；`selection()` 返回当前查看的风格读模型，包含 `available`、`rules`、`references`、`source` 与适用的 `importedFrom`。
- `initStyleVersions` 新增 `onUseSavedStyle({savedStyleId})` 回调。该动作仅导航到统一创作界面并交给 `initVisualDrafts.open({savedStyleId})`，保持本页需求、布局草稿及明确保存、批准与执行的边界。
- 已保存风格的读与写沿用 `/saved-styles`、`/save-style`、`/saved-style-sources`、`/import-saved-style` 和图片路由。正式版本沿用 `/style-versions`、`/finalize-style`、`/select-style`，两类记录分别校验。
- 新模块已登记服务静态路由，并在真实编辑器测试模块列表中先于 `style-versions` 装载。`app.js` 只增加 `onUseSavedStyle` 的导航粘合。
- 创作管理段由任务 02 负责迁出；任务 11 继续使用已有正式风格流程及上述已保存风格消费契约。

## 红绿证据

测试边界为真实编辑器模块、临时 HTTP 服务、真实工程服务及临时工程文件，仅替代外部聊天和图片返回。

1. `风格管理提前保存当前选定视觉方向，保留参考和规则，正式定稿门槛独立且重开可查看`：新增测试先因风格管理操作不存在失败，接入独立模块及服务路由后通过。
2. `风格管理保存受阻时保留草稿与原工程，恢复后同一操作只保存一个风格`：新增测试先因失败后 `savedStyles` 仍含新增记录而失败，保存事务恢复保护后通过。
3. `空工程的风格管理说明保存前置条件和跨工程空列表，可返回画布且不创建任务`：先因空列表缺少反馈失败，补充明确下一步和来源读取状态后通过。
4. 实际点击 `saved-style-use` 的组合测试在旧创作实现中先因风格未被选中失败；合入任务 02 的消费接口后通过。已验证原需求、布局草稿与显式保存边界，风格管理操作仅由风格管理提供。
5. 补充验证查看另一候选仍保存原明确选定稿、按页面恢复草稿、跨工程预览及失败保护、源工程独立性和显式创作输入保存。

2026-11-04 执行：

```text
node --test test/editor/saved-styles.test.js test/editor/style-versions.test.js test/editor/suite-plan.test.js test/editor/workflow-workspace.test.js
tests 45 / pass 45 / fail 0
```

日志：[05-style-tests.log](05-style-tests.log)。正式风格的缺审核阻塞、合格定稿、损坏依赖隔离、编辑保护与整套规划原有行为均由相关回归覆盖。正式风格草稿测试按可见页面名称选择目标，保留排序后的隔离验证。

## 首波集成验证

已合入 `b40685d46f8bbda2ba377c9fefac0a4a0bd4c10c`，任务 02、04、05、14、16 的装配结果共存。实际按钮 `saved-style-use` 经 `onUseSavedStyle({savedStyleId})` 进入统一创作界面，选定目标风格，保留本页需求及布局草稿；点击保存前工程输入保持，明确保存后记录目标 `savedStyleId`。原视觉稿选择、正式定稿条件及源工程身份保持适用保护。

```text
node --test test/editor/saved-styles.test.js test/editor/style-versions.test.js test/editor/suite-plan.test.js test/editor/workflow-workspace.test.js
tests 50 / pass 50 / fail 0
```

最终组合日志：[05-integrated-style-tests.log](05-integrated-style-tests.log)。包含风格管理 10 项、正式风格 12 项、整套规划 12 项及统一工作台 16 项；全部通过，测试仅使用临时工程与受控外部返回。

## 产品浏览器验收
- 主代理在 `http://127.0.0.1:4325/` 核对通常及较小窗口中的完整风格保存、查看、跨工程导入、正式定稿和整套规划可达性，以及键盘、焦点、滚动和返回画布。
- 本票未启动产品服务、打开浏览器或执行真实图片与聊天请求；当前未记录 `Resolution: completed`。

## root 产品浏览器验收

固定 4325 地址，1024×768：独立验收副本显示已保存方向与正式定稿分区；当前只有待审核导入素材，正式定稿显示组件与布局缺项且按钮禁用。保存风格及选用后保留创作草稿由50项和最终81项受控联合测试证明，浏览器未制造外部候选。实际返回画布焦点可见。外部调用为零；受控测试与真实浏览器观察分别记录。

[实际界面](screenshots/05-style-gates-1024.png)

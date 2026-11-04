# 工作台首组集成验证

## 集成范围

在 `codex/workspace-unification` 的 `2c0dda3` 基线上按序合入以下固定提交：

| 任务 | 来源提交 | 合并提交 |
| --- | --- | --- |
| 02 文字与截图创作 | `faa465e` | `a445534` |
| 04 素材与参考图 | `fec3a0c` | `b16ac2d` |
| 05 风格管理 | `f676151` | `458bb81` |
| 14 任务中心 | `96d9006` | `7424c3d` |

02、14 自动合并。04 的工具栏冲突保留统一创作来源控件，将参考管理交给素材模块；05 的静态路由与测试模块列表同时保留素材、风格管理模块，风格管理先于正式风格面板装载。保留 01 的工程及页面上下文、16 的无工程备份导入入口、已保存风格进入统一创作的回调和原任务只读定位。

## 自动验证

使用临时工程、真实编辑器模块与真实 HTTP 服务，测试服务仅监听动态端口；外部聊天和图片返回使用受控边界。

```text
node --test test/editor/workflow-workspace.test.js test/editor/assets-management.test.js test/editor/saved-styles.test.js test/editor/task-recovery.test.js test/editor/portable-project.test.js test/editor/component-panel-state.test.js
```

首轮 69 项中 67 项通过。两处跨票断言适配后，原失败场景精确复验 2/2 通过：

```text
node --test --test-name-pattern='恢复视觉稿与分析按原请求只读定位历史版本|创建工程和页面进入同一六功能工作台' test/editor/task-recovery.test.js test/editor/workflow-workspace.test.js
```

- 历史视觉稿通过实际候选卡核对原图片、版本、原请求、当前未采用状态和只读不可采用；轮询不改变当前较新成果。
- 打开六功能后，工程磁盘字节严格相等，分析与组件任务均为空，外部派发为 0。全工程内存状态深相等仅将缺省 `continuousCreation` 与精确的 `{analyses:[]}` 视为等价；这对应既有只读模型的空容器惰性初始化，其他字段及非空分析不归一化。
- 33 个真实浏览器模块的 HTTP 静态路由均返回 JavaScript，新增模块的依赖顺序通过。
- 36 个改动 JavaScript 文件语法检查及 `git -c core.whitespace=cr-at-eol diff --check` 通过。

## 后续验收

05 的 `saved-style-use` 实际点击组合验证由任务负责人接续。03 合入后的分析入口与恢复唯一性继续按所属任务验证。固定 `http://127.0.0.1:4325/` 的实际浏览器布局、较小窗口、焦点、键盘、滚动及完整业务验收由主代理完成；本证据不关闭 02、04、05、14。

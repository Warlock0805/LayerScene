# 单项界面创作验证

## 已交付行为

- `visual-button` 打开同一创作表单，`visual-source-mode` 在文字描述与当前界面图片之间选择。主工作区负责图片选择，表单显示实际绑定图片的名称与尺寸。
- 风格与布局分别控制，目标尺寸、功能内容、参考用途、细节描述与圈选、预算与停止条件继续按工程和页面保存。预算审阅展示已保存的来源、尺寸、控制方式和结果归属。
- 视觉稿候选统一比较、明确选用与恢复原输入。选用只保存状态并保持当前创作界面；分析由组件分析入口明确提交。
- 创作消费已保存风格；风格保存与跨工程管理由任务 05 承接。参考用途通过 `initScopedReferences({selectionOnly:true})` 消费，素材管理由任务 04 承接；共享默认使用 `referencePlanning.pageReferenceUsages[pageId]`，显式草稿与历史输入优先。
- 请求与实际调用记录保持只读，任务核对由任务 14 承接。候选恢复等待期间新填写的细节目标保留；预算批准保存失败时撤销当次未持久化批准，原输入和原批准保持。

## 自动验证

边界：真实编辑器模块 → 真实 HTTP → 工程服务、工程文件和可见反馈。测试仅替代外部 Codex／图片返回，使用独立临时工程与动态端口。

红绿证据：

| 场景 | 修改前失败 | 修改后结果 |
| --- | --- | --- |
| 选用视觉稿 | 创作面板被关闭并进入分析 | 保持创作，选用、导航及冷重开均为 0 次新增请求；明确开始分析后增加 1 个分析请求 |
| 同一来源控件 | 缺少来源选择控件 | 来源切换保留独立风格、布局、720 × 1280 尺寸及页面草稿；保存重开一致 |
| 输入恢复等待期间新细节 | 新细节模式被恢复响应清空 | 文字目标与模式保留，返回创作后仍在；候选与预算不变 |
| 预算批准保存受阻 | 服务保留 1 条未写盘批准 | 未写盘批准为 0，明确恢复确认后仅 1 条批准、1 个请求 |
| 实际输入审阅 | 缺少对应摘要 | 审阅显示实际图片、尺寸和独立风格／布局控制 |

执行命令：

```text
node --test test/editor/workflow-workspace.test.js test/editor/visual-drafts.test.js test/editor/scoped-references.test.js test/editor/conversation-bindings.test.js
```

结果：54/54 通过。覆盖来源、明确提交、预算、回写摘要、迟到返回、未知不重发、原始 PNG／JSON、历史输入恢复、目标版本保护及聊天归属。JavaScript 语法检查与 `git -c core.whitespace=cr-at-eol diff --check` 通过。

合入集成 `d7cf0f4` 后，工作台与完整备份回归合计 37/37 通过；另以名称筛选复核无工程备份入口、面板导入、返回工程列表和顶部保存／撤销／恢复 4/4 通过。合并保留工程备份入口与单项创作来源控件。

合入集成 `b40685d` 后，执行创作与素材、风格和任务中心组合回归 40/40 通过：

```text
node --test test/editor/workflow-workspace.test.js test/editor/assets-management.test.js test/editor/saved-styles.test.js test/editor/task-recovery.test.js
```

新增组合场景从素材管理上传参考、保存同页用途及主参考，进入创作直接带入相同设置并明确提交；实际请求分别冻结原图与参考关系。任务中心打开该原请求后创作只读，返回正常创作保留原批准、一次调用与主参考，外部派发仍为 1。创作中不存在图片上传、风格保存及原任务核对的第二操作位置。风格现有回归覆盖管理保存／跨工程导入后在创作消费、功能与布局草稿保持；`saved-style-use` 按钮直接消费的补充场景由任务 05 记录。

## 单项设置接口

`initVisualDrafts` 返回 `readSettings()`、`loadSettings(settings)`、`open(options)` 和 `close()`。设置格式：

```javascript
{
  source: {kind: 'text' /* 或 'current-image' */, referenceId: '图片来源时可指定'},
  mode: 'visual-draft',
  range: {kind: 'single', pageIds: ['当前页面 ID']},
  input: {/* visual-input 原有字段：功能、尺寸、独立控制、参考、细节及风格 */},
  approval: {/* scope、maxCalls、stopCondition 等原有审阅字段 */}
}
```

`loadSettings` 仅载入当前页面草稿，不保存、不批准、不派发；模式和范围不适用时明确拒绝，跨页输入不被装入。`open({settings})` 使用同一加载规则。任务 10、11、12 可在同一控件上接续适用模式和数量范围，不需另建简化的单项表单。

`open({savedStyleId})` 只选择当前工程中已存在的风格，保留功能、布局等已有草稿，不保存输入或提交任务。`onSource(mode)` 是主工作区图片绑定的装配回调，仅恢复相同表单。

## 待核对

- root 在 `http://127.0.0.1:4325/` 核对常用及较小窗口的实际布局、键盘、焦点、滚动和返回画布。本票尚未填写 `Resolution: completed`。

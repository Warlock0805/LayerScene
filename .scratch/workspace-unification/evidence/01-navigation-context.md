# 01 导航与上下文验证

## 验证边界

执行真实编辑器模块，通过真实 HTTP 工程服务操作独立临时工程，观察可见状态、画布、保存重开与工程文件。外部 Codex 提交仅由受控传输记录；未执行真实图片或聊天调用。自动测试使用 `listen(0)`，未启动产品服务或浏览器。

## 红绿循环

| 行为 | 修改前失败证据 | 当前验证 |
| --- | --- | --- |
| 工程与页面进入六功能工作台，查看与返回不提交任务 | 主导航仍有 11 个内部功能按钮，与六类功能预期不符 | 六主入口逐项打开／Escape 返回通过；工程文件字节不变，分析与制作任务为空，外部提交为 0 |
| 工程列表切换后恢复选择、缩放、滚动与草稿 | 缩放从 `scale(0.62109375)` 变为 `scale(0.496875)` | 原工程恢复选择、滚动 124／31、未提交文字与创作草稿；独立工程不借用草稿；保存重开只保留已提交内容 |
| 真实服务提供导航模块，键盘移动只改变焦点 | `/workspace-navigation.js` 返回 403 | 返回 200 JavaScript；方向键、Home、End 移动焦点，保留面板、输入与零派发 |
| 有原图时保留用户选择的文字来源 | 返回创作后文字来源的 `aria-expanded` 为 false | 切换功能及重开后仍为文字来源，输入保持 |
| 关闭内部来源工具后焦点回到可见主入口 | Escape 后焦点落在已隐藏的 `start-screenshot` | 焦点恢复到 `visual-button` |

## 回归结果

2026-11-04，以下 6 个文件共 79 项通过：

```text
node --test test/editor/workflow-workspace.test.js test/editor/canvas-workbench.test.js test/editor/continuous-workbench.test.js test/editor/continuous-reuse.test.js test/editor/planning-scheduling.test.js test/editor/batch-image-import.test.js
tests 79 / pass 79 / fail 0
```

覆盖原图一次选择、已有画布单图关联、原图失败不发布预览、跨页与跨工程迟到返回保护、输入／选择／缩放／滚动、版本与布局、明确预算确认、制作复用、批量导入、多格式原字节与保存重开。关闭内部工具的焦点修复后，补跑对应导航用例通过；合入集成基线 `bf36614` 后再运行 `workflow-workspace.test.js` 与 `canvas-workbench.test.js`，29 项全部通过。

原有画布与连续工作台测试的多页夹具改为通过 `ProjectService.createPage` 创建真实页面，携带真实创建时间，避免将缺时间旧页排序当作新页顺序；页面隔离、尺寸及迟到返回断言保留。

## 待主代理实测

- 在统一产品地址 `http://127.0.0.1:4325/` 核对常用窗口与较小窗口的主导航、主工作区、设置与返回可见性。
- 核对 Tab、方向键、Home、End、Escape 的实际焦点、滚动与可达性。
- 使用已保存工程及已有原图进行零外部调用的创建／打开、切页、切功能、返回和保存重开核对。

以上产品浏览器项尚未由本票执行，因此本票不填写 `Resolution: completed`。

# 重新设计与分层界面整体外观

## 交付路径

入口为六功能工作台的“界面创作”，在同一创作模式控件中选择“保留内容探索新布局”或“保留布局更新所选图片外观”。共用完整创作设置，范围和版本核对保留各自领域条件。组件候选只定位到组件制作中的唯一版本操作。

- 重新设计：保存共同设置与冻结内容 → 明确确认独立范围及预算 → 同一持续界面身份下的新设计版本 → 共同候选比较 → 逐项内容与布局核对后明确选用 → 唯一分析和制作入口 → 满足组件、文字、装配与布局条件后采用分层版本。
- 整体外观：当前分层界面 → 勾选图片及逐件额度 → 共同设置与总预算审阅 → 明确批准并提交 → 合格组件候选只读定位 → 组件制作比较、采用和恢复。普通文字、全部布局、未选实例和原图保留。

## 红绿证据

已确认验证边界为真实编辑器模块 → 真实临时 HTTP 工程服务 → 可见反馈、工程状态及文件，仅替代外部模型和聊天返回。临时服务使用 `listen(0)`，未启动产品服务、浏览器或真实外部请求。

1. 初始 `node --test --test-name-pattern='重新设计使用同一创作模式' test/editor/scene-redesign.test.js`：真实界面断言“同一创作表单提供设计模式”失败，`visual-creation-mode` 不存在。接入11稳定模式接口及10适配后通过。
2. `node --test --test-name-pattern='整体外观模式保存完整' test/editor/scene-visuals.test.js`：冷重开时视觉要求为空，预期“仅将领取底板改为暖色木纹”。补齐已保存共同设置、勾选及逐件额度恢复后通过，确认只向所选实例提交一次。
3. 保存、批准及结果读取继续保护范围变动、未知请求、预算耗尽、迟到读取和跨页／跨工程草稿。首轮组合的画布节点保护失败后，将整体外观状态保留在本范围读模型中，最终组合通过。

Windows 沙箱首次普通运行在临时工程保存处遇到 `EPERM`；相同既定测试通过平台提权后取得上述业务红测和绿测。这些测试没有启动独立 Codex 环境或管理沙箱账户。

## 最终验证

在合入 root 稳定提交 `9248a72d231bbe55c7abd56eeba26cd4d4cd7973`、解决共享装配冲突后执行：

```text
node --test test/editor/scene-redesign.test.js test/editor/scene-visuals.test.js test/editor/workflow-workspace.test.js test/editor/unified-style-creation.test.js test/editor/canvas-workbench.test.js test/editor/continuous-workbench.test.js test/editor/batch-visual-overview.test.js test/editor/batch-component-production.test.js test/editor/version-sync.test.js
```

结果：123 项通过、0 项失败，见 `10-integrated-green.log`。覆盖10两种模式、07候选比较采用恢复、08指定范围同步、11正式风格创建、12统一／逐图设置和结果原批准、13逐图分析制作与返回。

强化重新设计真实提交及 HTTP 回写后，单独执行同一测试：1 项通过，见 `10-redesign-http-green.log`。实际请求保留布局控制和具体布局要求；原始返回经认证回写保存为一份候选；共同候选选用先聚焦内容核对，逐项确认后保存选择，派发总数保持1、分析数保持0、原页面保持。

09经验整套16项已在前一轮组合中通过；最终装配的原制作上下文专项见 `10-experience-context-green.log`，不重复经验整套。

`git diff 9248a72 --check` 通过。源码装配沿已有静态路由与真实模块装载，未添加浏览器模块或第二产品地址。

## 装配与保护

- `app.js` 将 `scene-redesign` 和 `scene-visuals` 根容器嵌入 `visual-drafts`，注册模式；保留最新08内嵌同步、13阻断和逐图返回、09经验上下文，以及12的 `dimensionPolicy`、`resultContext` 与候选原批准门槛。
- `scene-redesign.js`、`scene-visuals.js` 只保留范围／版本核对和领域动作，共同设置来自 `readSettings()`；切模式只定位草稿与已有记录。
- 领域服务冻结完整共同设置；分层来源仅在服务内部校验路径使用。重新设计的新版本延续持续界面身份；HTTP普通视觉输入仍受原冻结内容守卫。
- 外观模式选用参考和已保存风格随具体修订冻结为参考文件，沿原组件批准、请求准备与字节摘要检查。

## 待 root 产品观察

实际浏览器的普通侧栏、宽视图和1024×768布局，键盘切模式、明确保存／确认后的焦点，候选比较导航与返回画布，由 root 在 `http://127.0.0.1:4325/` 使用受控分层备份验证。任务不预填 `Resolution: completed`。

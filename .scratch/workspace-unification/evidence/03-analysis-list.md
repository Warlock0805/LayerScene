# 组件分析与清单统一验证

## 实现边界

组件分析读取当前页面绑定图片，保留可选补充要求、标注、组件卡片、五列表、普通文字与历史。分析仅由“开始分析”明确提交；补充核验使用同一动作。卡片与表格共享一份修订状态和新增、合并、保存操作，名称、标注与普通文字摘要同步更新，勾选范围在保存与切换后保持。

现有制作审阅、具体版本复用、逐件额度与批准保留在组件制作的 `continuous-production-review`。分析结果仅提示唯一组件制作导航。材料管理由 04 承接，原任务核对及结束等待由 14 承接。接口见能力映射的“组件分析与清单接口”。

## 红绿证据

采用已确认的真实编辑器模块 → 临时 HTTP 工程服务边界，外部分析／制作返回受控替代，未请求真实聊天或图片。

- 缺图用例初始失败：摘要显示“当前图片：正在读取”，开始分析看似可用。修复后结束读取，显示尚未绑定及主工作区选图指引，禁用开始；重开和轮询零派发。
- 清单用例初始失败：存在第二套 `plan-add-row` / `plan-save`。修复后五列表保留，卡片与表格双向修订、新增、合并、保存及重开一致。
- 制作归属用例初始失败：分析根内存在制作提交及批准。迁入组件制作后普通打开／轮询零批准、零制作，明确执行才保存原范围与预算。
- 首次等待用例初始失败：已有排队请求仍显示尚未开始。修复后等待反馈使用原请求真实状态，重开零新请求。
- 即时摘要用例初始失败：卡片标题仍显示旧名称。修复后名称、源图标注与普通文字摘要即时共用修订。
- 选择范围用例初始失败：保存后未勾选成员重新被勾选。修复后保存与制作切换保持明确选择，批准仅包含该成员。

- 制作焦点用例初始失败：打开制作时焦点落在隐藏的制作提交。调整宿主位于制作主标题之后，焦点落在可见返回操作，反馈与进度位于审阅内容前。

## 自动化结果

组合基线 `5803684` 含任务 01、02、03、04、16 当前实现。以下均使用独立临时工程与动态端口：

- `node --test test/editor/continuous-workbench.test.js test/editor/reference-planning.test.js test/editor/component-observations.test.js test/editor/continuous-creation.test.js test/editor/continuous-reuse.test.js test/editor/workflow-workspace.test.js`：88 / 88 通过，日志 [03-integrated-regression.txt](03-integrated-regression.txt)。覆盖旧清单长要求复用、显式要求变化、来源变化、未知与迟到分析、跨页隔离、预算幂等、具体原版复用、观察标注、文字归属、保存失败与重开，以及 02 的视觉稿选用零隐式分析。
- `node --test test/editor/planning-scheduling.test.js test/editor/batch-image-import.test.js`：14 / 14 通过，日志 [03-navigation-isolation.txt](03-navigation-isolation.txt)。保留容量等待、执行许可、迟到状态、跨页读取预算隔离与批量原图复用断言。
- `node --check public/editor/reference-planning.js` 与 `node --check public/editor/app.js` 通过；使用 `git -c core.whitespace=cr-at-eol diff --check` 按仓库 CRLF 约定检查。

已同步稳定集成 `b40685d46f8bbda2ba377c9fefac0a4a0bd4c10c`，合并提交 `a597923`。保留 03 制作宿主、14 只读制作及原任务恢复、02 明确选用、04 单一素材管理、05 风格管理接口。

稳定集成针对性复验：`node --test test/editor/continuous-workbench.test.js test/editor/assets-management.test.js test/editor/analysis-closeout.test.js test/editor/task-recovery.test.js`，51 / 51 通过，日志 [03-stable-integration.txt](03-stable-integration.txt)。覆盖共享参考用途冻结、分析页恢复动作迁出、任务中心结束等待及原请求保存恢复，以及制作可见焦点、选用不分析与清单保护。此轮复用此前仍适用的领域与排队／导入验证，不重复全部 102 项。

最终 JavaScript 语法、CRLF 差异检查及集成祖先关系检查通过。全部测试只使用受控外部返回；未启动产品服务、浏览器或真实外部调用。

## 产品浏览器验收

root 在集成 `c199bcd` 的固定 4325 服务中，使用独立验收副本和现有 panel.png，核对当前图片自动承接、补充要求默认收起、缺图禁用开始、跨页原图隔离及进入制作零提交。1024×768 下可滚动，制作焦点位于可见返回画布按钮。未请求真实外部分析或图片；清单与历史结果使用上文受控联合测试验证。

- [当前原图分析](screenshots/03-source-normal.png)
- [缺图前置条件](screenshots/03-missing-source-1024.png)
- [制作宿主与返回](screenshots/03-production-host-1024.png)

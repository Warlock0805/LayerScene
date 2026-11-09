# 根批次装配批准边界复用验证

## 范围

实施基线与同步核对的集成版本均为 `65053f4109f2a57de92950212e4fd843f56a66ce`，工作树为 `upc-alpha-single-assembly-review-fix`，分支为 `codex/upc-alpha-single-assembly-review-fix`。

初审固定比较为 `fb2a32b2399fa6d3ddc9e7070ff8514e4000f768...65053f4109f2a57de92950212e4fd843f56a66ce`。Standards 的判断性 P3 重复逻辑项在 `scene-assembly.js` 内处理：`approvedMemberDelivery(project,member,task)` 统一表达原任务批准与批次成员批准匹配后才解析交付，布局登记、装配状态及应用的两次核对共四处复用。

提取保留原判断 `task?.approval.id===member.approvalId`、求值顺序及条件调用。缺少任务返回 `null`，批准不匹配返回 `null`，存在任务但缺少批准时保留原异常拒绝；均不取得交付。合格版本复用、续作交付及原素材核验沿用既有逻辑。产品改动仅涉及该文件；本证据单独新增。

## TDD 适用与验证边界

本次是审查阶段的行为保持提取。TDD 技能明确将重构归入审查阶段；公开装配边界和原根批准越界的 RED→GREEN 已由[原软件验证](07-alpha-single-assembly-software.md)记录。复用其既有公开边界用例，不为文件内函数新增镜像实现的测试，不改变测试夹具及验收预期。

受控测试只使用独立临时工程及 `listen(0)` 本机临时端口，图片为确定性测试素材。测试环境需要允许普通 Node 访问本机临时 HTTP；沙箱内首次运行出现 `fetch failed`，停止该次测试后，同一基线单项及完整短回归在允许本机连接的普通 Node 环境通过。没有启动独立 Codex 环境、产品服务或浏览器，没有操作真实工程、原 PNG、冻结工作流资源或旧证据。

## 检查结果

- 提取前短回归：`node --test test/editor/scene-assembly.test.js test/editor/page-closeout.test.js test/editor/continuous-creation.test.js test/editor/component-version-reuse-workflow.test.js`，46/46 通过，10.5 秒。
- 提取后同一短回归：46/46 通过，13.5 秒。覆盖普通交付、缺件、独立文字、人工编辑保护、局部合格版本、原 PNG 摘要、页级收尾、保存重开及幂等。
- 针对性完整谱系回归：`node --test --test-name-pattern="根批次明确装配完整谱系的合格单次续作" test/editor/component-alpha-single.test.js`，2/2 通过，125.4 秒。正向链验证明确装配、独立文字、保存冷重开、重复收尾以及旧任务与原 PNG 保持；保护子项验证13类谱系或归属异常（含根批次成员批准越界）、暂停、方向替换、PNG 漂移及恢复原图。
- `node --check src/editor/scene-assembly.js` 与 `git diff --check` 通过。

本次提取后的必要回归共48项互不重复的通过结果，0失败。原软件证据中的其他既有单次续作结果仍按其原适用范围保留，未重复计入本次结果。

真实原工程的布局、整屏视觉及保存导出重开沿用主代理独立验收职责，本证据只证明上述软件边界。

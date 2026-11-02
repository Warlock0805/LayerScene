# 上传界面转换风格集成验证

## 集成范围

- 集成基线：`34670f54b390b89fb864f8913cf955a6818eccb4`。
- 固定来源：`ticket/18-restyle-page` 的 `530208cf203bb38cf2ad775c3d7abfd4fddca729`。
- 上传转换合并：`27ac57c90c9ec25ddf2e6dde86d0754a48bca8a6`。
- 上传结构与正式外观双参考源码：`6f71e429fbdbaabf5f4205a48d55b3ee1ec1e683`。
- 共用面板状态续读源码：来源 `827ce97fefcd51a662cb622a608ae94e2b6064c3`，集成为 `a2abe3fd5a156dd92e714566af128175e42619f7`。
- 最终受测运行源码：`a2abe3fd5a156dd92e714566af128175e42619f7`；后续 `00199103bccf845bdcc3aa81b9281d709ed1de5a` 仅归档来源状态续读证据。

共享入口、静态资源、面板生命周期及测试模块按实际能力合并，保留多页面、指定范围版本同步、整套规划及同风格新页能力。任务13/14已关闭记录、正式组件原版本、既有实际证据和预算规则保持。上传专属模块只管理结构与内容对应，视觉、清单、预算和装配继续复用 `style-pages`。

结构原图与正式风格参考分别冻结。上传转换的整体视觉探索同时携带结构原路径与正式外观原路径，提示词明确两类用途；准备及执行领取前检查原结构角色、SHA-256、实际解码尺寸、路径和转换身份。原图损坏或归属变化时不领取调用。功能、普通文字与艺术字必须完整对应当前实际清单；普通文字和数值保持独立文字层。

共用状态面板使用编辑器凭据读取工程中持久化的原请求状态，显示中文提交状态。未知状态与临时读取失败继续只读核对；关闭、切页和迟到读取受到原面板生命周期保护，不产生重复提交。

## 独立验证

2026-11-01，根工作区任务18合并源码完成九组交叉验证75/75，0失败、0跳过，耗时11171.5936 ms：

```text
node --test test/editor/restyle-pages.test.js test/editor/restyle-workflow.test.js test/editor/style-pages.test.js test/editor/version-sync.test.js test/editor/suite-plan.test.js test/editor/continuous-workbench.test.js test/editor/style-versions.test.js test/editor/http.test.js test/editor/visual-drafts.test.js
```

日志：`18-restyle-root-targeted.log`；SHA-256：`48e419f52b1b85db22ce4540134e8fd7e6171ca01fe7787da152e07d9e50a303`。

接入状态续读修复后，在最终运行源码执行五组共享面板回归50/50，0失败、0跳过，耗时10586.126 ms：

```text
node --test test/editor/style-pages.test.js test/editor/restyle-pages.test.js test/editor/restyle-workflow.test.js test/editor/continuous-workbench.test.js test/editor/suite-plan.test.js
```

日志：`18-restyle-final-shared.log`；SHA-256：`3b9e7664c223d735baaf663a1dfda22dd076ce2e36afa01a559fba4ae0c545cf`。

15份受影响JavaScript语法检查通过；`git diff --check 34670f5 HEAD -- . ':!*.log'` 通过。来源历史失败日志 `18-restyle-integrated-targeted.log` 保留真实输出，其114/116行原始空白不属于源码及文档检查通过范围。普通沙箱保存临时工程出现 `EPERM` 后，按平台审批以普通Node执行验证；仅使用独立临时工程、随机HTTP端口及明确受控外部依赖。

## 实际验收边界

以上验证证明本地状态、门禁、持久化及真实前端模块行为。真实输入看图、正式风格对照、固定 `http://127.0.0.1:4325/` 上传与交互、局部编辑及保存重开由主代理另行留证；本次合并未运行实际队列、生图、生产工程或产品服务。任务18保持开放，图片调用授权继续沿用原范围与预算。

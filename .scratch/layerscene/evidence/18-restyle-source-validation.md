# 上传界面转换风格源码验证

## 源码范围

- 分支：`ticket/18-restyle-page`，工作树：`E:/LayerScene/.worktrees/18-restyle-page`。
- 创建基线：集成分支 `ec80d19c13612fe92c75f8eb06d35e9ee7740cee`。
- 上传转换实现：`71b3214`；共用正式风格页面流程：`ef3163105dca8ae47a2c5a1bb1a2749c090b3589`；目标缺页恢复：`7d0ff10`。
- 首轮受测源码：`b8b895aa1053eb2ef920b5c27b26ce8bd03d251d`，已合并集成分支 `b3fddda6600c34da9453298e0fc0cc7cc474179d`。
- 共享接线受测源码：`126ed64b3aa725a1298e62b3e8dc49518107981a`，包含集成分支 `a5f4f5f4431308b2046662c07e664fd513f1b3cd` 的票14/16及票17最终 `409193d4415f7e05d3b2af609ba4b66c286eaeed`。共享入口、面板控制器、静态资源、请求桥及测试加载保留各自实际能力。
- 结构与外观参考保护源码：`6f71e429fbdbaabf5f4205a48d55b3ee1ec1e683`，基于交付 `a34bc9e77b7177744e17b9bfd0e3e7c33c22b212` 增补上传转换整体视觉探索的双角色参数及准备、领取完整性核验。

上传专属模块管理结构原图角色、固定尺寸、需保留功能和普通文字/艺术字及实际清单内容对应。顶部、正式风格库及当前界面创作集中入口均接入真实面板；原图作为结构参考，正式版本真实参考作为外观依据，结果为独立新页面。

分析、正式具体版本、完整预览、独立视觉及清单确认、制作预算、零调用复用批次、图片与文字装配和全屏审核均复用票17的公共协调器与前端控件。上传转换门禁同时覆盖直接共用接口、原生产批准和批次成员。每项功能绑定实际图片清单行，普通文字逐项绑定内容完全一致的独立文字，艺术字绑定已明确文案的图片组件；额外文字、关键歧义与待明确成员须先修订。

## 验证结果

2026-11-01，在首轮源码 `b8b895a` 运行以下定向测试，77/77通过，0失败、0跳过，耗时11224.1854 ms。完整输出见 `18-restyle-targeted.log`，SHA-256为 `6b1ec7d6531c288e91c8103ddef5a27942483cebd297660f09b18ecf55a287ca`。

```text
node --test test/editor/restyle-pages.test.js test/editor/restyle-workflow.test.js test/editor/style-pages.test.js test/editor/pages-reuse.test.js test/editor/style-versions.test.js test/editor/reference-planning.test.js test/editor/scene-assembly.test.js test/editor/canvas-workbench.test.js test/editor/http.test.js
```

上传转换专项5项通过：

1. 风格角色不能作为上传结构图，缺少明确功能或普通文字范围时不建立目标。
2. 正式版本与结构原图分别冻结、操作重传复用，逐项对应确认后零新增素材装配为独立图片和普通文字层；原页面、正式版本、原图字节及保存重开保持。
3. 实际清单出现未确认文案、关键歧义时保持待修订，当前对应确认不可采用。
4. 真实编辑器模块从正式风格库上传、创建、沿原绑定聊天分析；输入缺项和未确认反馈准确；返回后原选择与表单保持，关闭期间迟到文件读取不上传到新范围。
5. 真实编辑器模块逐项对应、绘制完整预览、独立确认、建立全复用批次、装配审核并返回原页；错HTTP凭据和直接共用HTTP调用不能跳过内容门禁。

11份相关JavaScript语法检查及 `git diff --check ec80d19..HEAD` 通过。第一轮独立角色测试完成缺模块红灯到实现绿灯；未确认新增文案测试先出现预期拒绝缺失，再修复文字范围校验并通过。普通沙箱运行独立临时工程时出现保存 `EPERM`，后续测试经平台升级执行，使用临时工程和 `listen(0)` 随机端口。

## 最终共享接线验证

最终源码 `126ed64` 定向64/64通过，0失败、0跳过，耗时10676.6878 ms；覆盖上传转换、同风格新页、组件同步、整套规划、连续工作台、正式风格库与公共HTTP。完整输出为 `18-restyle-final-targeted.log`，SHA-256 `a33f0482749f8ef7d02ef5baba53922581207444aeda235d5d80b0b36e52f7f7`。

```text
node --test test/editor/restyle-pages.test.js test/editor/restyle-workflow.test.js test/editor/style-pages.test.js test/editor/version-sync.test.js test/editor/suite-plan.test.js test/editor/continuous-workbench.test.js test/editor/style-versions.test.js test/editor/http.test.js
```

票14/17合并后的首轮99项为98通过、1失败：连续工作台仍断言上传转换“待实现”，实际入口已经可用。`ffa58ce` 将该断言更新为实际入口可达并能返回，最终64项包含修复后的完整连续工作台。原失败输出保留为 `18-restyle-integrated-targeted.log`，SHA-256 `2d501e04de54cd7908d48781410954c856661e144713a8d1e5a6269132b9109b`。

最终公共接线5份JavaScript语法检查及源码、文档、测试范围的差异空白检查通过。原失败日志保留其原始行尾和堆栈，依赖票17日志的空白行不作为源码空白检查通过的证据。未变的页面复用、组件清单、装配和画布核心沿用首轮77项结果。

## 结构与外观参考验证

源码 `6f71e42` 将上传结构原图冻结为 `context.structureReference`，记录原参考身份、角色、SHA-256、原像素尺寸及路径，同时冻结创建身份。实际 `referenced_image_paths` 同时包含原结构路径与正式风格原图；提示词分别说明结构的功能、内容、组织及已确认布局约束和正式风格的外观约束。

准备请求时读取原 PNG、解码并核对冻结摘要/尺寸及当前角色/路径；`claim-dispatch` 领取前再次核对原创建及同一原图。核验失败时保留原输入、原预算及尚未领取的调用记录。

通过公共 hooks 先取得缺少结构冻结的红灯，再完成实现。以下定向28/28通过，0失败、0跳过，耗时4635.1265 ms，覆盖双角色参数、准备前/领取前原图损坏、错误冻结角色/尺寸、重开后角色及尺寸记录损坏、恢复后的单次领取与共用视觉稿/同风格/上传转换流程。调用领取只验证返回协议，没有实际执行图片工具。

```text
node --test test/editor/restyle-pages.test.js test/editor/restyle-workflow.test.js test/editor/style-pages.test.js test/editor/visual-drafts.test.js
```

原始日志为 `18-restyle-structure-visual.log`，SHA-256 `f1ad2b738b7c9b46f0edfaf537e23ff0acf8164ff946b6b35b7144d880b1e85f`。受影响两份JavaScript语法及本补丁差异空白检查通过；共享接线及既有零新增链路继续使用上述对应快照证据。

## 实际验收

受控聊天、原skill交付和浏览器栅格输出只验证本地行为。实际输入样本为既有验收目录的 `layerscene-cool-reward-structure.png`，512×512，SHA-256 `8f3f57db7dcc510511969fc7312553d628fcd5b679b334661cd1170721c3708e`。主代理继续在统一 `http://127.0.0.1:4325/` 实际上传，核对功能、普通文字、冷蓝结构与正式暖色风格，进行局部编辑、返回与保存重开；任务18保留实际验收条件。

本轮范围为源码、独立临时测试与文档；真实生产工程、产品服务、队列及调用预算由主代理统一维护。

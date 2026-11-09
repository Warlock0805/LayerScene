# 单次底板透明续作审查修复验证

## 基线与范围

隔离分支 `codex/reward-solid-review-fix` 从集成提交 `4081106cf947e394c1b615d456e7d1e9095c6f5d` 创建，合入已审实施依赖 `ed0eaade0fe6b933025262656ffd974e9cbee87c`，基线合并提交为 `6227185145aad049dada5fef7452a546595a7f2d`。依赖包含首次固定审查源码 `136821ba6e30758a5cd420bed17c2d97949bcc66`。

验证沿用规格已确认的公开 HTTP、工程重开与原 Python 工作流事务边界。全部工程、图片返回及宿主均为临时受控夹具；HTTP 使用 `listen(0)`。受限环境首次本机连接返回 `EACCES`，随后通过正式权限升级运行。正式产品服务、浏览器、真实素材及实际图片调用由主代理验收。

## 检查入口共享调用

`component-skill.py` 为 `alpha-single-inspect` 和 `alpha-solid-single-inspect` 保存各自固定发布目录白名单，共享子进程调用、JSON 解析和原错误处理。原参数、超时、独立冻结发布及指纹保持。

本项为审查阶段纯重构，使用既有独立预期行为；已有功能红绿证据见 [实施验证](01-tdd.md)，本修复记录前后绿，不为去重伪造行为红灯或新增内部测试入口。

执行：

```text
node --test --test-concurrency=2 --test-name-pattern='原direct1加solid1结束后公开方案|公开方案拒绝非终态|公开单次续作冻结历史6' test/editor/component-solid-alpha-single.test.js test/editor/component-alpha-single.test.js
```

重构前 3/3 通过（263620ms），重构后 3/3 通过（213396ms）。两次历史的新入口及三代历史的既有入口均通过各自正确发布的真实核验，历史原返回漂移等错误保持拒绝。

分别通过两个 action 的公开适配器 CLI 提交 `component_id:C02` 和错误前驱版本：重构前后均 4/4 通过。两入口分别保持退出码 1 及完整 JSON：`中间图核验仅支持冻结单件 C01`、`前次冻结版本路径不符`。Python 源码编译检查通过。

## 同根缺件跨类型排他

补充审查确认：同一 page、interfaceVersion、listDigest、source、component 可存在独立普通批准下的两份已结束原任务。`fallback-successor` 仅检查自身批准，会在另一原任务已有 `alpha-solid-single` 批准后仍提供新增回退方案。

新增公开 HTTP 用例先正常生成 direct1 与 direct1+solid1 两个原任务、完成原审核及 owner 释放，保存待审回退方案，再批准透明续作。修复前断言失败：回退新方案实际 200、期望 409（42597ms）；这是业务红灯。

修复在 `component-fallback-successor.js` 现有 `checkFacts` 中统一核对 successor、intermediate、single、solidSingle 四类批准，以批准的前驱任务匹配既有同范围定义，跳过当前正在验证的批准。该检查沿新方案、旧方案批准及 validate/prepare/start 重用。

```text
node --test --test-name-pattern='同范围透明续作批准阻止另一原direct根' test/editor/component-solid-alpha-single.test.js
node --test --test-name-pattern='回退批准反向阻止透明续作' test/editor/component-solid-alpha-single.test.js
```

正向红转绿 1/1（44639ms）：新回退方案及已保存旧方案批准均 409，同清单 C02 方案仍 200，任务、批准及投递保持。

反向及开始前核验 1/1（29706ms）：回退批准阻止透明续作的新方案与旧方案批准；使用分别通过公开入口生成的真实受控批准构造旧发布可能保存的历史冲突，经工程冷重开后，回退 start 返回 409，保留两份批准历史，不新增任务或投递。该持久化兼容场景仅写临时测试工程。

## 相关回归与集成

执行既有正常批准与开始回归：

```text
node --test --test-concurrency=2 --test-name-pattern='已审direct失败可独立批准后继且重复批准和并发提交保持唯一谱系|独立批准只消费一次，公开请求并发提交保持同一身份' test/editor/component-fallback-successor.test.js test/editor/component-solid-alpha-single.test.js
```

2/2 通过（20503ms）。当前批准仍能合法消费，并发保持唯一谱系及请求。

## 原制作暂停夹具

既有暂停回归的受控 delivery 替身没有原契约与 attempt，无法满足已存在的交付来源核验；本树定向复现 `qualified 0 != 1`（1183ms）。本次仅将该案例切换为真实 Python 原事务：reference、initialize、advance，取得唯一许可后暂停批次，再接收并审核同次确定性 PNG，完成并冷重开恢复原版装配。生产来源门禁保持。修正后该项通过，最终相关组再次通过（9119ms）。

## 分析认证文件替换

原始批次确认案例及暂停案例均曾在分析 callback 返回 500。在最多五轮的原组合诊断中，通过公开原请求的 `pendingReturn.error` 捕获同一失败点：`EPERM: operation not permitted, rename .../.planning-requests/<temporary>.tmp -> .../.planning-requests/<request-hash>.json`。证据仅摘录错误类型及保存位置，不保存认证或完整请求。

`planning-request-store.js` 原来只尝试一次原子替换。将 `routed-request-store.js` 已有替换策略提取为共享 `request-snapshot.js`，两者共用同一实现：仅 Windows `EPERM/EACCES/EBUSY`，目标必须是已存在的可写常规文件，按既有 20/40/80/160/200ms 等待对同一个临时快照重试；持续失败仍抛出原错，原认证文件及请求保持。

公开文件系统边界沿既有 `service.requestFileIO` 故障注入。短占用用例先在单次替换逻辑上返回 500（462ms），共享策略后通过（665ms）。持续占用用例通过：保全原返回、状态 unknown、清单尚未保存，解除占用后沿同请求恢复，原 token 在冷重开后可重传，清单唯一、无额外投递。

```text
node --test --test-name-pattern='Windows分析原返回短暂保存占用' test/editor/component-production-workflow.test.js
node --test --test-concurrency=2 --test-name-pattern='Windows分析原返回持续保存受阻|Windows短暂替换占用沿同一原返回重试|原认证保存持续受阻时保留原返回|本批暂停后保全在途原合格版本|一次批次业务确认冻结工程职责成员文字与成果范围' test/editor/component-production-workflow.test.js test/editor/request-persistence-http.test.js
```

结果分别为 1/1、5/5（11419ms），包括原始两个 production 复现和既有 routed 请求持久化两项。失败时的测试诊断只保留公开 status/error/preservationError，生产响应及捕获点保持。

交付前已同步根集成 `3b89c00cb08fce94ac427a5b1a275bfe823dd4c5`，本树同步合并提交为 `d5c543f10637b3262ccdde27af88cf33100e6831`。该次同步仅增加原实施者的回归证据及任务评论；修复源码保持上述已验证结果。`git diff --check` 通过。

## 同范围批准查询复用

追加审查的 Spec 发现为 0，Standards 明确违例为 0；低优先级重复逻辑建议由本修复者继续处理。基线同步至根集成 `a5b04e07a44bcdfb5e723e0d690f2b1d7d055ab4`，本树同步合并提交为 `3d40fe3145bf3f786cc3bf171c84d9e322437f18`。

`component-continuation-scope.js` 集中同范围定义及四类续作批准的前驱范围查询。范围字段仍为 pageId、interfaceVersionId、listDigest、componentId、source.sha256。候选顺序沿原 intermediate 的 successor、single、solidSingle、intermediate；另两入口对额外候选分别使用各自同一条拒绝规则。各入口继续本地保留当前批准及历史批准排除、活跃状态、owner 释放和累计历史拒绝逻辑。

这是审查阶段纯重构，复用既有公开行为预期；未新增内部测试或构造行为红灯。

```text
node --test --test-concurrency=2 --test-name-pattern='同范围透明续作批准阻止另一原direct根|回退批准反向阻止透明续作|已审direct失败可独立批准后继且重复批准和并发提交保持唯一谱系|独立批准只消费一次，公开请求并发提交保持同一身份' test/editor/component-solid-alpha-single.test.js test/editor/component-fallback-successor.test.js
```

重构前 4/4 通过（81828ms），重构后 4/4 通过（84079ms）。覆盖双向冲突、旧方案批准、历史冲突冷重开后开始、C02 范围对照和合法同批准并发开始。旧多代路径由根最终全仓回归覆盖，本轮未重复运行原 13 文件大组。`git diff --check` 通过。

## 验证边界

上述结论证明受控软件行为。真实宿主、正式浏览器、实际新增 alpha、透明质量及奖励页面交付不在本修复验证范围内。

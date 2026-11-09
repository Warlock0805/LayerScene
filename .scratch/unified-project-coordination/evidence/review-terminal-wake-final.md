# 迟到通知必填选择器修复复核

固定范围：`git diff ce8f6450c662c8aa8721b79c3edfe0d28049de14...3811b1119f7d8eeabf62df30b3cd898d5521e157`，提交为全新单一实施者的 `7a80d0f` 及独立合并 `3811b111`。两引用可解析、差异非空，合并 tree 与修复来源完全相同。初轮核心审查见[分轴报告](review-terminal-wake-initial.md)；该轮 Standards 0、Spec 1 项P2。

## Standards

全新上下文审查者 `/root/terminal_wake_standards_recheck`：0 项发现。

必填校验局限于新 GET 路由，符合最小修改及原接口兼容边界；HTTP 测试覆盖拒绝前后文件一致性及原 POST 兼容。验证记录区分隔离软件验证与真实产品验收，未发现值得修复的 Fowler 异味。本次只读静态复核三个改动文件及上下文，复用61/61、原 owner 3/3和实际红绿证据，未重复长测。

## Spec

全新上下文审查者 `/root/terminal_wake_spec_recheck`：0 项新发现，原P2已闭合。

新 GET 在调用状态服务前拒绝任一缺失、空值或纯空白的 `operationId`、`role`、`requestId`，原 POST 分支未改。额外字段、重复选择器及 Bearer 认证门禁保持。实际 HTTP 回归覆盖三字段逐一缺失/空白、query 凭据、合法 GET、拒绝前后文件摘要一致及缺 role 的旧 POST 合法领取。

原缺 role 实际 HTTP 200至400红绿成立；边界2/2、当前会话61/61、原 owner 定向3/3见[修复证据](02-terminal-wake-review-fix.md)。本次未重跑测试或操作产品。终态/unknown抑制、既有零图片协调恢复及原返回保全例外保持，未增加图片或预算许可。

最终两轴分别为 Standards 0、Spec 0。核心100/100、原 owner 3/3与修复后的61/61等组存在重叠，不累计成唯一测试数。正式产品、真实主聊天和浏览器验证由root另行记录；07/06真实合格PNG正向链继续开放。

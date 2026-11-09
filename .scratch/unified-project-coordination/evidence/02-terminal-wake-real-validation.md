# 迟到通知正式零图片验收

2026-11-09，集成分支 `codex/unified-project-coordination`。产品地址 `http://127.0.0.1:4325/`，进程53156，运行源码 `dd65f35e1644d073709ad9fad02135245e308edd`，见[服务记录](../execution/service-20261109-104713.json)。本轮新增图片调用0次，沿用现有聊天与专项工程 `dc7daf79-1057-486a-8633-ed49b722933c`。

## 正式接口与真实主聊天

- [正式GET负向验证](02-terminal-wake-formal-api-negative.json)5/5：无Bearer、错误Bearer及只有编辑器凭据均403；缺显式role、重复role均400。认证门禁先于选择器校验。[初次检查](02-terminal-wake-formal-api-negative-first.json)把无Bearer的缺role请求误期望为400，已保留执行记录，未改产品认证顺序。
- [原编辑会话续期](02-editing-renew14-complete.json)在原生文件挑战通过后完成，保留原绑定、会话和聊天。[新诊断准备](02-terminal-wake-host-r2-prepare.json)与[GET状态](02-terminal-wake-host-r2-status-before.json)对应同一 `probe-7084eda5b773bf463d4a560006ac4784c8ed9142dd33e57e247a42874f3d96a7`，明确 `claimed:false, claimable:true` 后才[领取一次](02-terminal-wake-host-r2-claim.json)。
- 固定普通Node诊断执行代码与冻结原文[摘要一致](02-terminal-wake-host-r2-code-integrity.json)，真实宿主原生结果为[verified](02-terminal-wake-host-r2-inspect.json)。本次增量只读 `docs/component-generation.md` 一份，SHA-256为 `8db292ad20ee796a9fb6821c8b99b282751f5c200c9cc018389e83602d471ec7`，工具目录记录不等于图片调用。
- [完成后的GET](02-terminal-wake-host-r2-status-after.json)返回 `claimed:true, claimable:false, status:claimed`，未再次POST领取。证明真实主聊天中的受限GET→单次领取→原生核验→停止路径；本轮由活跃主聊天主动执行，不追加空闲自动唤醒或宿主重开证据。

首个独立自测 `probe-74715b...` 因root转录时多加路径转义，实际文件读取和回写发生，但固定代码原生核验未通过。[代码完整性失败](02-terminal-wake-host-code-integrity-failure.json)、[pending-native](02-terminal-wake-host-inspect-followup1.json)及[取消结果](02-terminal-wake-host-cancel.json)均保留。未在该原诊断重执行代码，也未放宽校验。r2是明确分离的零图片自测意图。原已结束的业务及旧probe未重新领取、派发或执行。

## 真实浏览器

[Chrome完整流程](02-terminal-wake-browser-success.json)7个动作完成：打开专项→teal→组件制作→明确显示透明续作已用2/2并停止→返回画布→保存→保存成功提示。[独立新浏览器环境重开](02-terminal-wake-browser-reopen.json)6个动作完成，原蓝灰关闭按钮、T001/T003独立文字、制作失败原因及6次谱系上限保留，返回画布有效。两个结果均 `completeness:complete`，提供对应PNG截图。这是实际Chrome操作，未把内置浏览器的环境状态当作点击证据。

[首次浏览器记录](02-terminal-wake-browser-first.json)结束时保存请求尚未完成，故仅视为部分证据；[等待范围错误](02-terminal-wake-browser-selector-failure.json)及[重复匹配](02-terminal-wake-browser-strict-selector.json)是验收选择器失败。修正为原透明续作卡片内的唯一段落后，完整流程通过。完整保存成功提示与重开取后续两份证据，不从这些失败记录推定成功。

## 原成果保护与完成边界

[更新后核对](02-terminal-wake-after-preservation.json)和[全部验收后核对](02-terminal-wake-final-preservation.json)均与更新前基线完全一致：专项工程revision98、完整工程内存与磁盘、三代结束任务/图片记录、31份调用材料、原奖励工程和两处已有修改摘要均保留，工程无未保存编辑。没有改动旧队列文件、素材、已批准预算或冻结工作流。

软件测试复用[核心100/100](02-terminal-wake-fix.md)、[必填选择器修复61/61及原owner3/3](02-terminal-wake-review-fix.md)，存在重叠，不相加。[最终双轴复核](review-terminal-wake-final.md)Standards0、Spec0。正式GET、真实宿主、浏览器与隔离测试按以上范围分别成立。

任务01/02/03/04/05/08/09/10保持completed。任务07真实合格alpha PNG回流、根组件C01/补充版本、文字与装配及保存导出重开正向链尚缺；任务06相应总体验收保持开放。现有透明续作2/2与谱系6/6已停止，本轮软件修复与零图片复验不补充或挪用图片额度。

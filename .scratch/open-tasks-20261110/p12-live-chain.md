# P12 独立接续现场

集成分支 `codex/open-tasks-integration-20261110`；产品地址 `http://127.0.0.1:4325/`。本记录仅覆盖独立工程 `28bf0b54-8730-45cf-ba04-34c97690a9ca`。适用授权见[已批准范围](p12-live-scope-proposal.md)与[分项账本](p12-authorization.json)，旧 U02 额度不转移，图片调用上限0。

## 清洁配置与源接入

通过正式工程备份及恢复准备独立副本，434条文件；当前绑定为空，原绑定仅留来源历史。新私有配置目录最初为空，没有复制有效客户端配置、诊断或凭据，见[准备](p12-fixture-prepared.json)及[独立核对](p12-fixture-verification.json)。这一步是本地应用服务准备，不替代浏览器或真实宿主验收。

实际浏览器沿“设置→工程数据位置”选择本副本目录，再沿“Codex连接设置”填写已核对的官方客户端并验证保存。程序签名有效，文件版本155.0.8059.80，配置代次1；系统协议打开能力如实显示不可用，未修改系统注册。保存后由root在相同地址重开普通产品服务，仅为该子进程使用独立LOCALAPPDATA，原CODEX_HOME及既有桌面宿主保持。见[数据位置截图](p12-live/data-location.png)、[客户端截图](p12-live/client-saved.png)、[保存响应](p12-client-saved.response.json)与[启动回执](product-restart-10.json)。

实际打开副本，选择源Codex项目“叠境 · LayerScene”。创建确认因原生确认框自动化限制，使用同一公开工程应用服务携带已批准的confirmed:true；不计作浏览器确认按钮操作。原单次创建 `first-main-ec041f56df9dbb449d7a714754cfbb110d348917bd2f8d2a256d49b21af362f4` 创建主聊天 `01a1c62a-a533-76f3-954c-43a4d8c388e1` 并发送唯一身份通知。真实宿主打开精确挑战并回写，原回写HTTP200，身份保存成功；浏览器原检查入口取得绑定。planning职责由同一主聊天复用，没有第二次身份投递。见[原创建](p12-source-ensure.response.json)、[原操作查询](p12-source-creation-01.json)及[职责复用](p12-source-planning-reuse.response.json)。

## 同一草稿与项目更换

返回原功能，核对目标仍为“已回流文字”，位置、尺寸和样式保持。创建并保存草稿 `p12-project-change-text-20261110`，stage=waiting、revision=1；固定将来业务标识 `p12-text-20261110-28bf0b54-01` 仅在草稿输入中保留，尚未形成或派发业务请求。草稿冻结目标及源项目/绑定依据，没有固定targetThreadId。浏览器“项目与聊天”可见原草稿和继续入口。见[草稿输入](p12-draft-save.request.json)及[保存响应](p12-draft-save.response.json)。

浏览器两次明确点击“更换Codex项目”建立原连接单 `ff746704-ec2d-4773-b569-54b2f4988f0d`，摘要 `0b23a4e08ff3a5137facd2e23666c400d000886181e0f64ad0e5a352302caceb`，有效区间2026-11-10T16:03:04.316Z至16:33:04.316Z。系统协议未关联已保存程序，原单open-failed，原项目保持，未收到候选身份。只查询同一原单，没有重建或重复打开。见[原查询](p12-change-order-01.json)和[实际失败反馈](p12-live/project-change-original-open-failed.png)。

候选项目“叠境测试”已按批准创建唯一主聊天 `01a1c63d-c6a1-7850-b0cf-522ef7f6f8ac`，发送一条初始化说明。软件补修提供原失败单的无回写凭据说明；root保存rev122后同地址重开，浏览器展开并核对同一原单，见[原说明响应](p12-change-order-handoff-03.json)、[可见入口](p12-live/original-handoff-visible.png)和[启动回执](product-restart-11.json)。两项界面边界由独立审查发现并交全新实施者补修，不以初版作为最终审查通过。

原单有效时间内仅投递一次候选身份通知。实际接收记录为`codex_app.send_message_to_thread`的`functionCallOutput`，原手动连接挑战没有冻结可信expectedSenderThreadId，该回执不能替代原生userMessage。候选核对摘要、有效期和宿主归属后，原回写HTTP403，产品记录identity-rejected并保留原返回，原项目和草稿保持；没有追加核验、诊断或业务。见[真实接收元数据](p12-native-receipt-audit.json)及[原单结果](p12-change-order-original-result-04.json)。这属于真实接入未通过，不是完成证据；未修改身份信任门禁。当前新主聊天2/2、初始化2/2、身份投递2/3、诊断0/1、文字0/1、图片0。

已准备[同原单人工转交说明](p12-original-identity-handoff.txt)，请求额外1次身份投递（总上限3→4），只允许用户在既有候选聊天亲自发送并核验同一原返回；到期即停止，不新建或续期。未获对应答复前不执行。原单到期后该说明仅保留为原操作证据，不构成新许可。

## 证据边界

原单2026-11-10T16:33:04.316Z到期，[原公开查询](p12-change-order-expiry-05.json)为identity-rejected、expired:true、handoff:null；人工转交窗口未获答复即结束，没有追加通知、续期或新单。原人工说明仅留证据，不应再发送。

P12副本rev122保存后恢复原LOCALAPPDATA和原数据根，同4325普通产品服务PID27764；浏览器实际打开原QA119并选择目标，内容“已回流文字”、24/24、240×80和原样式保持。见[保存摘要](p12-save-receipts.json)、[原环境启动回执](product-restart-12.json)、[恢复界面](p12-live/original-qa-restored.png)及[独立保护核对](p12-protection-audit.json)。原QA119、奖励105、两份原用户修改和原本机配置摘要均保持；P12私有原单、原返回、草稿、归档和素材保留于独立目录。两份约20MB的原工程保存响应留本地，分支只提交其摘要，未提交素材包和私有配置。

P12继续开放。受控测试、浏览器入口与真实宿主证据分别解释；当前记录不覆盖项目更换成功确认、同草稿重审唯一提交、采用保存及P12最终冷重开。后续需要新的具体接续范围，不把失败、到期或未用预算写成验收通过。

## 已批准后继接续

用户批准[后继范围](p12-continuation-proposal.md)。晚到的旧人工答复没有形成原说明的原生投递，见[同原单核对](p12-late-original-receipt.json)。在浏览器停止已过期原单 `ff746704`，保留原返回；沿同草稿创建唯一后继单 `3da47868-ccc7-4b9b-906e-832dc431e357`。保存的启动路径在官方客户端升级后已不存在，产品明确提示启动检查失败；实际使用已运行且签名核验有效的官方宿主手动接续，未修改系统关联或原配置。见[后继单摘要](p12-successor-order.json)。

用户在既有候选聊天亲自发送唯一准确说明，[原生投递](p12-successor-native-receipt.json)的内容摘要及身份与原单匹配。原单收取一次回写并通过身份检查。在固定地址核对来源、候选、原职责和在途影响并明确确认；副本修订124保存“叠境测试”，来源进入历史。见[影响核对](p12-live/successor-impact-verified.png)及[保存回执](p12-successor-bound-receipt.json)。

候选同一主聊天打开唯一当前接入文件，[原生打开回执](p12-current-session-native-open.json)与[原接入查询](p12-current-session-complete.response.json)匹配；planning 保存后，[同一证明复用](p12-current-session-reuse.response.json)为 editing，未增投身份。浏览器继续同草稿，明确显示工程、聊天归属或绑定代次变化，[重审界面](p12-live/successor-draft-review.png)确认后[返回原文字功能](p12-live/successor-draft-restored.png)。

唯一 editing [资料诊断](p12-editing-diagnostic.response.json)按原范围投递，只涉及六份随附规则文件，未包含图片或附加参考素材。真实执行及原文字提交以各自原请求证据为准。

候选聊天收到并领取原诊断，产品持久记录为 `claimed`。外层通知与领取后的交接文件范围说明冲突，聊天停在原结果，未执行固定命令或回写。见[领取回执](p12-editing-diagnostic-claim.json)；没有重新领取或重复投递。

[唤醒说明补修与双轴复验](p12-wake-handoff-review.md)已合入 `108886f1`。保存修订126后，按同一隔离配置[重开产品服务](product-restart-15.json)，真实浏览器恢复候选绑定、原文字和[同一草稿](p12-live/successor-reopen-draft.png)；原诊断仍是[同一等待记录](p12-editing-diagnostic-after-restart.json)。此处重开验证的是原草稿及绑定保护。

[重开保护核对](p12-successor-protection-reopen.json)按独立恢复索引逐件比对433份恢复文件的字节摘要；目标、全部页面、原归属历史、执行停止记录和图片预算未变。原 QA、奖励工程、两份既有用户修改及原本机配置分别核对摘要。

当前接入于北京时间11:37:11到期。[公开查询](p12-successor-current-session-expiry.json)确认过期；[唯一原诊断](p12-editing-diagnostic-before-restore.json)仍等待实际执行，追加说明未发送。同一草稿为 `ready`、修订2，未登记提交意图或生成业务请求。保存副本修订126后[恢复原环境](product-restart-16.json)，实际浏览器[重开原 QA](p12-live/successor-original-restored.png)确认已保存文字。参见[停止回执](p12-successor-stopped-receipt.json)和[恢复后保护核对](p12-successor-protection-restored.json)。本次身份4/4、诊断1/1、文字0/1、图片0；无续期、重派或新增聊天。P12第3、6项保持开放，后续应保留同原请求及草稿。

之后只读核对同一持久诊断与领取登记，确认诊断于北京时间11:44:20到期，持久记录已领取、未收到回写。接续沿[同一绑定与原草稿方案](p12-existing-binding-recovery-proposal.md)及[到期核对](p12-original-diagnostic-expiry-audit.json)。

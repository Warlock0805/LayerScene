# 已审失败组件的独立回退续作

组件制作与审核面板为原批准已耗尽、direct 已真实审核失败的透明组件提供“审阅独立回退续作”。核对同一源图、权威清单、组件身份和单件质量规格后，实际用户明确批准独立新增最多 3 次：solid 1 次、alpha 2 次。面板分别显示原批准消耗、新增分配及谱系总上限。

原 task、contract、attempt、审核、完整返回、owner/run 和图片级回执继续作为历史记录。后继取得新的请求、批准、契约、图片协调 ID、实际执行者和 runId，通过 `predecessor` 引用前驱。原 owner 已释放时，其身份不能领取后继。

solid 质量失败即停止；solid 若已是真实透明且单件审核合格，可提前交付。合格中间图才能进入 alpha，每次 alpha 继续使用[独立隔离协议](component-alpha-isolation.md)。未知、保存受阻或迟到返回仍属于原 attempt，不产生退款或新调用。

前驱有在途、未知、未审核、保存失败、暂停、方向替换、材料变化、已有合格补充或活跃后继时，停止新增后继；原批次暂停、原契约熔断和全局连续超时同样生效。审批及新派发前分别通过前驱冻结工作流只读核验，检查包保存在独立的 `generation/successor-checks/`。

已审合格solid且本后继已结束、两次alpha质量失败后，可在独立新批准下使用[独立透明续作](component-alpha-intermediate.md)。该路径只含alpha，原direct1/1与本后继3/3保持，本次新增最多2、累计谱系上限6；原失败回执保留。两个续作kind共用同根缺件的唯一活跃保护，真实历史终态和累计消耗须重新核对。

## 公开接口

所有接口沿用编辑器提交凭据，基础路径为 `/api/projects/<projectId>/fallback-successor`。

| 操作 | 请求 | 可观察结果 |
| --- | --- | --- |
| 查看 | `GET` 基础路径 | 独立方案、批准引用；不授予图片许可 |
| 审阅 | `POST /proposal`，`{predecessorTaskId}` | 返回 `id`、`digest`、原预算、新阶段上限、谱系总上限和冻结核验 |
| 批准 | `POST /approve`，`{proposalId,digest,actor:"user",evidence}` | 同一方案的批准保持幂等，明确记录独立新增范围 |
| 开始 | `POST /start`，`{approvalId}` | 同一固定 `requestId` 提交工程主聊天；重复及冷重开仍引用原请求 |

开始后使用原 `/api/component-codex` 信封与认证回写。新图片级协调者先 `execution-claim`、`execution-start`，再以原 bbox 调用 `reference`；`initialize` 使用原 identity（仅 `reference_path` 指向后继 reference.png）和原 fallback。软件映射为新版本 `initialize-successor`，第一次 `advance` 直接预留 solid，不建立 direct 阶段。图片许可只来自该次 `advance` 的直接返回。

后继准备窗口持久绑定同一批准、完整输入、目标聊天、requestId、task 和图片成员身份。图片任务包或初始桥认证保存受阻时，冷重开再次“开始”可在仍开放的准备窗口内核对并补存同一事务。桥认证完成并向工程登记后、实际投递前关闭该窗口。已登记、已派发或未知任务继续沿原请求恢复；桥记录缺失时保全执行身份、attempt 和预算，等待核对。

后继使用随附固定版本 `black-white-pair-ui-assets-2026-11-07-successor`；历史请求继续使用 `black-white-pair-ui-assets-2026-10-27`。两个版本分别核验指纹，版本不可相互替换。

## 交付与继续编辑

后继合格原 PNG 沿工程应用服务保存为独立组件版本；`componentGeneration.supplementations` 关联前驱 task、后继 task、版本及摘要，版本来源也保留 `predecessor`。原失败回执中的缺件继续表示当时结果。

后继通过真实 `predecessor` 的原请求、组件范围和批次成员核对原批次暂停状态，保留自身独立批准与执行归属。暂停期间合格原 PNG 入库并记录 `deferredApplication`、`deliveredVersionId`，画布保持当前状态；从原批次继续入口恢复后，重新核对原交付及版本字节，只应用同一补缺版本。原失败成员与图片级回执继续保留。

合格后继可以通过既有 `qualified-version` 装配成员引用其具体 `sourceComponentId`、`versionId` 和实际复用依据，参与当前布局与普通文字装配。已有图层继续保留；保存、重开及重复完成都沿原版本与同一补缺关联恢复。

## 合格中间图续作的当前结果

第一后继的合格solid已在独立新批准下完成两次真实alpha，实际2/2及完整谱系6/6耗尽，两张均因实心内面透底孔洞失败，透明合格0。原direct1/1和第一后继3/3保持各自失败与消耗，本期原请求failed、owner released、workflowEnded=true；未创建合格版本或补缺关联。原PNG与同次返回保全和失败收尾不代替合格补缺/装配/保存导出重开，见[透明续作验收边界](component-alpha-intermediate.md#验收边界)。

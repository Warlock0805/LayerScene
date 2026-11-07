# 已审失败组件的独立回退续作：软件验证

验证日期：2026-11-07。实现提交：`208e4ec`；基于集成 `d23866b`，包含独立工作流子分支提交至 `602c1cf`。范围依据为 `samples/alpha-successor/proposal.md` v1 与对应批准；批准事件时间 `2026-11-07T10:06:54.696Z`，方案 SHA-256 为 `42861ad14cbf6155694c602965e49b5de4452d9c85a3c35f0f8ef4a26474228e`。

## 已实现行为

公开 `/api/projects/<id>/fallback-successor` 入口提供审阅、独立批准和同一请求开始；制作面板可到达审阅、显示原预算与独立新增预算、反馈失败、提交工程主聊天并返回画布。批准及首次图片派发通过原冻结工作流只读核验已审失败、原返回、锁与停止状态，后续新许可继续核对冻结材料。

后继具有独立 approval、request、contract、imageCoordination、owner/run，引用前驱执行期。预算为原 1/1 与新增最多 3 次（direct 0、solid 1、alpha 2），谱系上限 4。solid 失败停止；合格透明 solid 提前交付；合格中间图才进入 alpha，每次 alpha 使用全新无历史执行者、最小任务包和唯一许可。同次返回保存受阻后补存，仍绑定原 attempt。

合格原 PNG 保存为独立版本，`componentGeneration.supplementations` 和版本来源明确关联前驱及后继。历史失败与原图片回执继续表示原结果；保存重开保留谱系、分段预算、当前状态及已有文字图层。具体合格版本可沿既有 `qualified-version` 装配入口使用。

## 复验

| 检查 | 结果 |
| --- | --- |
| `node --test test/editor/component-fallback-successor.test.js` | 7/7，通过；公开 HTTP、面板模块、并发幂等、旧 owner 拒绝、solid 停止/提前交付、两次隔离 alpha、同次返回补存、补缺关联、保存冷重开及三处材料漂移门禁 |
| `node --test test/editor/component-successor-workflow.test.js` | 11/11，通过；原版只读核验、固定 0/1/2、停止与迟到、损坏原锁、旧验收 profile/v2 身份拒绝 |
| `node --test test/editor/component-alpha-isolation.test.js test/editor/component-panel-state.test.js test/editor/component-runtime.test.js test/editor/bundled-workflow.test.js` | 24/24，通过 |
| `node --test test/editor/component-image-coordination.test.js test/editor/portable-project.test.js test/editor/generation-recovery-http.test.js` | 57/57，通过；既有顺序、停止、未知返回、认证恢复及副本执行隔离 |

共 99 项通过。测试服务使用随机本地端口与隔离临时工程，执行真实公开服务代码及普通 Python；PNG 与宿主委派/返回为受控夹具，实际图片模型调用为 0。面板验证运行真实模块的 DOM 边界替身，不代表真实宿主或实际浏览器取证。

新旧固定版本均经运行时逐文件与总指纹核验：

- `black-white-pair-ui-assets-2026-10-27`：`b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24`。
- `black-white-pair-ui-assets-2026-11-07-successor`：`7669e5735542fdb2c90311a46b7b4541b033fe45acf609e03dd9f4716cac101a`。

`git diff d23866b HEAD -- resources/component-workflow/black-white-pair-ui-assets-2026-10-27 .gitattributes` 为空；JavaScript 语法及适配当前 CRLF 约定的差异检查通过。正式主工程及 4325 产品服务由主协调者维护；本切片使用独立测试工程。

## 实际样本接续

主协调者完成集成审查、保存打开工程并更新同址服务后，按[产品协议](../../../docs/component-fallback-successor.md)为原 task `4d52ddce-87ab-401a-84f9-fb175b0e11a0` 取得方案，使用已批准 v1 的原生依据创建独立批准，再开始同一固定请求。新的图片级执行者沿新信封与新任务包执行，从 solid 起步；每次实际调用仍须取得该次直接许可。

真实图片、实际视觉审核、真实 alpha 是否发生及最终装配取证，由主协调者沿既有批准与专项矩阵继续记录。

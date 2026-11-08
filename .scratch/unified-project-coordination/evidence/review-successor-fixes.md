# 后继准备恢复与批次暂停验证

日期：2026-11-08。修复基线 `f56bcb57230c3350dc7dadbfdbc11bdc06b8dc39`；软件提交 `00dee79`；同步最新集成 `e3e0f0e` 后的验证工作树为 `4e1c128`。同步仅增加集成文档与原有验收证据，修复涉及的软件及测试与 `00dee79` 一致。

对应发现：[规格轴 P1](review-successor-spec.md)、[标准轴 P2](review-successor-standards.md)。验证采用隔离临时工程、`listen(0)` 随机本机端口、公开 HTTP、保存冷重开以及真实编辑器模块的 DOM 测试宿主。图片返回与审核采用受控 PNG 和确定性夹具，真实图片调用为 0。

## 准备事务恢复

公开路径为 `fallback-successor/proposal → approve → start`。前驱沿真实随附工作流完成 direct 返回、质量失败和原批准耗尽；后继使用独立批准与固定 requestId。

1. 图片任务包目录的文件系统故障使首次 start 返回 500，已保存后继 task 为 1，投递为 0。修复前冷重开同一批准返回 409。修复后并发重复 start 均返回 200，保留同一批准、requestId、taskId、imageCoordinationId 和三次分配；只投递一次，尚未建立图片 attempt。前驱 task 和原图片回执深等。
2. 在公开文件系统 I/O 注入点阻止初始桥认证原子保存：一份认证已保存，首次 start 返回 503，投递为 0。修复前冷重开只返回既有 submitting 记录，投递仍为 0。修复后核对仍开放的持久准备窗口，补存同一请求后投递一次；再度冷重开和重传仍只保留该次投递。
3. 后继投递完成后，分别在执行者尚未领取和已取得 solid 许可并登记 unknown 的状态，移除隔离工程内两份私有桥记录并冷重开。start 返回 409，投递次数保持 1；原 owner、run、attempt、任务、图片协调记录与预算保持深等。

准备窗口保存完整冻结输入及目标聊天，图片身份先于任务包发布持久化。桥认证完成并向工程登记后、实际 transport 前关闭窗口。接续依据是该持久窗口及同一任务状态；已登记和未知请求继续保留原执行身份。

## 暂停与补缺交付

公开创建原装配批次，在后继 solid 已取得许可后，通过编辑器模块的“暂停本批后续提交”按钮暂停；提交同次合格原 PNG 与审核，再完成后继。

修复前完成 200 后仍自动创建图片实例，`deferredApplication` 未设置。修复后完成 200、合格版本 1、补缺关联 1，`deferredApplication:true`，画布和现有文字位置深等；公开素材接口返回的原 PNG 字节和摘要一致。重复完成仍保留同一版本。

保存并冷重开后，从编辑器模块“继续本页文字与装配”入口恢复：核对真实 predecessor 的原请求、组件范围、原批次成员、合法完成记录和原交付字节，只应用原 `deliveredVersionId`，合格版本总数仍为 1，图片实例为 1，`deferredApplication:false`。重复继续保持页面深等，并可返回画布。前驱 task、原 image/receipt、原批次成员、既有文字及补缺关联保持深等。

后继继续使用独立批准、请求、owner/run 和 supplementation 谱系；原批次关联由真实 predecessor 解析。

## 回归结果

| 验证 | 结果 |
| --- | --- |
| `node --test test/editor/component-fallback-successor.test.js test/bridge-resume.test.js` | 桥恢复 15/15，后继 10/11；唯一失败是冷重开 UI 夹具沿用首轮随机地址 |
| 修正动态地址后：`node --test --test-name-pattern='后继在途时暂停' test/editor/component-fallback-successor.test.js` | 1/1，通过最终 UI 暂停、冷重开恢复和返回链路 |
| `node --test --test-name-pattern='本批暂停后保全\|暂停批次的原账本' test/editor/component-production-workflow.test.js test/editor/generation-recovery-http.test.js` | 2/2，通过原批次暂停保存、同版本恢复及待装配摘要 |
| `git diff --check` | 通过 |

以上覆盖 28 个不同的相关测试行为，最终暂停 UI 场景单独复验通过。后继原有 solid/alpha 阶段上限、质量失败停止、全新 alpha 隔离、同返回补存、材料漂移拒绝、并发唯一性与原失败保护均通过对应回归。

## 交付边界

本轮为软件及零图片验证。产品服务与真实专项工程由主代理统一验收；本证据不证明真实宿主恢复或真实 alpha 图片链路。任务 07、06 的真实验收继续按专项矩阵维护。

本轮修改范围为桥的受限准备接续扩展、后继准备状态、图片身份保存顺序、交付/恢复时的前驱批次核对、对应测试及使用文档。两个随附冻结工作流的文件内容与注册指纹保持原版本。

## 准备接续的可见入口

规格复审发现持久后继准备记录会使组件面板提前结束渲染。补充修复为 `cd81ac5`；合入最新集成 `671d567` 后，完整编辑器模块复验版本为 `00d1b7a`。

仍在持久准备窗口、沿同一独立批准与固定 requestId、尚无原请求及执行记录的后继，在原组件面板提供“继续已批准的独立回退”。该入口调用既有 `fallback-successor/start`，由服务继续核对同一准备事务；登记成功后展示原制作记录。已登记和 unknown 后继保留任务中心的原请求核对路径。

TDD 公开链路先在图片任务包保存失败后冷重开，确认准备后继存在、投递为 0，真实编辑器模块 DOM 缺少接续按钮，测试 red。补充面板入口后，以下行为全部通过：

- 从画布进入组件制作面板可看到接续按钮；保存故障仍存在时点击，展示失败提示，原批准与准备记录保留且投递仍为 0。
- 恢复文件系统后并发点击，同批准只投递一次；requestId、taskId、imageCoordinationId、批准及预算保持，前驱 task 和原图片回执深等，没有新增批准或 attempt。
- 成功登记后准备接续按钮消失；原请求登记 unknown 并冷重开后，面板仍沿任务中心核对，投递保持 1，原后继任务深等，可以返回画布。

| 补充验证 | 结果 |
| --- | --- |
| `node --test --test-name-pattern='面板在后继准备保存失败' test/editor/component-fallback-successor.test.js` | `00d1b7a` 合入最新 app/pending-drafts 后 1/1，通过完整模块 DOM → 同批准 API → 同身份接续 |
| `node --test --test-name-pattern='制作面板可审阅独立预算' test/editor/component-fallback-successor.test.js` | 1/1，原独立批准面板、失败提示和返回画布保持 |
| `git diff --check` | 通过 |

补充验证仍使用独立临时工程与随机本机端口，真实图片调用为 0；产品服务和正式专项样本由主代理统一验收。

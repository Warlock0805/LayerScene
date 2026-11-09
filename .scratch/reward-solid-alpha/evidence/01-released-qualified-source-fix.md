# 合格素材释放后读取与装配验证

## 基线与公开症状

修复分支 `codex/reward-solid-review-fix` 已合入根集成 `23f09661026fdaaf3dbc92daf76db7d7d73a9e3b`，同步提交为 `1596c0bfb2618654ed3fa7841b7cdd42a27a5089`。验证仅使用隔离临时工程、受控原 PNG 和临时端口。

真实公开状态见 `.scratch/workflow-reliability/execution/reward-takeover-20261109/09-assembly-source-blocked.json`：任务 `8d5d98cd-468c-4f42-b666-2d9cb1e0d9c9` 的版本 `9803413c-51cc-4e92-9f78-66675931629e` 已合格并提交；正式释放协调锁后，C01 装配状态为 `missing`，错误为“合格来源不可用……组件协调待核对：锁文件不存在……workflow/.workflow.lock”。装配计划原有 `placeExisting:true`、z2 和正确固定框。公开交付记录的原 PNG SHA256 为 `a0fb721a79c880eb3787c624b01faf3501b3a0ed3ab1d5c9cf4fdb01f09b18b8`。该记录用于定位边界，真实工程的锁、合同、素材和运行状态由主代理保全。

## 确定性反馈与排序假设

沿既有公开 HTTP、`ProjectService` 和冻结 Python 工作流边界新增回归：原 direct1 加 solid1 结束后批准一次透明续作，取得唯一许可，保存并审核原返回，commit，完成图片协调，使用工作流正式 `release_lock` 释放父锁，创建新服务冷读，再由原根明确装配。释放函数仅使用临时工程原锁的 owner/run/fencing，保持锁不存在。

```text
node --test --test-name-pattern='单次透明合格交付正式释放父锁后冷读仍可按原根装配' test/editor/component-solid-alpha-single.test.js
```

第一次原样运行：1 项失败，88706ms。断言 `placed`，实际为 `missing`，公开错误精确包含“合格来源不可用……锁文件不存在……workflow/.workflow.lock”。反馈不依赖产品服务或新模型调用。

红灯后展示三项可证伪假设：

1. 装配的资格重验使用活动写入 adapter，误要求已正式释放的父锁；预测同一产物通过已有只读档案 reader 可以核验，原装配仍失败。
2. 冻结资格投影本身要求活动锁；预测只读档案 reader 也会在同一锁缺失处失败。
3. 释放或冷读改变了合同、版本或原 PNG 绑定；预测只读档案核验或独立摘要检查会失败。

单变量探针在同一冷读工程调用已有 `ProjectService.readQualifiedDelivery`：`all_qualified:true`、原 SHA 一致、`dispatchGranted:false`，父锁保持不存在。随后原装配仍以同一 missing 错误失败；第二次红灯耗时42556ms。该结果支持第一项并排除后两项。

## 最小修复

`src/editor/version-reuse.js` 的 `checkedQualifiedVersion` 默认使用已有 `createArchiveReader`，替换活动 `createSkillAdapter`。两个改动行分别为导入与构造。该 reader 按原冻结版本和运行清单重算资格，校验工程范围内原合同、审核及依赖，仅通过 stdin 读取档案，不创建原工程 transport、锁、许可或恢复事务。

`reuseAdapter` 注入、导入工程档案分支、具体版本来源校验、工程 PNG 摘要、资格摘要及原交付文件摘要校验继续执行。组件写入 adapter 和冻结发布资源保持原有 fencing 规则。资格读取与活跃写入授权分别沿既有入口执行。

## 验证

原整链修改后首次绿灯：1/1，通过36557ms。断言原 PNG 字节、具体 version、固定坐标尺寸 `12,18,120,45`、原失败任务、唯一请求以及装配后父锁仍不存在。

回归继续覆盖合格交付文件漂移和工程版本 PNG 漂移的明确拒绝；恢复同一原字节后仍完成原根装配。

增强后的同一回归最终 1/1 通过，40254ms；两个漂移情形均在读取边界被拒绝，之后沿同一版本完成装配。

```text
node --test --test-concurrency=2 --test-name-pattern='同次保存恢复后合格子版本补齐原根|公开方案拒绝非终态、归属漂移|原根方向替换后迟到alpha|只读检查在父锁缺失或损坏|恢复遵守有效锁与过期锁规则|升级移动规则目录后原协调信封|原任务冻结运行库清单缺失或不兼容|缺版本、原图、审核证据或目标页面准确拒绝' test/editor/component-solid-alpha-single.test.js test/editor/component-skill-resume.test.js test/editor/component-generation.test.js test/editor/pages-reuse.test.js
```

相关回归 8/8 通过，114784ms：

- 移动规则目录后仍使用原冻结版本复用。
- 原运行清单缺失或不兼容时拒绝资格读取，保全原 PNG 和预算。
- 父锁缺失或损坏时只读检查保持原契约。
- 有效、过期及损坏锁恢复继续执行原 fencing 规则。
- 暂停期间合格版本延后应用，恢复后沿原根补缺。
- 非终态、归属、批准及原返回漂移继续拒绝。
- 方向替换后的迟到版本只保全，冷读不应用旧方向。
- 缺版本、原图或审核证据继续拒绝，迟到读取不复活撤销页面。

`git diff --check` 通过，交付源码和测试没有临时调试输出。根集成仍为 `23f09661026fdaaf3dbc92daf76db7d7d73a9e3b`，是本分支祖先。运行代码差异仅 `src/editor/version-reuse.js`；产品前端、冻结工作流资源、运行目录及真实素材保持主代理保全的状态。

本证据覆盖软件公开链与隔离工作流。真实已合格 PNG 的后续原工程装配、产品重开及最终全仓验证由主代理在独立合并后执行；当前隔离验证不替代这些验收。

## 持久错误的公开恢复链

沿已部署集成 `c9d5eaf9d606819859a0edc93fc58e78ddf0b015` 追加历史状态恢复验证。`GET assembly-state` 投影上一次装配保存的 `member.assetError`，并不调用资格读取；已有操作标识的幂等回放也保持历史结果。来源恢复后，新明确装配操作重新核验资格，成功时删除旧错误。

受控历史服务通过公开 `ProjectService` 构造参数使用原活动 reader；完成合格交付并正式释放父锁后，原计划实际装配失败，持久保存 `missing` 及“锁文件不存在”错误。随后重新构造默认 `ProjectService` 和正式 `createEditorServer`。冷读仍为同一错误；诊断中以“纯 GET 会自动重验”作为预期运行原反馈命令，1 项失败34516ms。该结果确认历史投影症状，并非新资格读取失败。

红灯后列出并检验三项排序假设：

1. GET 投影旧错误：预测 fresh 只读资格成功，同一计划的新明确装配成功并清除错误。
2. 默认服务构造覆盖只读 reader：预测 fresh 读取或新明确装配仍在已释放父锁处失败。
3. 来源或历史发生漂移：预测 fresh 档案或装配校验拒绝摘要、身份或资格。

沿同一工程将断言对齐既有协议，验证以下完整链，1/1 通过38065ms：

- 默认服务冷读保留历史缺锁错误。
- 同一旧 `operationId` 重传返回 `replayed:true`，保留原错误。
- `ProjectService.readQualifiedDelivery` fresh 读取成功，`all_qualified:true`、原 SHA 一致且 `dispatchGranted:false`。
- 两种 PNG 漂移继续被拒绝，恢复原字节。
- 对原 `planDigest` 使用新的明确 `operationId`，原根成功装配，状态 `placed`、`error:null`。
- PNG、固定显示框、原失败任务、唯一请求与父锁释放状态保持。

第一项假设得到验证。全源码搜索未发现组件服务向 `service.reuseAdapter` 赋值；构造参数以外没有 live reader 注入路径。本次追加仅更新测试、夹具构造参数和本证据，运行源码及发布资源与 `c9d5eaf9d606819859a0edc93fc58e78ddf0b015` 相同，既有8项相关回归仍适用。

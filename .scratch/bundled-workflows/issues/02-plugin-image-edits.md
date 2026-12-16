# 02: 插件兼容与图版改图

**What to build:** 在已安装的叠境插件中核对实际可用能力，从图版发起整图修改和局部重绘，返回结果始终关联发起时的图版及原请求。

**Blocked by:** 无（可立即开始）

**Status:** ready-for-agent

**Resolution:** completed

[工作流内置与组件识别统一规格](../spec.md) · 用户故事 6、13、14、15

- [x] 通过真实插件核对改图工具和组件观察参数。模拟版本号较高但缺工具或参数的安装，提交前能看到受影响操作和恢复方式，其他可用操作可继续。
- [x] 验证兼容的插件可读取已确认的图版、原图、设计画幅、范围及调用上限。缺少批准、目标不符或重复提交时不新增调用。
- [x] 使用隔离工程和合成返回完成整图及多选区回写。整图遵循设计画幅比例，局部按原图坐标合成，保留原始返回及选区依据。
- [x] 对宽、高各自偏差 1、2 像素和超出既有容差的样本验证处理结果。允许校正的合成件尺寸与原图一致，全部选区外逐像素一致，超限按原异常流程保全证据。
- [x] 切换工程或节点后提交迟到回执，结果仍回原分支。重复回执不重复入账，可从进度返回原图版。全程无需安装独立位图重制 Skill。

## Comments

### 2026-12-16 · 插件能力与图版改图

实现 `749cfc99`，与 `9ce35dad` 合并后在 `81673b06` 复验，47 项集成测试和 4 项定向回归通过。Node.js 24.22.2，独立测试服务在 `127.0.0.1` 使用 `listen(0)`，界面通过测试页操作。所有图像返回均为合成 PNG，新增真实生图 0 次。第 1 项仍待统一编辑器 `http://127.0.0.1:4325/` 核对原操作的缺项提示与恢复入口。合成回执仅用于流程验收。

- 本次聊天实际公开 19 个叠境工具。已安装缓存 `layerscene-local/layerscene/0.1.22` 的 MCP 进程返回 26 项工具。两处均缺少 `layerscene_image_version_edit`，组件观察均缺 `observations.repeatBoxes`、`observations.fillBounds`、`ordinaryTexts.style.stroke`、`ordinaryTexts.style.shadow`。插件检查只读安装入口，当前聊天仍须核对宿主实际暴露的参数。
- 隔离安装使用 `plugins/layerscene` 0.1.21 的文件白名单及临时画布配置。真实 stdio 完成初始化、工具枚举与调用。模拟 9.9.9 依次缺改图工具、观察参数、完成状态及阴影模糊值，界面与兼容检查能定位缺项。另一项能力仍可用，取消返回原节点，未登记请求。
- 30 × 20 原图对应 40 × 20 设计画幅。缺批准或节点不符时不登记调用，同一执行重复开始仅首次授权。首个 30 × 20 错误比例返回保留原件并记为失败。沿原额度接回 80 × 40 后继，切换工程后重复同步仍为两条执行、一个后继。用 `originalTaskUrl` 返回原图版及进度。画幅校验适用于明确核对设计尺寸的新整图请求，沿用画布既有等比适配判定。
- 多选区通过安装副本核对编号、原像素位置、要求和原返回。宽高分别偏差 ±1、±2 像素及双轴偏差均校正到 30 × 20，逐像素比对全部选区内外。原返回或审核图偏差超过 2 像素时记录失败，保留可读取凭据。另验重叠区只合成一次及旧尺寸异常恢复。

```powershell
node --input-type=module -e "import {inspectCanvasPlugin} from './src/editor/plugin-compatibility.js'; console.log(await inspectCanvasPlugin())"
node --test --test-concurrency=2 test/editor/image-version-edits.test.js test/editor/bundled-workflows.test.js test/editor/runtime-settings.test.js
node --test --test-concurrency=1 --test-name-pattern='横屏设计尺寸|从分层节点发起改图|待审图先在原页查看|聊天组件观察工具' test/editor/image-version-layered.test.js test/editor/project-style-sample.test.js test/editor/codex-plugin.test.js
```

### 2026-12-16 · 综合验收

`e3f593dc` 在统一编辑器核对安装缓存 0.1.22。整图和选区入口均提示缺少 `layerscene_image_version_edit`，组件分析提示观察字段缺失、更新插件及重开聊天后重查。取消回到原节点，重查后工程摘要一致。兼容路径采用独立安装的 0.1.21 及合成 PNG。当前聊天工具仍受限。见[综合验收 A、B](../acceptance.md#实机证据)。

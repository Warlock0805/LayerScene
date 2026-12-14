# 35: 历史临时目录与实物回归

**What to build:** 保留历史资料，防止临时夹具中的 Windows 长路径干扰 Git 操作，并核对依赖历史实物的测试。

**Blocked by:** 无，可立即开始。

**Status:** ready-for-agent

**Resolution:** completed

[重构规格](../spec.md) · 用户故事 38、49、50

- [x] 定位触发长路径问题的临时目录，记录受影响路径与复现方式。核对处理前后的资料和已跟踪文件，保留工程、原始素材及历史证据。
- [x] 在原环境复验 Git 状态和目标路径的跟踪范围，确认临时深层文件得到隔离，普通新增文件与应纳入版本管理的证据仍可发现。
- [x] 列出实物回归所需的原图、批准、清单和审核 PNG 等资料。对可核对的实物在隔离副本补验，缺失项记录对应测试、查找依据与尚未覆盖的行为。

## Comments

### 2026-12-14 历史夹具与实物验收

在 `65f143ac` 起点核对实物，用例复验含 `5b849f30`。合入 `c5df6a8f` 的图层事件绑定变更后，单独复验美术包导入、分层编辑、保存与重开，1 项通过。Windows、Node v24.22.2、Python 3.11.3、Pillow 10.3.0、隔离 Edge 159.0.4402.55。使用随机回环端口、临时工程库和受控宿主，新增图片调用为零。

#### Git 枚举

- 在 `E:\LayerScene` 执行 `git status --short --untracked-files=all`，原有 11 处目录过长警告均在 `.scratch/open-tasks-20261110/p12-fixture/data/28bf0b54-8730-45cf-ba04-34c97690a9ca/.portable/history/*/generation/*/`。其中 5 处为预检目录下的 `temp/`，另 6 处为 `workflow/stages/C01/*/temp/*.audit-preview/`。预检目录内的 `.gitignore` 探测也会超长，规则在进入预检目录前生效。
- 从独立工作树执行 `git -C E:/LayerScene -c "core.excludesFile=$((Resolve-Path .gitignore).Path)" status --short --untracked-files=all`，目录警告消失。用 `git -c core.longpaths=true ls-files -o --exclude-standard -- .scratch/open-tasks-20261110/p12-fixture/data` 得到完整基线。新规则仅隔离这 11 个临时目录中的 33 个文件，其他 409 个文件仍可发现，包括批准确认和装配观察。用 `git check-ignore --no-index --verbose --non-matching` 核实普通新增 PNG、同级临时文件和验收记录路径可见。
- `.scratch/open-tasks-20261110` 的 326 个已跟踪文件均未匹配，夹具 `data/` 内已跟踪文件为 0。枚举前后均为 442 个文件、140574855 字节。按文件 SHA-256、空格和绝对路径逐行排序，以 LF 连接并计算 UTF-8 摘要，前后均为 `FC5EB3F167058A7F4152E869D67901FE80A21C2B0B352F84D482FD975B96A182`。

#### 实物与结果

| 依据 | 通过项 | 核对结果 |
| --- | ---: | --- |
| `taoyuan-20261202` 原图、现有视觉稿与 `settings-save-button.png` 副本 | 3 | 真实 PNG 替换与勾选实例保存、三画幅安全区确认、官职可领取和已领取的程序包迁移与预览范围。三组原图和视觉稿的六份 SHA-256 均匹配采样单。 |
| `10-component-source` 的设置页双图、五列清单、原确认、制作契约、合格与失败候选 | 5 | C01 观察框与清单边界、审核归属与失败候选、零额度复用及重开、正式还原与另一页缺件、正式和待补美术包独立导入编辑重开。 |
| 同一 C01 原批准与审核 PNG 的插件接续 | 6 | 登记范围、重复确认和迟到回执、忙时原请求、原生面板刷新、切页回接、跨站嵌入受限时单次确认。 |
| 桃园修订 900 快照、官职观察记录、`04-restyle-source` 换风格晋级记录及上述五列清单 | 2 | 已采用与待审版本接续，四个真实组件框、普通文字和动态值、用途与观察依据。 |

实图批次 3 项通过。其余 13 项首跑 9 项通过，4 项在校正实物依据和操作路径后逐项复验通过。共 16 个不同用例，最终无缺失样本、未验证项或取消项。历史确认和换风格记录绑定绝对路径，按原路径只读核验。对这些归档、桃园采样资料及原工程记录共 113 个文件比较前后 SHA-256，差异 0。

桃园当前修订 911 的采用对象已更新。接续用例改用 `.scratch/project-canvas-workflow/acceptance/12-taoyuan-fixture/original-project-snapshot` 的隔离副本，按 `sample.json` 核对原修订 900 的工程 SHA-256 为 `e0f8046bd103fdf02ccf1afd485413c81b02754ea72c227c52f86d37ff202c1b`。观察窗按普通文字、动态值分别核对内容、用途、位置和依据。

按[可见像素装配约定](../../project-canvas-navigation/issues/06-assemble-and-edit-restoration.md)核对审核 PNG 原件摘要 `8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77`。独立解码后，装配和交付的 2108 × 706 像素均与原图可见范围 `[34,2,2142,708)` 逐像素相同。美术包导入和重开均从图版画布进入「编辑工程分层」，核对保存后的图层位置、文字、版次和素材摘要。

#### 复验命令

在独立工作树运行，原记录位于 `E:\LayerScene`。以下按条件筛选同一组实物用例。

```powershell
$base = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))).FullName
$env:LAYERSCENE_RESUME_EVIDENCE_ROOT = 'E:\LayerScene'
$env:LAYERSCENE_TEST_COMPONENT_ARCHIVE = Join-Path $env:LAYERSCENE_RESUME_EVIDENCE_ROOT '.scratch\codex-chat-and-canvas\evidence\10-component-source'
$env:LAYERSCENE_COMPONENT_SKILL = (Resolve-Path 'resources/component-workflow/black-white-pair-ui-assets-2026-10-27').Path
$taoyuan = Join-Path $env:LAYERSCENE_RESUME_EVIDENCE_ROOT '.scratch\codex-workflow-redesign\acceptance\taoyuan-20261202'
$env:LAYERSCENE_TEST_PROGRAM_SAMPLE = (New-Item -ItemType Directory -Path "$base\sample").FullName
Copy-Item -LiteralPath "$taoyuan\现有视觉稿","$taoyuan\原图","$taoyuan\sample.json" -Destination $env:LAYERSCENE_TEST_PROGRAM_SAMPLE -Recurse
$env:LAYERSCENE_TEST_ADAPTATION_SAMPLE = Join-Path $env:LAYERSCENE_TEST_PROGRAM_SAMPLE '现有视觉稿\9-官职.png'
$env:LAYERSCENE_TEST_ART_SOURCE = Join-Path $base 'settings-save-button.png'
Copy-Item -LiteralPath "$env:LAYERSCENE_TEST_COMPONENT_ARCHIVE\settings-confirm切图\settings-save-button.png" -Destination $env:LAYERSCENE_TEST_ART_SOURCE
$env:LAYERSCENE_TEST_ART_DELIVERY_BROWSER = '1'
$env:LAYERSCENE_TEST_LAYOUT_BROWSER = '1'
node --test --test-concurrency=1 --test-name-pattern='^(官职实图中|工作台使用官职实图|真实 PNG 从工作台)' test/editor/batch-workbench-adaptation.test.js test/editor/batch-workbench-program-delivery.test.js test/editor/batch-workbench-art-revisions.test.js
node --test --test-concurrency=1 --test-name-pattern='^(美术交付从真实批次|正式原 PNG 按页|实物旧成果|已有合格 PNG 可零额度|实物原确认契约|桃园乱斗已采用|实物接续桃园乱斗|从工程画布打开已登记|工程画布重复确认|工程画布在批次忙时|工程画布原生面板显示|工程原页面可查找|跨站画布不可嵌入)' test/editor/batch-workbench-component-assets.test.js test/editor/batch-workbench-list-review.test.js test/editor/batch-workbench-resume.test.js test/editor/codex-plugin.test.js
```

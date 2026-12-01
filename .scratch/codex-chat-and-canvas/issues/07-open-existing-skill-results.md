# 07: 接入已有 skill 成果

**Status:** ready-for-agent
**Resolution:** completed

**What to build:** 从聊天指定以前的 skill 成果目录，打开原图、组件清单和交付 PNG。工程按可核对的旧记录展示来源和状态，并可继续采用已有合格素材。

**Blocked by:** [06 原 skill 制作与 PNG 回接](06-generate-and-receive-components.md)。

- [x] 可从现有 `change-ui-style` 或 `black-white-pair-ui-assets` 成果打开正确的图片、清单、正式件和对应记录，文件范围来自用户指定目录。
- [x] 在旧目录含候选、正式件、同名文件或不同来源的情况下，界面能区分各自源图和组件身份并显示真实归属。
- [x] 审核证据有效的成品可以进入采用流程。缺乏正式交付记录、摘要不符或文件缺失时，能定位该项并呈现真实的待核对状态。
- [x] 工程在保存和重开后仍可查看已登记的来源和状态。读取已有成果沿用旧文件及原制作历史。

## 规格覆盖

覆盖 [用户故事](../spec.md#用户故事) 27–31。

## Comments

- 2026-12-01，以 `e8dbc5e5` 接入历史成果，以 `3e40f124` 修正按原契约识别的内部副本。真实右侧复验成功，历史合格 PNG 的采用和原字节另见 08。[历史成果实测](../evidence/07-historical-skill-results-smoke.md)

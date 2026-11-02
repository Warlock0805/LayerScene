## Agent skills

### Issue tracker

使用本地 Markdown 管理规格和任务，保存在 `.scratch/`。
读取 `docs/agents/issue-tracker.md` 获取操作约定。

### Triage labels

使用五个默认任务标签。
读取 `docs/agents/triage-labels.md` 获取含义和映射。

### Domain docs

采用单一领域结构：根目录 `CONTEXT.md` 与 `docs/adr/`。
读取 `docs/agents/domain.md` 获取阅读和维护规则。

## 产品服务与验收地址

- 用户使用的完整编辑器统一位于 `http://127.0.0.1:4325/`；`npm start` 与 `npm run editor` 均启动该服务。
- 产品服务由主代理（root）统一维护。子代理不得另起产品服务、改用新端口或打开新的产品验收地址；需要更新服务时交由主代理处理。
- 升级前保存所有已打开工程，保留工程目录与原始素材，再在相同地址重启。端口占用时核对现有服务，不自动寻找其他端口。
- 独立自动化测试使用 `listen(0)` 分配临时端口且不打开浏览器，不受固定产品端口约束。
- 历史验收证据保留当时的真实地址；当前启动与验收操作使用上述统一地址。

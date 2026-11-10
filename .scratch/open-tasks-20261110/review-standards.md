# Standards 审查

范围：`1c15370e727f01ad49293ada5c40b8175c164d61...c03b75921ee3c78b65d39fe850c15ccaf21b576b`，只读静态审查。已核对完整提交列表与产品差异，以及任务状态、验收记录和现行 ADR。未运行产品或测试。

**硬性违反：0 项。** 未确认违反 `AGENTS.md` 的中文提交、统一产品地址及改动范围规则，或 `docs/agents/issue-tracker.md` 的状态与验收证据规则。任务记录区分受控验证、历史样本和真实未验条件；工程主聊天组织与 `docs/adr/0008-current-chat-coordination.md` 一致。任务是否满足全部业务验收条件由 Spec 轴另行核对。

**判断建议：1 项，非阻塞。**

- 可能的 **Duplicated Code**：`src/editor/pending-drafts.js:100,103–105,112–114` 在准备前、预检后及最终提交前重复“忽略合法 binding 准备变化，但比较选定 Codex 项目”的规则，例如新增 hunk：`if(selected&&(selected.host!==afterPreflight.binding.project?.host||selected.projectId!==afterPreflight.binding.project?.projectId))preparationChanges.push('工程的Codex项目已变化');`。这些异步边界都应保留复核；可在后续需要调整此规则时，将差异计算收敛为一个局部纯函数，降低漏改某一边界的风险。此项属于 smell baseline 的维护性判断，不要求为本次交付扩大重构。

合计：硬性违反 0；非阻塞建议 1；最高为上述局部重复门禁。

## 局部整理增量复核

日期：2026-11-10。精确复核 `33f367b551399e7b4fc7f4e9dc0617d6414da533...84ebed1ae4d072db9deee620b64424d0344c2da1` 中 `src/editor/pending-drafts.js` 的差异，并阅读 [整理验证证据](review-fix-evidence.md)。

唯一维护性建议已处理。新增局部纯函数 `preparationChanges(prior,current,selected)` 统一差异规则；其调用的 `changes` 只读取依据并创建差异数组，比较用浅副本不会修改冻结记录或当前工程。准备前、首次预检后及准备完成后的三个复核位置、项目 `host/projectId` 比较、拒绝提示和提交意图登记次序均保留。函数范围与本次整理一致。

本次增量静态审查新增硬性违反 **0 项**、新增判断建议 **0 项**；原建议已处理，当前未解决 Standards 发现 **0 项**。证据所述基线及整理后98/98属于实施者运行结果；本次未另跑测试、启动产品或修改产品文件，不将其替代 root 正在进行的冻结完整回归。

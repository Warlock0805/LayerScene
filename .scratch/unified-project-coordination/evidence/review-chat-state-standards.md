# 聊天状态并发读取标准轴审查

固定差异 `git diff a26b07c...ffece2a`。依据项目工作规则与 code-review 的12项 smell baseline；独立上下文只读审查。

标准轴：1项 P2。

`public/editor/conversation-workbench.js:124` 的 readState 在确认当前范围前递增全局 `stateSequence`。工程 A 核验等待后切换 B；B 读取状态期间，A 的旧核验返回并继续 readState(A)，抢占序号。B 的有效响应因序号过期丢弃，A 的响应又因工程不符丢弃，B 最新状态无法显示。关闭时 Promise.race 不会取消底层核验函数。应让非当前范围读取不能推进当前视图序号，补对应交错回归。

只读提取固定提交的实际 readState，模拟 B 先读取、A 旧调用随后读取，独立确认两条响应均不调用 metadata。该结果为模块级受控复现，未操作产品或图片。原50/50未覆盖旧操作完成后才发起旧读取的顺序。未见值得单列的新增 smell。

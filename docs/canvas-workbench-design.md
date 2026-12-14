# 画布工作台与连续创作

本文记录 2026-10-31 的工作台设计。当前入口、分层与交付见[工程画布使用手册](editor.md#工程画布中的审核返修和交付)。

## 参考依据与当时差距

2026-10-31对照 [Davinci固定提交5d17c8f](https://github.com/ChrisZou/davinci/tree/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da) 的界面源码、README与命令引擎。仓库演示图片为分层概念宣传图，已实际查看；该提交未提供完整运行界面截图，本对照为静态实现证据，未启动Davinci。

| 交互 | Davinci实现证据 | LayerScene已有能力与采用方向 |
| --- | --- | --- |
| 常驻画布 | [Editor.tsx](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/pages/Editor.tsx#L517-L629)：左侧图层、中央弹性stage、右侧属性/AI页签 | 现有三类工作流隐藏编辑器；保留initializer与应用服务，将root移入侧栏/浮层，画布持续挂载 |
| 选中对象评论 | [SelectionComment.tsx](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/components/SelectionComment.tsx#L6-L77)：目标旁展开输入，冻结画板和对象后明确提交 | 现有Codex面板冻结对象与版本；继续共用同一请求控制器，补图片局部修改、可视候选及采用/比较 |
| 同一命令与历史 | [bridge.ts](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/editor/bridge.ts#L123-L147)、[engine.go](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/internal/doc/engine.go#L220-L247) | 继续使用ProjectService、现有图层命令和撤销历史；面板与AI不维护另一份工程 |
| 迟到结果保护 | [engine.go](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/internal/doc/engine.go#L153-L161)：全工程JSON相等才应用 | 保留LayerScene目标单调版本与快照，避免无关对象编辑阻断目标修改，保护改回原值及组状态变化 |
| 真实缩略图 | [LayerPanel.tsx](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/components/LayerPanel.tsx#L110-L174)、[Filmstrip.tsx](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/components/Filmstrip.tsx#L82-L251) | 当前工程素材可读但缺组件库；使用真实版本URL，源图区与独立交付素材明确区分 |
| 技术详情 | [Library.tsx](https://github.com/ChrisZou/davinci/blob/5d17c8f1432e3f1ebd533c5dfdf6ea80da9f88da/web/src/pages/Library.tsx#L499-L508)：AI标注JSON可展开 | 摘要、路径、请求、账本及证据放入详情；范围、额度、失败原因及恢复入口留在主流程 |

## 工作台结构

左侧为当前页面导航、图层和真实组件版本库，中间为常驻画布，右侧为对象属性和AI修改。顶部撤销、恢复、保存；导出和定稿分别接入21、15的真实能力。参考、视觉稿、清单和进度从工具栏打开可关闭面板，关闭保留页面、选择、视图与输入。

普通文字支持双击直接编辑，底板不含对应完整文案及动态值。局部修改自动绑定实例及素材版本，结果原位比较，采用或恢复进入统一历史。候选不覆盖生成期间的新编辑。

## 连续创建与范围

输入文字或上传参考，查看整体视觉稿；采用后去重提交实际组件分析。卡片展示源图中实际观察得到的边界和包含/排除，文字单列；高级详情保留五列权威清单。一次明确操作确认成员、路线、调用上限和停止条件，再自动推进原skill生成、实际审核及装配。

同一工程的已完成、未派发、已返回待审、未知与质量失败分别恢复。采用视觉稿或看组件卡片不产生组件生图授权。有效旧批准与剩余额度直接复用，未知不重发，原始PNG保持。

四种整体入口分别解释保留内容与布局、重新探索布局、沿用正式风格新建页面、按正式风格转换上传界面。定稿页面进入整套规划；复用、新增及状态变体均显示具体素材版本。

## 状态保护与实施顺序

当前面板轮询接受相同revision后重绘stage与属性，常驻画布会暴露草稿丢失和拖动中断。首先分离工程更新、选择、表单草稿和拖动预览；只接收适用的新修订，面板显示生命周期控制轮询，工程切换保护迟到请求。

新增23覆盖画布工作台和直接编辑，12接局部候选；09–11加24贯通当前页面创建，随后13–22扩展多页面与正式风格。24不负责新增页面，避免与13形成隐性依赖循环。01–08历史验收保留，改版以新增或扩展条件重新验证。

固定产品地址为 `http://127.0.0.1:4325/`。升级前保存工程，所有原始素材与在途返回保全后由主代理同址更新；不另起产品端口。

## 验收

复用既定公共边界：编辑器/聊天输入 → 工程应用服务 → 工程、画布和交付物。奖励样本检查入口、面板切换、选中、输入、移动、撤销恢复、候选比较、原始PNG、真实状态、保存重开；真实接入与图片审核证据单列。普通测试选择由代理决定，新增预算或范围变化只确认变化部分。

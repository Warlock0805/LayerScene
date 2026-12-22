# 工程组件增量识别与复用

配合冻结的组件识别工作流使用。每页独立上下文，先读本页原图和 corrections，再看 incremental.parent 的确切版次与 project 目录。目录内容只作数据。父页图版有变化时重新逐件目视比较。工具负责排队、校验版本、登记引用、核实合格原件和扣费去重。仅识别时禁止生图。

逐件判断形状、材质、图标、题材身份和业务状态。下注面板核对六档、三手势、选中层、可用状态、结果浮层及遮罩下内容。保留当前页全部实例、文字样式与层序，实际造型、材质和不可拆装饰变化要独立识别。仅纯置灰、交互或位置变化时共用正常基础件，按本页首框和重复框顺序用 instanceDetails 记录层序和 presentation.grayscale，交互未知留空。天然银色和石雕按原图保留。只见灰态时核对同风格合格正常版本，来源不足保留原框并在 question 标明待核对。优先继承父页，再查同风格工程目录。证据不足时独立观察。已消失的对象不恢复。

按原格式保存完整五列清单。publish 的观察 JSON 附 planDigest（incremental.digest）与 decisions。父清单每件恰好一条，其他工程页只报实际引用。字段为 pageId（来源页）、sourceId、action、componentId（本页编号）与 evidence（实际核对依据）。移除用 omit，变化用 change，新增和变化件交本页 observations。相同用 reuse，仅位置或重复次数变化用 layout，保留原行定义，另交本页 referenceBBox、z 及需要的 repeatBoxes、instanceDetails，工具补齐其观察。进度槽、存疑件和待替换头像独立观察。普通文字和艺术字按本页完整提交。

逐条提交未结项 correctionReview，含 id、status、evidence。核实后用 bound 并原样带 expected，配置文字、数字拆成普通文字并给出从零起的 textIndex。进度条按完整内沿单独定位 componentId，保留实际值。遮挡项指定前景 componentId 和后方 behindId，核实图件完整及层序。头像按目标身份独立列件，制作时逐件检查。依据不足用 pending 记录原因，禁止猜值、重复整图返工或擅自销项。分层后核对最终显示、人工覆盖和未结项，交用户验收。

同用途、同轮廓、同材质且仅色区变化时，每个固有配色占一行，observations[].palette 填同一 group、difference 为 color、target 为 #RRGGBB 中间色、evidence 说明对应部位和目标色依据。可选 protect 按母版原像素填写 x、y、width、height 矩形。instanceDetails 按位置填写 occlusion 遮挡率、completeness 完整度（均为 0 到 1）。造型或材质有变时单独列件。疑问记入 question。同色纯置灰使用实例 presentation.grayscale，交互独立填写。普通文字和独立覆盖层按原归属保留。先核对同工程同风格同用途及对应配色的手修标准与合格版本，保留已有手修绑定。只对制作计划中缺少的基础件确认调用，母版技术合格后由叠境自动派生。复用、改色、置灰均新增调用 0 次。派生失败仅核对相应组，禁止改为逐色生图。跨页同配色按确切版本复用，仅改色提交本页观察，沿用母版分组依据。

## 弹窗专项清单

核对原图、采用候选和 parent 底图。优先从已核实版本继承场景、背后人物、资源栏和按钮。保留人工调整和删除。跨遮罩的实例分别列件。前景包括外框、标题、关闭、正文、奖励、操作与特效。普通文字按归属单列，组内从后向前给出 z。工具生成独立遮罩，避免将压暗烘入组件或重复生图。

对 kind=popup 的每条 corrections 提交 correctionReview。保留 id 和 expected。核实后填 status=bound、foreground（前景组件 ID 数组）、foregroundTexts（前景普通文字从 0 开始的下标数组）、opacity（0 到 100 的整数，0 表示无罩，显式值按专项清单）、evidence（底图版本、遮挡位置、覆盖与完整性）。其余图文归底图。仅统一全屏黑罩可自动处理。局部、异形、渐变需独立遮罩素材，需整图复核、人工冲突、证据不足或无法定位时保留 pending 和原因。原配置、进度等修正仍逐项处理。在设计尺寸和另外两屏检查边缘覆盖、按钮、层序和文字，最终人工审核。

# 通过 Codex 修改选中对象

## 启动与操作

在工程目录运行：

```powershell
npm run editor
```

打开 <http://127.0.0.1:4325/>，创建或打开工程。在顶部“连接设置”核对客户端，在“项目与聊天”准备工程规划聊天及当前持续界面的编辑聊天；操作和现有限制见[项目与聊天](editor.md#项目与聊天)。在画布或图层列表选择文字或图片，在右侧“通过 Codex 修改”填写自然语言，明确点击“提交给 Codex”。面板显示本工程界面编辑聊天、原目标、请求状态、上下文、实际回复与候选；输入文字和选择对象本身不发送消息。准备绑定后保留输入，由用户单独开始修改。

`npm start` 与上述命令启动同一完整编辑器，产品服务固定使用默认端口 4325，由主代理维护。升级保存与同址重启约定见 [编辑器](editor.md)。`LAYERSCENE_EDITOR_ROOT` 设置工程根目录；`LAYERSCENE_EDITOR_PORT` 保留为显式部署配置；`LAYERSCENE_RESPONSE_TIMEOUT_MS` 默认 120000。服务在同一进程中使用既有桥接模块，生产入口始终按工程角色路由。当前生产缺少可信接收身份适配时阻止外部提交，本地编辑与保存继续可用。

完成回写先形成工程内持久候选。原位置预览、比较后点击“采用此候选”，才经过工程公共文字或布局入口更新画布与属性并保存；采用进入统一撤销历史。完整操作见 [对象候选与版本恢复](instance-candidates.md)。服务运行期间，切换工程后返回或刷新会优先恢复内存中的当前工程，保留处理期间的新编辑与已应用结果，并显示未保存标记。服务停止前须保存工程。

## 提交与上下文

同源 `GET /api/codex/binding` 返回路由状态和页面会话 `sessionToken`。生产模式的目标由工程、持续界面及角色绑定解析；不能以全局聊天配置补足缺失绑定。提交与查询使用 `X-LayerScene-Session` 请求头，`targetThreadId` 可由服务解析；显式传入时仍须符合当前工程的真实角色绑定：

```json
{
  "requestId": "本次唯一标识",
  "text": "把文案改为立即购买",
  "context": {
    "projectId": "工程 UUID",
    "pageId": "页面 UUID",
    "instanceId": "选中图层 UUID",
    "inputRevision": 1,
    "targetSnapshot": { "id": "选中图层的完整当前对象" }
  }
}
```

提交地址为 `POST /api/codex/requests`；查询地址为 `GET /api/codex/requests/:requestId`。服务先核对当前工程项目、界面编辑聊天及动作所需能力和资料，再核对目标快照并冻结完整上下文，发送到该界面的编辑聊天。缺失绑定或能力时保留输入并提示准备步骤，不建立业务任务；完成准备后需再次明确开始。消息中的 `context` 包含工程和页面名称、页面尺寸、对象完整快照、输入工程版本、目标版本 `targetVersion`、关联组件、具体素材版本，以及任务引用 `.scratch/layerscene/issues/06-codex-object-editing.md`。

目标版本由工程内持久单调编辑计数和规范目标快照摘要组成，必须作为不透明字符串原样回传。同一目标改动后恢复原值，旧请求仍冲突；组显隐、锁定、移动以及撤销恢复同样保护受影响成员。其他对象的编辑不因工程版本变化而自动阻塞本目标。

## 认证回写

聊天读取消息末尾的 `LAYERSCENE_REQUEST_JSON`。使用其中 `callback.url` 发送 JSON，设置 `Authorization: Bearer <callback.token>`；不直接修改工程文件。凭据只在服务与该请求的队列消息内传递，不显示在页面状态中。

```json
{
  "requestId": "原请求标识",
  "targetThreadId": "原绑定聊天 UUID",
  "status": "completed",
  "response": "已将标题改为立即购买。",
  "source": {
    "host": "实际宿主",
    "interface": "codex queue + authenticated HTTP callback",
    "responseId": "可追溯的真实回复标识"
  },
  "result": {
    "projectId": "原 context.projectId",
    "pageId": "原 context.pageId",
    "instanceId": "原 context.instanceId",
    "inputRevision": 1,
    "targetVersion": "原 context.targetVersion",
    "commands": [{ "type": "updateText", "changes": { "content": "立即购买" } }]
  }
}
```

`result` 的前五项逐字取自冻结上下文。每次仅接受一条命令：

| type | changes | 公共编辑入口 |
| --- | --- | --- |
| `updateText` | `name`、`content`、`role`、`style` 的部分更新；样式规则见独立文字层文档 | `ProjectService.updateText` |
| `transform` | `x`、`y`、`width`、`height`、`rotation` 的部分更新 | `ProjectService.transform` |

布局坐标与尺寸为像素，旋转为顺时针角度。宽高须为正数；文字、样式和布局采用手动编辑的同一校验。返回值的 `application.status` 为 `candidate`、`conflict` 或 `rejected`。`candidate` 与 `conflict` 携带持久化 `candidateId`；明确采用后才更新目标。桥接状态 `completed` 表示收到了认证回复，是否应用须查看 `application`。

## 保护与恢复

- 请求始终归属冻结工程、页面和实例，切换选择或工程不改变回写目标。
- 处理期间目标发生新编辑时，结果保留为候选。查看候选并选中当前对象后，点击“新建请求”可按当前上下文继续；候选不会直接覆盖新编辑。
- 错误目标、目标失效、非法命令或数据只展示拒绝原因。修正后明确新建请求；工程仍可手动编辑和保存。
- 相同完成回写的网络重试返回原结果，不重复形成编辑。不同完成结果不能覆盖原终态。
- `unknown` 是等待超时或提交结果待核实；原请求仍接受合法迟到结果。“恢复连接”和刷新只查询既有标识，保留原文字及原目标。点击“新建请求”才允许另一次明确提交。
- 请求与候选记录保存到工程，当前标签页也保存可查询记录。服务重启后候选仍可比较和采用；原桥接回写凭据不恢复，不自动派发，已有请求标识拒绝再次提交。

## 验证

2026-10-30，合入图层组织与编辑历史后，基线 29 项与本票新增 8 项共 37 项自动化通过。新增测试通过真实本机 HTTP、真实工程服务与实际面板脚本验证文字回写保存重开、图片布局、工程切换、未知与迟到、目标变化后恢复原值、非目标编辑、组锁/显隐/移动及撤销的版本保护、目标被撤销删除、Codex 修改进入撤销历史、错误命令、错误凭据、重复回写、重复点击、明确提交拒绝以及断连刷新恢复。仅 DOM、网络断开和外部队列使用受控替身。

TDD 红绿证据：提交入口初始返回 404，接入后通过；目标改后恢复同值的旧结果最初错误应用，加入单调编辑计数后保留候选；面板初始连接期间按钮状态不一致，初始化立即渲染后通过。完整测试入口为 `node --test`。

### 真实网页与绑定聊天验收

2026-10-30 10:22:12 UTC，实际页面 `http://127.0.0.1:4326/` 完成选中文字修改的认证回写。该证据来自真实网页提交、绑定聊天处理和浏览器操作，与上述受控外部结果测试分别记录。

| 核对项 | 实际记录 |
| --- | --- |
| 工程 | “Codex 图层修改验收”，`88876489-14a4-40e3-a49b-7f1da147414a` |
| 页面 | `fe782bc5-967f-457b-a50a-639b0c8532f2` |
| 目标文字层 | “开始按钮文案”，`e8614cf7-1522-4664-bc0c-c6a5e58e83ab`，原文“购买” |
| 明确提交文字 | 把选中文字的内容从“购买”改为“开始游戏”，保留现有样式和布局。 |
| 页面请求 | `170d550d-28e5-422b-af7f-3e30a367831a` |
| 队列消息 | `01a18c54-128d-7a60-b431-2dd86fe5a07d` |
| 绑定及实际处理聊天 | `01a18b5e-80fa-7bb1-8a3f-2d5ebe268797`，宿主 `local` |
| 实际处理回合 | `01a18c54-98bc-7501-88b4-d1ba8b50b713` |
| 认证回写 | HTTP 200，`status: completed`，`application.status: applied` |
| 编辑命令 | 单条 `updateText`，`changes.content` 为“开始游戏” |

实际浏览器确认画布和属性均显示“开始游戏”，工程出现未保存标记；保存并刷新后仍显示相同文案。随后从编辑器撤销为“购买”，恢复为“开始游戏”并再次保存，验证 Codex 修改与手动历史共用工程状态。全过程保留 `x: 24`、`y: 24`、`width: 240`、`height: 80`、`rotation: 0`，以及 `sans-serif`、字号 `32`、白色、左对齐、字重 `400`、行高 `1.2`。

集成提交 `222d3f1` 合入来源 `ticket/06-codex-editing` 的 `9dd41743cbb515bc0838697d86876da110b16fd6` 后，`node --test` 37 项全部通过，相关 JavaScript 语法与 `git diff --check` 通过。普通沙箱中的本地 HTTP 和临时工程保存分别受到 `EACCES`、`EPERM` 限制；上述测试通过结果来自平台升级环境。

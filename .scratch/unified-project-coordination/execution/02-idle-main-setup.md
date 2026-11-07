# 工程主聊天零图片宿主验收

本聊天由用户明确批准新建，专门验证真实空闲自动唤起。工作目录为 `E:/LayerScene`；只操作验收工程 `02bedf9f-2850-4110-8b82-ff5d1e3877e7`，名称“工程主聊天空闲专项验收”。原图片专项及奖励工程各自保持原主聊天、原请求和预算。

先读取根 `AGENTS.md` 与 `docs/current-session.md`。本次仅接入及零图片请求；不改产品源码、分支或全局配置，不创建独立 Codex/AppServer，不更改 CODEX_HOME，不初始化 Windows 沙箱，不启动或重启产品服务。正式服务已在 `http://127.0.0.1:4325/`，由实施主代理维护。普通 Node/Python 与正式本机 API 可用，受沙箱限制时走正常平台审批。

## 本回合完成准备

1. 使用真实 `open_in_codex`，默认当前聊天目标，原样打开服务返回的精确路径 `C:\Users\Administrator\AppData\Local\LayerScene\.current-sessions\challenges\6a1f89cd-4db9-4776-9147-0457cabaaf91.json`。不要提供其他 `threadId`。从真实工具返回取得自己的聊天 ID，不能自报或猜测身份。
2. 沿正常编辑器认证读取本机首页 meta token，可复用 `execution/local-api.mjs`。向 `/api/projects/02bedf9f-2850-4110-8b82-ff5d1e3877e7/current-session/complete` POST `{confirmed:true,operationId:"upc-idle-main-02",role:"planning",threadId:本聊天真实ID}`。仅服务原生核验成功才视为接入。`sessionToken` 等凭据仅保存应用私有目录 `C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance/idle-main-planning.json`，不输出或写入公开证据。
3. 使用 `/current-session/reuse`，正文 `{confirmed:true,role:"editing"}`，让同一主聊天取得独立组件职责绑定。需要时按原接口查询接入操作，但不反复建立新绑定。新增 editing 凭据同样只保存私有目录。服务返回的完整公开状态可写 `E:/LayerScene/.scratch/unified-project-coordination/evidence/02-idle-main-setup-result.json`，排除所有 token。
4. 准备完成后结束本回合，向用户简短报告“零图片验收主聊天已就绪”。不要定时轮询、保持假运行或向实施聊天发消息。实施主代理会等本聊天实际空闲后从编辑器提交原任务。

## 后续原队列任务

本验收工程后续会通过真实宿主原队列自动唤起本聊天。只处理限定工程原请求；严格沿通知中的唯一 claim、冻结信封及原 callback，重复 claim=false 立即结束，不重复执行。只读宿主诊断包含固定公开 `instructions.code` 时，原样执行一次 `functions.exec`，不改诊断代码、不把工具目录当作图片调用。

所有业务图片额度为 0；普通文字候选及零图片建议沿原协议回写，保留 requestId、targetThreadId、页面、版本及原认证。图片生成工具禁止调用，其他工程、旧请求及原奖励预算不在本聊天范围。真实领取、开始、认证回执与结果各自留证，不以队列接收或常驻进程称模型执行完成。取得成功或具体失败后正常结束回合，等待下一次实际宿主唤起。

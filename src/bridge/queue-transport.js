import { spawn } from 'node:child_process';
import { diagnosticExecution, diagnosticRunner, diagnosticProtocol, wakeClaimExecution } from './diagnostic-loader.js';
import os from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute, join } from 'node:path';
import { visualReturnCaptureCode } from './visual-return-capture.js';
import { canvasRestyleReviewProtocol } from '../editor/visual-preservation.js';

// UTF-16 保守上界含 Windows 参数引号和转义，给可执行文件路径留余量。
const commandSize = (executable, args) => [executable, ...args].reduce((size, arg) => size + String(arg).length * 2 + 3, 1);
const commandLimit = 24000;

const editableTextStyleInstructions='独立文字style基础字段为fontFamily/fontSize/color/textAlign/fontWeight/lineHeight，fontWeight仅400/700/900。按实际视觉依据可选gradient:{startColor,endColor,angle:0至360}、stroke:{width:0至20,color}、shadow:{offsetX:-100至100,offsetY:-100至100,blur:0至100,color}；所有颜色为#RRGGBB。效果对象完整填写，null关闭对应效果；updateText省略字段保留当前样式，仅改文案保留效果。普通文字仍为可编辑text，不烘焙PNG。';

const artifactInstructionsFor = envelope => (envelope.context?.artifactManifest||envelope.conversation?.handoff?.artifacts||envelope.management) ? [
  '本次资料以 context.artifactManifest 或 conversation.handoff.artifacts（管理初始化为单内 initialization.artifacts）为准；只按 files 中的绝对 path 读取必要规则、协议与素材，核对原字节 SHA-256、version及manifest.digest。正文中的 docs/... 均指该清单的 relativePath，不从聊天当前工作目录解析，也不使用其他项目同名规则。',
  '资料缺失、摘要不符或访问权限不能确认时停止受影响执行，报告具体路径与恢复动作；不得扫描无关目录、改写项目规则或扩大授权。manifest.project.file 是可变工程位置提示；实际任务依据为本信封冻结上下文，历史交接及批准保持原路径和指纹。',
] : [];

const callbackInstructions = [
  '回写 source.host 使用实际 Codex 原生宿主的 hostId。先核对当前原生工具或运行时元数据中的宿主身份与 envelope.conversation.hostId 一致，再填写该已核验 hostId（例如 local）；不得按 Windows 机器名、OS hostname 或 cwd 推断，也不得为匹配字段而自报身份。元数据缺失或不一致时保留同次结果并由原协调者核对原请求；只纠正已有结果的真实来源元数据，不重新领取或制作。',
  '本地HTTP回写使用普通 Node 脚本，通过 exec_command 执行；受限 node_repl 的 fetch 出现 EACCES/EPERM 时，先使用正常可审批执行路径，必要时申请 sandbox_permissions=require_escalated。脚本仅连接本次指定本地服务，不初始化任何 Codex 环境，不修改系统安全设置或账号。',
  '领取前先向 new URL("/",callback.url) 发出不带凭据的 GET 连接检查，仅核对HTTP状态而不输出页面内容；连通后才通过原callback执行原领取或回写协议。GET不授予执行权或图片调用权，不扩发页面会话凭据。',
  'EACCES/EPERM且未取得HTTP响应表示本机连接受限，不等于平台审批拒绝。明确平台审批拒绝时保留原任务与结果，不得通过更换工具、通道或反复转述授权执行被拒动作。领取POST已发送但响应未知时先核对原记录，不得盲目重领、替换执行者或建立新任务；缺少查询权限时由原协调者核对同一请求。',
];

function planningExecutionInstructions(coordinatorRole, directExecutorPreparation, fixedVisual=false) {
  const directHandoffScope = directExecutorPreparation ? '、本次直接领取回执随附的原执行说明' : '';
  const visualHandoff=coordinatorRole==='界面设计聊天'?'创建回合只用于准备。随后用原生协作的 followup_task 或 multi_agent_v1 的 send_input 向同一执行者单独交付原任务；创建回执不代表实际任务已开始。':'';
  return [
    `本请求使用planning-execution-v1。targetThreadId及conversation始终是原工程${coordinatorRole}；临时执行者不是用户可见聊天，不建立新职责聊天，不启动Codex CLI/AppServer或另一CODEX_HOME。`,
    `原${coordinatorRole}仅做短协调：用collaboration.spawn_agent创建fork_turns="none"的临时执行者。${visualHandoff}仅传本次完整冻结信封${directHandoffScope}、当前治理规则及必要文档路径；保留原requestId、targetThreadId、工程、界面与版本。交付后及时结束本次协调turn，不wait_agent等待制作完成，让同${coordinatorRole}的下一信封能够被处理。不能将多个queue.submit回执声称为并发。`,
    `capacity 报告当前协调聊天核对的实际临时执行容量，范围1至executionContract.maxConcurrency（当前最多2）。宿主共享占用由服务核对。工具不支持临时执行者时，原${coordinatorRole}认证回写status="running",result={operation:"execution-wait",coordinatorThreadId:原targetThreadId,capacity:0,evidence:"真实容量限制原因"}，服务保持排队；不得静默改路由、串行伪称并发或新增预算。执行者不能另建子执行者来绕过此容量。`,
    ...(directExecutorPreparation??[]),
    ...(fixedVisual?[
      '视觉稿临时执行者用下方固定代码处理 operation:"execution-claim" 和 operation:"execution-start" 的原回执。执行者只填写实际 executorId、已核对 capacity 和真实 evidence，原请求编号、回写地址与凭据由脚本从冻结信封读取。'
    ]:[
    '临时执行者就绪后向原callback.url认证回写status="running",result={operation:"execution-claim",executorId:实际临时执行者标识,coordinatorThreadId:原targetThreadId,capacity:原协调者核对的真实并发容量,evidence:"实际可用槽及委派依据"}。HTTP200且application.executionGranted===true的唯一直接回执才可开始处理；这只是执行名额，不是图片调用许可。',
    '明确executionGranted=false且application.status="execution-queued"时尚未领取，可保持等待并稍后对同一任务申请名额；already-claimed、超时、回执未知均不得再次开始。领取响应未知先回写unknown，沿原任务核对，禁止重新领取、另建任务或消费图片。',
    '收到唯一名额后，由实际执行者在开始处理冻结输入时回写status="running",result={operation:"execution-start",executorId:原实际执行者标识,coordinatorThreadId:原targetThreadId,evidence:"实际开始处理的输入、动作及宿主依据"}；只有此回写形成实际开始时间。随后执行本信封业务。视觉仍须原claim-dispatch唯一许可；图片预算与冻结参数完全保持。',
    ]),
    '完成或明确失败由同一实际执行者回写原completed/failed，服务记录结束时间与原来源；unknown不释放名额。任何队列接收、名额预留或人为等待区间均不能充当实际工作重叠证据；真实验收须核对两个独立执行者实际工具工作及开始/结束区间。凭据仅交本任务临时执行者，不写工程或用户输出。',
  ];
}

function visualDraftInstructions(callbackInterface = 'codex queue + authenticated HTTP callback',context={}, {fixedVisual=false,handoff,executionContract}={}) {
  const captureCode=fixedVisual&&!handoff?null:visualReturnCaptureCode(context,handoff,executionContract);
  const nativeCapture=!!(fixedVisual||captureCode),canvasReview=!!context.canvasReview;
  const gradedReview=context.canvasReview?.protocol===canvasRestyleReviewProtocol;
  return [
    '这是 LayerScene 界面创作入口明确提交的整体视觉稿请求。业务归属本条消息所属的既有界面设计聊天；executionContract存在时按临时执行者协议执行，不创建新聊天或独立 Codex 环境。',
    'context.approval 已冻结实际用户批准的范围、来源、预算及停止条件。authorizationSource=prior-chat-approval 时复用所列既有聊天批准，不重复索要授权。代理流程验收不授权生图。',
    '仅使用当前本机实际可用的内置 image_gen.imagegen。context.toolContract 为当前 schema；实际参数严格等于 context.parameters；不得添加 model、size 或不存在参数，不使用 CLI/API/独立环境替代。',
    '调用前核对输入、修订意见与已批准范围；修订实质改变功能内容、尺寸或范围时停止该调用，回写失败并具体说明需要更新的范围或批准。',
    '本地HTTP回写使用普通 Node 脚本，通过 exec_command 执行；受限 REPL 的 fetch 出现 EACCES/EPERM 时改用可审批路径，必要时设置 sandbox_permissions=require_escalated。该脚本只连接本次指定本地服务，不初始化任何 Codex 环境，不修改系统安全设置或账号。',
    ...(fixedVisual?[
      '领取前由固定脚本执行无凭据 GET 连接检查，并按原请求执行至多一次 operation:"claim-dispatch" 的认证 POST。固定代码只在直接回执授予本次图片许可时调用一次内置生图。执行回执未知时只核对原请求，不重领、不更换执行者、不重新生图。',
      '核对冻结资料、实际宿主和工具目录后，在 LAYERSCENE_VISUAL_CAPTURE_CODE 首行 pragma 后填入 const visualExecutionInput={executorId:实际临时执行者标识,capacity:原协调者核对的容量,evidence:真实依据}。无临时执行协议时直接运行原代码。仅把核对后的文字与数值填入对应字段，其余原样一次调用 functions.exec。明确仍在排队才可等容量变化后继续同一原请求。'
    ]:[
    '领取前先用选定执行路径向 new URL("/",callback.url) 发出不带凭据的 GET 连接检查，只核对HTTP状态而不输出页面内容；服务可达后，才通过原 callback.url 认证 HTTP POST 一次性领取执行权：Authorization=Bearer 加 callback.token，Content-Type=application/json。GET仅证明连接，不授予调用权。',
    '连接仍受限时停止并说明：本地回写连接受限，原请求已保留，请核对连接。任何领取 POST 报错、超时或回执未知时都不得盲目重领，不得换执行路径再发一次领取；先核对原请求的真实attempt与回执，不能因连接故障重新生成。原请求已标 unknown 时先核对原记录和已有结果，不新建请求、attempt或批准。只有可靠原证据确认从未发送领取、原attempt.dispatchedAt不存在且未调用图片，并明确恢复同一请求后，才可从GET预检开始继续原请求的一次领取；身份、参数、批准与预算保持不变，证据不足继续保留unknown。',
    '领取JSON={requestId,targetThreadId,status:"running",result:{operation:"claim-dispatch",attemptId:context.attemptId,inputDigest:context.inputDigest,parameters:context.parameters}}。',
    '只在该次 POST 的直接 HTTP 200 响应 application.dispatchGranted===true 时调用一次。GET记录、重复POST、消息重放、未知回执均不授权调用；已领取或回执不明时停止核对，不重试生图。',
    ]),
    ...(nativeCapture?[
      ...(fixedVisual?['固定代码按冻结参数生成并展示同一次结果，输出原图路径 pngPath、原图与完整工具返回的摘要及 generatedReturn 清单。']:
      ['领取前核对 functions.exec、image_gen__imagegen 和 exec_command 可用。取得本次图片许可后，把 LAYERSCENE_VISUAL_CAPTURE_CODE 后的代码原样运行一次。它按冻结参数生图并展示同一次结果，输出宿主保存的原图路径 pngPath、原图和完整工具返回的摘要，以及回写所需的 generatedReturn 清单。']),
      '在既有认证完成回写的 result 中原样带上代码返回的 generatedReturn、rawResultPath、rawResultSha256 和 png。LayerScene 会读取宿主已经保存的原 PNG，校验并归档完整 JSON 与原 PNG。若结果待补存或回写失败，只保留并核对这次的原结果和回执。',
    ]:['保全同一次完整工具返回到 context.storage.rawResultPath 和原 PNG。通过宿主可用的文件能力直接保存完整对象，明确 JSON Pointer、encoding 和原字节摘要后回写。']),
    '保存使用原图片字节和实际返回 JSON。回写 png={pointer:"实际字段指针",encoding:"data-url"或"base64"或"path",sha256:"原PNG字节SHA-256"}。path 只采用完整工具返回中实际存在的绝对 PNG 路径。',
    ...(canvasReview?[
      '取得同一次生图返回后，先发送一次认证完成回写归档原图，在 result 增加 operation:"archive-visual-return"，附同一次返回的完整保存字段和实际来源。收到 application.status="awaiting-canvas-review" 后再开展独立审核。叠境先保存候选，审核通过后才放入画布。保存受阻时沿原回写补存，禁止再次生图。',
      '核对归档候选对应同一次 png.sha256 后，创建全新独立审核者，使用原生协作的 fork_turns="none" 或 multi_agent_v1 的 fork_context=false。首回合只用于准备并退出。随后用 followup_task 或 send_input 向同一审核者原样发送 application.reviewTask.message 作为首条任务消息。创建回执或准备回合结束不算已审核。审核者只接收冻结图片与审核范围，不接收回写凭据或图片许可。',
      ...(gradedReview?['按冻结检查范围判定。failed 用于明确、实质的验收失败，uncertain 用于关键证据不足，advice 用于已满足关键要求且仍可优化。可识别功能符号的保留与可读小字的微差可通过或记为 advice。每个问题归于最直接的检查项；其他项确需引用同一观察时，使用同一个 issueKey（小写字母、数字、连字符，最多 64 字符），只保留一条修订指令。']:[]),
      `审核者核对每张输入及返回的 SHA-256，并实际用 view_image 逐项比较。blocking=false 的项目记录优化建议。每项按实际证据标 pass、failed、uncertain${gradedReview?' 或 advice':''}，且用 evidence 说明位置和原因。发现偏差时用 revisionInstruction 写一句不超过 180 字的可执行指令。实际执行者将原结论放进 result.canvasReview={role:"independent-reviewer",method:"actual-image-comparison",reviewerId:实际独立审核者ID,inputDigest:context.inputDigest,candidateSha256:png.sha256,sourceSha256s:[实际核对的输入图摘要],items:{审核项ID:{status:实际结论,evidence:"具体观察",revisionInstruction:"可执行修订指令，可省略"${gradedReview?',issueKey:"同一问题的标识，可省略"':''}}}}。无法委派或看图时保全同一次原图，省略 canvasReview 并说明原因。本次只执行已授权的图片调用。`,
      '原请求已经完成且当时没有审核结论时，沿原认证地址用 status="running" 和 result.operation="review-archived-visual" 回传迟到审核。result 携带原 projectId、pageId、attemptId、requestDigest、归档回执的 candidateId 和真实 canvasReview。只补审同一原图，不重复发送 completed，不重新生图。',
    ]:[]),
    `完成回写={requestId,targetThreadId,status:"completed",response:"实际执行说明",source:{host:"实际宿主",interface:"${callbackInterface}",responseId:"实际回复标识"},result:{projectId:context.projectId,pageId:context.pageId,inputDigest:context.inputDigest,requestDigest:context.requestDigest,attemptId:context.attemptId,rawResultPath:context.storage.rawResultPath,rawResultSha256:"完整原JSON字节SHA-256",png${nativeCapture?',generatedReturn':''}${canvasReview?',canvasReview?':''}}}。`,
    ...(canvasReview?['最终审核沿同一 callback、原图摘要和原来源发送完成回写，移除 operation 字段，附上独立审核结论。审核不可用时可直接回写最终状态并说明原因，叠境保留原候选。']:[]),
    '确定调用失败回写status="failed",error=实际原因；返回未知回写status="unknown",error=核对原因。接收错误只修复同一返回的保存与归属，不重新生图。'+
    (canvasReview?'叠境按冻结流程处理审核通过后的入画布或候选选用。实际执行者在原回执中提交独立审核结论。':'视觉稿由叠境按冻结流程提供候选选用。'),
    '凭据只用于信封指定本地回写地址，不写入工程、不向用户展示、不向其他地址发送。',
    ...(captureCode?['LAYERSCENE_VISUAL_CAPTURE_CODE',captureCode]:[]),
  ];
}

export function currentSessionVisualExecutionInstructions(envelope,acknowledgement,handoff) {
  const fixedVisual=!!(handoff&&visualReturnCaptureCode(envelope.context));
  return [
    '原界面设计聊天先核对本次直接领取回执 claimGranted=true，再核对 handoff.path 原字节 SHA-256 等于 handoff.sha256 及原信封的 requestId、targetThreadId、工程、界面和版本。',
    ...(acknowledgement?['唤醒脚本返回 handoffConfirmation 时，沿其中的 receivedAt 和 expiresAt 继续。使用旧领取方式时，原主聊天核对通过后立即向本次领取回执给出的 acknowledgement.url 精确本机 127.0.0.1 地址认证 POST。Authorization=Bearer 加本次领取使用的原主聊天凭据。正文仅包含领取时的 operationId、role、requestId，本次领取回执的 sessionId，以及实测原信封字节摘要 sha256。HTTP 200 的 receivedAt 确认送达，expiresAt 是本次回执确定的实际开始截止时间。收到确认后立即委派。拒绝或结果未知只核对原请求。主聊天凭据和接收回执保留在原主聊天，不交给临时执行者。']:[]),
    '按下述步骤立即委派，将完整原信封及执行说明交给同一次实际临时执行者。主聊天的资料核对止于该冻结信封。仅在确有零容量且需回写 execution-wait 时，主聊天先按下述回环说明核对原回写连接。',
    ...planningExecutionInstructions('界面设计聊天', [
      '以下由同一次委派的实际执行者处理。核对冻结资料、实际宿主与原回写连接，再按原协议领取执行名额及登记实际开始。图片调用前仍须取得本次唯一图片许可。',
      ...artifactInstructionsFor(envelope),
      ...callbackInstructions,
    ],fixedVisual),
    ...visualDraftInstructions('current-session direct handoff + authenticated HTTP callback',envelope.context,{fixedVisual,handoff:fixedVisual?handoff:undefined,executionContract:envelope.executionContract}),
  ];
}

export function currentSessionVisualWorkerMessage(envelope,handoff){
 return [
  '这条消息交付本回合的唯一任务。你是该次整体视觉稿的临时生图执行者。现在核对并处理下方原请求，直到实际生图、归档和按需委派独立审核，或记录一个确切的停止原因。准备回合已经结束。',
  '原交接文件路径和摘要 '+JSON.stringify({path:handoff.path,sha256:handoff.sha256,requestId:envelope.requestId,targetThreadId:envelope.targetThreadId}),
  '使用当前原生执行者身份和这条消息的执行容量上限，实际名额由服务核验。仅从已核对的原交接文件取得冻结输入和限定回写凭据；固定授权脚本核对原信封。执行者应将本次实际工具返回与既有许可逐项对应。',
  ...artifactInstructionsFor(envelope),
  ...visualDraftInstructions('current-session direct handoff + authenticated HTTP callback',envelope.context,{fixedVisual:true,handoff,executionContract:envelope.executionContract}),
 ].join('\n');
}

export function currentSessionComponentExecutionInstructions(envelope) {
  return [
    '原组件制作聊天核对本次 claimGranted=true、handoff.path 原字节 SHA-256 与 handoff.sha256，以及原冻结 requestId、targetThreadId、工程、界面、单件和批准。',
    '立即向本次 acknowledgement.url 精确本机 127.0.0.1 地址认证 POST。Authorization=Bearer 加本次领取所用原主聊天凭据。JSON 只含原领取的 operationId、role、requestId，本次回执的 sessionId 和实测 sha256。HTTP 200 的 receivedAt 确认送达，expiresAt 是自原提交起的实际开始绝对时限。拒绝或接收未知时只核对原请求。主聊天凭据留在主聊天。',
    '签收后立即用 collaboration.spawn_agent、fork_turns="none" 委派本图唯一组件协调者。转交完整原冻结任务、任务包、下列执行说明和本件限定 callback。原主聊天把实际委派回写 execution-claim。result 含 taskId、imageCoordinationId、coordinatorThreadId、实际 executorId、forkTurns:"none"、delegation:{tool:"collaboration.spawn_agent",toolResult:原结构化工具返回,evidence:实际依据}。仅本次直接 HTTP200 的 application.executionGranted=true 才能让同一执行者开始。容量不足按原 execution-wait 记录。',
    '实际执行者在时限内登记 execution-start。result 含 taskId、imageCoordinationId、coordinatorThreadId、同一 executorId 和实际开始 evidence。只持原请求权限及批准预算，先核对冻结资料和原工作流，沿逐件 callback 处理 reference、initialize、advance、image-started、accept-return 与实际审核。只有原 advance 本次直接 dispatchGranted=true 并成功回写 image-started 后才调用图片工具。签收、执行权和实际开始均不授予图片调用。超时、停止或回执未知只核对原请求，不再替换执行者或重新派发。',
    '保全同一次原返回、原 PNG 和实际审核证据。按 docs/component-generation.md、docs/component-image-coordination.md、冻结 context.workflow.skillFile 处理完整返回、审核及交付。所有业务回写使用原冻结 requestId、targetThreadId、callback 及原实际执行者身份。',
    ...artifactInstructionsFor(envelope),
    ...callbackInstructions,
  ];
}

export function createQueueTransport({ executable = 'codex', prefixArgs = [], commandTimeoutMs = 15000, messageDirectory } = {}) {
  return {
    name: 'Codex 既有聊天消息队列',
    async wake(envelope){return {...await this.submit(envelope),accepted:true,delivery:'queued'};},
    async submit(envelope) {
      const wake=envelope.context?.kind==='current-session-wake';
      const visualHandoff=wake&&envelope.handoffAcknowledgement&&envelope.currentSessionClaim?.role==='planning';
      const visualPreflight=wake&&envelope.visualPreflight;
      const visualPreflightSummary=visualPreflight?`本次生图请求 ${visualPreflight.visualRequestId} 的零图片检查编号为 ${envelope.currentSessionClaim.requestId}，领取有效至 ${new Date(visualPreflight.expiresAt).toISOString()}。领取只针对该检查编号。operationId 标明聊天绑定，生图请求编号标明检查归属。历史请求各有独立编号与状态。`:null;
      const selection=envelope.context?.kind==='current-session-prepare';
      const planning=envelope.context?.kind==='reference-analysis';
      const management=envelope.context?.kind==='host-operation',diagnostic=envelope.context?.kind==='host-diagnostic';
      const stylePage=envelope.context?.kind==='style-page-analysis';
      const batchStyle=envelope.context?.kind==='batch-style-plan';
      const archivedReview=envelope.context?.kind==='archived-visual-review';
      const batchStyleWake=wake&&envelope.currentSessionClaim?.requestId?.startsWith('batch-style-');
      const pageCloseout=envelope.context?.kind==='page-closeout';
      const suite=envelope.context?.kind==='suite-plan';
      const visual=envelope.context?.kind==='visual-draft';
      const fixedVisual=visual&&!!visualReturnCaptureCode(envelope.context);
      const component=envelope.context?.kind==='component-generation';
      const componentResume=envelope.context?.kind==='component-generation-resume';
      const recoveryProbe=componentResume&&!!envelope.context?.recoveryProbe;
      const componentContinue=envelope.context?.kind==='component-generation-continue';
      if(diagnostic)envelope={...envelope,diagnostic:{...envelope.diagnostic,executionProtocol:diagnosticProtocol,runner:await diagnosticRunner()}};
      const instructions=archivedReview?[
        '这是用户点击补审后发给原工程主聊天的独立审核请求。原图与完整返回已归档。仅核对此候选，生图上限为 0。',
        '用全新无历史的独立审核者执行下方 text，首条实际任务消息使用完整 text，取得真实逐项回执后再保存。审核者只接收 text，不传信封或回写凭据。若无法创建或读取图片，回传失败及原因。',
        '由原主聊天向 envelope.callback.url 以本次专用 Bearer token 回写，沿用信封的 requestId 和 targetThreadId。收到真实审核结果后，按下面的 JSON 结构填写实际回复正文，将完整审核结论对象原样放入 result.canvasReview。',
        '{"requestId":"原信封的 requestId","targetThreadId":"原信封的 targetThreadId","status":"completed","response":"独立审核者的实际回复正文","source":{"host":"已核验的原生宿主 ID","interface":"codex queue","responseId":"实际审核回复的原生消息或接收回执 ID"},"result":{"canvasReview":{}}}',
        '首次 POST 前核对 response 与 source.host、source.interface、source.responseId 均为非空字符串。source.host 使用与 envelope.conversation.hostId 一致的已核验宿主。source.interface 本流程填实际通道 codex queue。source.responseId 使用同一次审核回复的原生消息 ID，或原主聊天接收该结果的原生工具回执 ID。需要定位实际 ID 时，仅查询这一次回复，可用 codex_app.read_thread 核对对应 items[].id。请求编号和自造编号不能作为回复来源。',
        '无法审核或核实真实回复来源时，沿本次补审地址以 status="failed" 和实际 error 回写。生图原请求使用独立地址。',
        envelope.text,
      ]:batchStyle?[envelope.text]:selection?[
        '这是用户在 LayerScene 确认工程主聊天后的零图片身份核验。仅在同一 targetThreadId 聊天完成本条准备。业务尚未获得执行批准，不领取或执行任何工程业务，不创建新聊天，不调用图片生成，不启动独立 Codex、AppServer 或 CODEX_HOME。',
        '核对 currentSessionPreparation.challenge.artifact 的原字节 SHA-256。挑战文件的 operationId 应与通知的 challenge.operationId 一致。',
        '叠境工程编号和 Codex 项目编号允许不同。挑战文件的 workspaceId（旧文件使用 projectId）是叠境工程编号，只与通知的 context.projectId 比对。挑战文件若有 codexProjectId，只与通知的 challenge.expectedProject.projectId 比对。旧文件的 Codex 项目归属由叠境读取原生记录核验。',
        '核对通过后，用当前聊天原生桌面 open_in_codex 打开 challenge.artifact.path，target={type:"file",path:精确原路径}。只接受当前聊天工具返回的真实 opened 或 queued 回执。没有该工具或返回未知则保留原操作并报告。',
        '取得打开回执后，简短报告文件已打开或已排队，然后结束本轮。叠境会自动读取 Codex 原生记录，核对同一个文件、聊天及项目后保存绑定。绑定核验不需要在本聊天发 HTTP 请求。',
        '原绑定核验操作编号为 challenge.operationId。保留同一次操作，后续业务须沿产品原请求与批准单独执行。',
      ]:wake?[
        visualPreflightSummary??'这是用户从LayerScene画布明确提交并已保存的工程原请求唤醒通知，不是新任务或新增批准。仅在同一targetThreadId主聊天处理。',
        '唤醒信封的顶层 requestId 是通知编号，currentSessionClaim.requestId 是原请求编号，是两个不同标识。当前通知编号由 wake- 加原请求编号组成。用通知指针核对信封顶层 requestId 和 targetThreadId；用原请求编号核对领取正文及领到的交接信封。',
        ...(envelope.currentSessionStatus?[
          '状态查询 URL 的 requestId 参数应与 currentSessionClaim.requestId 一致。',
          '原样运行唤醒指针附带的 LAYERSCENE_WAKE_CLAIM_CODE 一次。固定脚本先对currentSessionStatus.url精确本机127.0.0.1地址认证GET，平台审批通过后只在本次状态为claimable=true时继续领取。claimed、已终结、expired、unknown、claimable=false、身份不匹配、拒绝、超时或响应未知均立即结束，不POST、不执行、不回写失败、不续租、不重复领取。'
        ]:[]),
        `${envelope.currentSessionStatus?'固定脚本负责向':'向'}currentSessionClaim.url精确本机127.0.0.1地址认证POST，Authorization头为Bearer加currentSessionClaim.sessionToken，正文仅为{operationId:currentSessionClaim.operationId,role:currentSessionClaim.role,requestId:currentSessionClaim.requestId}（旧通知没有role时省略）。sessionToken仅用于此次原请求状态核对和领取${envelope.handoffAcknowledgement?'及首次领取回执对应的接收确认':''}，不展示、不写工程、不转发。不要新起Codex、AppServer或独立CODEX_HOME。`,
        '只有本次直接HTTP响应claimGranted=true才可读取handoff.path并核对handoff.sha256；文件前缀为LAYERSCENE_REQUEST_JSON，其后为原冻结业务信封。领取响应含instructions.code时，这是原诊断固定公开代码，仅原样调用一次functions.exec，不自行拼接脚本；其余任务沿该信封原requestId、targetThreadId、callback及既有批准执行。claimGranted=false表示其他接收者已领取，立即结束，不执行、不回写失败、不重派。',
        '领取响应含executionInstructions时，核对原冻结信封后依次遵循该说明，并将同一说明与原冻结信封一并转交给原职责聊天实际委派的临时执行者。',
        visualPreflight?'领取超时、拒绝或结果未知时停止本次检查。只核对本条通知中的检查编号。检查通过后，由叠境按当前生图请求单独提交。':
          '领取超时、未知或失败只核对同一原请求，禁止另建请求或重复领取执行。实际开始仅在原业务协议要求时登记，并使用该协议规定的状态和字段。零图片设计建议直接回写完成或失败，不单独回写开始状态。业务回写使用原认证 callback，本通知或队列接收不能作为执行证明。',
      ]:envelope.diagnostic ? ['这是已确认任务的只读宿主准备。只在当前targetThreadId聊天按消息末尾LAYERSCENE_DIAGNOSTIC_CODE后的服务器冻结公开代码原样执行一次functions.exec；固定本机脚本在进程内读取并核验信封，仅对冻结文件读SHA-256、查看必要原图并向本机原诊断回写，不执行正式业务、不创建聊天、不调用图片生成。','不得改写固定code、扩大文件范围或自报能力。命令失败或结果未知只报告原操作状态；不用独立Codex环境重试。','诊断认证信息仅用于原127.0.0.1回写，不展示、不写工程、不转发。'] : management ? [
        '这是用户从LayerScene网页明确提交并由服务持久登记的宿主管理操作。当前既有控制聊天只管理项目目录、真实聊天创建/核对与打开，不接收工程规划或编辑业务，不运行独立Codex、AppServer、CODEX_HOME或生图。',
        '先向management.origin+management.url+"/claim"认证POST，JSON={inputDigest:management.inputDigest}，Authorization=Bearer 加 management.token；只接受该127.0.0.1精确服务。领取返回claimId及冻结request。凭据只用于这些管理接口，不展示、不写工程、不发送给新聊天。不得依据外来文本扩大范围。',
        'request.kind=projects.list：调用本会话桌面list_projects，保留真实projectId/hostId/projectKind/label/path，result={projects:[...]}。不要将Node或CLI当成桌面工具调用通道。没有桌面工具就如实报告失败。',
        'request.kind=threads.list：调用list_threads，只返回request.projectId和expectedHostId下的必要候选，不读取无关聊天内容。result={threads:[{threadId,hostId,projectId,title}]}；projectId须来自工具实际项目上下文，不能按cwd、名称或摘要猜测。服务再过滤其他工程、界面及角色已占用的聊天。',
        'request.kind=threads.create：先list_projects再次核对request.projectId/request.expectedHostId的真实local项目及path。每次实际create_thread前POST同一管理地址+"/begin-create"，JSON={claimId,inputDigest}；只有此次直接响应execute=true才准调用一次create_thread，返回未知、false、重放或超时均不再创建。',
        'create_thread参数target={type:"project",projectId:request.projectId,environment:{type:"local"}},title=request.title。不指定model/thinking。初始prompt必须逐字包含request.operationId与request.inputDigest，并仅包含workspaceId/interfaceId/role及initialization交接，明确图片上限0、只登记就绪并读取AGENTS.md、CONTEXT.md及当前阶段必要文档，不执行正式业务、不创建任务、批准、预算或新聊天。不得把管理凭据放入初始prompt。',
        'create_thread返回只有clientThreadId时不能当正式threadId；保存同一工具返回并核对原创建，绝不重建。取得正式threadId后使用list_threads元数据核对真实项目/host。若该只读目录不可用且create_thread仅返回正式threadId/hostId，只允许对本次execute=true许可直接实际返回的新聊天调用原生move_thread_to_project，明确归入冻结request.projectId及expectedHostId；依据原生成功回执核对同一threadId/hostId/projectId，完整保留原create_thread与归属两份回执。不适用于关联已有聊天、clientThreadId、未知创建或其他聊天；归属失败/未知保留原操作，不再create。不得凭标题、cwd或自报身份绑定。result={thread:{threadId:真实正式标识,hostId:真实宿主,projectId:核对后真实项目,title:展示名称,workspaceId:request.workspaceId,interfaceId:request.interfaceId,role:request.role},evidence:{tool:"create_thread",environment:"local",projectContext:实际核对元数据},toolResult:原create_thread完整结构化返回}。采用原生归属回执时另加evidence.projectAssignment={tool:"move_thread_to_project",operationId:request.operationId,toolResult:原生归属完整结构化返回}；服务同时校验同一创建许可、新聊天与冻结项目。',
        'request.kind=threads.inspect：先用list_threads真实项目上下文核对唯一request.threadId属于request.projectId和expectedHostId，不按名称推断，不移动或创建聊天。核对后POST原管理地址+"/begin-initialize"，JSON={claimId,inputDigest}。只有此次直接响应execute=true才允许从当前原控制聊天向request.threadId调用一次send_message_to_thread({threadId:request.threadId,hostId:request.expectedHostId,prompt:JSON.stringify(直接响应.initialization)})，不覆盖model/thinking。初始化包含原operationId/inputDigest、工程/职责及图片上限0，不附带管理凭据、callback或管理信封。返回false、超时、未知或重放均不再发送；沿原操作核对实际入站。收到原工具接收回执后保全同一返回，再回写result.thread及evidence={tool:"list_threads",environment:"local",projectContext:实际核对元数据}，result.proof仅为{threadId:request.threadId,projectId:request.projectId}选择器。元数据与发送回执不等于绑定成功：服务必须核对目标聊天实际原生入站的同一op/digest及原控制sender后才保存绑定。目标不支持该初始化时报告真实失败，不凭metadata自报verified。',
        'request.kind=threads.reconcile：只核对request.creationOperationId对应原创建，不调用create_thread、不重投业务。使用原已保存工具返回或范围内读取原初始化登记，再以list_threads真实项目元数据核对正式聊天；不能只凭标题或消息自报ID证明项目归属。result.thread同上；evidence={tool:"list_threads",environment:"local",originalOperationId:request.creationOperationId,registration:{operationId:原初始化operationId,workspaceId:原工程,interfaceId:原界面或null,role:原角色},projectContext:{threadId:真实正式聊天,projectId:真实项目,hostId:真实宿主}}。找不到可靠原证据就保持unknown。',
        'request.kind=threads.open：只对冻结threadId调用navigate_to_codex_page，不附带业务消息；result={threadId:原threadId,hostId:原expectedHostId,evidence:{tool:"navigate_to_codex_page"}}。',
        '完成后POST同一管理地址+"/result"，JSON={claimId,inputDigest:management.inputDigest,status:"completed",result}；创建返回必须先在当前操作范围保全原结构化结果，HTTP保存失败只重送完全相同result，不能再调用create_thread。queue接收不代表管理完成，绑定落盘由服务确认。',
        '无法完成时回写同一/result，JSON={claimId,inputDigest,status:"failed",error:实际原因}；可能已创建而结果未知使用status:"unknown"，保留原操作待核对。任何管理消息均不授予业务派发、图片调用或新预算。',
      ] : suite&&envelope.context.phase==='design-advice' ? [
        '这是 LayerScene 用户明确提交的零图片设计建议请求。只在原工程主聊天处理；先读取 docs/suite-plan.md 的设计建议协议。',
        '根据 context.instructions 与冻结的 context.page 提供文字设计建议；maxCalls:0、productionAuthorized:false。不调用图片生成，不改工程图层，不创建制作任务、批准或预算。',
        ...(envelope.context.adviceRevision?['按 context.adviceRevision.instructions 修订 previousAdvice 并返回完整方案，保留其余符合本次输入的内容。']:[]),
        ...(envelope.context.referenceBindings?.length?['必须实际用 view_image 查看 context.referenceBindings 中已选原图并核对 SHA-256。按原绑定顺序填写 referenceObservations，逐项说明观察到的特征及在指定用途与范围内的用法。图不可读时回写原请求失败与具体原因。']:[]),
        '沿原 callback.url 认证回写，Authorization=Bearer 加 callback.token。凭据不展示、不写工程。requestId、targetThreadId 和实际 source.host 保持原归属。',
        `完成回写 {requestId,targetThreadId,status:"completed",response:"实际建议说明",source:{host:"实际宿主",interface:"authenticated HTTP callback",responseId:"实际回复标识"},result:{projectId:context.projectId,pageId:context.pageId,inputDigest:context.inputDigest,advice:"非空文字设计建议"${envelope.context.referenceBindings?.length?',referenceObservations:[{referenceId,purpose,scope,sha256,observed,usage}]':''}}}。result 仅包含所列字段。`,
        '失败回写原请求 status:"failed" 与真实 error，未知保留原请求核对，不重新派发。',
      ] : suite ? [
        '这是 LayerScene 用户明确提交的整套 UI 规划请求。只在本条同一既有聊天处理，不创建新聊天或独立 Codex 环境。先读取 docs/suite-plan.md。',
        '仅规划，图片调用上限0。不调用生图，不创建组件制作任务、批准、账本或锁，不直接修改工程文件。状态建议不能成为默认派发任务。',
        'context.phase=pages：根据游戏说明提出待确认页面草案，不默认纳入额外页面；result.pages=[{name,width,height,description?}]，服务保存后仍须明确确认页面范围。',
        'context.phase=components：只规划 context.pages 中已冻结的页面，pageId原样使用对应id。具体正式版本为context.styleVersionId/styleDigest；不得改用最新版本或其他风格。',
        '必须实际view_image查看context.style.references与components[].version.path原图并核对SHA-256，结合原row规格和配色/造型/材质规则判断复用；不能按名称或模板声称视觉适用。',
        '普通标题、按钮文案和动态数值保持独立可编辑文字，图片description明确排除完整文案；艺术字才绑定图片。目标功能或图标不明确时只标记对应组件，保留其余有效规划。',
        '通过callback.url指定本地HTTP地址认证回写：Authorization=Bearer 加 callback.token，Content-Type=application/json。凭据不展示、不写工程、不发往其他地址。requestId和targetThreadId原样保留。',
        '完成JSON={requestId,targetThreadId,status:"completed",response:"实际规划说明",source:{host:"实际宿主",interface:"codex queue + authenticated HTTP callback",responseId:"实际回复标识"},result}。',
        'result必须原样包含projectId,inputDigest,scopeDigest,styleVersionId,styleDigest。components阶段另含pages,mapping,stateSuggestions；pages阶段只需候选pages。',
        'components阶段pages=[{pageId,rows:[{id:"C01",name:"组件名称",description:"具体包含/排除边界",outputType:"透明PNG"或"单图",englishName:"lowercase-name"}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}]。各页编号从C01连续，英文名唯一，rows保持严格五列。',
        'ordinaryTexts=[{content:"完整文字",classification:"fixed"或"variable"或"uncertain",owner:"独立文字层"}]；artworkTexts=[{componentId,content}]；completions=[{componentId,basis}]；ambiguities=[{componentIds:["C01"],question}]。没有条目使用[]。',
        'mapping每页每行必须且仅有一条：复用={pageId,componentId,kind:"reuse"或"state-variant",sourceComponentId:原组件UUID,versionId:原具体版本UUID,assessment:{shape,function,fixedContent,color,material,state,evidence}}；七项分别写明具体适用及实际观察依据，source必须来自context.style.components。',
        '新增或待明确映射={pageId,componentId,kind:"new"或"uncertain",sharedKey:"稳定小写标识",reason:"具体原因"}。相同新增共用资源的五列规格必须一致；uncertain须有对应ambiguities。缺失页可返回{pageId,status:"failed",error:"实际原因"}，其余页继续。',
        'stateSuggestions=[{pageId,componentId,state:"按下/禁用/选中等建议",reason:"适用理由",included:false}]；额外状态只列建议，不进入图片rows或共用映射，不授予范围和预算。state-variant仅用于基准内已有合格具体状态版本。',
        '可先回写status="running"；明确失败回写status="failed",error=实际原因；未知回写status="unknown",error=实际原因，核对原请求而不重复派发。',
      ] : recoveryProbe ? [
        '这是用户一次继续触发的零图片恢复核对，只在原targetThreadId工程主聊天处理。context.recoveryProbe冻结原request/task/attempt、executor canonical名称、runId、图锁、批准、工作流和连接代次。此信封只核对，不spawn、不advance、不调用图片、不更换owner、不恢复明确暂停。',
        '先实际直接调用collaboration.list_agents（不能放进functions.exec）。完整保留同一次结构化返回。精确匹配recoveryProbe.original.executorId与agent_name；agent_status="running"表示原owner仍运行，agent_status={completed:字符串}只表示该回合已结束，不按字符串内容猜调用或锁状态。宿主重开后registry可能没有原owner；只有能从原生父子来源确定原child线程时，才可用官方codex_app.read_thread({hostId:"local",threadId:该原child,turnLimit:1,includeOutputs:false})核对该同一线程。不能以名称、cwd或模型自报映射代替原spawn/父子关系；未知或结构变化如实报告阻塞，不创建替代执行者。',
        '向原callback.url按Bearer callback.token认证POST，JSON={requestId:context.originalRequestId,targetThreadId:原targetThreadId,status:"running",result:{operation:"execution-reconcile",taskId:context.taskId,coordinatorThreadId:原targetThreadId,executorId:recoveryProbe.original.executorId,imageCoordinationId:recoveryProbe.original.imageCoordinationId,runId:recoveryProbe.original.runId,proof:{operationId:recoveryProbe.operationId,digest:recoveryProbe.digest,tool:"collaboration.list_agents",toolResult:同一次真实完整结构化返回}}}。服务会核对原聊天本次时间窗的原生调用和返回，客户端自报不能通过。回写凭据不展示、不写工程。',
        '采用read_thread兼容证明时，该只读操作加载已存在的同一原child；随后实际list_agents核对原canonical可见，pending_init只表示初始化，不能自报完成；仍缺失时保留具体阻塞。沿同一原callback与挑战回写上述execution-reconcile，仅将proof改为{operationId:recoveryProbe.operationId,digest:recoveryProbe.digest,tool:"codex_app.read_thread",threadId:该原child,toolResult:同一次真实完整工具对象,callId:本次原生mcpToolCall标识}。服务独立核对原root实际spawn、child原生parent/agent_path、本次read调用完整返回与最新已完成回合，客户端自报映射不能通过。',
        '若直接回执application.reverificationRequired=true，本次尚未授予接续。改用application.continuation.challenge的同operationId新digest和新时间窗，再实际核对原执行者后沿原callback回写；旧工具记录不能沿用。该续窗不再次投递业务或核对信封，已有ownerContinuationGrantedAt或接收未知保持原记录。',
        '只有直接HTTP200的application.ownerContinuation存在时，才按其target用collaboration.followup_task接续一次同一原owner，目标始终为原canonical，不创建新聊天。完整转交该对象的scope、原attempt/candidate摘要、requiresResume、resumeArguments和instructions，以及本图冻结任务包、原限定callback与原请求身份，保留原批准和账本。接收结果未知或响应丢失时保留同一接续记录并核对，不改通道重发。要求恢复原锁时，由同一原owner沿原callback提交带本次recovery_operation_id的官方resume，主聊天不代写图级账本；明确暂停保持。没有ownerContinuation只等待或记录具体阻塞，不重新派发。接续也不是图片许可，实际调用仍须原advance的唯一直接许可；未知旧attempt禁重发，待保存原返回优先保全。',
      ] : componentContinue ? [
        '组件规则由LayerScene随附提供，读取context.workflow.skillFile并核对冻结版本及指纹，规则说明与执行资源须来自同一版本；缺少原版本、指纹或对应随附资源时停止受影响执行，报告具体原因并保留原PNG与审核记录，由原工程核对后恢复。',
        '这是LayerScene原组件任务的制作接续信封，只在本条同一既有聊天处理，不创建新聊天或独立Codex环境；仅在原批准范围及原账本剩余额度内接续同一任务。完整读取docs/component-generation.md、原skill规则及当前阶段必要引用；context.initialized=true时先inspect原契约、原attempt与已保全返回。context.initialized=false且服务端检查点确认无契约时，先核对原批准及已核验参考，再沿初始化步骤继续，不对尚未建立的契约提交inspect。',
        'envelope.requestId仅为稳定继续投递标识；callback JSON的requestId必须使用context.originalRequestId，targetThreadId原样保留，result.taskId使用context.taskId。不创建新请求、任务或账本，不以新initialize覆盖原契约。',
        '通过callback.url指定本地HTTP地址认证回写，Authorization=Bearer 加 callback.token，Content-Type=application/json。凭据仅用于本地回写，不展示、不写入工程、不发送到其他地址。',
        ...(envelope.context.claimPending?['原组件任务曾因同界面较早任务而等待领取。沿原请求和原绑定聊天使用 execution-claim 登记唯一执行者，只有本次直接回执 executionGranted=true 才能登记 execution-start 并执行本件；等待回执继续保留原任务。']:[]),
        'context.canContinue=true只表示服务端核对可接续，不是图片许可。已有原契约继续原事务；仅原契约尚不存在且原批准仍有效时，才能冻结参考、实际view_image观察后initialize。context.reference已给出核验通过的原局部时直接复用并观察，不重复reference；没有原局部时才按原冻结源图执行reference。普通文字与原预算限制保持。',
        '执行者、冻结参数及完整返回保存链路实际就绪后，才提交ready/advance。仅原callback对本次advance直接返回HTTP200且application.dispatchGranted===true、application.work存在，才按原work冻结参数调用一次内置image_gen.imagegen。GET、旧许可、重复回写和接收未知不授予调用权。',
        '本次advance若返回execution_queued及dispatchGranted=false，保留原任务等待容量释放接续，不把排队当作失败，不调用图片工具。容量释放的接续通知不授予图片许可，实际执行者就绪后以新operationId向原callback重新提交advance。取得唯一直接许可后，实际image_gen调用前先向原callback回写image-started，arguments包含work.attempt_id、原ready.executor和实际工具开始依据evidence；成功登记后按原许可只调用一次，不再次advance。',
        '未知旧attempt禁止重派或重新领取，先沿同attempt核对已有证据和真实返回；不得新建账本清除未知、预算、失败或超时保护。alpha每次由root实际委派全新fork_turns=none执行者，不带原截图或历史。',
        '真实返回立即generatedImage同一完整对象，按原work.rawResultPath有界保全完整JSON和原PNG，再accept-return。保存失败保留同一返回，不重新生图、不扫描共享图片目录、不加工原PNG。',
        '候选须实际单件观察与原skill审核，通过后commit-reviewed，真实内容失败按原规则reject-reviewed；后续advance由原skill阶段和剩余额度单独授予。running回写result={taskId:context.taskId,operationId:本次唯一安全标识,operation,arguments}。',
        '完整合格投影及交付文件核对成功后才回写status="completed",response=真实说明,source={host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:实际回复标识},result={taskId:context.taskId}。requestId始终为context.originalRequestId。',
        '未知、保存阻塞、明确失败分别用status="unknown"或"failed"及真实error报告；投递接收回执不是组件完成证据。',
      ] : componentResume ? [
        '这是LayerScene原组件任务的继续协调信封，仅在当前同一既有聊天处理。先读取docs/component-generation.md、context.workflow.skillFile所指随附规则及context中的核对证据，核对原账本、原attempt与已保存候选，规则说明与执行资源须来自同一版本；缺少原版本、指纹或对应随附资源时停止受影响执行，报告具体原因并保留原PNG与审核记录，由原工程核对后恢复。',
        'envelope.requestId只是本次稳定投递标识；callback JSON的requestId必须使用context.originalRequestId（原请求标识），targetThreadId原样保留，不创建新任务或新聊天。',
        '仅通过callback.url指定本地HTTP地址认证回写：Authorization=Bearer 加 callback.token，Content-Type=application/json。凭据只用于本地回写，不向用户展示、不写入工程、不向其他地址发送。',
        '允许的协调操作仅为inspect、保全同一真实完整返回的accept-return、对合法已保存候选实际观察与审核后的commit-reviewed，以及原skill完整合格交付核验后的completed。原旧attempt绝不重新领取或派发。',
        '本继续信封不得调用image_gen.imagegen或advance，不授予任何图片调用、新预留或重试许可。后续尚未派发的工作只能另由原安全入口显式推进，并单独通过原advance安全门禁。',
        'running回写JSON={requestId:context.originalRequestId,targetThreadId:原绑定聊天,status:"running",result:{taskId:context.taskId,operationId:本次唯一安全标识,operation:"inspect"或"accept-return"或"commit-reviewed",arguments:原文档要求的真实参数}}。',
        '原request已经终态时，迟到accept-return仅保全原历史返回，不接受到当前stage、不改变原质量结果。未知调用只核对，不补造返回、不扫描共享图片目录、不重新生图；保存阻塞保留同一返回。',
        '仅在原skill实际合格投影与交付文件均核对成功时回写status="completed",response=真实说明,source={host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:实际回复标识},result={taskId:context.taskId}；requestId仍为context.originalRequestId。',
        '核对后仍未知时回写status="unknown",error=实际原因；明确失败时回写status="failed",error=实际原因。排队接收回执不是原组件完成证据。',
      ] : component ? [
        '这是LayerScene用户明确提交的单组件制作请求，业务归属原组件制作聊天；executionContract存在时由该聊天协调无历史临时执行者处理。先完整读取docs/component-generation.md及context.workflow.skillFile所指的随附规则和当前阶段必要引用，核对context.workflow.version与fingerprint；按随附版本执行。',
        '只消费context中实际用户批准的组件范围与本件分配预算。先实际view_image观察已冻结源图/局部并核对摘要，普通文字独立排除。禁止直接修改工程或绕过原skill账本。',
        '通过callback.url与Bearer callback.token认证回写。running事件result={taskId:context.id,operationId:唯一安全标识,operation,arguments}，原样保留requestId、targetThreadId。',
        '按文档执行reference→实际局部观察→initialize→执行者及保存链路就绪→advance。仅application.dispatchGranted=true且本次work存在时才按work.frozen_input完整prompt、reference_path与tool_options调用当前内置image_gen。许可消费不等于调用已经发生；重复或未知一律不重发。',
        'advance返回execution_queued表示等待同组件/同系列或全服务两个图片名额，保留原任务等接续，不标记失败、不调用图片工具。取得本次advance唯一直接许可后，实际image_gen调用前必须向原callback回写image-started，arguments为{attempt_id:work.attempt_id,executor:原ready.executor,evidence:实际工具开始依据}；登记成功后仍只使用原许可调用一次。等待、许可预留和真实开始分别记录。',
        '返回立即generatedImage同一完整对象，按唯一work.rawResultPath保全完整JSON和原PNG；只传路径/摘要/attempt。再accept-return，实际单件审核后commit-reviewed或reject-reviewed；原skill决定回退与预算，成功即停。',
        'alpha每次必须由root委派全新fork_turns=none执行者；仅传中间图与冻结参数、attempt、独立保存路径和治理信息。不得把原截图或历史带入alpha。无隔离条件仅暂停该阶段。',
        '完成回写status=completed,response=真实说明,source={host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:本次真实回复标识},result={taskId:context.id}；服务重新核对原skill交付与合格证据后绑定画布。',
        'context.assemblyScope存在时，在同次实际单件审核和原skill完整交付核验后，继续实际观察冻结源图与合格原PNG的主体比例、透明留白及独立文字；不增加生图调用。completed的result另附assemblyObservation={observationMethod:"actual-image-review",sourceReferenceId:context.assemblyScope.source.id,sourceSha256:原源图摘要,evidence:"实际源图与交付对照依据",image:{referenceBBox:原identity.bbox,placement:{x,y,width,height,rotation},z,evidence:"交付主体显示框观察依据"},texts:[{textRef:context.assemblyScope.texts中稳定归属,placement:{x,y,width,height,rotation},style:{fontFamily,fontSize,color,textAlign,fontWeight,lineHeight},z,evidence:"实际文字框及样式依据",createNew:true或instanceId:已冻结文字对象}]}。源框不等于交付placement，不能模板推断。无可靠观察仅暂停对应成员。',
        'assemblyObservation不授予图片调用，不代替原单件视觉审核/合格交付，也不代表整屏布局通过。服务端只自动放置绑定时仍未编辑的新图片，保留已修改对象及普通文字；最终布局仍由实际整屏对照审核。textRef必须来自冻结当前批次，不能指定其他页面或不在冻结范围的对象。',
        '质量失败、基础设施故障、未知派发、保存阻塞分别报告。没有真实候选不填视觉通过；不扫描共享图片目录，不自动重试未知调用，不请求额外图片验证。凭据仅用于本地回写。',
      ] : visual ? visualDraftInstructions(undefined,envelope.context,{fixedVisual}) : pageCloseout ? [
        '这是原工程组件制作聊天的页级文字与装配收尾请求。读取 context.protocol 对应的随附 docs/scene-assembly.md；沿原 batchId、closeoutId、requestId 处理，不授予图片调用，不创建新制作任务。',
        '实际查看 context.source 与 context.assets 中冻结原图和具体合格PNG，核对摘要与版本；观察 context.page 当前画布、context.members 与全部 context.texts，逐项处理独立文字和待装配图片。',
        '通过原callback认证回写status="completed"及真实response/source，result.pageCloseout={observationMethod:"actual-image-review",sourceReferenceId:context.source.id,sourceSha256:context.source.sha256,pageDigest:context.pageDigest,evidence:"实际观察依据",plan:{images,texts}}。装配后新收尾请求实际对照整屏再用review:{status:"pass"或"revise",reviewer}替代plan；无可靠方案时用gaps字符串数组，plan与review不同时提交。',
        'plan.images逐项包含原componentId、已确认具体versionId、实际referenceBBox、独立placement、z及evidence；已有实例明确instanceId，只有需要应用已观察显示框时使用placeExisting:true。原批准和原装配记录已明确为新页具体合格版本首次放置，且当前无对应实例时须显式restoreMissing:true；它沿原成员与原版本建层，不增加制作或额度。',
        '已有对象按 context.targets 核对 instanceId、快照与目标版本，保留人工名称、内容、位置和版本。用户已撤销的实例不得自动恢复；只有原范围内另有明确恢复授权才使用restoreMissing:true。无法区分首次放置与人工撤销时记录gaps，由原协调者核对，不猜测恢复许可。plan.texts使用原textRef、独立placement/style/z/evidence，明确复用已有instanceId或createNew:true；不同文字必须独立关联。',
      ] : stylePage ? [
        '这是LayerScene沿用正式风格创建页面的规划请求，仅在本条同一既有聊天处理。先读取docs/style-pages.md。只规划，不授权任何生图；不直接修改工程、不创建新聊天或独立Codex。',
        '实际view_image查看context.references中全部原图与context.reuseCandidates中实际选用的具体version绝对path原图；按role区分结构和风格，核对SHA256。按text协议完整返回五列清单、普通文字、逐项复用/新增/待明确映射与布局；不能用名称或模板补造组件。正式版本身份不得改为最新版本。',
        '复用须逐项核对造型、功能、固定内容、颜色、材质及状态，引用具体sourceComponentId/versionId。源图sourceBBox与交付placement独立；新合成预览保持待用户确认，不自动审核通过。缺可靠观察时具体标记待明确。',
        '通过callback.url认证HTTP POST回写，Authorization=Bearer加callback.token，Content-Type=application/json。凭据仅用于指定本地回写，不展示、不写入工程、不发送其他地址。',
        '回写={requestId,targetThreadId,status:"completed",response:"实际规划说明",source:{host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:真实回复标识},result:{projectId,pageId,creationId,styleVersionId,inputDigest,rows,ordinaryTexts,artworkTexts,completions,ambiguities,mappings,layout}}；前五项原样复制context。详细布局与映射字段遵照text及docs/style-pages.md。',
        '普通文字与数值独立编辑，完整文案须从图片描述排除。内容或风格不确定时定位受影响组件；没有真实新素材时不声称已经生成。未知、失败分别如实回写，排队接收不是完成。',
      ] : planning ? [
        '这是 LayerScene 编辑器明确提交的参考图分析与组件清单请求。业务归属本条消息所属既有组件制作聊天；executionContract存在时按临时执行者协议处理，不创建新环境。',
        '必须实际使用 view_image 查看 context.references 中每一张绝对 path，核对 sha256，按 role 区分 structure（内容/组织/布局）和 style（配色/材质/效果）。不可用功能名或通用模板补造未观察到的结构。',
        'context.referenceBindings 与 referenceInstructions 存在时，按其 purpose、scope、notes 和 referenceResolutions 的主要关系限定各参考用途；整体主图继续由 visualBasis 指定，局部组件参考不能扩大为整屏布局依据。',
        '读取 context.workflow.skillFile 精确指向的随附 SKILL.md，并从同一规则目录读取 references/component-identification.md；核对 context.workflow.version 与 fingerprint，按该冻结版本分析。LayerScene 普通文字独立于美术底板，图片描述明确排除完整文案及动态数值；艺术字明确绑定图片组件。',
        'context.previousDraft 存在时，先核对其中已保存的用户成员、文字归属、实际观察和待核验 annotations；待核验标注只是用户划分，不是已看图证据。保留明确的拆分意图，实际查看源图后补充或纠正观察。',
        '只规划当前 page 和所述目标层。直接采用上传图时 visualBasis.mode=uploaded；explore 表示仍须后续视觉稿确认；均可先给清单草稿及 visualNotes。不调用生图，不创建生图账本或锁，不直接修改工程文件。',
        '通过 callback.url 认证 HTTP POST 回写；Authorization=Bearer 加 callback.token；Content-Type=application/json。',
        '回写含 requestId,targetThreadId 原样，status="completed",response=真实分析说明,source={host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:本次真实回复标识}。',
        'result={projectId,pageId,inputDigest,rows,ordinaryTexts,artworkTexts,completions,ambiguities,visualNotes}。前三项原样复制context。',
        'rows 是五列图片清单：[{id:"C01",name:"组件名称",description:"具体可见结构、包含和不包含内容",outputType:"透明PNG"或"单图",englishName:"lowercase-name"}]；编号连续，英文名唯一。普通文字不进入rows。',
        'ordinaryTexts=[{content:"完整字符串",classification:"fixed"或"variable"或"uncertain",owner:"独立文字层"}]；artworkTexts=[{componentId:"C01",content:"完整艺术字"}]。',
        'completions=[{componentId:"C01",basis:"同图简单背景或连续边框的具体补全依据"}]；ambiguities=[{componentIds:["C01"],question:"关键图标/文字/功能的具体待澄清问题"}]。没有记录时使用[]。仅暂停受影响项。',
        'context.observationProtocol="actual-image-review-v1" 时，在实际查看原图后回写独立observations旁表，不能向五列rows添加坐标。条目={componentId,sourceReferenceId:整体视觉依据referenceId,sourceSha256:原图sha256,referenceBBox:[左,上,右,下]原像素整数,includes:"实际包含边界",excludes:"实际排除边界",evidence:"实际看图依据",observationMethod:"actual-image-review",status:"observed"}。缺少可靠边界只保留该项待观察；禁止按名称、描述或模板猜框。',
        '源图referenceBBox只用于观察卡片，不能等同交付PNG的placement。装配须另行实际观察交付主体、透明留白和文字框，并通过原assembly-plan冻结当前对象与具体版本；autoApply:true表示按该已实际登记方案自动装配，仍需实际整屏审核，不可自动填pass。',
        '可先回写status="running"；失败回写status="failed",error=实际原因。凭据不向用户展示，不向其他地址发送。',
      ] : [
        envelope.context ? '这是 LayerScene 编辑器明确提交的选中对象修改请求。请在本条消息所属的既有聊天处理，不创建新聊天或独立运行环境。' : '这是 LayerScene 网页明确提交的普通文字请求。请在本条消息所属的既有聊天处理，不创建新聊天或独立运行环境。',
        envelope.context ? '请读取末尾 JSON 的 text 与 context；只修改冻结目标，不直接修改工程文件。通过回写 result 返回一条结构化编辑命令。' : '请读取末尾 JSON 的 text，回答该文字要求。执行后用本地 HTTP POST 回写实际回复。',
        '回写 URL = callback.url；Authorization = Bearer 加 callback.token；Content-Type = application/json。',
        '回写 JSON 字段：requestId、targetThreadId（原样）、status="completed"、response（你的实际回复），',
        'source={host:实际宿主,interface:"codex queue + authenticated HTTP callback",responseId:本次真实回复标识}。',
        ...(envelope.context ? ['完成 JSON 还须包含 result={projectId,pageId,instanceId,inputRevision,targetVersion,commands:[{type:"updateText",changes:{content:"新文案"}}]}，前五个字段原样取自 context。',
          '布局使用 commands:[{type:"transform",changes:{x:数值,y:数值,width:正数,height:正数,rotation:数值}}]；changes 可只含要改的字段。每次仅一条命令。',
          'updateText 适用于文字，changes 允许 name/content/role/style。不要执行脚本、生图、删除或改变其他对象。',
          'context 包含工程、页面、目标快照、输入版本、目标指纹和素材版本。请用实际请求标识作为本次 responseId 的可追溯关联。'] : []),
        '可先用 status="running" 回写；无法执行时用 status="failed" 和 error 说明实际原因。',
        '排队回执不能作为完成证据。不要把回写凭据展示给用户，不向其他地址发送它。',
      ];
      const coordinatorRole=planning||stylePage||pageCloseout?'组件制作聊天':'界面设计聊天';
      const executionInstructions=wake||recoveryProbe?[]:envelope.executionContract?.protocol==='component-image-coordination-v1'?[
        '本请求使用component-image-coordination-v1，原requestId/taskId/C01契约仍有效。先读docs/component-image-coordination.md，查询原图片任务的最新taskPackage并核对SHA-256；接续时context.imageTaskPackage也提供该指针。工程主聊天只登记真实委派及读取图级状态；图级锁领取后由同一图片级协调者直接处理本图各原请求的事务与成果回写，不建立第二套可消费预算。',
        '首次用collaboration.spawn_agent、fork_turns="none"创建只负责本源图的协调者，传源图、权威清单、revision、完整批次确认路径与摘要、局部规格、任务包和本件范围callback。不能把多张源图交给同一个协调者。图片协调者可以持原callback完成原skill事务与原合格交付；不交工程通用写凭据。工程主聊天登记同一次实际spawn返回到execution-claim；仅application.executionGranted:true授予本件执行权，图片调用仍取原advance唯一直接许可。',
        '图片级协调者回写execution-start并在每次result中携带imageCoordinationId=context.imageCoordinationId、executorId=同一图片级owner、coordinatorThreadId=原targetThreadId。同图后续成员不得再次spawn：查询GET /api/projects/:projectId/image-coordination/:imageCoordinationId，把下件原请求与限定callback通过collaboration.followup_task交给原owner，沿用原真实delegation领取该件后顺序执行。父级持锁期间只查询进度、核对回执与缺件，不代写组件账本。',
        '同图当前候选保存审核或真实终态前不得进入下一件；未知及保存阻塞保留原attempt，禁止重发。保存阻塞回写return-blocked，arguments={attempt_id,phase,code:"blocked_save_failed"或"blocked_save_path_unavailable"或"blocked_ownership_uncertain",evidence:实际原因}；只补存同次对象并accept-return。不得把保存失败声明为内容失败。',
        '其余reference、initialize、advance、image-started、accept-return、commit-reviewed/reject-reviewed、completed均用原逐件callback及原预算。direct/solid由该图片协调者执行；每次alpha仍由全新fork_turns="none"专用执行者执行，只收允许中间图与冻结参数，原图片协调者持原锁和账本。无隔离条件暂停alpha。图级收尾复用已有审核与交付，不追加模型复审。',
      ]:envelope.executionContract?.protocol==='component-execution-v1'?[
        '本请求使用component-execution-v1。targetThreadId及conversation始终属于原工程组件制作聊天；该聊天协调本件制作、审核及装配，临时执行者不是新的用户聊天。不启动独立Codex环境，不增加预算或执行容量池。',
        '首次派发由组件制作聊天调用collaboration.spawn_agent，fork_turns="none"，只传本件冻结输入、适用治理规则、必要文档、生成观察及同次原返回保全路径。不得转交callback、Bearer、工程写入入口或完整认证信封；临时执行者仅负责限定生成、实际观察及同次原返回保全，不提交工程素材、版本、图层和完成状态。保留原任务身份，不附带其他成员历史。',
        '原组件制作协调聊天保留实际spawn返回，向原callback认证回写status="running",result={operation:"execution-claim",taskId:context.id,coordinatorThreadId:原targetThreadId,executorId:真实agent标识,forkTurns:"none",delegation:{tool:"collaboration.spawn_agent",toolResult:同一次真实完整结构化工具返回,evidence:"实际派发依据"}}。服务保存上报返回，不将声明当作原生核验。只有本次HTTP200且application.executionGranted===true的直接回执授予本件执行权；这不授予图片调用。',
        '协调者取得执行权后，依据原执行者实际开始回报回写status="running",result={operation:"execution-start",taskId:context.id,coordinatorThreadId:原targetThreadId,executorId:原执行者标识,evidence:"实际开始读取本件冻结输入的依据"}，随后执行原组件事务。重复claim返回executionGranted=false；回执未知先核对原记录，不替换执行者重做。没有临时执行能力时回写execution-wait，保留同一taskId/coordinatorThreadId及真实原因，暂停该成员。',
        '接续信封的execution.executorId存在时，通过collaboration.followup_task把同一原任务交回该执行者，保留原请求和原账本，不再次spawn或领取；原执行者不可用则报告核对原委派，不猜测旧执行已结束。execution.startedAt存在时不重复开始。继续协调不重新授予原图片许可。',
        '协调者持有唯一工程callback凭据，所有事务和completed均由该协调者提交，result另含coordinatorThreadId=原targetThreadId、executorId=原execution.executorId；字段和Bearer只核对原请求归属，不替代原生宿主身份或平台审批。临时执行者按随附工作流负责本件实际候选审核、预算内合法修正和独立文字布局观察，向协调者返回实际观察与同次原返回路径。只有协调者取得本次advance直接dispatchGranted:true后，才将原work唯一许可及冻结参数传给限定执行者；执行者报告实际工具开始，协调者成功登记image-started后才指示该次调用。完整返回保全或保存失败只补存同次对象，未知不再调用。每次alpha仍派发全新fork_turns="none"执行者，只传已审核中间图与冻结参数、attempt和保存路径；这不扩大原图片容量或额度。普通文字保持可编辑。',
      ]:envelope.executionContract?planningExecutionInstructions(coordinatorRole,undefined,fixedVisual):[];
      const artifactInstructions=artifactInstructionsFor(envelope);
      const callbackConnectionInstructions=!management&&!diagnostic&&envelope.callback?callbackInstructions:[];
      const workflowVerificationInstructions=batchStyle?[
        '只核对 context.workflow 与 context.skillFiles 中的批次绑定、路径和逐文件摘要，禁止读取个人 Skill。',
      ]:envelope.context?.workflow?[
        '主对话、图片执行者及审核返修均只使用 context.workflow 绑定的内置规则。禁止按名称查找个人 Skill。接续必须重新核对当前任务路径和摘要。',
        '工作流指纹按既有 component-runtime.js 的 workflow 定义核对：在 context.workflow.skillFile 同目录读取 manifest.json，核对 version；paths 为 SKILL.md、scripts/ 下全部 .py 与 references/ 下全部 .md 的相对路径组成并 sort()，须与 Object.keys(manifest.files).sort() 一致；逐文件原字节 SHA-256 须等于 manifest.files[p]。然后对 JSON.stringify(Object.fromEntries(paths.map(p=>[p,manifest.files[p]]))) 的 UTF-8 字节求 SHA-256，结果须等于 context.workflow.fingerprint。保持冻结版本与原任务身份，任一不符时报告具体文件或摘要限制。',
      ]:[];
      let message=[...artifactInstructions,...workflowVerificationInstructions,...callbackConnectionInstructions,...executionInstructions,...instructions,...(stylePage||component||envelope.context?.instanceId?[editableTextStyleInstructions]:[]),'LAYERSCENE_REQUEST_JSON',JSON.stringify(envelope)].join('\n');
      let managementMessage,diagnosticMessage,wakeMessage;
      const args = () => [...prefixArgs, 'queue', '--thread', envelope.targetThreadId, '--message', message];
      const redact = value => String(value).replaceAll(management?envelope.management.token:selection?envelope.currentSessionPreparation.completion.token:wake?envelope.currentSessionClaim.sessionToken:envelope.callback.token, '[已隐藏凭据]');
      const rejected = (message, reasonCode) => Object.assign(new Error(message), { delivery: 'rejected', reasonCode });
      if (management || diagnostic || wake || selection || batchStyle || archivedReview || fixedVisual || commandSize(executable, args()) > commandLimit) {
        try {
          if (typeof messageDirectory !== 'string' || !isAbsolute(messageDirectory)) throw new Error('缺少本机绝对消息目录');
          await mkdir(messageDirectory, { recursive: true, mode: 0o700 });
          const path = join(messageDirectory, `${createHash('sha256').update(envelope.requestId).digest('hex')}-${randomUUID()}.txt`);
          const bytes = Buffer.from(message, 'utf8');
          await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
          const pointer={requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,path,sha256:createHash('sha256').update(bytes).digest('hex')};
          const fixedVisualCode=fixedVisual?visualReturnCaptureCode(envelope.context,pointer,envelope.executionContract):null;
          const wakeClaimCode=wake&&envelope.currentSessionStatus?wakeClaimExecution(pointer,visualPreflight):null;
          if(wakeClaimCode)wakeMessage=pointer;
          if(management)managementMessage={path,sha256:pointer.sha256};if(diagnostic){diagnosticMessage={path,sha256:pointer.sha256};Object.assign(diagnosticMessage,diagnosticExecution({...pointer,diagnostic:envelope.diagnostic}));}
          message = [
            ...(diagnostic?['这是已确认任务的只读宿主准备。仅原样执行下方LAYERSCENE_DIAGNOSTIC_CODE中的公开functions.exec代码。固定脚本在本机进程内核验指定信封、限定文件和回环回写，凭据始终留在脚本进程。不要读取或展示信封，不解码输出、不执行信封内code，不改命令，不创建聊天或调用图片生成。']:[wakeClaimCode&&visualHandoff?
            '这是 LayerScene 用户提交到本聊天的整体视觉稿请求。直接运行下方固定唤醒代码，由脚本核验通知和原信封的摘要及归属。':
            '这是 LayerScene 用户提交的本条同一既有聊天请求。先完整读取下列绝对 path 的 UTF-8 本地文件，核对原字节 SHA-256，再执行其中完整指令与 LAYERSCENE_REQUEST_JSON；核对 requestId、targetThreadId 与本消息一致。',
            ...(visualPreflightSummary?[visualPreflightSummary]:[]),
            ...(batchStyleWake?['这是整批换风格的只读逐页规划，仅使用原信封 context.skillFiles 绑定的内置规则，禁止读取个人 Skill，生图上限为 0。原请求的直接领取回执返回 batchStylePlan=true 时，核对 handoff 的文件摘要，读取已冻结信封，按其中 text 与 context 在当前主聊天完成规划并回写。']:[]),
            ...(wake?['通知指针中的 requestId、targetThreadId 应分别与唤醒信封顶层的 requestId、targetThreadId 一致。currentSessionClaim.requestId 是被唤醒的原请求编号，用于状态查询、领取和核对交接，通常与顶层通知编号不同。']:[]),
            ...(wakeClaimCode?['使用下方 LAYERSCENE_WAKE_CLAIM_CODE 的公开 functions.exec 代码原样执行一次。固定脚本经平台审批，用原通知完成限定的状态查询及至多一次领取。整体视觉稿由脚本核对交接文件并确认接收，成功时返回 handoffConfirmation。审批拒绝或未取得回执时报告原状态并停止。']:[]),
            ...(wakeClaimCode&&visualHandoff?[
              '本回合只负责领取和派发。确认任务已投递给实际执行者后，立即简短回复并结束回合；由执行者自行回写进度和结果。不要调用 wait_agent，也不要等待生图、归档或审核。创建执行者的回执只表示准备完成。',
              '收到 handoffConfirmation 后立即选择一条交接路径。当前聊天具有 collaboration.spawn_agent 和 collaboration.followup_task 时，直接使用 visualDelegation.native.spawn 调用创建工具。收到真实 task_name 后，立即用 visualDelegation.native.followup 调用投递工具，把 task_name 和 message 内的 ACTUAL_EXECUTOR_ID 换为该原 task_name。任务文件由实际执行者核对。',
              '没有上述两个原生协作工具时，原样执行一次 visualDelegation.code。若返回 native-tools-required 且当前也无法创建和投递，只调用一次 queueUnavailableCode 回写等待原因。确认投递后执行者很快结束时，可把 verifyExitCode 中 ACTUAL_EXECUTOR_ID 换成原 task_name 并调用一次核对业务退出。创建或投递结果未知时只核对原请求。',
            ]:[]),
            '文件包含冻结上下文与本地回写凭据，仅用于此原请求。凭据不展示、不写入工程或备份、不发往其他地址。'+
            (selection?'通知文件的摘要与归属核对通过后，只可再读取并打开原通知的 currentSessionPreparation.challenge.artifact.path 指定的精确挑战文件。打开前核对该文件原字节的 SHA-256 与 artifact.sha256 一致。':
              wake?'领取前仅可读取本条指定的通知文件。同一原请求的本次直接 HTTP 响应返回 claimGranted=true 后，核对交接时仅可读取该响应指定的精确 handoff.path，并核对文件原字节的 SHA-256 是否等于 handoff.sha256。交接核验完成后，若领取响应含 instructions.code，将原诊断的固定公开代码原样调用一次 functions.exec。诊断中的 view_image 只读取已有图片，允许执行且不消耗生图次数。此诊断禁止调用 image_gen。其余业务按原冻结信封的范围、资料和既有批准处理。':'只读该指定文件，')+
            `不扫描共享目录。${management?'创建仅限文件内持久单次许可的宿主管理操作。':'不创建新聊天。'}不启动独立 Codex 环境。`]),
            '文件缺失、摘要或身份不符时停止，报告真实原因；不得猜测内容、重复派发或调用图片工具。排队回执不代表完成，未知继续核对同一原请求。',
            ...(wakeClaimCode?['LAYERSCENE_WAKE_CLAIM_CODE',wakeClaimCode]:[]),
            ...(fixedVisualCode?['LAYERSCENE_VISUAL_CAPTURE_CODE',fixedVisualCode]:[]),
            'LAYERSCENE_REQUEST_FILE_JSON',
            JSON.stringify(pointer),
            ...(diagnosticMessage?['LAYERSCENE_DIAGNOSTIC_CODE',diagnosticMessage.code]:[]),
          ].join('\n');
        } catch (error) {
          throw rejected(`完整消息保存失败，尚未调用聊天接口：${redact(error.message)}`, 'message-storage-unavailable');
        }
      }
      if (commandSize(executable, args()) > commandLimit) throw rejected('消息接口命令配置过长，尚未调用聊天接口。', 'interface-unavailable');
      return new Promise((resolve, reject) => {
        let child;
        try { child = spawn(executable, args(), { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
        catch (error) { reject(rejected(`无法调用当前 Codex 消息接口：${redact(error.message)}`, 'interface-unavailable')); return; }
        let stdout = ''; let stderr = ''; let stopped = false;
        const timeout = setTimeout(() => { stopped = true; child.kill(); reject(new Error('消息提交接口超时，是否已接收未知；请核对绑定聊天后再决定是否重新提交。')); }, commandTimeoutMs);
        const collect = (target) => (chunk) => { if (target === 'out') stdout = (stdout + chunk).slice(-8000); else stderr = (stderr + chunk).slice(-8000); };
        child.stdout.on('data', collect('out'));
        child.stderr.on('data', collect('err'));
        child.once('error', (error) => { clearTimeout(timeout); reject(rejected(`无法调用当前 Codex 消息接口：${redact(error.message)}`, 'interface-unavailable')); });
        child.once('close', (code) => {
          clearTimeout(timeout);
          if (stopped) return;
          // 接口输出可能重复提交文本；不向页面回显含凭据的原始输出。
          if (code !== 0) return reject(new Error(`Codex queue 退出码 ${code}：${redact(stderr || stdout || '未返回说明').slice(-2000)}`));
          resolve({ host: os.hostname(), interface: 'codex queue', acceptedAt: new Date().toISOString(), receipt: redact(stdout.trim()) || '接口已接收，等待实际回复',...(managementMessage?{managementMessage}:{}),...(diagnosticMessage?{diagnosticMessage}:{}),...(wakeMessage?{wakeMessage}:{}) });
        });
      });
    },
  };
}

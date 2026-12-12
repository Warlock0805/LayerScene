import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { awaitingComponentHandoffStart, directHandoffKind } from './direct-handoff.js';

const secret = () => randomBytes(32).toString('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const bad = (status, message) => Object.assign(new Error(message), { status });
const nonempty = (v, max = 12000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const directHandoffInitialMs = 120000;
const directHandoffStartMs = 480000;
const visualReturnWaitMs = 15 * 60 * 1000;
const visualReviewWaitMs = 3 * 60 * 1000;
const preDispatchRejections=new WeakMap();
export function preDispatchRejection(error){const value=error&&typeof error==='object'?preDispatchRejections.get(error):null;return value?structuredClone(value):null;}

async function body(req, maxBytes = 32768) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw bad(415, '请使用 JSON 提交。');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw bad(413, '提交内容过长。');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('object required');
    return value;
  } catch { throw bad(400, '提交内容格式不正确。'); }
}

export function createBridge({ threadId, resolveTarget, transport, timeoutMs = 120000, apiPrefix = '/api', maxBodyBytes = 32768, prepareRequest, resumePreparedRequest, verifyPreparedRequest, directHandoffTiming, completeRequest, progressRequest, terminalProgressRequest, terminalProgressOperation = 'accept-return', onRecordChange, lookupRequest, saveRequest, restoreRequest, beginMutation, runRecordUpdate, serializeSubmissions = false } = {}) {
  if (!resolveTarget&&!/^[0-9a-f-]{36}$/i.test(threadId ?? '')) throw new Error('需要绑定现有聊天 UUID。');
  const validTarget=record=>resolveTarget?/^[0-9a-f-]{36}$/i.test(record?.targetThreadId??''):record?.targetThreadId===threadId;
  const matchingInput=(record,input)=>validTarget(record)&&(!resolveTarget||input.targetThreadId==null||input.targetThreadId===record.targetThreadId)&&record.text===input.text&&isDeepStrictEqual(record.inputContext,input.context);
  const sessionToken = secret();
  const requests = new Map();
  const restoring = new Map();
  const restoredRequests = new Set();
  const continuing = new Map();
  const coordinationTransactions = new Map();
  const timers = new Set();
  let origin;
  const view = ({ token, tokenDigest, tokenDigests, timer, processing, persisting, retrying, acknowledging, acknowledgementMirrorPending, ...value }) => value;
  const replayView = record => {
    const value=view(record),application=value.application;
    if((record.context?.kind==='visual-draft'||directHandoffKind(record)==='component'&&record.responseWait?.directHandoff)&&(application?.executionGranted||application?.dispatchGranted))
      return {...value,application:{...application,...(application.executionGranted?{executionGranted:false}:{}),...(application.dispatchGranted?{dispatchGranted:false}:{})}};
    return value;
  };
  const requestView=record=>record.context?.kind==='visual-draft'?replayView(record):view(record);
  const digest = (token) => createHash('sha256').update(token).digest('hex');
  const credentials = (saved) => {
    if (!/^[a-f0-9]{64}$/i.test(saved.tokenDigest ?? '') || (saved.tokenDigests !== undefined && (!Array.isArray(saved.tokenDigests) || saved.tokenDigests.some((value) => typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value))))) throw bad(409, '原请求认证记录不完整，请核对原请求。');
    return { tokenDigest: saved.tokenDigest.toLowerCase(), tokenDigests: [...new Set((saved.tokenDigests ?? []).map((value) => value.toLowerCase()))] };
  };
  async function loadRequest(id) {
    if (requests.has(id)) return requests.get(id);
    if (!restoreRequest || !/^[a-zA-Z0-9_-]{1,100}$/.test(id ?? '')) return undefined;
    if (!restoring.has(id)) restoring.set(id, Promise.resolve().then(() => restoreRequest(id)).then((saved) => {
      if (!saved) return undefined;
      if (saved.record?.requestId !== id) throw bad(409, '原请求认证记录不完整，请核对原请求。');
      const record = { ...view(saved.record), ...credentials(saved) };
      if (!requests.has(id)){
        requests.set(id, record);restoredRequests.add(id);
        if ((record.responseWait?.directHandoff||trackedArchiveWait(record))&&record.responseWait?.status==='waiting') scheduleResponseWait(record);
      }
      return requests.get(id);
    }).finally(() => restoring.delete(id)));
    return restoring.get(id);
  }
  async function proveUnsent(input,error){
    const proof=preDispatchRejection(error),id=input.requestId;
    if(!proof||proof.requestId!==id||proof.inputSha256!==digest(JSON.stringify({text:input.text,context:input.context})))return null;
    if(await loadRequest(id)||await lookupRequest?.(id)||requests.has(id))return null;
    return proof;
  }
  const queueReason = (value) => ['busy', 'not-loaded'].includes(value) ? value : 'unverified';
  const terminal = (r) => ['completed', 'failed', 'closed'].includes(r.status);
  const updateRecord = (record, update, options) => runRecordUpdate ? runRecordUpdate(record, update, options) : update();
  function clearResponseTimer(record) {
    clearTimeout(record.timer);
    timers.delete(record.timer);
  }
  function scheduleResponseWait(record) {
    clearResponseTimer(record);
    if (terminal(record) || record.responseWait.status !== 'waiting') return;
    const wait=record.responseWait,remaining = Date.parse(wait.expiresAt) - Date.now();
    if (!(remaining > 0)) return expireResponseWait(record);
    record.timer = setTimeout(() => expireResponseWait(record,wait), remaining);
    timers.add(record.timer);
    record.timer.unref();
  }
  function expireResponseWait(record,wait=record.responseWait) {
    if(record.responseWait!==wait)return;
    clearResponseTimer(record);
    if(awaitingComponentHandoffStart(record)&&record.processing){
      return record.processing.catch(()=>{}).then(()=>scheduleResponseWait(record));
    }
    return updateRecord(record, () => {
      if (terminal(record) || record.responseWait!==wait || wait?.status !== 'waiting') return;
      if(Date.now()<Date.parse(wait.expiresAt)){scheduleResponseWait(record);return;}
      const error = record.responseWait.phase==='visual-review'?'原图已保存，未在时限内收到独立审核。可以查看原图或修订。':
        record.responseWait.phase==='visual-return'?'已授予本次生图许可，但未在时限内收到结果。可核对原请求或打开原聊天，原图迟到仍会保存。':
        record.responseWait.phase==='visual-dispatch'?'执行者未在时限内领取生图许可，生图尚未开始。':record.responseWait.handoffReceived
        ? '主聊天已接收原冻结信封，等待实际开始超时，原请求待核对。'
        : record.directHandoffTiming&&record.responseWait.directHandoff
        ? '主聊天未在签收时限内确认接收，生图尚未开始。批次已暂停，可核对原请求。'
        : '等待聊天初始响应超时，结果待核实；原请求仍可接收核对后的回复，请勿重新派发。';
      finish(record, 'unknown', { reasonCode:'response-timeout',responseWait:{...record.responseWait,status:'expired',expiredAt:new Date().toISOString()},error });
      return record.persisting;
    }, { background: true });
  }
  function trackedArchiveWait(record){return ['visual-draft','archived-visual-review'].includes(record?.context?.kind);}
  function settleVisualWait(record){
    if(trackedArchiveWait(record)&&record.responseWait?.status==='waiting'&&Date.now()>=Date.parse(record.responseWait.expiresAt))
      return expireResponseWait(record);
  }
  function startVisualWait(record,phase,ms,startedAt=Date.now()){
    record.responseWait={...record.responseWait,phase,status:'waiting',expiresAt:new Date(startedAt+ms).toISOString()};
    scheduleResponseWait(record);
  }
  function finish(r, status, patch = {}) {
    if(terminal(r))return;
    if(r.context?.kind==='archived-visual-review'&&(requests.get(r.requestId)!==r||status==='failed'&&r.pendingReturn))return;
    const reviewed=patch.application?.unknownReconciled,unknownReconciled=reviewed&&!r.reconciledUnknown?.appliedAt&&reviewed.reviewOperationId===r.reconciledUnknown?.reviewOperationId&&reviewed.attemptId===r.reconciledUnknown?.attemptId;
    const firstExecutionStart=patch.application?.status==='execution-started'&&r.lastConfirmedStatus!=='running';
    const firstVisualArchive=r.context?.kind==='visual-draft'&&patch.application?.status==='awaiting-canvas-review'&&r.responseWait?.phase!=='visual-review';
    if(firstVisualArchive)startVisualWait(r,'visual-review',visualReviewWaitMs);
    const expiredVisual=r.context?.kind==='visual-draft'&&r.responseWait?.status==='expired';
    if((expiredVisual||r.recoveryRestriction?.scope==='candidate-review'&&!r.recoveryRestriction.releasedAt||r.executionContract&&r.status==='unknown'&&!firstExecutionStart&&!patch.application?.dispatchGranted&&!firstVisualArchive&&!unknownReconciled)&&['running','queued'].includes(status)){
      status='unknown';patch={...patch};delete patch.reasonCode;delete patch.error;
    }
    if(status==='unknown'&&r.status==='unknown'&&patch.application?.requestStatus==='unknown'&&patch.reasonCode===null){patch={...patch};delete patch.reasonCode;}
    if(unknownReconciled)r.reconciledUnknown.appliedAt=new Date().toISOString();
    restoredRequests.delete(r.requestId);
    Object.assign(r, patch, { status, revision: r.revision + 1, updatedAt: new Date().toISOString() });
    if(status==='queued')r.queuedAt??=r.updatedAt;
    if(r.executionContract&&['completed','failed'].includes(status)&&r.execution?.reservedAt&&!r.execution.endedAt){r.execution.endedAt=r.updatedAt;r.execution.state=status;r.execution.endEvidence=structuredClone(r.source??{error:r.error});}
    if(firstVisualArchive&&r.execution?.reservedAt&&!r.execution.endedAt){
      r.execution.endedAt=r.updatedAt;r.execution.state='completed';r.execution.endEvidence=structuredClone(r.source);
    }
    if (status !== 'unknown') { r.lastConfirmedStatus = status; r.error = patch.error ?? null; }
    if (terminal(r)) clearResponseTimer(r);
    if (saveRequest || onRecordChange) {
      const snapshot = structuredClone(view(r));
      delete snapshot.persistenceError;
      r.persisting = Promise.resolve(r.persisting).then(async () => {
        if (saveRequest) await saveRequest(snapshot);
        if (onRecordChange) await onRecordChange(snapshot);
        delete r.persistenceError;
      }).catch(() => { r.persistenceError = '请求记录保存失败，请保留当前页面并检查工程目录权限。'; });
    }
  }
  async function processProgress(record, event) {
    const application = await progressRequest(record, event);
    if(event.result?.operation==='execution-start'&&application?.status==='execution-started'&&record.execution?.startedAt&&record.execution.executorId===event.result.executorId){
      if(record.context?.kind==='visual-draft'){
        if(!record.responseWait?.phase){
          record.responseWait={...record.responseWait,acknowledgedAt:record.execution.startedAt,evidence:'authenticated-execution-start'};
          startVisualWait(record,'visual-dispatch',timeoutMs,Date.parse(record.execution.startedAt));
        }
      }else{
        clearResponseTimer(record);
        record.responseWait={...record.responseWait,status:'acknowledged',acknowledgedAt:record.execution.startedAt,evidence:'authenticated-execution-start'};
      }
    }
    return application;
  }
  function persistCallback(record, event, application) {
    if(record.context?.kind==='visual-draft'){
      if(['executor-handoff-failed','batch-style-basis-changed'].includes(application?.status)){
        finish(record,'failed',{application,reasonCode:application.status,error:application.message});
        return record.persisting;
      }
      if(application?.status==='image-return-unconfirmed'){
        clearResponseTimer(record);
        finish(record,'unknown',{application,reasonCode:'image-return-unconfirmed',error:application.message,
          responseWait:{...record.responseWait,status:'uncertain'}});
        return record.persisting;
      }
      if(application?.dispatchGranted)startVisualWait(record,'visual-return',visualReturnWaitMs);
      if(record.responseWait?.status==='expired'&&['queued','running'].includes(event.status)){
        if(application)finish(record,'unknown',{application});
        return record.persisting;
      }
    }
    finish(record, application?.requestStatus??event.status, event.status === 'completed' ? { response: event.response, source: event.source, reasonCode: null, ...(event.result === undefined ? {} : { result: event.result }), ...(application === undefined ? {} : { application }) } : ['failed','unknown'].includes(event.status) ? { error: event.error, reasonCode: event.status==='failed'?'execution-failed':'execution-unknown' } : { reasonCode: event.status === 'queued' ? queueReason(event.reasonCode) : null, ...(application === undefined ? {} : { application }) });
    return record.persisting;
  }
  const submissionLocks=new Map();
  async function submit(input) {
    if(!serializeSubmissions||!input?.requestId)return submitRequest(input);
    const id=input.requestId,prior=submissionLocks.get(id)??Promise.resolve();
    const next=prior.catch(()=>{}).then(()=>submitRequest(input));
    submissionLocks.set(id,next);
    try{return await next;}finally{if(submissionLocks.get(id)===next)submissionLocks.delete(id);}
  }
  async function submitRequest(input) {
    if (!input || (!resolveTarget&&input.targetThreadId !== threadId)) throw bad(409, '提交目标与绑定聊天不匹配。');
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(input.requestId ?? '') || !nonempty(input.text)) throw bad(400, '请填写有效的请求标识和文字。');
    const prior = await loadRequest(input.requestId);
    const replacingArchivedReview=prior?.context?.kind==='archived-visual-review';
    if (prior) {
      if (!matchingInput(prior,input)) throw bad(409, '此请求标识已经用于其他内容或目标。');
      if (prior.persisting) await prior.persisting;
      if (saveRequest && prior.persistenceError) throw bad(503, prior.persistenceError);
      if(!resumePreparedRequest||!await resumePreparedRequest(view(prior),{...input,targetThreadId:prior.targetThreadId}))return requestView(prior);
      if(!replacingArchivedReview)requests.delete(prior.requestId);
    }
    let target,prepared,phase='resolve-target';
    try{
      target=resolveTarget?await resolveTarget(input):{targetThreadId:threadId};
      if(!validTarget(target)||(resolveTarget&&input.targetThreadId!=null&&input.targetThreadId!==target.targetThreadId))throw bad(409,'提交目标与工程聊天不匹配。');
      phase='prepare-request';prepared=prepareRequest?await prepareRequest({...input,targetThreadId:target.targetThreadId}):{};
      phase='verify-prepared-request';if(verifyPreparedRequest)Object.assign(prepared,await verifyPreparedRequest({input,prepared,target}));
    }catch(thrown){
      const error=thrown&&typeof thrown==='object'?thrown:new Error(String(thrown));
      preDispatchRejections.set(error,{protocol:'bridge-pre-dispatch-rejection-v1',requestId:input.requestId,inputSha256:digest(JSON.stringify({text:input.text,context:input.context})),phase,rejectedAt:new Date().toISOString()});throw error;
    }
    const concurrent = requests.get(input.requestId);
    if (concurrent&&(!replacingArchivedReview||concurrent!==prior)) {
      if (!matchingInput(concurrent,input)) throw bad(409, '此请求标识已经用于其他内容或目标。');
      if (concurrent.persisting) await concurrent.persisting;
      if (saveRequest && concurrent.persistenceError) throw bad(503, concurrent.persistenceError);
      return requestView(concurrent);
    }
    if(replacingArchivedReview&&(prior.processing||prior.pendingReturn||!['failed','unknown'].includes(prior.status)))return requestView(prior);
    const now = new Date().toISOString();
    const record = { ...(prior?view(prior):{}), requestId: input.requestId, ...target, text: input.text, status: 'submitting', revision: prior?prior.revision+1:1, lastConfirmedStatus: 'submitting', response: null, error: null, createdAt: prior?.createdAt??now, updatedAt: now, token: secret() };
    Object.assign(record, prepared, input.context === undefined ? {} : { inputContext: input.context });
    const timing=directHandoffTiming?.(record);
    if(timing)record.directHandoffTiming=timing;
    if(record.context?.kind==='archived-visual-review')record.responseWait={status:'waiting',expiresAt:new Date(Date.now()+timeoutMs).toISOString()};
    const handoffExpiresAt=Date.parse(record.createdAt)+(record.directHandoffTiming?.receiveMs??directHandoffInitialMs);
    if(replacingArchivedReview)clearResponseTimer(prior);
    requests.set(record.requestId, record);
    if (saveRequest) {
      record.persisting = Promise.resolve(replacingArchivedReview?prior.persisting:undefined)
       .then(() => saveRequest(structuredClone(view(record)), record.token));
      try { await record.persisting; }
      catch { requests.delete(record.requestId); throw bad(503, '请求记录保存失败，尚未提交至聊天。'); }
    }
    if (onRecordChange) await onRecordChange(view(record));
    if(record.context?.kind!=='archived-visual-review')record.responseWait={status:'waiting',expiresAt:new Date(Date.now()+timeoutMs).toISOString()};
    scheduleResponseWait(record);
    Promise.resolve().then(() => {
      if (!transport) throw Object.assign(new Error('当前宿主尚未配置可用的聊天消息通道。'), { delivery: 'rejected', reasonCode: 'not-configured' });
      return transport.submit({ requestId: record.requestId, targetThreadId: record.targetThreadId, ...(record.conversation?{conversation:record.conversation}:{}), ...(record.executionContract?{executionContract:record.executionContract}:{}), text: record.text, ...(record.context ? { context: record.context } : {}), callback: { url: `${origin}${apiPrefix}/callback/${record.requestId}`, token: record.token } },
        {handoffExpiresAt});
    }).then((receipt) => updateRecord(record, () => {
      const directHandoff = receipt?.delivery === 'direct' && receipt.handoffAcknowledgement === true;
      if (directHandoff) {
        const expiresAt = new Date(handoffExpiresAt).toISOString();
        record.responseWait = {...record.responseWait, directHandoff:true, expiresAt };
      }
      if (record.status === 'submitting') finish(record, 'queued', { receipt, reasonCode: queueReason(receipt?.reasonCode) });
      else if (record.status === 'unknown' && record.lastConfirmedStatus === 'submitting') finish(record, 'unknown', { receipt, lastConfirmedStatus: 'queued', reasonCode: record.reasonCode==='response-timeout'?'response-timeout':queueReason(receipt?.reasonCode) });
      if (directHandoff) scheduleResponseWait(record);
      return record.persisting;
    }, { background: true })).catch((error) => updateRecord(record, () => {
      if (record.lastConfirmedStatus === 'submitting') finish(record, error.delivery === 'rejected' ? 'failed' : 'unknown', { reasonCode: error.reasonCode ?? 'delivery-unknown', error: `提交结果${error.delivery === 'rejected' ? '未接收' : '待核实'}：${error.message}` });
      return record.persisting;
    }, { background: true }));
    return view(record);
  }
  async function acknowledgeDirectHandoff(envelope, { sessionId, sha256 }, verify) {
    const record = await loadRequest(envelope.requestId);
    const kind = record && directHandoffKind(record);
    const scope = kind === 'visual' ? '原整体视觉稿' : '原单件组件制作';
    const exactContext = kind === 'visual'
      ? record.context.requestDigest === envelope.context?.requestDigest && record.context.attemptId === envelope.context?.attemptId
      : kind === 'component' && isDeepStrictEqual(JSON.parse(JSON.stringify(record.context)), envelope.context);
    if (!record || !validTarget(record) || record.targetThreadId !== envelope.targetThreadId ||
        !kind || directHandoffKind(envelope) !== kind || !exactContext ||
        !record.conversation || !isDeepStrictEqual(JSON.parse(JSON.stringify(record.conversation)), envelope.conversation) ||
        !(same(envelope.callback.token, record.token) || same(digest(envelope.callback.token), record.tokenDigest)))
      throw bad(409, `接收回执与${scope}不匹配。`);
    if (record.persisting) await record.persisting;
    if (record.persistenceError) throw bad(503, record.persistenceError);
    const repairMirror = verify(record);
    const responseWait = record.responseWait, previous = responseWait?.handoffReceived;
    if (previous && (previous.sessionId !== sessionId || previous.sha256 !== sha256))
      throw bad(409, '原接收回执范围不匹配。');
    const now = Date.now(), submittedAt = Date.parse(record.createdAt);
    const receiveDeadline=submittedAt+(record.directHandoffTiming?.receiveMs??directHandoffInitialMs);
    if (record.status !== 'queued' || record.processing || record.execution?.startedAt ||
        !responseWait?.directHandoff || responseWait.status !== 'waiting' ||
        !(now < Date.parse(responseWait.expiresAt)) || !previous && !(now < receiveDeadline))
      throw bad(409, `${scope}已超出接收确认窗口，请核对原请求。`);

    const receivedAt = previous?.receivedAt ?? new Date(now).toISOString();
    const startWindowBase=record.directHandoffTiming?.startAfterReceipt?now:submittedAt;
    const expiresAt = previous ? responseWait.expiresAt : new Date(startWindowBase + directHandoffStartMs).toISOString();
    if (previous && !repairMirror && !record.acknowledgementMirrorPending) return { receivedAt, expiresAt };
    const patch = previous ? {} : {
      responseWait:{...responseWait,expiresAt,handoffReceived:{sessionId,sha256,receivedAt}},
      revision:record.revision+1,
      updatedAt:receivedAt,
    };
    const snapshot = structuredClone({...view(record),...patch});
    clearResponseTimer(record);
    record.acknowledging = Promise.resolve().then(async () => {
      if (!previous) {
        try { await saveRequest(snapshot); }
        catch { throw bad(503, '接收回执保存失败，请核对原请求。'); }
        Object.assign(record, patch);
      }
      if (onRecordChange) {
        record.acknowledgementMirrorPending = true;
        await onRecordChange(snapshot);
        delete record.acknowledgementMirrorPending;
      }
      return { receivedAt, expiresAt };
    }).finally(() => {
      delete record.acknowledging;
      scheduleResponseWait(record);
    });
    return record.acknowledging;
  }
  async function closeAnalysis(requestId, { projectId, operationId, confirmed } = {}) {
    if (confirmed !== true || !/^[\w-]{1,100}$/.test(operationId ?? '')) throw bad(400, '请明确确认结束此次分析等待。');
    const record = await loadRequest(requestId);
    if (!record || record.context?.projectId !== projectId || record.context?.kind !== 'reference-analysis') throw bad(409, '此请求不属于当前工程的组件分析。');
    if (record.processing) await record.processing;
    if (record.status === 'closed') {
      // 认证记录可能已保存而工程镜像保存受阻；重开后的确认仍只补存同一终态。
      finishClosedPersistence(record);
    } else {
      if (record.status !== 'unknown') throw bad(409, '仅结果待核对的组件分析可结束等待；排队或执行中的任务请先核对。');
      finish(record, 'closed', { error: record.error, closure: { operationId, actor: 'user', previousStatus: record.status, lastConfirmedStatus: record.lastConfirmedStatus, at: new Date().toISOString(), message: '已结束此次分析等待，历史记录保留；这不表示宿主执行已取消。' } });
    }
    if (record.persisting) await record.persisting;
    if (record.persistenceError) {
      // 同一操作重试只保存相同终态，不重新派发或恢复等待。
      finishClosedPersistence(record);
      await record.persisting;
      if (record.persistenceError) throw bad(503, record.persistenceError);
    }
    return view(record);
  }
  function finishClosedPersistence(record) {
    const snapshot = structuredClone(view(record)); delete snapshot.persistenceError;
    record.persisting = Promise.resolve(record.persisting).then(async () => {
      if (saveRequest) await saveRequest(snapshot);
      if (onRecordChange) await onRecordChange(snapshot);
      delete record.persistenceError;
    }).catch(() => { record.persistenceError = '结束等待的记录保存失败，请用同一操作重试。'; });
  }
  async function restoreCoordination(requestId, { record: supplied, evidence } = {}) {
    if (!nonempty(evidence, 4000)) throw bad(400, '恢复协调需要核对原聊天与原账本的实际证据。');
    if (!saveRequest) throw bad(409, '当前消息桥尚未配置持久化认证记录。');
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId ?? '')) throw bad(400, '原请求标识不正确。');
    const stored = requests.get(requestId) ?? (await restoreRequest?.(requestId))?.record;
    const original = stored ?? supplied;
    if (!original || original.requestId !== requestId || !validTarget(original) || !nonempty(original.text)) throw bad(409, '恢复记录与原请求或绑定聊天不匹配。');
    if (original.processing) await original.processing;
    if (original.persisting) await original.persisting;
    const now = new Date().toISOString();
    const token = original.token ?? secret();
    const record = { ...structuredClone(view(original)), revision: (original.revision ?? 0) + 1, updatedAt: now, coordinationRecovery: { evidence, restoredAt: now } };
    delete record.persistenceError;
    let authentication;
    try {
      await saveRequest(record, token);
      const saved = await restoreRequest?.(requestId);
      if (saved && (saved.record?.requestId !== requestId || saved.record.targetThreadId !== original.targetThreadId)) throw bad(409, '恢复认证记录与原请求不匹配。');
      authentication = saved ? credentials(saved) : { tokenDigest: digest(token), tokenDigests: [...new Set([...(original.tokenDigests ?? []), original.tokenDigest, original.token ? digest(original.token) : undefined].filter(Boolean))] };
      if (onRecordChange) await onRecordChange(record, { coordinationOnly: true });
    } catch { throw bad(503, '恢复协调记录保存失败，请检查工程目录权限。'); }
    clearTimeout(original.timer);
    timers.delete(original.timer);
    requests.set(requestId, { ...record, token, ...authentication });
    return { request: view(record), callback: { url: `${origin}${apiPrefix}/callback/${requestId}`, token }, dispatchGranted: false };
  }
  async function continueCoordination(requestId, options = {}) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(requestId ?? '')) throw bad(400, '原请求标识不正确。');
    const production = options.mode === 'production';
    const deliveryField = production ? 'productionDelivery' : 'coordinationDelivery';
    const historyField = production ? 'productionDeliveries' : 'coordinationDeliveries';
    const suppliedCheckpoint = options.record?.coordinationContext?.checkpoint;
    if (suppliedCheckpoint !== undefined && (typeof suppliedCheckpoint !== 'string' || !/^[a-f0-9]{64}$/i.test(suppliedCheckpoint))) throw bad(409, '继续操作需要有效的原权威检查点。');
    const checkpoint = suppliedCheckpoint?.toLowerCase() ?? 'legacy';
    const continuingKey = `${requestId}:${production ? 'production' : 'coordination'}:${checkpoint}`;
    if (continuing.has(continuingKey)) return continuing.get(continuingKey);
    const operation = Promise.resolve(coordinationTransactions.get(requestId)).catch(() => {}).then(async () => {
      const existing = requests.get(requestId) ?? (await restoreRequest?.(requestId))?.record ?? options.record;
      if (!existing || existing.requestId !== requestId || !validTarget(existing)) throw bad(409, '继续协调与原请求或绑定聊天不匹配。');
      const selectedDelivery = (record) => record[historyField]?.[checkpoint] ?? ((record[deliveryField]?.checkpoint ?? 'legacy') === checkpoint ? record[deliveryField] : undefined);
      const result = (record) => ({ request: view(record), coordination: selectedDelivery(record), dispatchGranted: false });
      if (selectedDelivery(existing)) {
        if (existing.persisting) await existing.persisting;
        if (existing.persistenceError) throw bad(503, existing.persistenceError);
        return result(existing);
      }
      const suppliedContext = options.record?.coordinationContext;
      const context = suppliedContext ?? existing.coordinationContext ?? { projectId: existing.context?.projectId, taskId: existing.context?.id ?? existing.context?.taskId, requestId, attemptId: existing.context?.attemptId ?? existing.attemptId ?? null };
      if (context.requestId !== requestId || context.taskId !== (existing.context?.id ?? existing.context?.taskId) || (existing.context?.projectId !== undefined && context.projectId !== existing.context.projectId) || (suppliedContext && (options.record.requestId !== requestId || options.record.targetThreadId !== existing.targetThreadId))) throw bad(409, '继续协调的核对索引与原任务不匹配。');
      if (production && context.canContinue !== true) throw bad(409, '原任务尚未通过服务端制作接续核对。');
      const restored = await restoreCoordination(requestId, options);
      const record = requests.get(requestId);
      record.coordinationContext = structuredClone(context);
      const now = new Date().toISOString();
      const id = `${requestId.slice(0, 45)}-${production ? 'continue' : 'resume'}-${digest(continuingKey).slice(0, 32)}`;
      const persistDelivery = async (delivery) => {
        if (record.persisting) await record.persisting;
        const history = { ...(record[historyField] ?? {}) };
        const priorAlias = record[deliveryField];
        if (priorAlias && !history[priorAlias.checkpoint ?? 'legacy']) history[priorAlias.checkpoint ?? 'legacy'] = priorAlias;
        Object.assign(record, { [deliveryField]: delivery, [historyField]: { ...history, [checkpoint]: delivery }, revision: record.revision + 1, updatedAt: new Date().toISOString() });
        const snapshot = structuredClone(view(record));
        delete snapshot.persistenceError;
        record.persisting = Promise.resolve().then(async () => {
          await saveRequest(snapshot);
          if (onRecordChange) await onRecordChange(snapshot, { coordinationOnly: true });
          delete record.persistenceError;
        }).catch(() => { record.persistenceError = '继续协调记录保存失败，请检查工程目录权限。'; });
        await record.persisting;
        if (record.persistenceError) throw bad(503, record.persistenceError);
      };
      await persistDelivery({ id, checkpoint, status: 'submitting', createdAt: now, updatedAt: now });
      let delivery;
      try {
        if (!transport) throw Object.assign(new Error('消息通道尚未配置'), { delivery: 'rejected' });
        const text = production ? `仅在原批准/剩余额度内接续同一任务；原callback唯一直接dispatchGranted=true才可image_gen；取得该许可后、实际image_gen调用前须回写image-started，arguments包含attempt_id、原ready.executor及实际开始依据evidence，成功后只用原许可调用一次；排队等待后以新operationId领取原许可；未知旧attempt禁重发；不得新initialize覆盖原契约。原请求：${requestId}。原核对证据：${options.evidence}` : `仅继续原任务协调；不得重派原attempt、不得调用图片工具，先核对原账本和候选；后续新许可只能原advance安全门禁单独授予。原请求：${requestId}。原核对证据：${options.evidence}`;
        const receipt = await transport.submit({ requestId: id, targetThreadId: record.targetThreadId, ...(record.conversation?{conversation:record.conversation}:{}), ...(['component-execution-v1','component-image-coordination-v1'].includes(record.executionContract?.protocol)?{executionContract:record.executionContract,execution:record.execution}:{}), text, context: { ...context, kind: production ? 'component-generation-continue' : 'component-generation-resume', originalRequestId: requestId, evidence: options.evidence }, callback: restored.callback });
        const safeReceiptValue = (value) => typeof value === 'string' && !value.includes(restored.callback.token) && !value.includes(restored.callback.url) && !/\bBearer\b/i.test(value);
        const publicReceipt = receipt && typeof receipt === 'object' ? Object.fromEntries(['receipt', 'host', 'interface'].filter((key) => safeReceiptValue(receipt[key])).map((key) => [key, receipt[key]])) : safeReceiptValue(receipt) ? receipt : undefined;
        delivery = { ...record[deliveryField], status: 'queued', ...(publicReceipt === undefined ? {} : { receipt: publicReceipt }), updatedAt: new Date().toISOString() };
      } catch (error) {
        delivery = { ...record[deliveryField], status: error.delivery === 'rejected' ? 'failed' : 'unknown', error: error.delivery === 'rejected' ? '继续信封未接收，请核对原聊天消息通道。' : '继续信封接收结果待核实，请核对原聊天。', updatedAt: new Date().toISOString() };
      }
      await persistDelivery(delivery);
      return result(record);
    });
    coordinationTransactions.set(requestId, operation);
    continuing.set(continuingKey, operation);
    try { return await operation; }
    finally {
      if (continuing.get(continuingKey) === operation) continuing.delete(continuingKey);
      if (coordinationTransactions.get(requestId) === operation) coordinationTransactions.delete(requestId);
    }
  }
  async function retryReturn(requestId){
    const record=await loadRequest(requestId);if(!record)throw bad(404,'原请求认证记录不存在，请核对原聊天。');
    if(record.processing)await record.processing;
    if(record.persisting)await record.persisting;
    if(terminal(record)){
      if(record.persistenceError)await updateRecord(record, async () => {
        if(!record.persistenceError)return;
        const snapshot=structuredClone(view(record));
        delete snapshot.persistenceError;
        if(saveRequest)await saveRequest(snapshot);
        if(onRecordChange)await onRecordChange(snapshot);
        delete record.persistenceError;
      });
      return view(record);
    }
    if(!record.pendingReturn)throw bad(409,'尚无已收到的原返回；请先核对原调用，禁止重新生成。');
    if(!completeRequest)throw bad(409,'该任务尚无返回保存入口。');
    if(!record.retrying)record.retrying=(async()=>{
      const event=structuredClone(record.pendingReturn.event);
      const application=await completeRequest(record,event);delete record.pendingReturn;
      finish(record,application?.requestStatus??'completed',{response:event.response,source:event.source,result:event.result,application,reasonCode:null,error:null});
      if(record.persisting)await record.persisting;if(record.persistenceError)throw bad(503,record.persistenceError);
      return view(record);
    })().finally(()=>{delete record.retrying;});
    return record.retrying;
  }
  const handle = async (req, res, { reportPreDispatchRejection = false } = {}) => {
    let releaseMutation, dispatchStatus;
    const send = (status, value, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'self'" });
      res.end(typeof value === 'string' ? value : JSON.stringify(value));
    };
    try {
      if (req.headers.host !== new URL(origin).host) throw bad(403, '本地地址不匹配。');
      if (req.headers.origin && req.headers.origin !== origin) throw bad(403, '页面来源不匹配。');
      const rawPath = new URL(req.url, origin).pathname;
      const path = apiPrefix === '/api' ? rawPath : rawPath.replace(apiPrefix, '/api');
      if (req.method === 'GET' && path === '/api/binding') return send(200, { targetThreadId: resolveTarget?null:threadId,...(resolveTarget?{routing:'project-conversations'}:{}), sessionToken, transport: transport?.name ?? '已配置消息通道' });
      if (req.method === 'POST' && path.startsWith('/api/callback/')) {
        const id = path.slice('/api/callback/'.length);
        const record = await loadRequest(id);
        const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
        if (!record || !validTarget(record) || !bearer || !(same(bearer, record.token) || [record.tokenDigest, ...(record.tokenDigests ?? [])].some((value) => same(digest(bearer), value)))) throw bad(403, '回写凭据不匹配。');
        const event = await body(req, maxBodyBytes);
        if (event.requestId !== id || event.targetThreadId !== record.targetThreadId) throw bad(409, '回写目标与请求不匹配。');
        if(record.conversation&&event.source?.host&&event.source.host!==record.conversation.hostId)throw bad(409,'回写宿主与原请求不匹配。');
        if (!['queued', 'running', 'unknown', 'completed', 'failed'].includes(event.status)) throw bad(400, '回写状态不正确。');
        if (event.status === 'completed' && (!nonempty(event.response) || !nonempty(event.source?.host, 500) || !nonempty(event.source?.interface, 500) || !nonempty(event.source?.responseId, 500))) throw bad(400, '完成回写需要实际回复及来源证据。');
        if (['failed','unknown'].includes(event.status) && !nonempty(event.error, 2000)) throw bad(400, '失败或未知回写需要原因。');
        releaseMutation=await beginMutation?.();
        if(record.acknowledging)await record.acknowledging.catch(()=>{});
        if(record.retrying)await record.retrying;
        while (record.processing) await record.processing.catch(error=>{if(record.context?.kind!=='visual-draft')throw error;});
        await settleVisualWait(record);
        // 视觉等待核对会让出执行权。失败报告和图片许可必须读取彼此提交后的记录。
        if(record.context?.kind==='visual-draft')while(record.processing)await record.processing.catch(()=>{});
        if(record.context?.kind==='archived-visual-review'){
          if(requests.get(id)!==record)throw bad(409,'补审已重新提交，请沿当前请求回写。');
          if(record.pendingReturn&&event.status!=='completed')throw bad(409,'已收到补审回执，请先补存原回执。');
        }
        const wait=record.responseWait;
        if(wait?.directHandoff&&!record.execution?.startedAt&&!terminal(record)){
          if(wait.status==='waiting'&&!(Date.now()<Date.parse(wait.expiresAt))){
            const expiring=expireResponseWait(record);
            if(runRecordUpdate){
              await expiring;
              while(record.processing)await record.processing;
            }
          }
          if(record.responseWait.status==='expired'&&(event.status==='queued'||event.status==='running'&&event.result?.operation==='execution-wait')){
            await updateRecord(record, () => record.persisting);
            if(saveRequest&&record.persistenceError)throw bad(503,record.persistenceError);
            return send(200,replayView(record));
          }
        }
        if (terminal(record)) {
          if (record.status === 'closed') throw bad(409, '用户已结束此次分析等待；迟到回写不会自动应用，请核对原聊天。');
          if (event.status === 'running' && event.result?.operation === terminalProgressOperation && terminalProgressRequest) {
            const processing = Promise.resolve(record.processing).then(async () => {
              if (record.persisting) await record.persisting;
              const application = await terminalProgressRequest(structuredClone(view(record)), event);
              Object.assign(record, application === undefined ? {} : { application }, { revision: record.revision + 1, updatedAt: new Date().toISOString() });
              if (saveRequest || onRecordChange) {
                const snapshot = structuredClone(view(record));
                delete snapshot.persistenceError;
                record.persisting = Promise.resolve(record.persisting).then(async () => {
                  if (saveRequest) await saveRequest(snapshot);
                  if (onRecordChange) await onRecordChange(snapshot, { coordinationOnly: true });
                  delete record.persistenceError;
                }).catch(() => { record.persistenceError = '请求记录保存失败，请保留当前页面并检查工程目录权限。'; });
                await record.persisting;
                if (record.persistenceError) throw bad(503, record.persistenceError);
              }
              return replayView(record);
            });
            record.processing = processing;
            try { return send(200, await processing); }
            finally { if (record.processing === processing) record.processing = null; }
          }
          const sameCompletion = event.status === 'completed' && record.status === 'completed' && event.response === record.response && isDeepStrictEqual(event.result, record.result) && ['host', 'interface', 'responseId'].every((key) => event.source[key] === record.source[key]);
          const sameFailure = event.status === 'failed' && record.status === 'failed' && event.error === record.error;
          if (['queued', 'running'].includes(event.status) || sameCompletion || sameFailure) {
            if (record.persisting) await record.persisting;
            if(sameCompletion&&record.context?.kind==='archived-visual-review'&&record.persistenceError)await retryReturn(id);
            if (saveRequest && record.persistenceError) throw bad(503, record.persistenceError);
            return send(200, replayView(record));
          }
          throw bad(409, '请求已有确定结果；冲突回写不会覆盖原结果。');
        }
        if (event.status === 'queued' && record.lastConfirmedStatus === 'running') return send(200, replayView(record));
        let application, waitingExecution;
        if (event.status === 'running' && progressRequest) {
          // 排队回执先在副本上计算，工程锁通过后才写回原记录。
          const progressRecord = runRecordUpdate && ['execution-claim','execution-wait'].includes(event.result?.operation)
            ? {...record,execution:structuredClone(record.execution)} : record;
          record.processing = Promise.resolve().then(() => processProgress(progressRecord, event));
          try {
            application = await record.processing;
            if (progressRecord !== record) {
              if (progressRecord.execution?.reservedAt) record.execution = progressRecord.execution;
              else waitingExecution = progressRecord.execution;
            }
          } finally { record.processing = null; }
        }
        if (event.status === 'completed' && completeRequest) {
          let admitted = false;
          record.processing = Promise.resolve().then(async () => {
            await updateRecord(record, async () => {
              if (record.pendingReturn && !isDeepStrictEqual(record.pendingReturn.event, event)) throw bad(409,'原返回尚待保存，禁止用其他结果替换。');
              record.pendingReturn={event:structuredClone(event),receivedAt:record.pendingReturn?.receivedAt??new Date().toISOString()};
              admitted = true;
              if(record.persisting)await record.persisting;
              if(saveRequest)await saveRequest(structuredClone(view(record)));
            });
            return completeRequest(record,event);
          });
          try { application = await record.processing; delete record.pendingReturn; }
          catch(error){
            if(!admitted)throw error;
            await updateRecord(record, async () => {
              if(error.status&&error.status<500){
                delete record.pendingReturn;
                if(saveRequest)await saveRequest(structuredClone(view(record)));
              }else{
                record.pendingReturn.error=error.message;
                finish(record,'unknown',{reasonCode:'return-save-failed',error:'原返回保存未完成，请恢复保存同一返回。'});
                if(record.persisting)await record.persisting;
              }
            });
            throw error;
          }
          finally { record.processing = null; }
        }
        const updating = updateRecord(record, () => {
          if(waitingExecution)record.execution=waitingExecution;
          return persistCallback(record,event,application);
        });
        if (runRecordUpdate) record.processing = updating;
        try { await updating; }
        finally { if (runRecordUpdate && record.processing === updating) record.processing = null; }
        if (saveRequest && record.persistenceError) throw bad(503, record.persistenceError);
        return send(200, { ...replayView(record), ...(application === undefined ? {} : { application }) });
      }
      if (path.startsWith('/api/')) {
        if (!same(req.headers['x-layerscene-session'], sessionToken)) throw bad(403, '页面连接已失效，请刷新后重试。');
        if (req.method === 'POST' && path === '/api/requests') {
          const input = await body(req);
          releaseMutation=await beginMutation?.();
          const existed=!!await loadRequest(input.requestId);
          try { return send(existed ? 200 : 202, await submit(input)); }
          catch (error) {
            const proof = reportPreDispatchRejection && !existed ? await proveUnsent(input,error).catch(()=>null) : null;
            if (proof &&
                (reportPreDispatchRejection===true||reportPreDispatchRejection(proof,input,error)) &&
                !requests.has(input.requestId)) {
              dispatchStatus = 'not-dispatched';
            }
            throw error;
          }
        }
        if (req.method === 'GET' && path.startsWith('/api/requests/')) {
          const requestId=path.slice('/api/requests/'.length);
          const loaded=await loadRequest(requestId),record=loaded??await lookupRequest?.(requestId);
          if(record&&!validTarget(record))throw bad(404,'请求不属于当前绑定聊天。');
          if (!record) throw bad(404, '请求记录不存在；服务可能已经重新启动。');
          await settleVisualWait(loaded);
          if (record.persisting) await record.persisting;
          return send(200, requestView(record));
        }
        throw bad(404, '接口不存在。');
      }
      const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
      if (req.method !== 'GET' || !files[path]) throw bad(404, '页面不存在。');
      const [file, type] = files[path];
      send(200, await readFile(new URL(`../../public/bridge/${file}`, import.meta.url), 'utf8'), type);
    } catch (error) {
      const preflight=error.preflight&&{checks:error.preflight.checks,availability:error.preflight.availability,message:error.preflight.message};
      send(error.status ?? 500,{...(dispatchStatus?{dispatchStatus}:{}),...(error.conversationWait?{conversationWait:error.conversationWait}:{}),
        ...(preflight?{preflight}:{}),error:error.status?error.message:'本地服务暂时无法处理请求。'});
    }
    finally { releaseMutation?.(); }
  };
  const server = http.createServer(handle);
  return {
    proveUnsent,
    handle,
    retryReturn,
    snapshotRequest(id){const record=requests.get(id);return record?structuredClone(view(record)):null;},
    async inspectRequest(id){const record=await loadRequest(id);await settleVisualWait(record);if(record?.persisting)await record.persisting;return record?{...structuredClone(view(record)),restored:restoredRequests.has(id)}:null;},
    submit,
    acknowledgeDirectHandoff,
    closeAnalysis,
    restoreCoordination,
    continueCoordination,
    setOrigin(value) { origin = value; },
    dispose() { for (const timer of timers) clearTimeout(timer); },
    listen(port = 4317) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => { origin = `http://127.0.0.1:${server.address().port}`; resolve(origin); });
      });
    },
    close() { for (const timer of timers) clearTimeout(timer); server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); },
  };
}

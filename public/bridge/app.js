const $ = (id) => document.getElementById(id);
let binding; let active; let pollTimer; let records = [];
const labels = { submitting: '已接收，正在提交', queued: '等待聊天执行', running: 'Codex 正在处理', completed: '已收到回复', failed: '本次未完成', unknown: '结果待核实' };
const details = { submitting: '本地已接收，正在提交至绑定聊天。', queued: '消息接口已接收；尚未收到开始执行的证据，排队原因待核实。', running: '聊天已回写开始执行，请稍候。', completed: '回复已与本次请求和绑定聊天核对。', unknown: '结果未知，请继续追踪原请求，避免重复派发。' };
const reasons = { busy: '宿主报告聊天忙碌，请等待原请求执行。', 'not-loaded': '宿主报告聊天未加载，请打开绑定聊天后继续追踪。' };
const pending = (status) => ['submitting', 'queued', 'running', 'unknown'].includes(status);
function save() { sessionStorage.setItem('layerscene-requests', JSON.stringify(records)); }
function renderRequests() {
  $('requests').replaceChildren();
  for (const record of records) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${labels[record.state?.status] || '待核实'} · ${record.text.slice(0, 30)} · ${record.requestId.slice(0, 8)}`;
    button.addEventListener('click', () => { clearTimeout(pollTimer); active = record.requestId; $('message').value = record.text; if (record.state) show(record.state); poll(); });
    $('requests').append(button);
  }
}
async function api(path, options = {}) {
  const res = await fetch(path, { ...options, headers: { 'content-type': 'application/json', 'x-layerscene-session': binding?.sessionToken || '', ...options.headers } });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || '本地连接失败。'), { status: res.status });
  return data;
}
function show(state) {
  const record = records.find((item) => item.requestId === state.requestId);
  if (record?.state?.revision && (!state.revision || state.revision < record.state.revision)) state = record.state;
  $('result').hidden = false;
  $('status').textContent = state.status === 'submitting' && !state.createdAt ? '正在提交' : labels[state.status] || '状态待确认';
  $('result').dataset.status = state.status;
  $('request-id').textContent = state.requestId ? `请求 ${state.requestId}` : '';
  $('detail').textContent = state.status === 'submitting' && !state.createdAt ? '正在连接本地服务，尚未确认聊天接收。' : state.error || reasons[state.reasonCode] || details[state.status] || '';
  $('response').hidden = state.status !== 'completed';
  $('response').textContent = state.response || '';
  $('submit').disabled = Boolean(active) || !binding;
  $('back').textContent = pending(state.status) ? '继续编辑文字' : '返回输入';
  if (record) { record.state = state; save(); renderRequests(); }
}
async function poll() {
  const id = active;
  if (!id) return;
  try {
    const state = await api(`/api/requests/${id}`);
    if (active !== id) return;
    $('connection').textContent = '本地连接正常';
    show(state);
    if (pending(state.status)) pollTimer = setTimeout(poll, 700);
  } catch (error) {
    if (active !== id) return;
    $('connection').textContent = `连接中断或请求暂不可查询：${error.message} 保留最近已确认状态，恢复时仅查询原请求。`;
    const previous = records.find((record) => record.requestId === id)?.state;
    if (!previous || previous.status === 'submitting') show({ requestId: id, status: 'unknown', error: '提交结果待核实；保留原请求标识，不会自动重发。' });
    if (!error.status) pollTimer = setTimeout(poll, 1500);
  }
}
$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('message').value;
  if (!text.trim() || $('submit').disabled || !binding || active) return;
  clearTimeout(pollTimer);
  active = crypto.randomUUID();
  const id = active;
  records.push({ requestId: id, text, targetThreadId: binding.targetThreadId });
  show({ requestId: id, status: 'submitting' });
  try {
    const state = await api('/api/requests', { method: 'POST', body: JSON.stringify({ requestId: id, targetThreadId: binding.targetThreadId, text }) });
    if (active !== id) return;
    show(state);
    if (pending(state.status)) pollTimer = setTimeout(poll, 100);
  } catch (error) {
    if (active !== id) return;
    $('connection').textContent = `连接中断或提交未确认：${error.message}`;
    show({ requestId: id, status: 'unknown', error: '提交结果待核实；原文字与请求标识已保留，恢复时只查询，不会自动重发。' });
    if (!error.status) pollTimer = setTimeout(poll, 700);
  }
});
$('new-request').addEventListener('click', () => {
  clearTimeout(pollTimer);
  active = null;
  $('result').hidden = true;
  $('submit').disabled = !binding;
  $('message').focus();
});
$('back').addEventListener('click', () => { $('message').focus(); $('form').scrollIntoView({ behavior: 'smooth' }); });
async function connect() {
try {
  const nextBinding = await api('/api/binding');
  if (binding && nextBinding.targetThreadId !== binding.targetThreadId) throw new Error('绑定聊天已变化，请核对原请求与目标聊天。');
  binding = nextBinding;
  $('connection').textContent = '本地连接正常';
  $('thread').textContent = binding.targetThreadId;
  $('transport').textContent = binding.transport;
  $('submit').disabled = false;
  if (active) { clearTimeout(pollTimer); await poll(); return; }
  const saved = JSON.parse(sessionStorage.getItem('layerscene-requests') || 'null');
  const legacy = JSON.parse(sessionStorage.getItem('layerscene-message') || 'null');
  records = (Array.isArray(saved) ? saved : legacy ? [legacy] : []).filter((record) => record.targetThreadId === binding.targetThreadId);
  renderRequests();
  const last = records.at(-1);
  if (last) { $('message').value = last.text; active = last.requestId; if (last.state) show(last.state); await poll(); }
} catch (error) { $('connection').textContent = `连接中断：${error.message}`; $('submit').disabled = true; }
}
$('reconnect').addEventListener('click', connect);
await connect();

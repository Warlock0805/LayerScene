import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export const blockedWorkflowCapabilities = {
  verifyAvailability: async ({ binding, connectionGeneration }) => ({
    ...binding,
    status: 'available',
    connectionGeneration,
    checkedAt: new Date().toISOString()
  }),
  checkCapabilities: async () => Object.fromEntries(
    ['identity', 'messageDelivery', 'fileAccess', 'imageRead', 'imageGeneration', 'callback']
      .map(capability => [capability, capability === 'messageDelivery'
        ? { status: 'unavailable', message: '当前主聊天暂停接收业务消息' }
        : { status: 'verified' }])
  )
};

export async function bindWorkflowChat(service, projectId, role) {
  const host = 'local', codexProjectId = 'controlled-workflow-project';
  await service.selectCodexProject(projectId, { actor: 'user', host, projectId: codexProjectId, name: '受控项目' });
  return service.bindConversation(projectId, {
    actor: 'user',
    role,
    operationId: randomUUID(),
    evidence: '受控预检测试绑定',
    binding: { host, projectId: codexProjectId, threadId: randomUUID(), title: '受控主聊天' }
  });
}

export function visible(node) {
  if (!node?.isConnected) return false;
  for (let current = node; current; current = current.parentElement) {
    if (current.hidden || current.style.display === 'none') return false;
  }
  return true;
}

export function assertWorkflowPreflight(page, { binding, detail }) {
  assert.equal(visible(page.$('#conversation-workbench')), false, '预检留在原功能');
  const report = page.$('#workflow-preflight');
  assert.ok(visible(report), '原功能展示通用业务预检。'+[
    '#notice','#planning-status','#batch-component-status','#codex-status'
  ].map(selector => page.$(selector)?.textContent).filter(Boolean).join('；'));
  const action = page.$('#workflow-preflight-binding');
  if (binding) {
    assert.ok(visible(action), '预检提供可见的绑定入口');
    assert.equal(action.disabled, false);
  } else {
    assert.equal(action, null, '能力失败没有换绑按钮');
  }
  if (detail) {
    const checks = report.querySelectorAll('li').map(node => node.textContent).join(' ');
    assert.match(checks, detail);
  }
}

function assertFeedbackPlacement(page,panel,feedbackContainer){
  const report=page.$('#workflow-preflight');
  if(feedbackContainer)assert.equal(report.parentElement.id,page.$(feedbackContainer)?.id,'预检位于原提交操作旁');
  else assert.ok(panel.children.slice(0,2).includes(report),'预检位于来源面板开头');
}

export async function assertBoundWorkflowFailure(page, panelSelector, submitSelector, { feedbackContainer } = {}) {
  const panel = page.$(panelSelector);
  const submit = page.$(submitSelector);
  assert.ok(visible(submit), '已绑定时原提交动作可达');
  assert.equal(submit.disabled, false);
  await page.click(submitSelector);
  assertWorkflowPreflight(page, { binding: false, detail: /消息投递.*当前主聊天暂停接收业务消息/ });
  const recheck = page.$('#workflow-preflight-recheck');
  assert.ok(visible(recheck), '原功能提供可见的能力重查');
  assert.equal(recheck.disabled, false);
  await page.click('#workflow-preflight-recheck');
  assert.match(page.$('#workflow-preflight-recovery-status').textContent, /已核对当前业务能力/);
  assertWorkflowPreflight(page, { binding: false, detail: /消息投递.*当前主聊天暂停接收业务消息/ });
  assert.equal(page.$(panelSelector), panel);
  assert.ok(visible(panel));
  assertFeedbackPlacement(page,panel,feedbackContainer);
  assert.equal(page.$(submitSelector), submit);
  assert.ok(visible(submit));
}

export async function assertBindingRoundTrip(page, panelSelector, controls, { focus, feedbackContainer } = {}) {
  const panel = page.$(panelSelector);
  const values = controls.map(control => {
    const node = page.$(control);
    assert.ok(visible(node), `预检后原步骤仍显示 ${control}`);
    return { control, node, value: node.value, checked: node.checked, step: node.getAttribute('aria-current') };
  });
  assert.ok(visible(panel), '原功能仍可见');
  assertWorkflowPreflight(page, { binding: true });
  const shell = page.$('#workflow-panel');
  assertFeedbackPlacement(page,panel,feedbackContainer);
  const { hidden, inert } = panel;
  const display = panel.style.display;
  shell.scrollTop = 117;
  await page.click('#workflow-preflight-binding');
  const workbench = page.$('#conversation-workbench');
  assert.equal(workbench.hidden, false);
  assert.ok(visible(workbench), '项目与聊天工作台已叠放');
  assert.equal(page.$(panelSelector), panel);
  assert.ok(panel.isConnected, '原面板实例保留');
  assert.equal(panel.hidden, hidden);
  assert.equal(panel.style.display, 'none');
  assert.equal(panel.inert, true);
  assert.equal(shell.scrollTop, 0);
  for (const { control, node, value, checked, step } of values) {
    assert.equal(page.$(control), node);
    assert.equal(node.value, value);
    assert.equal(node.checked, checked);
    assert.equal(node.getAttribute('aria-current'), step);
  }
  assert.ok(visible(page.$('#conversation-back')));
  await page.click('#conversation-back');
  assert.equal(visible(page.$('#conversation-workbench')), false);
  assert.ok(visible(panel), '返回原功能');
  assert.equal(panel.hidden, hidden);
  assert.equal(panel.style.display, display);
  assert.equal(panel.inert, inert);
  assert.equal(shell.scrollTop, 117);
  for (const { control, node, value, checked, step } of values) {
    assert.equal(page.$(control), node, `保留原控件 ${control}`);
    assert.ok(visible(node), `返回原步骤 ${control}`);
    assert.equal(node.value, value);
    assert.equal(node.checked, checked);
    assert.equal(node.getAttribute('aria-current'), step);
  }
  if (focus) assert.equal(page.document.activeElement?.id, page.$(focus)?.id, '恢复原操作焦点');
}

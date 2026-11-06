import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateCommitMessage } from '../.githooks/check-commit-message.mjs';
import { installGitHooks } from '../scripts/install-git-hooks.mjs';

test('中文提交检查允许技术标识并拦截英文标题、前缀和正文', () => {
  for (const message of ['修复：保留Codex请求状态', '文档：更新说明\n\n验证：`git status`通过。', '维护：更新配置\n\n```sh\ngit status --short\n```', '新增：增加功能\n\nCo-authored-by: Tester <tester@example.invalid>']) assert.equal(validateCommitMessage(message), null);
  for (const message of ['', '# 只有模板注释', 'fix: preserve state', 'fix: 保留状态', 'Merge branch main：合并', '修复：保留状态\n\nPreserve existing state.']) assert.ok(validateCommitMessage(message), message);
});

test('实际Git提交拒绝英文、接受中文，配置仅作用于临时仓库', async t => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-chinese-commits-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(['init']); git(['config', '--local', 'user.name', '提交检查测试']); git(['config', '--local', 'user.email', 'test@example.invalid']);
  await cp(new URL('../.githooks/', import.meta.url), join(root, '.githooks'), { recursive: true });
  await cp(new URL('../.gitmessage', import.meta.url), join(root, '.gitmessage'));
  await writeFile(join(root, 'sample.txt'), '测试内容\n'); git(['add', 'sample.txt']);
  const configured = await installGitHooks(root);
  const rejected = spawnSync('git', ['commit', '-m', 'fix: preserve state'], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.notEqual(rejected.status, 0); assert.match(rejected.stderr, /提交已阻止/);
  git(['commit', '-m', '修复：保留请求状态']);
  assert.equal(git(['log', '-1', '--format=%s']), '修复：保留请求状态');
  assert.equal(git(['config', '--local', 'core.hooksPath']), configured.hooks);
  assert.equal(git(['config', '--local', 'i18n.commitEncoding']), 'utf-8');
  assert.match(await readFile(configured.template, 'utf8'), /标题与正文使用中文/);
  await installGitHooks(root);
});

test('安装时保留已有自定义钩子和配置', async t => {
  const root = await mkdtemp(join(tmpdir(), 'layerscene-existing-hooks-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  git(['init']);
  await writeFile(join(root, '.git', 'hooks', 'commit-msg'), '#!/bin/sh\nexit 0\n');
  await assert.rejects(installGitHooks(root), /已有提交钩子/);
  assert.equal(await readFile(join(root, '.git', 'hooks', 'commit-msg'), 'utf8'), '#!/bin/sh\nexit 0\n');
});

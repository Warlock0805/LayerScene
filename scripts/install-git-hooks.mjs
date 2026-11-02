import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function installGitHooks(root = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  const hooks = git(['rev-parse', '--path-format=absolute', '--git-path', 'layerscene-hooks']);
  let configured = '';
  try { configured = git(['config', '--get', 'core.hooksPath']); } catch (error) { if (error.status !== 1) throw error; }
  const previous = configured ? resolve(root, configured) : git(['rev-parse', '--path-format=absolute', '--git-path', 'hooks']);
  if (resolve(previous) !== resolve(hooks)) {
    let files = [];
    try { files = await readdir(previous); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (files.some(name => !name.endsWith('.sample'))) throw new Error('检测到已有提交钩子，请先整合，现有配置已保留。');
  }
  const managedFiles = ['commit-msg', 'check-commit-message.mjs'];
  if (resolve(previous) === resolve(hooks)) {
    await readFile(join(hooks, 'check-commit-message.mjs'));
  }
  await mkdir(hooks, { recursive: true });
  for (const file of managedFiles) await copyFile(join(root, '.githooks', file), join(hooks, file));
  await chmod(join(hooks, 'commit-msg'), 0o755);
  const template = join(hooks, 'commit-message-template.txt');
  await copyFile(join(root, '.gitmessage'), template);
  git(['config', '--local', 'core.hooksPath', hooks]);
  git(['config', '--local', 'commit.template', template]);
  git(['config', '--local', 'i18n.commitEncoding', 'utf-8']);
  git(['config', '--local', 'i18n.logOutputEncoding', 'utf-8']);
  return { hooks, template };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await installGitHooks(); console.log('已启用当前仓库的中文提交检查、提交模板和UTF-8编码。'); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

import { readFile, rename, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = 'E:/LayerScene';
const base = `${root}/.scratch/open-tasks-20261110`;
const cache = 'C:/Users/Administrator/.codex/plugins/cache/layerscene-local/layerscene/0.1.2';
const reviewed = process.argv[2];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: root });
if (!/^[a-f0-9]{40}$/.test(reviewed ?? '')) throw Error('缺少已审查提交');
git('merge-base', '--is-ancestor', reviewed, 'HEAD');

const manifest = JSON.parse(await readFile(`${cache}/plugin.json`, 'utf8'));
const oldStyle = JSON.parse(await readFile(`${base}/plugin-012-panel-style-install.json`, 'utf8'));
const previous = JSON.parse(await readFile(`${base}/plugin-012-candidate-state-install.json`, 'utf8'));
const entry = `${cache}/entry.html`;
const before = await readFile(entry);
const sameScopeAndServer = async () => sha(await readFile(`${cache}/scope.json`)) === oldStyle.scopeSha256 &&
  sha(await readFile(`${cache}/server.mjs`)) === previous.changes.find(c => c.name === 'server.mjs').newSha256;
if (manifest.name !== 'layerscene' || manifest.version !== '0.1.2' || !await sameScopeAndServer() || sha(before) !== oldStyle.newSha256) throw Error('现有安装内容不符，停止同步');
const source = git('show', `${reviewed}:plugins/layerscene/entry.html`);
if (!source.equals(git('show', 'HEAD:plugins/layerscene/entry.html'))) throw Error('集成面板与已审查内容不符');

const backup = `${base}/plugin-012-entry-before-panel-return.html`;
const next = `${entry}.${randomUUID()}.tmp`;
await writeFile(backup, before, { flag: 'wx' });
await writeFile(next, source, { flag: 'wx' });
await rename(next, entry);
if (!source.equals(await readFile(entry)) || !await sameScopeAndServer()) throw Error('同步后内容不符');
const receipt = { at: new Date().toISOString(), reviewed, version: manifest.version, file: 'entry.html', backup, oldSha256: sha(before), newSha256: sha(source), scopeSha256: oldStyle.scopeSha256, scopeAndServerUnchanged: true, nativeHostLoaded: false };
await writeFile(`${base}/plugin-012-panel-return-install.json`, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(receipt));

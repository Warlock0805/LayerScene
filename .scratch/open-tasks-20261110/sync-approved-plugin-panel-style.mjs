import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = 'E:/LayerScene';
const base = `${root}/.scratch/open-tasks-20261110`;
const cache = 'C:/Users/Administrator/.codex/plugins/cache/layerscene-local/layerscene/0.1.2';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, { cwd: root });
const reviewed = '4b8f63ef92c9629e218ebd9ddd77f86dd89bcd34';
git('merge-base', '--is-ancestor', reviewed, 'HEAD');

const manifest = JSON.parse(await readFile(`${cache}/plugin.json`, 'utf8'));
const { scopeSha256, changes } = JSON.parse(await readFile(`${base}/plugin-012-candidate-state-install.json`, 'utf8'));
const before = await readFile(`${cache}/entry.html`);
const unchanged = async () => sha(await readFile(`${cache}/scope.json`)) === scopeSha256 && sha(await readFile(`${cache}/server.mjs`)) === changes.find(c => c.name === 'server.mjs').newSha256;
if (manifest.name !== 'layerscene' || manifest.version !== '0.1.2' || !await unchanged() || sha(before) !== changes.find(c => c.name === 'entry.html').newSha256) throw Error('现有插件不符合原安装范围，停止同步');
const source = git('show', `${reviewed}:plugins/layerscene/entry.html`);
if (!source.equals(git('show', 'HEAD:plugins/layerscene/entry.html'))) throw Error('集成入口与已审查内容不一致');
const backup = `${base}/plugin-012-entry-before-panel-style.html`;
await writeFile(backup, before, { flag: 'wx' });
await writeFile(`${cache}/entry.html`, source);
if (!source.equals(await readFile(`${cache}/entry.html`)) || !await unchanged()) throw Error('插件同步后的内容不符');
const result = { at: new Date().toISOString(), reviewed, version: manifest.version, file: 'entry.html', backup, oldSha256: sha(before), newSha256: sha(source), scopeSha256, scopeAndServerUnchanged: true, nativeHostLoaded: false };
await writeFile(`${base}/plugin-012-panel-style-install.json`, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));

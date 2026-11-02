import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const chinese = /\p{Script=Han}/u;
const englishPrefix = /^(?:(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([^)]*\))?!?:|(?:merge|revert|fixup!|squash!)\s)/i;

export function validateCommitMessage(message) {
  const lines = message.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => !/^\s*#/.test(line));
  const titleIndex = lines.findIndex(line => line.trim());
  if (titleIndex < 0 || !chinese.test(lines[titleIndex])) return '提交标题须使用中文。';
  if (englishPrefix.test(lines[titleIndex].trim())) return '提交类型或自动生成的前缀须使用中文，例如“修复：”或“合并：”。';
  let fence = null;
  for (const line of lines.slice(titleIndex + 1)) {
    const text = line.trim(), marker = text.match(/^(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (fence === marker[1][0]) fence = null;
      continue;
    }
    if (fence || !text || /^(?:Co-authored-by|Signed-off-by|Reviewed-by|Tested-by):\s*.+<[^>]+>$/i.test(text)) continue;
    const prose = text.replace(/`[^`]*`/g, '').replace(/https?:\/\/\S+/g, '').trim();
    if (chinese.test(prose) || !/[a-z]/i.test(prose)) continue;
    if (/^[\w./\\:@#-]+$/.test(prose) && /[./\\:_0-9]/.test(prose)) continue;
    return '提交正文须使用中文；独立代码、命令或技术标识请放在反引号或代码块中。';
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const error = validateCommitMessage(readFileSync(process.argv[2], 'utf8'));
    if (error) { console.error(`提交已阻止：${error}`); process.exitCode = 1; }
  } catch { console.error('无法读取提交说明文件，请检查文件路径和权限。'); process.exitCode = 1; }
}

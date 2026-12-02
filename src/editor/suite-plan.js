import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createSuiteRequestStore } from './suite-request-store.js';
import { assertRequestExecution, requestArtifact } from './portable-project.js';
import { assertExistingAssetsScope } from './existing-assets-scope.js';
import { createReferencePlanning } from './reference-planning.js';
import { checkScopedReference, scopedReferenceInput, scopedReferencePrompt, scopedReferencePurposeLabels } from './scoped-references.js';
import { isDeepStrictEqual } from 'node:util';

const copy = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text = (value, max = 10000) => typeof value === 'string' && value.trim() && value.length <= max;
const fail = (service, message) => { throw service.editError(message, 409); };
const state = (service, id) => service.current(id).suitePlanning ??= { scopes: [], scope: null, requests: [], versions: [], draft: null, operations: [] };
const assertCurrent = (service, id, expected) => { if (state(service, id) !== expected) fail(service, '依赖核对期间工程已重开或撤销，请重新查看当前规划后重试'); };

export async function suiteStyle(service, id, versionId, expectedDigest) {
  const library = await service.styleVersions(id);
  const version = library.versions.find(v => v.id === versionId);
  if (!version?.available || expectedDigest && version.digest !== expectedDigest) fail(service, `正式风格版本不可用或已变化：${version?.warnings.join('；') ?? '未找到具体正式版本'}`);
  return copy(service.current(id).styleLibrary.versions.find(v => v.id === versionId));
}

export function suitePages(service, input, allowEmpty = false) {
  if (!Array.isArray(input) || (!allowEmpty && !input.length) || input.length > 60) fail(service, '请明确 1 至 60 个页面');
  const ids = new Set(), names = new Set();
  return input.map(p => {
    if (!text(p?.name, 120) || names.has(p.name.trim()) || ![p.width, p.height].every(n => Number.isInteger(n) && n >= 1 && n <= 8192)) fail(service, '页面名称须唯一，尺寸须为 1 至 8192 的整数');
    const id = p.id ?? randomUUID();
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || ids.has(id)) fail(service, '页面标识须唯一');
    ids.add(id); names.add(p.name.trim());
    return { id, name: p.name.trim(), width: p.width, height: p.height, ...(text(p.description) ? { description: p.description } : {}) };
  });
}

export function proposedSuiteScope(s, input) {
  const body = { version: s.scopes.length + 1, sourceMode: input.sourceMode, description: input.description, pages: input.pages, styleVersionId: input.styleVersionId, styleDigest: input.styleDigest };
  return { ...body, digest: hash(body), confirmation: null };
}

export async function saveSuiteScope(service, id, input) {
  const s = state(service, id);
  if (!text(input.operationId, 100) || !/^[\w-]+$/.test(input.operationId)) fail(service, '需要稳定的页面范围操作标识');
  const prior = s.operations.find(o => o.id === input.operationId);
  if (prior) {
    if (prior.inputDigest !== hash(input)) fail(service, '页面范围操作标识已有其他内容');
    await service.save(id); return { scope: copy(s.scopes.find(v => v.digest === prior.scopeDigest)), project: copy(service.current(id)) };
  }
  if (s.scope && input.baseDigest !== s.scope.digest) fail(service, '页面范围已变化，请重新查看后保存');
  if (!['page-list', 'game-description'].includes(input.sourceMode) || input.sourceMode === 'game-description' && !text(input.description) || input.description !== undefined && typeof input.description !== 'string') fail(service, '请选择页面列表或填写游戏说明');
  const version = await suiteStyle(service, id, input.styleVersionId);
  assertCurrent(service, id, s);
  const scope = proposedSuiteScope(s, {sourceMode: input.sourceMode, description: input.description ?? '', pages: suitePages(service, input.pages, input.sourceMode === 'game-description'), styleVersionId: version.id, styleDigest: version.digest});
  s.scope = scope; s.scopes.push(copy(scope));
  s.operations.push({ id: input.operationId, inputDigest: hash(input), scopeDigest: scope.digest });
  service.current(id).revision++; await service.save(id);
  return { scope: copy(scope), project: copy(service.current(id)) };
}

export async function confirmSuiteScope(service, id, input) {
  const s = state(service, id), scope = s.scope;
  if (!scope || scope.digest !== input.scopeDigest) fail(service, '页面范围已变化，请查看当前草案');
  if (input.confirmed !== true || !scope.pages.length) fail(service, '请明确确认当前页面范围');
  await suiteStyle(service, id, scope.styleVersionId, scope.styleDigest);
  assertCurrent(service, id, s);
  scope.confirmation ??= { confirmed: true, source: 'local-editor-explicit-suite-scope', at: new Date().toISOString() };
  s.scopes[s.scopes.findIndex(v => v.digest === scope.digest)] = copy(scope);
  service.current(id).revision++; await service.save(id);
  return { scope: copy(scope), project: copy(service.current(id)) };
}

export async function suiteState(service, id) {
  const s = state(service, id);
  return copy({ ...s, draft: s.draft?.scopeDigest === s.scope?.digest ? s.draft : null, maxCalls: 0, productionAuthorized: false });
}

const columns = ['id', 'name', 'description', 'outputType', 'englishName'];
const markdown = rows => ['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |', '| --- | --- | --- | --- | --- |', ...rows.map(r => `| ${columns.map(k => r[k]).join(' | ')} |`)].join('\n') + '\n';

const textQuotes = [['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['"', '"'], ["'", "'"]];
const quoteEnds = new Map(textQuotes);
const groupEnds = new Map([['（', '）'], ['(', ')']]);
const closingMarks = new Set([...quoteEnds.values(), ...groupEnds.values()]);
const sentenceEnds = new Set('。.;；！？!?');
const commas = new Set('，,');
const listJoins = new Set('、和与及');
const maxGroupDepth = 4;
const exclusionLead = /\s*(?:排除|不包含|去除)\s*[:：]?\s*/y;
const visualLead = /\s*(?:绘制|保留|包含)\s*[:：]?\s*/y;
const textLabel = /^(?:普通标题|标题|按钮文案|按钮|普通文字|文字|文案|说明|动态数值|动态数量|数值|数量)\s*[：:]?$/;
const bareTextLabel = /^(?:普通标题|标题|按钮文案|按钮|普通文字|文字|文案|说明|动态数值|动态数量|数值|数量)\s*[：:]\s*/;
const wordApostrophe = /(?<=[[\p{Script=Latin}&&\p{L}]\p{N}]\p{M}*)['’](?=[[\p{Script=Latin}&&\p{L}]\p{N}])/vy;

function scanDescription(description) {
  const clauses = [];
  let clause = { start: 0, tokens: [], quotes: [] };
  const groups = [];
  let quote;
  for (let i = 0; i < description.length; i++) {
    const char = description[i];
    if (char === "'" || char === '’') {
      wordApostrophe.lastIndex = i;
      if (wordApostrophe.test(description)) continue;
    }
    if (quote) {
      if (char === quote.close) {
        quote.end = i + 1;
        quote = undefined;
      }
      continue;
    }
    const tokens = (groups.at(-1) ?? clause).tokens;
    if (quoteEnds.has(char)) {
      quote = { kind: 'quote', start: i, close: quoteEnds.get(char) };
      tokens.push(quote);
      clause.quotes.push(quote);
    } else if (groupEnds.has(char)) {
      if (groups.length === maxGroupDepth) return null;
      const group = { kind: 'group', start: i, close: groupEnds.get(char), tokens: [] };
      tokens.push(group);
      groups.push(group);
    } else if (closingMarks.has(char)) {
      if (groups.at(-1)?.close !== char) return null;
      groups.pop().end = i + 1;
    } else if (groups.length === 0 && sentenceEnds.has(char)) {
      clauses.push({ ...clause, end: i });
      clause = { start: i + 1, tokens: [], quotes: [] };
    } else if (commas.has(char) || listJoins.has(char) || char === '以' && description[i + 1] === '及') {
      const start = i;
      if (char === '以') i++;
      tokens.push({ kind: commas.has(char) ? 'comma' : 'join', start, end: i + 1 });
    }
  }
  if (quote || groups.length) return null;
  clauses.push({ ...clause, end: description.length });
  return clauses;
}

function directiveEnd(pattern, description, start) {
  pattern.lastIndex = start;
  return pattern.test(description) ? pattern.lastIndex : null;
}

function listedTargets(description, start, end, tokens, ordinaryContents, visual = false) {
  const pending = [{ start, end, tokens }];
  const targets = new Set();
  while (pending.length) {
    const list = pending.pop();
    let itemStart = list.start;
    let atom, multipleAtoms = false;
    for (const token of [...list.tokens, { kind: 'end', start: list.end }]) {
      if (token.start < itemStart) continue;
      if (token.kind === 'quote' || token.kind === 'group') {
        if (atom) multipleAtoms = true;
        else atom = token;
        continue;
      }
      if (atom) {
        const label = description.slice(itemStart, atom.start).trim();
        const trailingText = description.slice(atom.end, token.start).trim();
        const invalid = multipleAtoms || label && !textLabel.test(label) || trailingText;
        if (visual && !multipleAtoms && !trailingText && label && atom.kind === 'group' && !atom.tokens.length) {
          targets.add(label);
          const unlabelled = label.replace(bareTextLabel, '');
          if (unlabelled) targets.add(unlabelled);
        }
        if (invalid) {
          if (!visual) return null;
        } else if (atom.kind === 'group') {
          pending.push({ start: atom.start + 1, end: atom.end - 1, tokens: atom.tokens });
        } else {
          const target = description.slice(atom.start + 1, atom.end - 1);
          if (target.trim()) targets.add(target);
          else if (!visual) return null;
        }
      } else {
        const literal = description.slice(itemStart, token.start).trim();
        const unlabelled = literal.replace(bareTextLabel, '');
        if (visual && literal) {
          targets.add(literal);
          if (unlabelled) targets.add(unlabelled);
        } else if (!visual) {
          const target = ordinaryContents.has(literal) ? literal : unlabelled;
          if (!ordinaryContents.has(target)) return null;
          targets.add(target);
        }
      }
      itemStart = token.end;
      atom = undefined;
      multipleAtoms = false;
    }
  }
  return targets;
}

function addVisualMentions(description, clause, end, ordinaryContents, mentions) {
  for (const quote of clause.quotes) {
    if (quote.end <= end) mentions.add(description.slice(quote.start + 1, quote.end - 1));
  }
  let start = clause.start, visualList = false, tokens = [];
  for (const token of [...clause.tokens, { kind: 'end', start: end }]) {
    if (token.kind !== 'end' && token.start >= end) continue;
    if (token.kind !== 'end' && token.kind !== 'comma') {
      tokens.push(token);
      continue;
    }
    const directive = directiveEnd(visualLead, description, start);
    visualList ||= directive !== null;
    const targetStart = directive ?? start;
    const part = description.slice(targetStart, token.start).trim();
    if (part) {
      mentions.add(part);
      mentions.add(part.replace(bareTextLabel, ''));
    }
    if (visualList) {
      const targets = listedTargets(description, targetStart, token.start, tokens, ordinaryContents, true);
      for (const target of targets ?? []) mentions.add(target);
    }
    start = token.end;
    tokens = [];
  }
}

function excludedTexts(description, ordinaryContents) {
  const clauses = scanDescription(description);
  if (!clauses) return null;
  const exclusions = new Set(), visualMentions = new Set();
  for (const clause of clauses) {
    let suffix = clause.start;
    let start = directiveEnd(exclusionLead, description, suffix);
    if (start === null) {
      for (const token of clause.tokens) {
        if (token.kind !== 'comma') continue;
        start = directiveEnd(exclusionLead, description, token.end);
        if (start !== null) {
          suffix = token.start;
          break;
        }
      }
    }
    const targets = start === null ? null : listedTargets(description, start, clause.end, clause.tokens, ordinaryContents);
    if (targets) for (const target of targets) exclusions.add(target);
    addVisualMentions(description, clause, targets ? suffix : clause.end, ordinaryContents, visualMentions);
  }
  for (const mention of visualMentions) exclusions.delete(mention);
  return exclusions;
}

function descriptionExclusions(service, description, ordinaryContents) {
  const exclusions = excludedTexts(description, ordinaryContents);
  if (!exclusions) fail(service, '图片描述的引号或括号须配对，括号最多嵌套四层');
  return exclusions;
}

function reuseDescription(service, source, contents, ordinaryContents) {
  const sourceExclusions = descriptionExclusions(service, source, ordinaryContents);
  const pageExclusions = contents.filter(content => !sourceExclusions.has(content));
  if (!pageExclusions.length) return source;
  const targets = pageExclusions.map(content => {
    const [open, close] = textQuotes.find(([, end]) => !content.includes(end)) ?? ['（', '）'];
    return open + content + close;
  });
  const exclusion = '排除' + targets.join('和') + '。';
  const description = source + (/[。；.!！？?;]$/.test(source.trimEnd()) ? '' : '。') + exclusion;
  const combinedExclusions = descriptionExclusions(service, description, ordinaryContents);
  if (!text(description) || contents.some(content => !combinedExclusions.has(content))) {
    fail(service, '冻结复用规格与本页普通文字须能组合为完整五列描述');
  }
  return description;
}

function pagePlan(service, page, input, mapping, suggestions, formal) {
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 200) fail(service, '组件清单须有 1 至 200 件图片');
  const names = new Set();
  const rows = input.rows.map((r, index) => {
    if (r.id !== `C${String(index + 1).padStart(2, '0')}` || !text(r.name, 120) || !text(r.description) || /[|\r\n]/.test(r.name + r.description) || !['单图', '透明PNG'].includes(r.outputType) || !text(r.englishName, 120) || !/^[a-z][a-z0-9-]{0,119}$/.test(r.englishName) || names.has(r.englishName)) fail(service, '五列清单须完整、编号连续、英文名唯一');
    names.add(r.englishName); return Object.fromEntries(columns.map(k => [k, r[k]]));
  });
  for (const key of ['ordinaryTexts', 'artworkTexts', 'completions', 'ambiguities']) if (!Array.isArray(input[key])) fail(service, `请明确记录 ${key}`);
  const ordinaryContents = new Set();
  for (const t of input.ordinaryTexts) {
    if (!text(t?.content) || t.owner !== '独立文字层' || !['fixed', 'variable', 'uncertain'].includes(t.classification)) fail(service, '普通标题、按钮文案和数值须独立归属，并在图片中明确排除');
    ordinaryContents.add(t.content);
  }
  const exclusions = new Map(rows.map(row => [row.id, descriptionExclusions(service, row.description, ordinaryContents)]));
  const member = id => exclusions.has(id);
  const excludedContents = new Set();
  for (const terms of exclusions.values()) for (const term of terms) excludedContents.add(term);
  if ([...ordinaryContents].some(content => !excludedContents.has(content))) fail(service, '普通标题、按钮文案和数值须独立归属，并在图片中明确排除');
  for (const t of input.artworkTexts) if (!member(t.componentId) || !text(t.content)) fail(service, '艺术字须绑定图片成员');
  for (const t of input.completions) if (!member(t.componentId) || !text(t.basis)) fail(service, '补全须记录组件与依据');
  const questionedTexts = new Set();
  for (const a of input.ambiguities) {
    if (!text(a?.question) || !Array.isArray(a.componentIds) || !a.componentIds.length || a.componentIds.some(id => !member(id))) fail(service, '待明确问题须定位本页组件');
    if (a.textContents === undefined) continue;
    if (!Array.isArray(a.textContents) || !a.textContents.length || new Set(a.textContents).size !== a.textContents.length ||
      a.textContents.some(content => !ordinaryContents.has(content) || !a.componentIds.some(id => exclusions.get(id).has(content)))) {
      fail(service, '普通文字歧义须逐字引用本页独立文案及明确排除该文案的相关图片组件');
    }
    for (const content of a.textContents) questionedTexts.add(content);
  }
  if (input.ordinaryTexts.some(t => t.classification === 'uncertain' && !questionedTexts.has(t.content))) fail(service, '不确定文字须记录引用该完整文案和相关图片组件的本页歧义');
  const local = mapping.filter(m => m.pageId === page.id), seen = new Set();
  if (local.length !== rows.length) fail(service, '每行清单须有且仅有一条共用映射');
  const canonical = local.map(m => {
    if (!member(m.componentId) || seen.has(m.componentId) || !['reuse', 'new', 'uncertain', 'state-variant'].includes(m.kind)) fail(service, '共用映射成员或类型无效');
    seen.add(m.componentId);
    const result = { pageId: page.id, componentId: m.componentId, kind: m.kind };
    if (['reuse', 'state-variant'].includes(m.kind)) {
      const source = formal.components.find(c => c.version.id === (m.versionId ?? m.source?.versionId) && c.version.componentId === (m.sourceComponentId ?? m.source?.componentId));
      const row = rows.find(r => r.id === m.componentId);
      if (!source || source.row.outputType !== row.outputType) fail(service, '复用必须使用本正式风格内具体合格版本及相同输出类型');
      if (!m.assessment || !['shape', 'function', 'fixedContent', 'color', 'material', 'state', 'evidence'].every(k => text(m.assessment[k]))) fail(service, '复用须对照造型、功能、固定内容、颜色、材质、状态及实际视觉依据');
      result.assessment = Object.fromEntries(['shape', 'function', 'fixedContent', 'color', 'material', 'state', 'evidence'].map(k => [k, m.assessment[k]]));
      result.source = { componentId: source.version.componentId, versionId: source.version.id, sha256: source.version.sha256, width: source.version.width, height: source.version.height, row: copy(source.row) };
      result.sharedKey = `version:${source.version.id}`;
      row.description = reuseDescription(service, result.source.row.description, [...ordinaryContents].filter(content => exclusions.get(row.id).has(content)), ordinaryContents);
    } else {
      if (!text(m.reason)) fail(service, '新增或待明确组件须说明原因');
      const sharedKey = m.sharedKey?.replace(new RegExp(`^${m.kind}:`), '');
      if (!text(sharedKey, 100) || !/^[\w-]+$/.test(sharedKey)) fail(service, '新增或待明确组件须有稳定共用标识');
      if (m.sourceComponentId || m.versionId || m.source) fail(service, '新增与待明确项不能伪装为已绑定素材');
      result.reason = m.reason; result.sharedKey = `${m.kind}:${sharedKey}`;
      if (m.kind === 'uncertain' && !input.ambiguities.some(a => a.componentIds.includes(m.componentId))) fail(service, '待明确映射须有对应局部问题');
    }
    return result;
  });
  const states = suggestions.filter(s => s.pageId === page.id).map(s => {
    if (!member(s.componentId) || !text(s.state, 120) || !text(s.reason) || s.included === true) fail(service, '额外状态只可保存为待确认建议');
    return { pageId: page.id, componentId: s.componentId, state: s.state, reason: s.reason, included: false, productionAuthorized: false };
  });
  return { page: { pageId: page.id, name: page.name, width: page.width, height: page.height, rows, ordinaryTexts: copy(input.ordinaryTexts), artworkTexts: copy(input.artworkTexts), completions: copy(input.completions), ambiguities: copy(input.ambiguities) }, mapping: canonical, suggestions: states };
}

const pageContentFields = ['rows', 'ordinaryTexts', 'artworkTexts', 'completions', 'ambiguities'];

export function suitePageResource(page, item) {
  const row = item.source?.row ?? page.rows.find(row => row.id === item.componentId);
  return { key: item.sharedKey, kind: item.kind, row, ...(item.source ? { source: item.source } : {}) };
}

export function suiteResourceDigest(resource) {
  const row = resource?.source?.row ?? resource?.row;
  if (!row) return null;
  const { source, kind } = resource;
  return hash(source
    ? [source.componentId, source.versionId, source.sha256, source.width, source.height, columns.map(key => row[key])]
    : [kind, columns.slice(1).map(key => row[key])]);
}

function registerSharedSpecs(current, planned) {
  const incoming = new Map();
  for (const item of planned.mapping) {
    const resource = suitePageResource(planned.page, item);
    const digest = suiteResourceDigest(resource);
    const known = incoming.get(resource.key) ?? current.get(resource.key);
    if (known && known !== digest) return resource.key;
    incoming.set(resource.key, digest);
  }
  for (const [key, digest] of incoming) current.set(key, digest);
  return null;
}

export function normalizeSuitePlan(service, result, context, formal, previous, { manualRevision = false } = {}) {
  if (!Array.isArray(result.pages) || !Array.isArray(result.mapping) || !Array.isArray(result.stateSuggestions)) fail(service, '须提供逐页清单、共用映射和状态建议');
  const scopeIds = new Set(context.pages.map(p => p.id));
  if (result.pages.some(p => !scopeIds.has(p?.pageId)) || new Set(result.pages.map(p => p.pageId)).size !== result.pages.length || [...result.mapping, ...result.stateSuggestions].some(m => !scopeIds.has(m?.pageId))) fail(service, '规划返回包含范围外或重复页面');
  const currentPages = new Map(), fallbacks = [], issues = [], retainedPages = [];
  for (const page of context.pages) {
    const input = result.pages.find(p => p.pageId === page.id);
    const local = items => items.filter(item => item.pageId === page.id);
    const priorRetained = previous?.retainedPages?.find(item => item.page.pageId === page.id);
    if (manualRevision && !input && priorRetained &&
      !local(result.mapping).length && !local(result.stateSuggestions).length) {
      retainedPages.push(copy(priorRetained));
      continue;
    }
    try {
      if (!input || input.status === 'failed') fail(service, input?.error ?? '本页规划尚未返回');
      currentPages.set(page.id, pagePlan(service, page, input, result.mapping, result.stateSuggestions, formal));
    } catch (error) {
      const old = previous?.pages.find(p => p.pageId === page.id);
      const snapshot = old ? {
        planDigest: previous.digest, page: old, mapping: local(previous.mapping), stateSuggestions: local(previous.stateSuggestions)
      } : priorRetained;
      if (manualRevision && input && input.status !== 'failed' && snapshot &&
        pageContentFields.every(key => isDeepStrictEqual(input[key], snapshot.page[key])) &&
        isDeepStrictEqual(local(result.mapping), snapshot.mapping) &&
        isDeepStrictEqual(local(result.stateSuggestions), snapshot.stateSuggestions)) {
        retainedPages.push(copy(snapshot));
        continue;
      }
      const issue = { pageId: page.id, name: page.name, message: error.message };
      issues.push(issue);
      if (!snapshot) continue;
      try {
        fallbacks.push({ planned: pagePlan(service, page, snapshot.page, snapshot.mapping, snapshot.stateSuggestions, formal), issue });
      } catch {
        issue.message += '；上次清单未通过当前校验，原快照保留在历史中';
      }
    }
  }
  const sharedSpecs = new Map();
  for (const planned of currentPages.values()) {
    if (registerSharedSpecs(sharedSpecs, planned)) fail(service, '共用的新增组件须有一致的五列规格');
  }
  for (const { planned, issue } of fallbacks) {
    const conflict = registerSharedSpecs(sharedSpecs, planned);
    if (conflict) {
      issue.message += `；上次清单的共用规格 ${conflict} 与本次有效清单冲突，原快照保留在历史中`;
      continue;
    }
    currentPages.set(planned.page.pageId, planned);
  }
  const selected = context.pages.map(page => currentPages.get(page.id)).filter(Boolean);
  const validPages = selected.map(item => item.page);
  if (!validPages.length && !retainedPages.length) fail(service, issues.map(i => `${i.name}：${i.message}`).join('；'));
  const resources = new Map();
  for (const { page, mapping } of selected) for (const item of mapping) {
    if (!resources.has(item.sharedKey)) resources.set(item.sharedKey, { ...suitePageResource(page, item), uses: [] });
    resources.get(item.sharedKey).uses.push({ pageId: item.pageId, componentId: item.componentId });
  }
  return {scopeDigest: context.scopeDigest, styleVersionId: formal.id, styleDigest: formal.digest, pages: validPages,
    mapping: selected.flatMap(item => item.mapping), sharedResources: [...resources.values()],
    stateSuggestions: selected.flatMap(item => item.suggestions), issues,
    ...(retainedPages.length ? { retainedPages } : {}),
    status: issues.length || retainedPages.length || validPages.some(p => p.ambiguities.length) ? 'partial' : 'planned', maxCalls: 0, productionAuthorized: false};
}

export function suitePlanDraft(state, plan, context, source = {}) {
  const { scopeDigest, styleVersionId, styleDigest, ...result } = plan;
  const body = { version: state.versions.length + 1, scopeDigest, styleVersionId, styleDigest, inputDigest: context.inputDigest, ...result, ...source };
  return { ...body, digest: hash(body), createdAt: new Date().toISOString(), basis: copy(context) };
}

async function storePlan(service, id, result, context, options) {
  const s = state(service, id), formal = await suiteStyle(service, id, context.styleVersionId, context.styleDigest);
  assertCurrent(service, id, s);
  const previous = s.draft?.scopeDigest === context.scopeDigest ? s.draft : null;
  const plan = normalizeSuitePlan(service, result, context, formal, previous, options);
  const draft = suitePlanDraft(s, plan, context);
  s.draft = draft; s.versions.push(copy(draft)); service.current(id).revision++; await service.save(id);
  return draft;
}

export function createSuitePlanning(service) {
  const store = createSuiteRequestStore(service);
  const planning = createReferencePlanning(service);
  async function submitEntry(id,entry,submit){
    assertRequestExecution(service,id,entry.requestId);
    try{
      return await submit({requestId:entry.requestId,text:entry.text,context:{projectId:id,requestKey:entry.key}});
    }catch(error){
      if(!error.notDispatched&&!entry.targetThreadId){
        entry.status='unknown';entry.error=error.message;
        await service.save(id);
      }
      throw error;
    }
  }
  async function requestAdvice(id,input,submit){
    if(typeof input.instructions!=='string'||input.instructions.length>10000)fail(service,'设计要求须为 10000 字以内的文字');
    const p=service.current(id),page=service.pageFor(p,input.pageId),revision=p.revision,s=state(service,id);
    let adviceRevision;
    if(input.adviceRevision!==undefined){
      const {parentRequestId,instructions}=input.adviceRevision??{};
      if(!text(instructions))fail(service,'请填写 10000 字以内的修改要求');
      const parent=s.requests.find(r=>r.requestId===parentRequestId&&r.context.phase==='design-advice'&&r.context.pageId===page.id&&r.status==='completed');
      if(!parent?.application?.advice)fail(service,'请在当前界面选择已保存的设计建议后再修订');
      adviceRevision={parentRequestId,instructions:instructions.trim(),previousAdvice:parent.application.advice};
    }
    const usage=await scopedReferenceInput(service,planning,id,input),bindings=usage.referenceBindings??[];
    if(!input.instructions.trim()&&!bindings.length&&!adviceRevision)fail(service,'请填写需要讨论的页面内容或设计要求');
    for(const binding of bindings)binding.reference=await requestArtifact(service,id,binding.reference);
    if(service.current(id)!==p||p.revision!==revision)fail(service,'核对参考图期间工程已变化，请重新检查设计要求');
    const frozenScope=input.existingAssets;
    if(frozenScope!==undefined){
      const binding=input.expectedBinding;
      if(!binding||!['targetThreadId','planning','editing'].every(k=>typeof binding[k]==='string'&&binding[k].length)||binding.planning===binding.editing)fail(service,'已有素材设计建议须绑定原工程主聊天的双职责');
      assertExistingAssetsScope(service,p,page,frozenScope,{start:true});
    }
    const frozen={kind:'suite-plan',phase:'design-advice',projectId:id,pageId:page.id,page:copy(page),instructions:input.instructions.trim(),maxCalls:0,productionAuthorized:false,
      ...(frozenScope===undefined?{}:{existingAssets:copy(frozenScope),expectedBinding:copy(input.expectedBinding),referenceIds:[frozenScope.reference.id]}),
      ...(bindings.length?{...usage,imageRead:true,referenceInstructions:scopedReferencePrompt(bindings,usage.referenceResolutions)}:{}),...(adviceRevision?{adviceRevision}:{})};
    const key=frozenScope===undefined?hash(frozen):hash({kind:frozen.kind,phase:frozen.phase,projectId:id,pageId:page.id,operationId:frozenScope.operationId});
    const prior=s.requests.find(r=>r.key===key);
    if(frozenScope!==undefined&&prior&&prior.context.inputDigest!==hash(frozen))fail(service,'原设计操作标识已冻结其他输入或职责，请查询原回执');
    if(prior){
      await service.save(id);
      if(prior.status==='preparing'&&!prior.targetThreadId){const record=await submitEntry(id,prior,submit);return {request:copy({...prior,...record}),reused:true,project:copy(service.current(id))};}
      return {request:copy(prior),reused:true,project:copy(service.current(id))};
    }
    if(adviceRevision&&s.requests.some(r=>r.context.adviceRevision?.parentRequestId===adviceRevision.parentRequestId&&!['completed','failed','closed'].includes(r.status)))fail(service,'这版建议的修订仍待确认，请核对原修订请求');
    const requestId=`suite-${key}`,context={...frozen,inputDigest:hash(frozen)};
    const guidance='根据冻结的当前页面与 context.instructions 提供文字设计建议。保持图片生成上限为 0，工程图层与制作许可沿用现有记录。沿原 callback 回写 result，包含 projectId、pageId、inputDigest 和非空 advice 字符串。';
    const observation=bindings.length?' 必须核对 context.referenceBindings 中每张选定参考原图的 SHA-256，并实际用 view_image 查看 reference.path。只对已选图片做观察，按 context.referenceInstructions 尊重用途、适用范围、备注和主要参考。advice 写整页建议，另返回 referenceObservations 数组，按原绑定顺序逐项返回 {referenceId,purpose,scope,sha256,observed,usage}。observed 写原图里实际可见的具体特征，usage 写如何将这些特征用于该范围。图片无法核对或查看时，向原请求回写 failed 与具体原因。':'';
    const revisionGuidance=adviceRevision?' 以 context.adviceRevision.previousAdvice 为基准，按 context.adviceRevision.instructions 修订，保留其余符合当前要求的内容，返回完整修订版。':'';
    const entry={key,requestId,context,text:guidance+revisionGuidance+observation,status:'preparing'};
    s.requests.push(entry);p.revision++;await service.save(id);
    const record=await submitEntry(id,entry,submit);
    return {request:copy({...entry,...record}),reused:false,project:copy(service.current(id))};
  }
  async function request(id, input, submit) {
    return service.candidateOperation(id, async () => {
      if(input.phase==='design-advice')return requestAdvice(id,input,submit);
      const s = state(service, id), scope = s.scope;
      if (!scope || scope.digest !== input.scopeDigest) fail(service, '页面范围已变化，请查看当前草案');
      if (!['pages', 'components'].includes(input.phase)) fail(service, '规划阶段无效');
      if (input.phase === 'components' && !scope.confirmation?.confirmed) fail(service, '请先明确确认本次页面范围');
      if (input.phase === 'pages' && scope.sourceMode !== 'game-description') fail(service, '页面草案建议需要游戏说明');
      if (input.instructions !== undefined && !text(input.instructions) || input.requestRevision !== undefined && !text(input.requestRevision, 100)) fail(service, '规划要求或修订标识无效');
      const instructions = input.instructions ?? '';
      const key = hash({ phase: input.phase, scopeDigest: scope.digest, instructions, requestRevision: input.requestRevision ?? null });
      const prior = s.requests.find(r => r.key === key);
      if (prior) {
        await service.save(id);
        if (prior.status === 'preparing' && !prior.targetThreadId) {
          const record = await submitEntry(id,prior,submit);
          return { request: copy({ ...prior, ...record }), reused: true, project: copy(service.current(id)) };
        }
        return { request: copy(prior), reused: true, project: copy(service.current(id)) };
      }
      if (s.requests.some(r => !['completed', 'failed'].includes(r.status))) fail(service, '原整套规划仍在处理或结果待核实，请先核对原请求');
      const formal = await suiteStyle(service, id, scope.styleVersionId, scope.styleDigest);
      assertCurrent(service, id, s);
      const styleContext = { id: formal.id, name: formal.name, number: formal.number, digest: formal.digest, rules: copy(formal.rules), page: { id: formal.page.id, name: formal.page.name, width: formal.page.width, height: formal.page.height }, pageDigest: formal.pageDigest, references: formal.references.map(r => ({ id: r.id, name: r.name, role: r.role, file: r.file, path: r.path ?? resolve(service.directory(id), r.file), sha256: r.sha256, width: r.width, height: r.height })), components: formal.components.map(c => ({ component: copy(c.component), version: { id: c.version.id, componentId: c.version.componentId, sha256: c.version.sha256, width: c.version.width, height: c.version.height, path: resolve(service.directory(id), c.version.originalFile) }, row: copy(c.row), taskId: c.taskId })) };
      styleContext.references = await Promise.all(styleContext.references.map(r => requestArtifact(service, id, r)));
      for (const c of styleContext.components) c.version = await requestArtifact(service, id, c.version, `assets/${c.version.id}.png`);
      assertCurrent(service, id, s);
      const frozen = { kind: 'suite-plan', protocol: 1, projectId: id, phase: input.phase, scopeDigest: scope.digest, sourceMode: scope.sourceMode, description: scope.description, pages: copy(scope.pages), styleVersionId: formal.id, styleDigest: formal.digest, style: styleContext, instructions, previousPlanDigest: s.draft?.scopeDigest === scope.digest ? s.draft.digest : null, maxCalls: 0, productionAuthorized: false, taskRef: '.scratch/layerscene/issues/16-ui-suite-component-plan.md' };
      const context = { ...frozen, inputDigest: hash(frozen) }, requestId = `suite-${key}`;
      const entry = { key, requestId, context, text: input.phase === 'pages' ? '根据游戏说明提出待确认页面草案；仅规划，图片调用上限0。' : '按已冻结页面范围与具体正式风格规划逐页五列组件及共用映射；图片调用上限0。', status: 'preparing' };
      s.requests.push(entry); service.current(id).revision++; await service.save(id);
      const record = await submitEntry(id,entry,submit);
      return { request: copy({ ...entry, ...record }), reused: false, project: copy(service.current(id)) };
    });
  }
  const hooks = {
    saveRequest: store.save, restoreRequest: store.restore,
    async prepareRequest(input) {
      const entry = state(service, input.context?.projectId).requests.find(r => r.key === input.context?.requestKey && r.requestId === input.requestId);
      if (!entry || input.text !== entry.text) fail(service, '请从整套规划的已保存范围提交原请求');
      if(entry.context.phase==='design-advice')for(const binding of entry.context.referenceBindings??[])await checkScopedReference(service,planning,entry.context.projectId,binding.reference);
      if(entry.context.existingAssets){
        const c=entry.context,project=service.current(c.projectId);
        if(input.targetThreadId!==c.expectedBinding.targetThreadId||!isDeepStrictEqual(input.expectedBinding,c.expectedBinding))fail(service,'已有素材设计派发与原主聊天职责不符');
        const page=service.pageFor(project,c.pageId);
        assertExistingAssetsScope(service,project,page,c.existingAssets,{start:true});
        if(!isDeepStrictEqual(page,c.page))fail(service,'已有素材设计派发的起点画布已变化');
      }
      return { context: copy(entry.context) };
    },
    async onRecordChange(record) {
      const s = state(service, record.context.projectId), entry = s.requests.find(r => r.requestId === record.requestId);
      if (!entry) fail(service, '原整套规划请求不存在');
      const safe = copy(record); delete safe.persisting; if (safe.application) delete safe.application.project;
      Object.assign(entry, safe); await service.save(record.context.projectId);
    },
    async completeRequest(record, event) {
      return service.candidateOperation(record.context.projectId, async () => {
        const c = record.context, result = event.result, s = state(service, c.projectId);
        const reject = message => ({ status: 'rejected', message, candidate: copy(result ?? null) });
        if(c.phase==='design-advice'){
          const bindings=c.referenceBindings??[],fields=['projectId','pageId','inputDigest','advice',...(bindings.length?['referenceObservations']:[])];
          if(!result||result.projectId!==c.projectId||result.pageId!==c.pageId||result.inputDigest!==c.inputDigest||!text(result.advice)||Object.keys(result).some(key=>!fields.includes(key)))return reject('设计建议须匹配原工程、页面与冻结输入，且只包含文字建议');
          if(c.existingAssets){
            if(record.targetThreadId!==c.expectedBinding.targetThreadId||record.conversation?.bindingGeneration!==c.expectedBinding.planning||record.conversation?.role!=='planning')return reject('设计建议回执与原主聊天规划职责不符');
            try{
              const project=service.current(c.projectId),page=service.pageFor(project,c.pageId);
              assertExistingAssetsScope(service,project,page,c.existingAssets,{start:true});
              if(!isDeepStrictEqual(page,c.page))fail(service,'已有素材设计回执的起点画布已变化');
            }
            catch(error){if(error.status!==409)throw error;return {status:'conflict',message:error.message,candidate:copy(result)};}
          }
          const observations=result.referenceObservations;
          if(bindings.length&&(!Array.isArray(observations)||observations.length!==bindings.length||bindings.some(({referenceId,purpose,scope,reference},index)=>{
            const observation=observations[index];
            return !observation||observation.referenceId!==referenceId||observation.purpose!==purpose||observation.scope!==scope||observation.sha256!==reference.sha256||!text(observation.observed,1200)||!text(observation.usage,1200);
          })))return reject('设计建议缺少逐图观察，或原图、用途与适用范围不匹配。');
          const referenceAdvice=bindings.map(({reference,purpose,scope},index)=>`「${reference.name}」 · ${scopedReferencePurposeLabels[purpose]} · ${scope}\n图中细节：${observations[index].observed.trim()}\n建议用法：${observations[index].usage.trim()}`);
          return {status:'applied',message:'设计建议已保存，可继续讨论或返回画布编辑。',advice:[result.advice,...referenceAdvice].join('\n\n')};
        }
        if (!result || result.projectId !== c.projectId || result.inputDigest !== c.inputDigest || result.scopeDigest !== c.scopeDigest || result.styleVersionId !== c.styleVersionId || result.styleDigest !== c.styleDigest) return reject('回写工程、页面范围或正式风格冻结身份不符');
        const currentDigest = () => s.draft?.scopeDigest === c.scopeDigest ? s.draft.digest : null;
        if (s.scope?.digest !== c.scopeDigest || currentDigest() !== c.previousPlanDigest) return { status: 'conflict', message: '规划期间页面范围或清单已修订，迟到结果保留为候选', candidate: copy(result) };
        try {
          await suiteStyle(service, c.projectId, c.styleVersionId, c.styleDigest);
          assertCurrent(service, c.projectId, s);
          if (c.phase === 'pages') {
            const proposed = suitePages(service, result.pages);
            const scope = await saveSuiteScope(service, c.projectId, { operationId: record.requestId, baseDigest: c.scopeDigest, styleVersionId: c.styleVersionId, sourceMode: 'game-description', description: c.description, pages: proposed });
            return { status: 'applied', message: '页面草案已保存，请修订并明确确认范围', scopeDigest: scope.scope.digest };
          }
          const draft = await storePlan(service, c.projectId, result, c);
          return { status: 'applied', version: draft.version, digest: draft.digest, message: draft.status === 'partial' ? '有效规划已保存，局部问题待明确' : '整套组件清单已保存，可独立导出' };
        } catch (error) { return reject(error.message); }
      });
    },
  };
  return { request, hooks };
}

export function exportSuitePlan(service, id) {
  const s = state(service, id), draft = s.draft;
  if (!draft || draft.scopeDigest !== s.scope?.digest || !s.scope.confirmation?.confirmed) fail(service, '当前已确认范围尚无可导出的组件规划');
  const files = {};
  for (const [index, page] of draft.pages.entries()) files[`pages/${String(index + 1).padStart(2, '0')}-components.md`] = markdown(page.rows);
  const plan = copy({ ...draft, scope: s.scope });
  files['suite-plan.json'] = JSON.stringify(plan, null, 2) + '\n';
  return { plan, files, maxCalls: 0, productionAuthorized: false };
}

export async function reviseSuitePlan(service, id, input) {
  const s = state(service, id), draft = s.draft;
  if (!draft || draft.digest !== input.baseDigest || draft.scopeDigest !== s.scope?.digest || !s.scope.confirmation?.confirmed) fail(service, '清单或页面范围已变化，请查看当前版本后修订');
  if (draft.dialogueRevisionId) fail(service, '请通过工程对话方案版本保存这项清单修订');
  const revised = await storePlan(service, id, input, { ...draft.basis, previousPlanDigest: draft.digest }, { manualRevision: true });
  return { draft: copy(revised), project: copy(service.current(id)) };
}

import { readFile } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { assertVisualCandidateReviewed } from './visual-preservation.js';
import { createSkillAdapter } from './component-generation.js';
import { archivedQualification, archivedBytes } from './portable-project.js';

const copy = value => structuredClone(value);
const hash = value => createHash('sha256').update(Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const fail = (service, message) => { throw service.editError(message, 409); };
const validText = (value, max = 10000) => typeof value === 'string' && value.trim() && value.length <= max;
const rows = value => Array.isArray(value) ? value : [];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const library = p => p.styleLibrary ?? { versions: [], operations: [], pageBindings: {} };

async function referenceBytes(service, id, reference) {
  if (!record(reference) || !validText(reference.id, 100) || !/^[0-9a-f]{64}$/.test(reference.sha256) || !validText(reference.file ?? reference.path)) fail(service, '视觉参考记录结构损坏，请恢复原记录');
  const root = service.directory(id), path = resolve(root, reference.file ?? reference.path ?? '');
  const within = relative(root, path);
  const archived=service.current(id).portableRecovery && reference.path && (!within || within.startsWith('..') || isAbsolute(within)) ? await archivedBytes(service,id,reference.path,reference.sha256) : null;
  if (!archived && (!within || within.startsWith('..') || isAbsolute(within))) fail(service, `参考“${reference.name}”路径不属于当前工程`);
  const bytes = archived??await readFile(path);
  if (hash(bytes) !== reference.sha256) fail(service, `参考“${reference.name}”原图摘要不符`);
  return bytes;
}

async function qualifiedComponent(service, id, version, adapter) {
  const p = service.current(id), generation = version?.generation;
  const task = rows(p.componentGeneration?.tasks).find(t => t?.id === generation?.taskId);
  if (!record(version) || !record(generation) || !version.sha256 || !task || generation.requestId !== task.requestId || generation.approvalId !== task.approval?.id) fail(service, '尚无原skill合格审核与具体素材来源');
  if (!Array.isArray(task.references) || !task.references.length || task.references.some(r => !record(r))) fail(service, '原任务视觉参考记录结构损坏，请恢复原记录');
  const bytes = await service.asset(id, version.id);
  if (hash(bytes) !== version.sha256) fail(service, '原素材摘要不符，请恢复合格原图');
  const root = join(service.directory(id), 'generation', task.id);
  const delivery = await archivedQualification(service,id,version)??await adapter({ operation: 'delivery', operation_id: randomUUID(), arguments: {}, output: join(root, 'workflow'), evidence: join(root, 'evidence'), task: task.id, workflow: task.workflow, owner: `layerscene-${task.id}` });
  if (delivery.summary?.qualification?.all_qualified !== true || delivery.sha256 !== version.sha256 || hash(await readFile(delivery.path)) !== version.sha256) fail(service, '原skill当前合格交付与所用具体素材版本不符');
  return { version: copy(version), component: copy(rows(p.components).find(c => c?.id === version.componentId)), taskId: task.id, row: copy(task.row), approval: copy(task.approval), qualification: copy(delivery), references: copy(task.references) };
}

async function candidate(service, id, { pageId, batchId }, adapter) {
  const p = service.current(id), page = service.pageFor(p, pageId), issues = [], components = [], references = [];
  const batch = rows(p.sceneAssembly?.batches).find(b => b?.id === batchId && b.pageId === page.id);
  const addIssue = (message, extra = {}) => issues.push({ message, ...extra });
  const selected=p.visualDrafts?.pageSelections?.[page.id]??(p.visualDrafts?.selection?.pageId===page.id?p.visualDrafts.selection:null),visual=p.visualDrafts?.candidates.find(c=>c.id===selected?.candidateId);
  try{assertVisualCandidateReviewed(service,id,visual);}catch(error){addIssue(error.message);}
  let assembly;
  if (!batch) addIssue('请先完成本页组件装配并记录布局审核');
  else {
    try {
      assembly = service.assemblyState(id, batch.id);
      for (const member of assembly.members) if (member.status !== 'placed') addIssue(`${member.name}：缺件或尚未装配`, { componentId: member.componentId, instanceId: member.instanceId });
      for (const text of assembly.texts) if (text.status !== 'placed') addIssue(`文字“${text.content}”：待明确关联`, { textRef: text.textRef, instanceId: text.instanceId });
      if (assembly.layout.status !== 'pass' || assembly.status !== 'complete') addIssue('当前画布布局待审核；请完成全屏对照并记录布局合格');
    } catch { addIssue('当前页装配审核记录结构损坏，请恢复原记录'); }
    references.push(copy(batch.source));
  }
  if (!page.instances.some(n => n.type === 'image')) addIssue('当前页缺少合格图片组件');
  const imageInstances = page.instances.filter(n => n.type === 'image');
  for (const instance of imageInstances) {
    const version = rows(p.versions).find(v => v?.id === instance.versionId && v.componentId === instance.componentId);
    try {
      const component = await qualifiedComponent(service, id, version, adapter);
      components.push({ instanceId: instance.id, ...component });
      references.push(...component.references);
    } catch (error) { addIssue(`${instance.name}：${error.code === 'ENOENT' ? '原审核证据或原素材缺失' : error.message}`, { instanceId: instance.id, versionId: instance.versionId }); }
  }
  if (references.some(r => !record(r))) addIssue('当前页视觉参考记录结构损坏，请恢复原记录');
  const uniqueReferences = [...new Map(references.filter(record).map(r => [`${r.id}:${r.sha256}`, r])).values()];
  for (const reference of uniqueReferences) {
    try { await referenceBytes(service, id, reference); }
    catch (error) { addIssue(`视觉参考“${reference.name}”：${error.code === 'ENOENT' ? '原图缺失，请恢复工程参考目录' : error.message}`, { referenceId: reference.id }); }
  }
  return { status: issues.length ? 'candidate' : 'ready', pageId: page.id, batchId: batch?.id, pageDigest: assembly?.pageDigest ?? hash(page), layout: assembly?.layout ?? { status: 'pending' }, qualified: components.length, total: imageInstances.length, issues, components, references: uniqueReferences };
}

export async function styleVersions(service, id, input = {}) {
  const p = service.current(id), s = library(p), adapter = service.styleAdapter ?? createSkillAdapter({runtime:service.workflowRuntime});
  const page = service.pageFor(p, input.pageId), batchId = input.batchId ?? rows(p.sceneAssembly?.batches).filter(b => b?.pageId === page.id).at(-1)?.id;
  const current = await candidate(service, id, { pageId: page.id, batchId }, adapter);
  const versions = [];
  for (const [index, version] of rows(s.versions).entries()) {
    if (!record(version)) {
      versions.push({ id: `unreadable-style-record-${index}`, name: '待恢复的正式记录', available: false, warnings: ['正式版本记录结构损坏，请恢复原记录'], originalRecord: copy(version) });
      continue;
    }
    const warnings = [], { digest, ...body } = version;
    if (hash(body) !== digest) warnings.push('正式版本冻结记录摘要不符，请恢复原工程记录');
    if (!version.rules || !['palette', 'shape', 'material'].every(k => validText(version.rules[k]))) warnings.push('正式风格规则缺失，请恢复原记录');
    if (!Array.isArray(version.components) || !version.components.length) warnings.push('正式版本组件证据缺失，请恢复原记录');
    if (!Array.isArray(version.references) || !version.references.length) warnings.push('正式版本视觉参考证据缺失，请恢复原记录');
    for (const component of rows(version.components)) {
      try { await qualifiedComponent(service, id, component?.version, adapter); }
      catch (error) { warnings.push(`${component?.component?.name ?? component?.instanceId ?? '组件记录'}：${error.code === 'ENOENT' ? '原审核证据或素材缺失' : error.message}`); }
    }
    for (const reference of rows(version.references)) {
      try { await referenceBytes(service, id, reference); }
      catch (error) { warnings.push(`参考“${reference?.name ?? '待恢复'}”：${error.code === 'ENOENT' ? '原图缺失' : error.message}`); }
    }
    versions.push({ ...copy(version), available: !warnings.length, warnings });
  }
  return { candidate: current, versions, selectedVersionId: s.selectedVersionId ?? null, pageBinding: s.pageBindings?.[page.id] ?? null };
}

export async function finalizeStyle(service, id, input) {
  if (!validText(input.operationId, 100) || !/^[\w-]+$/.test(input.operationId)) fail(service, '需要稳定的定稿操作标识');
  const p = service.current(id), existing = library(p);
  if (!Array.isArray(existing.versions) || !Array.isArray(existing.operations) || !record(existing.pageBindings)) fail(service, '正式风格库记录结构损坏，请恢复原记录');
  const prior = existing.operations.find(o => o?.operationId === input.operationId);
  if (prior) {
    if (prior.inputDigest !== hash(input)) fail(service, '定稿操作标识已有其他内容');
    await service.save(id);
    const version = existing.versions.find(v => v?.id === prior.versionId);
    if (!version) fail(service, '原定稿记录缺失，请恢复原记录');
    return { replayed: true, version: copy(version), project: copy(p) };
  }
  if (input.confirmation?.actor !== 'user' || input.confirmation.purpose !== 'production' || input.confirmation.confirmed !== true || !validText(input.confirmation.evidence)) fail(service, '正式风格须由实际用户明确确认定稿');
  if (input.confirmation.source !== undefined && !validText(input.confirmation.source, 200)) fail(service, '定稿来源须为明确文本记录');
  if (!validText(input.name, 120) || !input.rules || !['palette', 'shape', 'material'].every(k => validText(input.rules[k])) || Object.keys(input.rules).some(k => !['palette', 'shape', 'material', 'effects'].includes(k)) || input.rules.effects !== undefined && !validText(input.rules.effects)) fail(service, '请填写风格名称及配色、造型、材质规则');
  const frozen = JSON.stringify(p), current = await candidate(service, id, input, service.styleAdapter ?? createSkillAdapter({runtime:service.workflowRuntime}));
  if (service.current(id) !== p || JSON.stringify(p) !== frozen) fail(service, '核对期间工程已变化，请重新查看定稿状态');
  if (current.pageDigest !== input.pageDigest) fail(service, '当前画布已变化，请重新查看并确认');
  if (current.status !== 'ready') fail(service, current.issues.map(i => i.message).join('；'));
  const version = { id: randomUUID(), status: 'formal', number: existing.versions.length + 1, name: input.name.trim(), createdAt: new Date().toISOString(), page: copy(service.pageFor(p, input.pageId)), pageDigest: current.pageDigest, batchId: current.batchId, layout: copy(current.layout), rules: copy(input.rules), references: current.references, components: current.components, confirmation: { ...copy(input.confirmation), source: input.confirmation.source ?? 'project-finalization-api', at: new Date().toISOString() } };
  version.digest = hash(version);
  p.styleLibrary ??= { versions: [], operations: [], pageBindings: {} };
  p.styleLibrary.versions.push(version);
  p.styleLibrary.operations.push({ operationId: input.operationId, inputDigest: hash(input), versionId: version.id });
  p.styleLibrary.selectedVersionId = version.id;
  p.styleLibrary.pageBindings[version.page.id] = version.id;
  p.revision++;
  await service.save(id);
  return { version: copy(version), project: copy(p) };
}

export async function selectStyleVersion(service, id, input) {
  const p = service.current(id), frozen = JSON.stringify(p), s = library(p);
  if (!rows(s.versions).some(v => v?.id === input.versionId)) fail(service, '正式风格版本不存在');
  const state = await styleVersions(service, id);
  if (service.current(id) !== p || JSON.stringify(p) !== frozen) fail(service, '核对期间工程已变化，请重新选择');
  const version = state.versions.find(v => v.id === input.versionId);
  if (!version.available) fail(service, `正式版本依赖待恢复：${version.warnings.join('；')}`);
  s.selectedVersionId = version.id;
  p.revision++;
  await service.save(id);
  return { project: copy(p), version: copy(version) };
}

export async function styleReference(service, id, { versionId, referenceId }) {
  const version = rows(library(service.current(id)).versions).find(v => v?.id === versionId);
  if (!version) fail(service, '正式风格版本不存在');
  const { digest, ...body } = version;
  if (hash(body) !== digest) fail(service, '正式版本冻结记录摘要不符');
  const reference = rows(version.references).find(r => r?.id === referenceId);
  if (!reference) fail(service, '正式版本中未找到视觉参考');
  return referenceBytes(service, id, reference);
}

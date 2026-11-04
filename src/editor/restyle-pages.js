import { ProjectError } from './project-service.js';
import { digest } from './reference-planning.js';

const fail = message => { throw new ProjectError(message, 409); };
const text = value => typeof value === 'string' && value.trim() && value.length <= 10000;
const copy = value => structuredClone(value);
function preservedContent(input) {
  const labels = { functions: '需保留功能', ordinaryTexts: '普通文字', artworkTexts: '艺术字' }, result = {};
  for (const [key, label] of Object.entries(labels)) {
    const values = input?.[key];
    if (!Array.isArray(values) || values.length > 200 || values.some(v => !text(v)) || key === 'functions' && !values.length) fail(`请明确${label}；没有文字时保留空列表`);
    result[key] = values.map(v => v.trim());
  }
  return result;
}
export function restyleContentItems(c) {
  const content = preservedContent(c.input?.restyleContent);
  return Object.entries(content).flatMap(([kind, values]) => values.map((content, index) => ({ id: `${kind}-${index + 1}`, kind, content })));
}
const description = content => `需保留功能：\n${content.functions.join('\n')}\n普通文字（独立可编辑）：\n${content.ordinaryTexts.join('\n') || '无'}\n艺术字（图片组件）：\n${content.artworkTexts.join('\n') || '无'}`;
function structureFor(c, project) {
  const reference = project.referencePlanning?.references.find(r => r.id === c.structure?.id);
  if (!reference || reference.role !== 'structure' || reference.sha256 !== c.structure.sha256 || c.input.structureReferenceId !== reference.id) fail('上传原图的结构参考归属已变化，请返回参考核对');
  if (c.content !== description(preservedContent(c.input.restyleContent))) fail('需保留内容与冻结需求不符，请返回上传转换入口');
  return reference;
}
export function guardRestyleContent(c, { project } = {}) {
  if (c.mode !== 'restyle') return;
  restyleContentItems(c);
  if (project) structureFor(c, project);
  if (!c.plan || c.restyleReview?.planDigest !== c.plan.digest || c.restyleReview.inputDigest !== c.digest) fail('请先逐项核对上传原图的功能、普通文字及艺术字与当前清单的内容对应');
}

// 上传转换只管理结构和内容约束；规划、正式风格、预览与装配由 style-pages 负责。
export function createRestylePages(service, { planning, stylePages }) {
  const creation = (id, key) => {
    const c = service.current(id).stylePages?.creations.find(c => c.id === key && c.mode === 'restyle');
    if (!c) fail('上传转换记录不存在，请返回原工程核对');
    return c;
  };
  async function start(id, input) {
    const restyleContent = preservedContent(input.restyleContent), p = service.current(id);
    const ref = planning.state(id).references.find(r => r.id === input.structureReferenceId);
    if (!ref || ref.deletedAt || ref.role !== 'structure') fail('上传图必须明确作为结构参考；正式风格负责外观');
    await planning.image(id, ref.id);
    if (service.current(id) !== p || !planning.state(id).references.some(r => r.id === ref.id && r.sha256 === ref.sha256 && r.role === 'structure')) fail('读取期间结构参考或工程已变化，请重新核对');
    const content = description(restyleContent);
    return stylePages.start(id, { ...input, mode: 'restyle', restyleContent, content });
  }
  async function confirmContent(id, input) {
    return service.candidateOperation(id, async () => {
      const c = creation(id, input.creationId), plan = c.plan;
      if (!plan || plan.digest !== input.planDigest || input.actor !== 'user' || !text(input.evidence)) fail('请按当前实际清单逐项核对，并记录明确的内容确认依据');
      structureFor(c, service.current(id));
      await planning.image(id, c.structure.id);
      if (creation(id, c.id) !== c || c.plan !== plan) fail('核对期间工程或实际清单已变化，请重新查看');
      if (plan.ambiguities.length || plan.ordinaryTexts.some(t => t.classification === 'uncertain') || plan.mappings.some(m => m.usage === 'unresolved')) fail('关键内容或组件边界仍待明确，请返回参考与清单修订');
      const preserved = preservedContent(c.input.restyleContent);
      if (plan.ordinaryTexts.length !== preserved.ordinaryTexts.length || plan.artworkTexts.length !== preserved.artworkTexts.length) fail('实际清单文字范围与冻结原图内容不符，请返回需求修订');
      const items = restyleContentItems(c), matches = input.matches;
      if (!Array.isArray(matches) || matches.length !== items.length || new Set(matches.map(m => m.id)).size !== items.length) fail('须完整对应每项原图功能、普通文字和艺术字');
      const textTargets = new Set(), normalized = items.map(item => {
        const m = matches.find(m => m.id === item.id);
        if (!m || !text(m.evidence)) fail(`“${item.content}”缺少实际对应依据`);
        if (item.kind === 'ordinaryTexts') {
          const target = plan.ordinaryTexts[m.textIndex];
          if (!Number.isInteger(m.textIndex) || !target || target.content !== item.content || target.owner !== '独立文字层' || textTargets.has(m.textIndex)) fail(`普通文字“${item.content}”须完整对应独立可编辑文字`);
          textTargets.add(m.textIndex);
          return { ...item, textIndex: m.textIndex, evidence: m.evidence.trim() };
        }
        if (!plan.rows.some(r => r.id === m.componentId)) fail(`“${item.content}”须定位实际图片组件边界`);
        if (item.kind === 'artworkTexts' && !plan.artworkTexts.some(t => t.content === item.content && t.componentId === m.componentId)) fail(`艺术字“${item.content}”须对应已确认的图片组件`);
        return { ...item, componentId: m.componentId, evidence: m.evidence.trim() };
      });
      c.restyleReview = { inputDigest: c.digest, planDigest: plan.digest, structureReferenceId: c.structure.id, structureSha256: c.structure.sha256, matches: normalized, actor: 'user', evidence: input.evidence.trim(), confirmedAt: new Date().toISOString() };
      c.restyleReview.digest = digest(c.restyleReview);
      service.current(id).revision++; await service.save(id);
      return stylePages.inspect(id, c.id);
    });
  }
  return { start, confirmContent, inspect(id, key) { creation(id, key); return stylePages.inspect(id, key); } };
}

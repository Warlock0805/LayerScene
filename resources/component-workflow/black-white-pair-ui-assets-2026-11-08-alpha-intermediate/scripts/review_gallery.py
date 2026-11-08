"""从指定的两步任务或独立复测生成只读图片对照；不扫描共享生图目录。"""
from pathlib import Path
import argparse
import html
import json
from urllib.parse import quote
try:
    from . import workflow_guard as g
    from . import two_stage_workflow as t
    from . import alpha_repeat_workflow as a
    from . import delivery_qualification as q
except ImportError:
    import workflow_guard as g
    import two_stage_workflow as t
    import alpha_repeat_workflow as a
    import delivery_qualification as q


def _text(value):
    return html.escape(str(value)).replace('|', '&#124;').replace('[', '&#91;').replace(']', '&#93;').replace('\n', ' ').replace('\r', ' ')


def _image(path):
    path = Path(path).absolute()
    g._assert_no_reparse_chain(path)
    if not path.is_file():
        raise g.GuardError('画廊图片缺失')
    return '![图片](<' + quote(path.as_posix(), safe='/:') + '>)'


def _delivery_index(output, contract, summary, stages):
    """只从已校验账本和最终文件构造成品索引；绝不用候选填补缺件。"""
    rows = contract.get('rows', [contract.get('row')])
    lines = ['### 成品索引', '',
             '| 展示编号 | 名称 | 账本编号 / 资产名 | 状态 | 已交付原图 |',
             '| --- | --- | --- | --- | --- |']
    for ordinal, row in enumerate(rows, 1):
        cid = row['组件编号']
        display = Path(contract['source_path']).stem + f'-{ordinal:03d}'
        related = [(phase, p) for r, phase, p in stages if r['组件编号'] == cid and p]
        phase = summary.get('final_phases', {}).get(cid)
        if phase is None:
            phase = 'alpha复测' if contract.get('schema') == 'alpha-repeat-v1' else t._stages(row, contract)[-1]
        final_progress = next((p for name, p in related if name == phase), None)
        final = output / (row['组件英文名'] + '.png')
        result, visual = '未生成', '—'
        if cid in summary.get('done', []) and final_progress:
            component = final_progress['components'][0]
            if final.is_file():
                if g.sha256_file(final) != component['output_sha256']:
                    raise g.GuardError('成品摘要与审核记录不一致')
                result = '已交付双联兜底稿' if component['attempt_output_mode'] == '黑白双联图' else '已交付'
                visual = _image(final)
            else:
                result = '已审核，待提交'
        elif related:
            state = related[-1][1]['components'][0]['status']
            result = {'saved': '待视觉审核', 'reviewed': '阶段已审核，未交付',
                      'done': '中间图已通过，未交付', 'rejected_content': '待修复',
                      'failed_max_attempts': '未完成，保留缺件', 'call_reserved': '已预留，调用证据待核对',
                      'dispatched': '已记录派发，等待返回'}.get(state, '未交付：' + state)
        qualification = summary.get('qualification')
        if qualification and qualification['available']:
            entry = next(e for e in qualification['entries'] if e['component_id'] == cid)
            if entry['status'] == 'qualified':
                result = '最终合格'
            elif entry['status'] in {'pending', 'rejected'}:
                result = '待最终复核' if entry['status'] == 'pending' else '最终不合格'
                visual = '—'
        lines.append(f'| {_text(display)} | {_text(row["组件名称"])} | {_text(cid + " / " + row["组件英文名"])} | {_text(result)} | {visual} |')
    return lines + ['', '### 候选与历史证据', '', '以下阶段图不是成品索引；失败候选保留用于诊断。', '']


@g.validation_snapshot.operation(g.GuardError)
def render(outputs):
    """返回Markdown；所有状态及候选来源均取自验证后的指定契约。"""
    lines = ['# 图片验收对照', '', '生成原PNG仅用于展示；可结束不等于图像通过，未审核候选不作为成品。', '']
    seen = set()
    for output in outputs:
        output = Path(output).absolute()
        g._assert_no_reparse_chain(output)
        output = output.resolve()
        if output in seen:
            raise g.GuardError('重复的任务目录')
        seen.add(output)
        try:
            if (output/'two-stage-contract.json').exists():
                summary = t.status(output)
                _, contract = t._contract(output)
                summary['qualification'] = q.project(output, contract, summary)
                stages = [(row, phase, t._load_stage(output, contract, row, phase))
                          for row in contract['rows'] for phase in t.all_stages(row, contract)]
            else:
                summary = a.status(output)
                _, contract, progress = a._load(output)
                stages = [(contract['row'], 'alpha复测', progress)]
        except (TypeError, AttributeError, KeyError, IndexError, ValueError) as exc:
            raise g.GuardError('任务契约或阶段记录无效，不能生成验收画廊') from exc
        lines += ['## ' + _text(output.name), '', '原图：', '', _image(contract['source_path']), '',
                  '任务可结束：' + str(summary['can_finish']), '']
        if 'all_components_delivered' in summary:
            lines += ['全部组件已交付：' + str(summary['all_components_delivered']), '',
                      '全部达到首选格式：' + str(summary['all_preferred_format']), '',
                      '缺件：' + _text('、'.join(summary['missing_components']) or '无'), '']
        qualification = summary.get('qualification')
        if qualification:
            lines += ['最终合格：' + (str(qualification['counts']['qualified']) if qualification['available']
                       else '未确认；下方已交付仅指原文件提交成功，不能作为最终合格数量'), '',
                      '全部最终合格：' + str(qualification['all_qualified']), '']
        evidence = summary.get('call_evidence', {})
        if evidence:
            lines += ['预留数：' + str(evidence.get('reserved_calls', summary.get('reserved_calls'))), '',
                      '有本地返回回执：' + str(evidence.get('recorded_return_receipts')), '',
                      '派发未知：' + str(evidence.get('unknown_dispatch_calls')), '',
                      '实际工具调用总数：未知，需会话工具证据核对；不能按目录数推断。', '']
        lines += _delivery_index(output, contract, summary, stages)
        lines += ['| 组件 | 阶段 | 状态 | 候选原图 | 失败原因 |', '| --- | --- | --- | --- | --- |']
        for row, phase, progress in stages:
            if not progress:
                if phase in {'solid', 'alpha'} and summary.get('final_phases', {}).get(row['组件编号']) == 'direct':
                    lines += [f'| {_text(row["组件名称"])} | {phase} | direct 透明成品已通过，不适用 | — | — |']
                    continue
                if phase == 'alpha' and summary.get('final_phases', {}).get(row['组件编号']) == 'solid':
                    lines += [f'| {_text(row["组件名称"])} | alpha | 首步透明成品已通过，无需生成 | 无需生成 | — |']
                    continue
                if phase == 'recovery' and summary.get('final_phases', {}).get(row['组件编号']) in {'solid', 'alpha', 'single'}:
                    lines += [f'| {_text(row["组件名称"])} | recovery | 正常路线成功，不适用 | 无需生成 | — |']
                    continue
                lines += [f'| {_text(row["组件名称"])} | {phase} | 未创建 | 无 | — |']
                continue
            c = progress['components'][0]
            # 驳回历史与当前候选去重，历史失败同样保留。
            candidates = list(c.get('rejection_history', [])) + [c]
            attempts = set()
            for item in candidates:
                attempt = item.get('attempt_id')
                if attempt in attempts:
                    continue
                attempts.add(attempt)
                candidate = item.get('candidate_path')
                if candidate and g.sha256_file(Path(candidate)) != item.get('candidate_sha256'):
                    raise g.GuardError('候选摘要不符，禁止展示为已核对结果')
                state = c['status'] if attempt == c.get('attempt_id') else 'rejected_content'
                label = {'done':'通过', 'failed_max_attempts':'未通过', 'rejected_content':'未通过'}.get(state, '未完成：'+state)
                reason = item.get('failure_reason') or (item.get('rejection_review') or {}).get('details', '')
                lines += [f'| {_text(row["组件名称"])} | {_text(phase)} | {_text(label)} | {_image(candidate) if candidate else "未保存候选"} | {_text(reason) or "—"} |']
        lines += ['']
    if not seen:
        raise g.GuardError('至少指定一个任务目录')
    return '\n'.join(lines)


def write_gallery(outputs, destination):
    destination = Path(destination).absolute()
    g._assert_no_reparse_chain(destination)
    if destination.exists():
        raise g.GuardError('画廊输出已存在，禁止覆盖')
    content = render(outputs)
    with destination.open('x', encoding='utf-8') as handle:
        handle.write(content)
    return str(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('outputs', nargs='+', type=Path)
    parser.add_argument('--destination', required=True, type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps({'gallery':write_gallery(args.outputs, args.destination)}, ensure_ascii=False))
        return 0
    except (g.GuardError, OSError, ValueError, KeyError) as exc:
        print(json.dumps({'error':str(exc)}, ensure_ascii=False))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

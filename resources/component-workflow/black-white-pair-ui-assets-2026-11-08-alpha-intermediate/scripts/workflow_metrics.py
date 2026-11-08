"""只读汇总显式计时和阶段账本；统计是观察资料，不授予派发或交付权限。"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import math
import statistics
from pathlib import Path

try:
    from . import result_receipt as rr, workflow_guard as g
except ImportError:
    import result_receipt as rr, workflow_guard as g


def _paths(values):
    if type(values) is not list:
        raise g.GuardError('统计输入必须为显式绝对路径数组')
    result = []
    for value in values:
        if not isinstance(value, str) or not Path(value).is_absolute():
            raise g.GuardError('统计文件必须使用绝对路径')
        path = rr._path(Path(value))
        if path in result:
            raise g.GuardError('统计文件重复，禁止重复计数')
        result.append(path)
    return result


def _number(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def _union(intervals):
    total, end = 0, None
    for left, right in sorted(intervals):
        total += max(0, right - max(left, end if end is not None else left))
        end = max(right, end if end is not None else right)
    return round(total, 6)


def summarize(*, timing_files, progress_files):
    timing_paths, progress_paths = _paths(timing_files), _paths(progress_files)
    invalid = []
    stages = Counter()
    failures = {}
    timed = []
    intervals = []
    identities = set()
    phases = ('validation_seconds', 'request_write_seconds', 'operation_seconds',
              'result_write_seconds', 'request_seconds', 'previous_request_gap_seconds')
    for path in timing_paths:
        try:
            data = rr._read_json(path, limit=256 * 1024)
            if (data.get('schema') != 'local-timing-v1'
                    or not all(isinstance(data.get(k), str) and data[k] for k in ('task', 'id', 'output', 'operation'))
                    or not _number(data.get('started_at')) or not _number(data.get('finished_at'))
                    or data['finished_at'] < data['started_at']
                    or not _number(data.get('request_seconds'))
                    or any(data.get(k) is not None and not _number(data[k]) for k in phases)):
                raise g.GuardError('计时记录无效或时钟倒退')
            key = (data['task'], data['output'], data['id'])
            if key in identities:
                raise g.GuardError('重复请求计时，禁止重复统计')
            identities.add(key)
            timed.append(data)
            intervals.append((data['started_at'], data['finished_at']))
        except (g.GuardError, OSError, ValueError, TypeError, AttributeError, KeyError) as exc:
            invalid.append(dict(path=str(path), kind='timing', reason=str(exc)))
    components = outcomes = unknown = 0
    ledger_identities = set()
    for path in progress_paths:
        try:
            data = rr._read_json(path)
            records = data.get('components')
            if data.get('schema_version') != 3 or not isinstance(records, list) or not records:
                raise g.GuardError('阶段账本缺少组件记录')
            # 先验证整个文件的统计结构，失败时不产生部分计数。
            entries = []
            local_ids = set()
            for component in records:
                cid = component.get('component_id')
                binding = component.get('parent_stage')
                if binding is not None and not isinstance(binding, dict):
                    raise g.GuardError('阶段绑定无效')
                phase = binding.get('phase') if binding else 'legacy'
                reserved = component.get('reserved_attempt_ids')
                history = component.get('rejection_history')
                if (not isinstance(cid, str) or not isinstance(phase, str)
                        or not isinstance(reserved, list) or any(not isinstance(a, str) for a in reserved)
                        or len(reserved) != len(set(reserved))
                        or history is not None and not isinstance(history, list)):
                    raise g.GuardError('组件或调用历史结构无效')
                if binding and not all(isinstance(binding.get(k), str) and binding[k]
                                       for k in ('output', 'component_id', 'phase')):
                    raise g.GuardError('阶段身份绑定不完整')
                key = ((binding['output'], binding['component_id'], phase) if binding
                       else (str(path.parent), cid, phase))
                if key in local_ids or key in ledger_identities:
                    raise g.GuardError('重复阶段账本，禁止重复统计')
                local_ids.add(key)
                seen = set()
                rejected = []
                for item in history or []:
                    aid = item.get('attempt_id')
                    review = item.get('rejection_review')
                    if (aid not in reserved or aid in seen or not isinstance(review, dict)
                            or review.get('content_status') not in {'pass', 'fail'}):
                        raise g.GuardError('驳回身份或审核结构无效')
                    seen.add(aid)
                    if review['content_status'] == 'fail':
                        code = 'content_unclassified'
                    elif (review.get('transparency_status') == 'fail'
                          and review.get('transparency_code') in {'opaque', 'background_residue', 'alpha_edges'}):
                        code = review['transparency_code']
                    else:
                        raise g.GuardError('透明失败记录缺少明确类型')
                    rejected.append((code, aid))
                entries.append((phase, history, rejected))
            ledger_identities.update(local_ids)
            for phase, history, rejected in entries:
                components += 1
                stages[phase] += 1
                unknown += history is None
                for code, aid in rejected:
                    outcomes += 1
                    group = failures.setdefault((phase, code), dict(phase=phase, code=code, count=0, examples=[]))
                    group['count'] += 1
                    if len(group['examples']) < 3:
                        group['examples'].append(dict(ledger=str(path), attempt_id=aid))
        except (g.GuardError, OSError, ValueError, TypeError, AttributeError, KeyError) as exc:
            invalid.append(dict(path=str(path), kind='progress', reason=str(exc)))
    sums = {key: dict(seconds=round(sum(row[key] for row in timed if row.get(key) is not None), 6),
                      samples=sum(row.get(key) is not None for row in timed)) for key in phases}
    for value in sums.values():
        if not value['samples']:
            value['seconds'] = None
    by_operation = {}
    for operation in sorted({row['operation'] for row in timed}):
        values = [row['operation_seconds'] for row in timed
                  if row['operation'] == operation and row.get('operation_seconds') is not None]
        by_operation[operation] = dict(samples=len(values),
            median_seconds=statistics.median(values) if values else None,
            total_seconds=round(sum(values), 6) if values else None)
    byte_totals = {key: dict(bytes=sum(row[key] for row in timed if type(row.get(key)) is int and row[key] >= 0),
                            samples=sum(type(row.get(key)) is int and row[key] >= 0 for row in timed))
                   for key in ('request_bytes', 'reply_bytes')}
    return dict(scope='explicit_files_only', display_only=True, current_authority=False,
                requested_files=dict(timing=len(timing_paths), progress=len(progress_paths)),
                invalid_files=invalid,
                timing=dict(records=len(timed), sums=sums, by_operation=by_operation,
                    local_transport_bytes=byte_totals,
                    observed_interval_union_seconds=_union(intervals) if intervals else None,
                    observed_span_seconds=round(max(b for _, b in intervals) - min(a for a, _ in intervals), 6) if intervals else None,
                    generation_seconds=None, visual_review_seconds=None,
                    gap_attribution='unknown', exclusions=['process_startup', 'timing_file_write', 'stdout_delivery']),
                quality=dict(stage_components=components, stages=dict(stages),
                    rejection_records=outcomes, missing_rejection_history=unknown,
                    failures=sorted(failures.values(), key=lambda x: (-x['count'], x['phase'], x['code'])),
                    evidence='recorded_reviews_only', image_integrity_rechecked=False),
                limitations=['操作耗时和、观测区间并集和覆盖跨度含义不同，不代表完整批次墙钟耗时。',
                             '请求间隙不自动归因；未覆盖生成、审核及其他执行者的时间保持未知。',
                             '只汇总已有驳回记录，不推断成功率、不重新审核图片，不修改模板或冻结输入。'])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request', type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        request = rr._read_json(args.request, limit=256 * 1024)
        if type(request) is not dict or set(request) != {'timing_files', 'progress_files'}:
            raise g.GuardError('请求只接受 timing_files 和 progress_files')
        print(json.dumps(summarize(**request), ensure_ascii=True))
        return 0
    except (g.GuardError, OSError, ValueError, TypeError) as exc:
        print(json.dumps(dict(error=str(exc)), ensure_ascii=True))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

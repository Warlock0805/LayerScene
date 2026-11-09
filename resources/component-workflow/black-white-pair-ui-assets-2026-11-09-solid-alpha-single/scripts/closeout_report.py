"""一次只读完成终检回执、原返回、成品绑定及计量核对；仅写独立报告。

不取得锁、不修复账本、不生成审核结论。外部调用真实性仍依赖调用记录的来源；
本地摘要只证明一致性。未提供原返回的预留保持未核验，不推断未调用或允许重发。
"""
from __future__ import annotations

import argparse
import base64
import binascii
import hashlib
import json
from pathlib import Path
import time

try:
    from . import execution_ops as ops, result_receipt as rr, two_stage_workflow as t
    from . import workflow_guard as g, workflow_metrics, usage_report
except ImportError:
    import execution_ops as ops, result_receipt as rr, two_stage_workflow as t
    import workflow_guard as g, workflow_metrics, usage_report


def _require(condition, message):
    if not condition:
        raise g.GuardError(message)


def _json(path, *, limit=rr.MAX_JSON_BYTES):
    path = rr._path(Path(path), must_exist=True)
    raw = g.validation_snapshot.read_bytes(path, g._assert_no_reparse_chain)
    _require(0 < len(raw) <= limit, '证据文件为空或超出大小限制')
    return json.loads(raw.decode('utf-8'), object_pairs_hook=rr._pairs,
                      parse_constant=rr._invalid_constant)


def _pointer(value):
    _require(type(value) is dict and set(value) == {'path', 'sha256'}, '证据需要明确路径和文件摘要')
    path = rr._path(Path(value['path']), must_exist=True)
    _require(g.sha256_file(path) == rr._digest(value['sha256']), '证据文件摘要不匹配')
    return path


def _unlocked(output):
    _require(not any(output.rglob('.workflow.lock'))
             and not any(output.rglob('.workflow-operation.lock')), '图级及阶段仍有锁；保留原收尾责任人')


@g.validation_snapshot.operation(g.GuardError)
def collect(request):
    """返回证据报告；不会写入原图级目录，缺证据时不宣称调用审计完整。"""
    _require(type(request) is dict and {'output', 'finished', 'calls', 'timing_files'} <= set(request)
             and set(request) <= {'output', 'finished', 'calls', 'timing_files', 'usage'}, '收尾请求字段不完整或不受支持')
    output = rr._path(Path(request['output']))
    _unlocked(output)
    finished_path = _pointer(request['finished'])
    finished = _json(finished_path)
    _require(finished.get('output') == str(output) and 'error' not in finished, '终检回执归属不符或记录了错误')
    operation = finished.get('operation')
    result = finished.get('result', {})
    _require(operation in {'advance', 'closeout', 'checkpoint'}
             and (operation != 'advance' or result.get('boundary') == 'finished'), '需要真实 finished 或完整 closeout 回执')
    old = result.get('summary', {})
    _require(old.get('can_finish') is True and old.get('workflow_ended') is True, '回执尚未结束')
    # 恢复/材料变化时不能只相信历史短回执。此处只做一次完整当前检查。
    current = ops._qualified_status(output)
    _require(current.get('can_finish') is True and current.get('workflow_ended') is True, '当前权威状态尚未结束')
    old_compact = old if 'done_count' in old else ops._compact_status(old)
    compact = ops._compact_status(current)
    for key in ('done_count', 'failed_count', 'blocked_count', 'reserved_calls', 'next_action',
                'all_components_delivered', 'circuit_open', 'consecutive_timeouts'):
        _require(old_compact.get(key) == compact.get(key), '终检回执与当前状态不同：' + key)
    _require(old_compact.get('qualification') == compact.get('qualification'), '终检后资格记录变化，需要引用最新终检')
    _, contract = t._contract(output)
    rows = {row['组件编号']: row for row in contract['rows']}
    ledgers = []
    bindings = {}
    for path in sorted(output.glob('stages/*/*/component-progress.json')):
        ledger = _json(path)
        ledgers.append(str(path))
        for component in ledger['components']:
            for binding in component.get('generation_input_bindings', []):
                aid = binding['attempt_id']
                _require(aid not in bindings, '调用绑定重复')
                frozen = _json(_pointer(dict(path=binding['path'], sha256=binding['sha256'])))
                _require(frozen == binding['record'] and frozen['attempt_id'] == aid, '冻结记录与原预留不同')
                _require(g.sha256_file(rr._path(Path(frozen['reference_path']), must_exist=True))
                         == frozen['reference_sha256'], '冻结参考字节变化')
                bindings[aid] = frozen
    _require(sorted(item['reservation_sequence'] for item in bindings.values())
             == list(range(1, current['reserved_calls'] + 1)), '预留序列不完整')
    calls = request['calls']
    _require(type(calls) is list, 'calls 必须是明确的原返回数组')
    checked = set()
    for call in calls:
        _require(type(call) is dict and set(call) == {'attempt_id', 'actual_call', 'result', 'tool_png', 'candidate'},
                 '原返回索引字段不完整')
        aid = call['attempt_id']
        _require(aid in bindings and aid not in checked, '原返回 attempt 重复或不在本图预留中')
        frozen = bindings[aid]
        actual = _json(_pointer(call['actual_call']))
        expected = dict(prompt=frozen['prompt'], referenced_image_paths=[frozen['reference_path']], **frozen['tool_options'])
        _require(actual.get('schema') == 'actual-imagegen-parameters-v1'
                 and actual.get('attempt_id') == aid and actual.get('tool') == 'image_gen.imagegen'
                 and actual.get('parameters') == expected, '实际工具参数与冻结输入不一致')
        obj = _json(_pointer(call['result']))
        url = obj.get('image_url')
        _require(isinstance(url, str) and url.startswith(rr.PREFIX)
                 and len(url) <= rr.MAX_JSON_BYTES, '原返回缺少规范 PNG')
        try:
            pixels = base64.b64decode(url[len(rr.PREFIX):], validate=True)
        except (ValueError, binascii.Error) as exc:
            raise g.GuardError('原返回 PNG 编码无效') from exc
        _require(len(pixels) <= rr.MAX_PNG_BYTES, '原返回 PNG 超出大小限制')
        digest = hashlib.sha256(pixels).hexdigest()
        tool_png = _pointer(call['tool_png'])
        candidate = _pointer(call['candidate'])
        rr._returned_path(obj, tool_png)
        stage = output / 'stages' / frozen['component_id'] / frozen['phase']
        _require(candidate == stage / 'temp' / ('C01.' + aid + '.candidate.png'), '候选不属于本次阶段')
        _require(digest == call['tool_png']['sha256'] == call['candidate']['sha256'], '原返回与工具原图或候选字节不同')
        # 绑定已接收的当前/历史回执，而不是只验证调用者提供的三个文件。
        ledger = _json(stage / 'component-progress.json')
        component = ledger['components'][0]
        receipts = []
        if component.get('attempt_id') == aid:
            receipts.append(component.get('dispatch_receipt'))
        receipts += [r.get('dispatch_receipt') for r in component.get('rejection_history', []) if r.get('attempt_id') == aid]
        fp = rr.result_fingerprint(obj)
        _require(any(type(r) is dict and r.get('result_fingerprint') == fp
                     and r.get('image_sha256') == digest and r.get('forwarded') is True for r in receipts),
                 '原返回未绑定到当前或历史接收回执')
        checked.add(aid)
    formal = []
    for cid in current['done']:
        phase = current['final_phases'][cid]
        component = _json(output / 'stages' / cid / phase / 'component-progress.json')['components'][0]
        final = output / (rows[cid]['组件英文名'] + '.png')
        digest = g.sha256_file(rr._path(final, must_exist=True))
        _require(component['status'] == 'done' and digest == component['output_sha256']
                 == g.sha256_file(rr._path(Path(component['candidate_path']), must_exist=True)), '正式图与已审核候选不同')
        formal.append(dict(component_id=cid, phase=phase, path=str(final), sha256=digest))
    _require(type(request['timing_files']) is list, 'timing_files 必须是明确路径数组')
    for path in request['timing_files']:
        data = _json(path, limit=256 * 1024)
        _require(data.get('output') == str(output), '计时记录属于其他图片')
    metrics = workflow_metrics.summarize(timing_files=request['timing_files'], progress_files=ledgers)
    usage = None
    if 'usage' in request:
        spec = request['usage']
        _require(type(spec) is dict and set(spec) == {'log', 'start_timestamp'}, 'usage 需要明确日志与精确起点')
        log = rr._path(Path(spec['log']), must_exist=True)
        usage = usage_report.summarize(log, start_timestamp=spec['start_timestamp'], end_latest=True)
    _unlocked(output)
    missing_evidence = sorted(set(bindings) - checked)
    complete = not missing_evidence and not metrics['invalid_files']
    return dict(schema='picture-closeout-report-v1', output=str(output), checked_at=int(time.time()),
                workflow_ended=True, state='closeout_verified' if complete else 'verification_incomplete',
                current_authority=False, summary=current, formal=formal, finished=request['finished'],
                returned_pngs_verified=len(checked), reserved_calls=len(bindings),
                unverified_attempts=missing_evidence, call_audit_complete=not missing_evidence,
                actual_calls=None, server_image_tokens=None, metrics=metrics, usage=usage,
                limitations=['原返回和实际参数记录的摘要是本地一致性证据，不是服务端认证。',
                             '未核验的预留可能已有调用；需继续处理原证据，不能重发或退还预算。',
                             '视觉结论来自原审核；此入口不重新看图、不改变资格。'])


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request', required=True, type=Path)
    parser.add_argument('--report', required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        request = rr._read_json(args.request, limit=4 * 1024 * 1024)
        destination = rr._path(args.report)
        output = rr._path(Path(request['output']))
        _require(destination != output and output not in destination.parents, '报告须放在图级目录之外')
        _require(destination.suffix == '.json' and destination.parent.is_dir(), '报告需要现有目录中的 JSON 路径')
        report = collect(request)
        rr._install_record(destination, report)
        print(json.dumps(dict(state=report['state'], report=str(destination), sha256=g.sha256_file(destination),
                              qualified=report['summary'].get('qualification', {}).get('counts', {}).get('qualified'),
                              returned_pngs_verified=report['returned_pngs_verified'],
                              unverified_attempts=len(report['unverified_attempts'])), ensure_ascii=True))
        return 0 if report['state'] == 'closeout_verified' else 3
    except (g.GuardError, OSError, ValueError, TypeError, KeyError, RecursionError):
        print('{"state":"reconcile","code":"closeout_evidence_invalid"}')
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

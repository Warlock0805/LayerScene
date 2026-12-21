"""顺序执行本地事务并返回短回执；不调用模型、不自动重试、不填写视觉结论。

serve 从 stdin 逐行读取小请求，EOF 退出，无网络监听或后台轮询。
每条请求先独占证据目录；同一 ID 再次出现只要求核对原状态，不重放许可。
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import time


def runtime_manifest():
    root = Path(__file__).resolve().parents[1]
    paths = [root / 'SKILL.md', *sorted((root / 'scripts').glob('*.py')),
             *sorted((root / 'references').glob('*.md'))]
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


LOADED_MANIFEST = runtime_manifest()
try:
    from . import execution_ops as ops, workflow_guard as g, result_receipt as rr
except ImportError:
    import execution_ops as ops, workflow_guard as g, result_receipt as rr

OPERATIONS = ('plan-acceptance', 'adopt-acceptance', 'review-standalone', 'block-undispatched', 'defer-infrastructure', 'reject-reviewed', 'qualify', 'advance', 'prepare-call', 'accept-return', 'commit-reviewed', 'inspect', 'checkpoint', 'summary', 'closeout')
ID_RE = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}\Z')
LIMIT = 256 * 1024


def _encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':'), allow_nan=False).encode('utf-8')


def _digest(value):
    return hashlib.sha256(_encoded(value)).hexdigest()


def _request(value):
    if (type(value) is not dict or set(value) != {'id', 'operation', 'arguments'}
            or not isinstance(value['id'], str) or not ID_RE.fullmatch(value['id'])
            or value['operation'] not in OPERATIONS or type(value['arguments']) is not dict):
        raise g.GuardError('请求需要合法 id、operation 和 arguments')
    if 'output' in value['arguments'] or len(_encoded(value)) > LIMIT:
        raise g.GuardError('output 由运行器绑定；请求不接受完整生图对象')
    return value


def project(operation, result):
    """仅投影实际事务结果；短回执不产生许可或新的视觉结论。"""
    if operation == 'plan-acceptance':
        return dict(state='acceptance_plan', official=len(result['official']),
                    candidates=len(result['candidates']), archives=len(result['archives']))
    if operation in {'adopt-acceptance', 'block-undispatched', 'defer-infrastructure'}:
        return result
    if operation == 'reject-reviewed':
        return dict(state='rejected_content', attempt_id=result['attempt_id'],
                    next_action=result['summary']['next_action'])
    if operation in {'qualify', 'review-standalone'}:
        q = result['qualification']
        return dict(state='qualification_recorded', qualified=q['counts']['qualified'],
                    rejected=q['counts']['rejected'], pending=q['counts']['pending'],
                    all_qualified=q['all_qualified'], record_sha256=result['record_sha256'])
    if operation == 'advance':
        if result['boundary'] == 'generate':
            return dict(**project('prepare-call', result['prepared']), boundary='generate',
                        completed_steps=len(result['completed']))
        if result['boundary'] == 'retry_review':
            return dict(state='needs_targeted_retry_review', boundary='retry_review',
                        component_id=result['retry_context']['component_id'],
                        phase=result['retry_context']['phase'],
                        retry_context_sha256=result['retry_context_sha256'])
        return dict(**project('inspect', result), boundary=result['boundary'],
                    completed_steps=len(result['completed']))
    if operation == 'prepare-call':
        return dict(state='permission_consumed', attempt_id=result['attempt_id'],
                    actual_dispatch='unknown')
    if operation == 'accept-return':
        return dict(state='saved_pending_review', attempt_id=result['attempt_id'])
    if operation == 'commit-reviewed':
        return dict(state='delivered' if result['delivered'] else 'stage_done',
                    attempt_id=result['attempt_id'])
    data = result['summary']
    live = operation != 'summary'
    missing = data.get('missing_components_count', len(data.get('missing_components', [])))
    # 没有新策略完成字段的旧任务保持未知，不推断全部成功。
    if 'all_components_delivered' not in data:
        missing = None
    state = ('all_delivered' if data.get('all_components_delivered') is True
             else 'ended_with_missing' if data.get('can_finish') is True and missing
             else 'ended' if data.get('can_finish') is True else 'action_required')
    return dict(state=state if live else 'snapshot', observed_state=state,
                delivered=sum(data.get('delivered_types', {}).values()), missing=missing,
                **({'qualification': data['qualification']} if 'qualification' in data else {}),
                can_finish=data['can_finish'], next_action=data.get('next_action'),
                all_preferred_format=data.get('all_preferred_format'),
                circuit_open=data.get('circuit_open'), consecutive_timeouts=data.get('consecutive_timeouts'),
                consecutive_infrastructure_failures=data.get('consecutive_infrastructure_failures'),
                unknown_dispatch=data.get('call_evidence', {}).get('unknown_dispatch_calls'),
                checked_at=result['captured_at'], live_checked=live)


def work_fields(operation, result):
    """当前执行者的必要输入一次返回；不上送完整历史或审核说明。"""
    if operation == 'reject-reviewed':
        return dict(next=result['summary']['next'], next_action=result['summary']['next_action'])
    if operation == 'advance':
        if result['boundary'] == 'retry_review':
            return {key: result[key] for key in ('retry_context', 'retry_context_sha256')}
        if result['boundary'] == 'review' and 'preflight' in result:
            return dict(next=result['summary']['next'], **work_fields('accept-return', result))
        return (work_fields('prepare-call', result['prepared']) if result['boundary'] == 'generate'
                else dict(next=result['summary']['next']))
    if operation == 'prepare-call':
        keys = ('component_id', 'phase', 'attempt_id', 'input_record_path', 'frozen_input')
    elif operation == 'accept-return':
        keys = ('component_id', 'phase', 'attempt_id', 'candidate_path', 'image_sha256',
                'qa_record', 'previews', 'size', 'alpha0', 'alpha255', 'partial', 'visual_status')
        if 'preflight' in result:
            keys += ('preflight', 'visual_inputs')
    elif operation == 'inspect':
        return dict(next=result['summary']['next'])
    else:
        return {}
    return {key: result[key] for key in keys}


class LocalRunner:
    def __init__(self, output, evidence, task, *, read_only=False):
        if not isinstance(task, str) or not ID_RE.fullmatch(task):
            raise g.GuardError('task 需要安全的短标识')
        if runtime_manifest() != LOADED_MANIFEST:
            raise g.GuardError('运行库已变化；先保存返回，在安全边界启动全新进程')
        self.output = rr._path(Path(output))
        self.evidence = rr._path(Path(evidence))
        self.task = task
        self.read_only = read_only
        self.binding = dict(schema='local-runner-v1', task=task, output=str(self.output))
        if read_only:
            if rr._read_json(self.evidence / 'binding.json', limit=LIMIT) != self.binding:
                raise g.GuardError('回执目录归属不符')
        else:
            self.evidence.mkdir(parents=True, exist_ok=True)
            ops._install_bytes(self.evidence / 'binding.json', _encoded(self.binding))
        self.version = _digest(LOADED_MANIFEST)
        self._last_return = None
        self._computations = g.validation_snapshot.ComputationCache(self.version)

    def close(self):
        self._computations.clear()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def execute(self, request, *, include_work=False):
        started = time.perf_counter()
        measure = dict(schema='local-timing-v1', started_at=time.time(), task=self.task,
                       output=str(self.output), version=self.version,
                       previous_request_gap_seconds=(None if self._last_return is None else
                           round(max(0, started - self._last_return), 6)))
        try:
            with self._computations.activate():
                reply = self._execute(request, include_work=include_work, measure=measure)
                if reply.get('state') == 'reconcile':
                    self._computations.clear()
                return reply
        finally:
            target = measure.pop('_target', None)
            measure['finished_at'] = time.time()
            measure['request_seconds'] = round(time.perf_counter() - started, 6)
            measure['excluded'] = ['timing_file_write', 'stdout_delivery', 'process_startup']
            # 统计不属于工作流许可；写统计失败不能丢弃已持久化的事务回执。
            if target is not None:
                try:
                    ops._install_bytes(target / 'timing.json', _encoded(measure))
                except (g.GuardError, OSError, ValueError, TypeError):
                    pass
            self._last_return = time.perf_counter()

    def _execute(self, request, *, include_work, measure):
        entry = time.perf_counter()
        if type(include_work) is not bool:
            raise g.GuardError('include_work 必须为布尔值')
        if self.read_only:
            raise g.GuardError('只读核对不能执行事务')
        request = _request(request)
        if request['operation'] == 'advance' and not include_work:
            raise g.GuardError('advance 必须同次接收下一步工作数据；使用 --work')
        if runtime_manifest() != LOADED_MANIFEST:
            raise g.GuardError('运行库已变化；禁止混用新旧模块')
        if rr._read_json(self.evidence / 'binding.json', limit=LIMIT) != self.binding:
            raise g.GuardError('回执目录绑定已改变')
        target = self.evidence / request['id']
        g._assert_no_reparse_chain(target)
        try:
            target.mkdir()
        except FileExistsError:
            return dict(id=request['id'], state='reconcile', code='request_seen',
                        receipt=request['id'])
        # 该标记是传输去重依据，不是预算、派发或工作流账本。
        measure.update(id=request['id'], operation=request['operation'], _target=target,
                       validation_seconds=round(time.perf_counter() - entry, 6))
        envelope = dict(**self.binding, request=request, version=self.version)
        started = time.perf_counter()
        ops._install_bytes(target / 'request.json', _encoded(envelope))
        measure['request_write_seconds'] = round(time.perf_counter() - started, 6)
        started = time.perf_counter()
        operation = request['operation']
        try:
            action = ops.checkpoint if operation == 'closeout' else getattr(ops, operation.replace('-', '_'))
            result = action(output=self.output, **request['arguments'])
            record = dict(**self.binding, id=request['id'], operation=operation,
                          request_sha256=_digest(envelope), version=self.version,
                          local_seconds=round(time.perf_counter() - started, 6), result=result)
            brief = project(operation, result)
        except (g.GuardError, OSError, ValueError, TypeError, KeyError) as exc:
            record = dict(**self.binding, id=request['id'], operation=operation,
                          request_sha256=_digest(envelope), version=self.version,
                          local_seconds=round(time.perf_counter() - started, 6),
                          error_type=type(exc).__name__, error=str(exc))
            brief = dict(state='reconcile', code='local_operation_failed',
                         reason=str(exc)[:300], next_action='reconcile_same_attempt_no_resend')
            if operation == 'accept-return':
                brief['issue'] = record['issue'] = ops.return_issue(exc)
        # 若保存这里失败，已有 request.json 阻止自动重放；按权威账本恢复原事务。
        measure['operation_seconds'] = record['local_seconds']
        measure['operation_succeeded'] = 'result' in record
        if 'result' in record:
            focus = record['result'].get('prepared', record['result'])
            measure['boundary_component_id'] = focus.get('component_id')
            measure['boundary_phase'] = focus.get('phase')
            measure['boundary_attempt_id'] = focus.get('attempt_id')
            measure['boundary'] = record['result'].get('boundary')
            measure['completed_steps'] = len(record['result'].get('completed', []))
        # 字节量仅衡量本地交接，不估算模型 token 或生图费用。
        measure['request_bytes'] = len(_encoded(envelope))
        write_started = time.perf_counter()
        ops._install_bytes(target / 'result.json', _encoded(record))
        measure['result_write_seconds'] = round(time.perf_counter() - write_started, 6)
        measure['receipt_sha256'] = _digest(record)
        reply = dict(id=request['id'], receipt=request['id'], sha256=_digest(record), **brief)
        if include_work and 'result' in record:
            reply['work'] = work_fields(operation, record['result'])
        measure['reply_bytes'] = len(_encoded(reply))
        return reply

    def verify(self, request, reply):
        """验证交接绑定和内容摘要；不把历史回执升级为当前授权。"""
        request = _request(request)
        if type(reply) is not dict or reply.get('id') != request['id'] or reply.get('receipt') != request['id']:
            raise g.GuardError('短回执与分配请求不符')
        target = self.evidence / request['id']
        envelope = rr._read_json(target / 'request.json', limit=LIMIT)
        if any(envelope.get(k) != v for k, v in self.binding.items()) or envelope.get('request') != request:
            raise g.GuardError('完整回执任务或请求绑定不符')
        record = rr._read_json(target / 'result.json')
        if (any(record.get(k) != v for k, v in self.binding.items())
                or record.get('id') != request['id'] or record.get('operation') != request['operation']
                or record.get('request_sha256') != _digest(envelope)
                or record.get('version') != envelope.get('version') or reply.get('sha256') != _digest(record)):
            raise g.GuardError('完整回执摘要或归属不符')
        brief = (dict(state='reconcile', code='local_operation_failed',
                      reason=record['error'][:300], next_action='reconcile_same_attempt_no_resend') if 'error' in record
                 else project(record['operation'], record['result']))
        if 'issue' in record:
            brief['issue'] = record['issue']
        expected = dict(id=request['id'], receipt=request['id'], sha256=_digest(record), **brief)
        if 'work' in reply and 'result' in record:
            expected['work'] = work_fields(record['operation'], record['result'])
        if reply != expected:
            raise g.GuardError('短状态与完整回执不一致')
        return dict(receipt_verified=True, current_authority=False, **expected)


def parse_line(line):
    if len(line.encode('utf-8')) > LIMIT:
        raise g.GuardError('请求超过大小上限')
    return _request(json.loads(line, object_pairs_hook=rr._pairs, parse_constant=rr._invalid_constant))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['run', 'serve', 'verify'])
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--evidence', required=True, type=Path)
    parser.add_argument('--task', required=True)
    parser.add_argument('--request', type=Path)
    parser.add_argument('--reply', type=Path)
    parser.add_argument('--work', action='store_true', help='同次返回当前执行者需要的冻结输入或预览，不用于上级最终回执')
    args = parser.parse_args(argv)
    try:
        runner = LocalRunner(args.output, args.evidence, args.task, read_only=args.mode == 'verify')
        with runner:
            if args.mode == 'serve':
                if args.request or args.reply:
                    raise g.GuardError('serve 只从 stdin 读取请求')
                while True:
                    line = sys.stdin.readline(LIMIT + 1)
                    if not line:
                        break
                    reply = runner.execute(parse_line(line), include_work=args.work)
                    print(json.dumps(reply, ensure_ascii=True, separators=(',', ':')), flush=True)
            else:
                if args.request is None or (args.mode == 'verify') != (args.reply is not None):
                    raise g.GuardError('run 需要 request；verify 需要 request 和 reply')
                request = rr._read_json(args.request, limit=LIMIT)
                reply = (runner.verify(request, rr._read_json(args.reply, limit=LIMIT))
                         if args.mode == 'verify' else runner.execute(request, include_work=args.work))
                print(json.dumps(reply, ensure_ascii=True, separators=(',', ':')))
                return 3 if reply['state'] == 'reconcile' else 0
        return 0
    except (g.GuardError, OSError, ValueError, TypeError, KeyError, RecursionError):
        # 不回显调用者输入或大结果；已有证据目录保留，父任务检查同一请求。
        print('{"state":"reconcile","code":"invalid_request_or_runtime"}', file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

"""LayerScene 到原组件 skill 的本地适配；不调用模型、不产生视觉结论。"""
import json
import base64
import binascii
import hashlib
import io
import sys
import time
import subprocess
from pathlib import Path


def runtime_status(output, g, t, lr):
    """核对原任务冻结清单；只返回诊断，不替换原规则或写入清单。"""
    try:
        matches = t._read(output / 'layerscene-runtime.json') == lr.runtime_manifest()
        return dict(matches=matches, diagnostic=None if matches else '原任务冻结运行库清单不兼容，请保全原成果并在对应版本核对原记录，禁止新增派发')
    except FileNotFoundError:
        return dict(matches=False, diagnostic='原任务冻结运行库清单缺失，请保全原成果并恢复原 layerscene-runtime.json 后核对；已有 PNG 与审核历史仍可查看')
    except (OSError, ValueError, g.GuardError) as exc:
        return dict(matches=False, diagnostic='原任务冻结运行库清单不可读取，请保全原成果并核对原记录：' + str(exc))


def inspect_authority(output, request, g, t, ops, lr):
    """读取原契约和已验证阶段；锁诊断不改变账本或获取写入许可。"""
    def lock_state(path):
        if not path.exists():
            return dict(state='missing', path=str(path), diagnostic='锁文件不存在，需官方恢复')
        try:
            lock = g._read_lock(path)
            active = int(lock['lease_until']) >= int(time.time())
            return dict(state='active' if active else 'expired', path=str(path), lock=lock,
                owner_match=lock['owner'] == request['owner'] and lock['run_id'] == request['task'])
        except (g.GuardError, ValueError, TypeError, KeyError) as exc:
            return dict(state='corrupt', path=str(path), diagnostic=str(exc))

    output, contract = t._contract(output)
    status, result = t.status(output), ops.inspect(output)
    pause_path = output / 'workflow-paused.json'
    paused = pause_path.exists()
    if paused and t._read(pause_path).get('parent_contract_sha256') != contract['contract_sha256']:
        raise g.GuardError('暂停记录与当前契约不匹配')
    stages, locks = [], []
    for row in contract['rows']:
        cid = row['组件编号']
        for phase in t.all_stages(row, contract):
            progress = t._load_stage(output, contract, row, phase)
            if progress:
                directory = output / 'stages' / cid / phase
                stages.append(dict(component_id=cid, phase=phase, directory=str(directory), progress=progress))
                locks.append(dict(component_id=cid, phase=phase, **lock_state(directory / '.workflow.lock')))
    identity = contract['component_identities']['C01']
    runtime = runtime_status(output, g, t, lr)
    return dict(result=result, status=status, stages=stages, paused=paused,
        initialization=dict(identity=identity, identity_sha256=g._canonical_sha256(identity),
            contract_sha256=contract['contract_sha256']),
        locks=dict(parent=lock_state(output / '.workflow.lock'), stages=locks),
        runtime=runtime, dispatchGranted=False)


def reconcile_operation(output, request, args, g, lr):
    """只核对指定原事务的完整证据，不执行事务或重新授予派发。"""
    from scripts import result_receipt as rr
    operation_id = args.get('operation_id')
    if not isinstance(operation_id, str) or not lr.ID_RE.fullmatch(operation_id):
        raise g.GuardError('原操作标识不合法')
    expected_operation, expected_args = args.get('expected_operation'), args.get('expected_arguments')
    if expected_operation not in lr.OPERATIONS or type(expected_args) is not dict:
        raise g.GuardError('核对需要原操作及完整输入参数')
    target = Path(request['evidence']) / operation_id
    g._assert_no_reparse_chain(target)
    envelope = rr._read_json(target / 'request.json', limit=lr.LIMIT)
    record = rr._read_json(target / 'result.json')
    original = lr._request(envelope.get('request'))
    if original['id'] != operation_id or original['operation'] != expected_operation:
        raise g.GuardError('原事务操作或请求绑定不符')
    actual_args = dict(original['arguments'])
    if expected_operation != 'inspect':
        if actual_args.get('owner') != request['owner'] or actual_args.get('run_id') != request['task']:
            raise g.GuardError('原事务执行身份与当前任务绑定不符')
        for key in ('owner', 'run_id', 'fencing_token'):
            actual_args.pop(key, None)
    expected_args = dict(expected_args)
    # ready 是派发前检查，既有 LocalRunner 原请求不保存此字段。
    if expected_operation == 'advance':
        expected_args.pop('ready', None)
    if actual_args != expected_args:
        raise g.GuardError('原事务输入参数不符，保留现场核对')
    if ('result' in record) == ('error' in record):
        raise g.GuardError('原事务完整结果缺失或矛盾')
    brief = (dict(state='reconcile', code='local_operation_failed', reason=record['error'][:300],
        next_action='reconcile_same_attempt_no_resend') if 'error' in record
        else lr.project(original['operation'], record['result']))
    reply = dict(id=operation_id, receipt=operation_id, sha256=lr._digest(record), **brief)
    with lr.LocalRunner(output, Path(request['evidence']), request['task'], read_only=True) as runner:
        verified = runner.verify(original, reply)
    return dict(receipt_verified=verified['receipt_verified'], current_authority=False,
        dispatchGranted=False, original_operation=expected_operation, operation_id=operation_id,
        result=record.get('result'), error=record.get('error'), evidence=str(target / 'result.json'))


def preserve_return(output, args, g, t):
    """核验原预留的迟到对象；不接收候选或改变当前阶段。"""
    from scripts import result_receipt as rr
    from PIL import Image
    component_id, phase, attempt_id = args.get('component_id'), args.get('phase'), args.get('attempt_id')
    if not isinstance(attempt_id, str) or not rr.re.fullmatch(r'[A-Za-z0-9_-]{1,128}', attempt_id):
        raise g.GuardError('attempt ID 格式错误')
    output, contract = t._contract(output)
    row = next((row for row in contract['rows'] if row['组件编号'] == component_id), None)
    if not row or phase not in t.all_stages(row, contract):
        raise g.GuardError('组件或阶段不属于原契约')
    progress = t._load_stage(output, contract, row, phase)
    bindings = [] if progress is None else [binding for binding in progress['components'][0].get('generation_input_bindings', []) if binding['attempt_id'] == attempt_id]
    if len(bindings) != 1:
        raise g.GuardError('原 attempt 没有唯一冻结输入绑定')
    binding = bindings[0]
    input_path = rr._path(Path(binding['path']), must_exist=True)
    frozen = rr._read_json(input_path)
    if (g.sha256_file(input_path) != binding['sha256'] or frozen != binding['record']
            or frozen.get('component_id') != component_id or frozen.get('phase') != phase
            or frozen.get('parent_contract_sha256') != contract['contract_sha256']):
        raise g.GuardError('原 attempt 冻结输入摘要或归属不符')
    source = rr._path(Path(args['result_json_path']), must_exist=True)
    expected_path = rr._path(output.parent / 'returns' / (attempt_id + '.json'))
    if source != expected_path:
        raise g.GuardError('原结果路径不属于指定 attempt')
    if args.get('forwarded') is not True:
        raise g.GuardError('需要实际返回上下文确认已转发同一结果对象')
    fingerprint, image_sha256 = rr._digest(args['expected_result_fingerprint']), rr._digest(args['expected_image_sha256'])
    result = rr._read_json(source)
    if type(result) is not dict or set(result) - {'image_url', 'output_hint'}:
        raise g.GuardError('工具结果字段不受支持或存在多图/别名歧义')
    url = result.get('image_url')
    if not isinstance(url, str) or not url.startswith(rr.PREFIX):
        raise g.GuardError('工具结果需要唯一 PNG data URL')
    if 'output_hint' in result and not isinstance(result['output_hint'], str):
        raise g.GuardError('output_hint 必须是字符串')
    if rr.result_fingerprint(result) != fingerprint:
        raise g.GuardError('完整工具对象与预期指纹不匹配')
    try:
        payload = base64.b64decode(url[len(rr.PREFIX):].rstrip('\r\n'), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise g.GuardError('PNG data URL 编码无效') from exc
    if not payload or len(payload) > rr.MAX_PNG_BYTES:
        raise g.GuardError('PNG 数据为空或超过大小上限')
    if hashlib.sha256(payload).hexdigest() != image_sha256:
        raise g.GuardError('工具对象 PNG 与预期图像摘要不匹配')
    if not payload.startswith(g.PNG_SIGNATURE) or not payload.endswith(b'\x00\x00\x00\x00IEND\xaeB`\x82'):
        raise g.GuardError('原返回不是完整 PNG')
    try:
        with Image.open(io.BytesIO(payload)) as image:
            if image.format != 'PNG' or getattr(image, 'n_frames', 1) != 1:
                raise g.GuardError('只接受单帧 PNG')
            image.verify()
        with Image.open(io.BytesIO(payload)) as image:
            image.load()
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        raise g.GuardError('原返回 PNG 像素或校验数据无效') from exc
    if args.get('returned_path') is not None:
        local = rr._returned_path(result, Path(args['returned_path']))
        if g.sha256_file(local) != image_sha256:
            raise g.GuardError('明确返回的本地 PNG 与对象图像摘要不匹配')
        g.validate_png(local)
    return dict(preserved=True, attempt_id=attempt_id, phase=phase,
        result_fingerprint=fingerprint, image_sha256=image_sha256, dispatchGranted=False)


def main():
    request = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
    sys.path.insert(0, request['skill_root'])
    from scripts import workflow_guard as g, two_stage_workflow as t
    from scripts import component_identity as ci, execution_ops as ops, local_runner as lr
    from scripts import workflow_ops as wo
    output = Path(request['output'])
    g._assert_no_reparse_chain(output)
    action, args = request['operation'], request.get('arguments', {})
    if action == 'reference':
        result = ci.make_reference(Path(args['source']), Path(args['destination']), args['box'])
    elif action in {'initialize', 'initialize-successor', 'initialize-alpha-intermediate', 'initialize-alpha-single', 'initialize-alpha-solid-single'}:
        # 派生五列表只重编号，完整批准清单与映射保留在同一确认凭据中。
        entries = [(Path(item['path']), item['revision']) for item in args['entries']]
        receipt = g.build_confirmation_receipt(entries, evidence_ref=args['evidence_ref'],
            confirmation_id=args['confirmation_id'], confirmed_at=args['confirmed_at'], output_policy=g.DIRECT_FIRST_POLICY)
        ops._install_bytes(Path(args['receipt_path']), lr._encoded(receipt))
        storage = wo.preflight(output.parent)
        initialize = t.initialize_intermediate if action in {'initialize-alpha-intermediate', 'initialize-alpha-single', 'initialize-alpha-solid-single'} else t.initialize_successor if action == 'initialize-successor' else t.initialize
        extra = dict(intermediate=args['intermediate']) if action in {'initialize-alpha-intermediate', 'initialize-alpha-single', 'initialize-alpha-solid-single'} else dict(predecessor=args['predecessor']) if action == 'initialize-successor' else {}
        lock = initialize(Path(args['source']), Path(args['listing']), output,
            receipt=receipt, owner=request['owner'], run_id=request['task'],
            call_limit=args['call_limit'], identity_specs={'C01': args['identity']},
            fallback_specs={'C01': args['fallback']} if args.get('fallback') else {},
            phase_call_limits=args.get('phase_call_limits'), **extra)
        contract = t._read(output / 'two-stage-contract.json')
        result = dict(lock=lock, contract_sha256=contract['contract_sha256'],
            storage_preflight=storage,
            identity=contract['component_identities']['C01'],
            identity_sha256=g._canonical_sha256(contract['component_identities']['C01']))
        g.atomic_write_json(output / 'layerscene-runtime.json', lr.runtime_manifest())
    elif action == 'inspect':
        result = inspect_authority(output, request, g, t, ops, lr)
    elif action == 'predecessor-inspect':
        if args.get('component_id', 'C01') != 'C01':
            raise g.GuardError('前驱核验仅支持冻结单件 C01')
        script = Path(__file__).resolve().parents[2] / 'resources' / 'component-workflow' / 'black-white-pair-ui-assets-2026-11-07-successor' / 'scripts' / 'successor_workflow.py'
        process = subprocess.run([sys.executable, '-B', str(script), '--inspect', request['skill_root'], str(output)],
            input=json.dumps(args.get('expected', {}), ensure_ascii=False), capture_output=True,
            text=True, encoding='utf-8', timeout=60)
        result = json.loads(process.stdout)
        if process.returncode or result.get('error'):
            raise g.GuardError(result.get('error', '前驱原冻结权威核验失败'))
    elif action == 'alpha-intermediate-inspect':
        if args.get('component_id', 'C01') != 'C01':
            raise g.GuardError('中间图核验仅支持冻结单件 C01')
        script = Path(__file__).resolve().parents[2] / 'resources' / 'component-workflow' / 'black-white-pair-ui-assets-2026-11-08-alpha-intermediate' / 'scripts' / 'intermediate_workflow.py'
        process = subprocess.run([sys.executable, '-B', str(script), '--inspect', request['skill_root'], str(output)],
            input=json.dumps(args.get('expected', {}), ensure_ascii=False), capture_output=True,
            text=True, encoding='utf-8', timeout=60)
        result = json.loads(process.stdout)
        if process.returncode or result.get('error'):
            raise g.GuardError(result.get('error', '合格中间图原冻结权威核验失败'))
    elif action == 'alpha-single-inspect':
        if args.get('component_id', 'C01') != 'C01':
            raise g.GuardError('中间图核验仅支持冻结单件 C01')
        script = Path(__file__).resolve().parents[2] / 'resources' / 'component-workflow' / 'black-white-pair-ui-assets-2026-11-09-alpha-single' / 'scripts' / 'intermediate_workflow.py'
        process = subprocess.run([sys.executable, '-B', str(script), '--inspect', request['skill_root'], str(output)],
            input=json.dumps(args.get('expected', {}), ensure_ascii=False), capture_output=True,
            text=True, encoding='utf-8', timeout=60)
        result = json.loads(process.stdout)
        if process.returncode or result.get('error'):
            raise g.GuardError(result.get('error', '合格中间图原冻结权威核验失败'))
    elif action == 'alpha-solid-single-inspect':
        if args.get('component_id', 'C01') != 'C01':
            raise g.GuardError('中间图核验仅支持冻结单件 C01')
        script = Path(__file__).resolve().parents[2] / 'resources' / 'component-workflow' / 'black-white-pair-ui-assets-2026-11-09-solid-alpha-single' / 'scripts' / 'intermediate_workflow.py'
        process = subprocess.run([sys.executable, '-B', str(script), '--inspect', request['skill_root'], str(output)],
            input=json.dumps(args.get('expected', {}), ensure_ascii=False), capture_output=True,
            text=True, encoding='utf-8', timeout=60)
        result = json.loads(process.stdout)
        if process.returncode or result.get('error'):
            raise g.GuardError(result.get('error', '合格中间图原冻结权威核验失败'))
    elif action == 'reconcile-operation':
        result = reconcile_operation(output, request, args, g, lr)
    elif action == 'preserve-return':
        result = preserve_return(output, args, g, t)
    else:
        runtime = runtime_status(output, g, t, lr)
        if not runtime['matches']:
            raise g.GuardError(runtime['diagnostic'])
        if action != 'resume':
            lock = g._read_lock(output / '.workflow.lock')
            kw = dict(owner=request['owner'], run_id=request['task'], fencing_token=lock['fencing_token'])
        if action == 'delivery':
            status = ops.inspect(output)['summary']
            if not status.get('qualification', {}).get('all_qualified'):
                raise g.GuardError('组件尚未通过原skill完整单件审核与交付')
            contract = t._read(output / 'two-stage-contract.json')
            row = contract['rows'][0]
            from scripts import delivery_qualification as dq
            qualification = dq.project(output, contract, t.status(output))
            entry = next(e for e in qualification['entries'] if e['component_id'] == row['组件编号'])
            path = Path(entry['path'])
            result = dict(path=str(path), sha256=g.sha256_file(path), info=g.validate_png(path), summary=status)
        elif action == 'reuse-candidate':
            plan = ops.plan_acceptance(output)
            candidates = [c for c in plan['candidates'] if c['component_id'] == 'C01' and c['phase'] == args['phase'] and c['sha256'] == args['sha256']]
            if len(candidates) != 1:
                raise g.GuardError('原skill候选归属或摘要不符')
            result = candidates[0]
        elif action == 'raw-reuse':
            from scripts import standalone_acceptance as sa
            event = args['event']
            journal = output / sa.NAME
            if not journal.exists():
                ops.adopt_acceptance(output, authorization=event['delivery']['authorization'], scope=['C01'],
                    contract_sha256=t._read(output / 'two-stage-contract.json')['contract_sha256'], **kw)
            current = t._read(journal)
            if event in current['reviews']:
                result = dict(qualification=ops.inspect(output)['summary']['qualification'], recovered=True)
            else:
                result = ops.review_standalone(output, events=[event], previous_sha256=g.sha256_file(journal), **kw)
        elif action == 'timeout':
            # elapsed_seconds 必须来自实际工具等待证据，预留年龄不能作为依据。
            if args.get('tool_wait_seconds', 0) < 300 or not args.get('tool_evidence'):
                raise g.GuardError('登记超时需要实际工具连续等待至少五分钟的证据')
            with t.operation_guard(output):
                _, _, stage, progress, skw = ops._context(output, 'C01', args['phase'], args['attempt_id'], **kw)
                g.defer_timeout_and_persist(stage / 'component-progress.json', progress, 'C01',
                    elapsed_seconds=args['tool_wait_seconds'], **skw)
            result = dict(summary=ops.inspect(output)['summary'])
        elif action == 'pause':
            result = wo.pause(output, **kw)
        elif action == 'resume':
            if args.get('executor_ended') is not True or not args.get('evidence'):
                raise g.GuardError('恢复需要旧执行者已结束及原调用核对证据')
            result = wo.resume(output, owner=request['owner'], run_id=request['task'],
                circuit_reset_reason=args.get('circuit_reset_reason'))
            result['dispatchGranted'] = False
        elif action in {'requeue-timeout', 'finalize-timeout'}:
            (t.requeue_timeout if action == 'requeue-timeout' else t.finalize_timeout)(output, **kw)
            result = dict(summary=ops.inspect(output)['summary'])
        else:
            allowed = {'advance', 'accept-return', 'commit-reviewed', 'reject-reviewed', 'inspect', 'block-undispatched'}
            if action not in allowed:
                raise g.GuardError('不支持的组件协调操作')
            if action == 'advance':
                before = t.status(output)
                phase = (before.get('next') or {}).get('phase')
                ready = args.pop('ready', {})
                if before['next_action'] in {'prepare_stage', 'reserve_new_call', 'reserve_existing_attempt', 'resolve_rejection_without_resend'}:
                    if not ready.get('executor') or ready.get('storage_verified') is not True:
                        raise g.GuardError('临预留前需要执行者和保存链路就绪')
                    # 独立后继的首次 solid 由图级执行者启动；alpha 保持全新执行者门禁。
                    successor = t._contract(output)[1].get('successor_policy') == 'reviewed-direct-failure-successor-v1'
                    if phase == 'alpha' or (phase == 'solid' and before['next_action'] == 'prepare_stage' and not successor):
                        if ready.get('fork_turns') != 'none' or ready.get('fresh') is not True or ready.get('executor') in ready.get('used_executors', []):
                            raise g.GuardError('alpha需要全新fork_turns=none执行者')
            if action == 'inspect':
                arguments = args
            else:
                arguments = dict(**args, **kw)
            with lr.LocalRunner(output, Path(request['evidence']), request['task']) as runner:
                reply = runner.execute(dict(id=request['operation_id'], operation=action, arguments=arguments), include_work=True)
            record_path = Path(request['evidence']) / request['operation_id'] / 'result.json'
            record = t._read(record_path) if record_path.exists() else {}
            result = dict(reply=reply, result=None if reply.get('code') == 'request_seen' else record.get('result'),
                error=record.get('error'), evidence=str(record_path))
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'error': str(exc)}, ensure_ascii=False))
        sys.exit(1)

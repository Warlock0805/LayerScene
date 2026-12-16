"""合并本地机械步骤；不调用生图，不自动填写视觉通过。

每个入口继续使用原事务并保留中间恢复状态。CLI 只接收小型请求 JSON，
完整生图结果通过 result_json_path 传入，禁止内嵌 base64。
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import sys
from pathlib import Path
import tempfile
import time

try:
    from . import workflow_guard as g, two_stage_workflow as t, result_receipt as rr, visual_inputs as vi
except ImportError:
    import workflow_guard as g, two_stage_workflow as t, result_receipt as rr, visual_inputs as vi


def prepare_call(output, *, owner, run_id, fencing_token, retry_check=None):
    """一次预留并消费许可；返回冻结输入，实际 image_gen 仍由唯一执行者调用。"""
    kw = dict(owner=owner, run_id=run_id, fencing_token=fencing_token)
    ctx = t.reserve(output, retry_check=retry_check, **kw)
    aid = ctx['progress']['components'][0]['attempt_id']
    t.claim_dispatch(output, ctx['row']['组件编号'], ctx['phase'], aid,
                     dispatch_token=ctx['dispatch_token'], **kw)
    return dict(component_id=ctx['row']['组件编号'], phase=ctx['phase'], attempt_id=aid,
                input_record_path=str(ctx['input_record_path']),
                frozen_input=t._read(ctx['input_record_path']),
                permission_consumed=True, actual_dispatch='unknown')


def _context(output, component_id, phase, attempt_id, owner, run_id, fencing_token):
    output, contract = t._contract(output)
    g._assert_active_lock(output / '.workflow.lock', owner, run_id, fencing_token)
    row = next((r for r in contract['rows'] if r['组件编号'] == component_id), None)
    if not row or phase not in t.all_stages(row, contract):
        raise rr.OwnershipError('组件或阶段不属于当前父契约')
    progress = t._load_stage(output, contract, row, phase)
    if progress is None or progress['components'][0]['attempt_id'] != attempt_id:
        raise rr.OwnershipError('仅可处理当前已存在 attempt，不创建或猜测调用')
    stage = output / 'stages' / component_id / phase
    lock = g._read_lock(stage / '.workflow.lock')
    kw = dict(lock_path=stage / '.workflow.lock', owner=owner, run_id=run_id,
              fencing_token=lock['fencing_token'])
    g._assert_active_lock(**kw)
    g.refresh_lock(output / '.workflow.lock', owner, run_id, fencing_token, lease_seconds=1800)
    g.refresh_lock(**kw, lease_seconds=1800)
    return output, contract, stage, progress, kw


def _install_bytes(path, payload):
    g._assert_no_reparse_chain(path)
    descriptor, temporary = tempfile.mkstemp(prefix='.preview-', dir=path.parent)
    temporary = Path(temporary)
    try:
        try:
            g._write_all(descriptor, payload)
            os.fsync(descriptor)
        finally:
            os.close(descriptor)
        try:
            os.link(temporary, path)
        except FileExistsError:
            if path.read_bytes() != payload:
                raise g.GuardError('既有审核预览与当前候选不符，禁止覆盖')
    finally:
        temporary.unlink(missing_ok=True)


def _preview(candidate, digest, directory):
    """仅生成独立审核图，原PNG不作任何像素处理。"""
    try:
        from . import audit_preview as preview
    except ImportError:
        import audit_preview as preview
    g._assert_no_reparse_chain(directory)
    rgba, histogram = preview.read_candidate(candidate, digest)
    directory.mkdir(exist_ok=True)
    paths = {name: str(directory / (name + '.png')) for name in preview.COLORS}
    record = dict(candidate_sha256=digest, size=list(rgba.size), histogram=histogram,
                  previews=paths, visual_status='pending', verdict=None)
    record_path = directory / 'qa.json'
    if record_path.exists():
        original_record_sha256 = g.sha256_file(record_path)
        existing = rr._read_json(record_path)
        if type(existing) is not dict:
            raise g.GuardError('既有预览记录格式无效')
        if {k: v for k, v in existing.items() if k != 'preview_sha256'} != record:
            raise g.GuardError('既有预览记录与当前候选不符')
        hashes = existing.get('preview_sha256')
        # 新记录复用前验证摘要及实际合成像素；旧记录按原编码方式核对，不回写。
        if hashes is not None:
            preview.verify_previews(rgba, paths, hashes, _install_bytes)
        else:
            preview.write_previews(rgba, paths, _install_bytes)
        if g.sha256_file(record_path) != original_record_sha256:
            raise g.GuardError('核验期间预览记录改变')
    else:
        preview.write_previews(rgba, paths, _install_bytes)
        hashes = record['preview_sha256'] = {name: g.sha256_file(Path(path)) for name, path in paths.items()}
        _install_bytes(record_path, json.dumps(record, ensure_ascii=False, sort_keys=True).encode('utf-8'))
    if g.sha256_file(candidate) != digest:
        raise g.GuardError('预览期间原候选改变')
    return dict(qa_record=str(record_path), previews=paths, size=list(rgba.size),
                preview_sha256=hashes or {name: g.sha256_file(Path(p)) for name, p in paths.items()},
                alpha0=histogram[0], alpha255=histogram[255], partial=sum(histogram[1:255]),
                visual_status='pending')


def _verify_dispatch(contract, stage, component_id, phase, component):
    if contract.get('generation_input_policy') != 'reservation-bound-v1':
        return
    aid = component['attempt_id']
    binding = next((item for item in component['generation_input_bindings'] if item['attempt_id'] == aid), None)
    intent = stage / 'temp' / (aid + '.dispatch-intent.json')
    if not binding or not intent.is_file():
        raise rr.OwnershipError('缺少当前调用的冻结输入或派发许可')
    actual = t._read(intent)
    expected = dict(schema='dispatch-intent-v1', state='consumed', component_id=component_id,
                    phase=phase, attempt_id=aid, parent_contract_sha256=contract['contract_sha256'],
                    input_sha256=binding['sha256'])
    if type(actual) is not dict or any(actual.get(k) != v for k, v in expected.items()):
        raise rr.OwnershipError('原派发许可未消费或与冻结输入不符')


def _review_materials(contract, stage, component_id, phase, progress, seen):
    c = progress['components'][0]
    if c['status'] != 'saved':
        raise g.GuardError('仅可核对已保存的待审候选')
    aid, candidate, digest = c['attempt_id'], Path(c['candidate_path']), c['candidate_sha256']
    preview = _preview(candidate, digest, stage / 'temp' / (aid + '.audit-preview'))
    return dict(component_id=component_id, phase=phase, attempt_id=aid, state='saved',
                candidate_path=str(candidate), image_sha256=digest, **preview,
                preflight=vi.preflight(c, preview),
                visual_inputs=vi.review_inputs(contract, component_id, phase, progress, preview, seen))


def accept_return(output, *, component_id, phase, attempt_id, result_json_path,
                  expected_result_fingerprint, expected_image_sha256, forwarded,
                  owner, run_id, fencing_token, seen_sha256=None):
    """同一原结果的接收、回执入账、saved 与深浅底预览；可中断后幂等恢复。"""
    with t.operation_guard(output):
        seen = vi.seen_set(seen_sha256)
        output, contract, stage, progress, kw = _context(
            output, component_id, phase, attempt_id, owner, run_id, fencing_token)
        c = progress['components'][0]
        _verify_dispatch(contract, stage, component_id, phase, c)
        result = rr.accept_result(Path(result_json_path), stage, component_id='C01', attempt_id=attempt_id,
                                  expected_result_fingerprint=expected_result_fingerprint,
                                  expected_image_sha256=expected_image_sha256, forwarded=forwarded)
        path = stage / 'component-progress.json'
        if c['status'] in {'call_reserved', 'deferred_timeout', 'dispatched'}:
            g.confirm_dispatch_and_persist(path, progress, 'C01', attempt_id, receipt=result['receipt'], **kw)
            c = progress['components'][0]
            c.update(candidate_path=result['candidate_path'], candidate_sha256=expected_image_sha256)
            g.transition_component(c, 'saved')
            g.guarded_write_progress(path, progress, **kw)
        elif c['status'] != 'saved':
            raise g.GuardError('当前状态不能接收返回对象')
        return _review_materials(contract, stage, component_id, phase, progress, seen)


def commit_reviewed(output, *, component_id, phase, attempt_id, review_note,
                    owner, run_id, fencing_token):
    """仅接受实际审核记录，继续原 reviewed→committed→done→deliver 事务。"""
    with t.operation_guard(output):
        output, contract, stage, progress, kw = _context(
            output, component_id, phase, attempt_id, owner, run_id, fencing_token)
        c = progress['components'][0]
        path = stage / 'component-progress.json'
        identity_record = contract.get('component_identities', {}).get(component_id)
        review_note = t.identity.expand_review_note(
            review_note, identity_record, c.get('candidate_path', ''),
            c['component_spec']['组件描述'])
        if c['status'] == 'saved':
            if not g.alpha_statistics(Path(c['candidate_path']))['visible_pixels']:
                raise g.GuardError('全透明空图无法提交，请核对原返回并按实际观察登记内容问题')
            c['review_note'] = copy.deepcopy(review_note)
            g.transition_component(c, 'reviewed')
            g.guarded_write_progress(path, progress, **kw)
        elif c['status'] not in {'reviewed', 'committed', 'done'} or c.get('review_note') != review_note:
            raise g.GuardError('恢复提交必须沿用同一 attempt 的相同审核记录')
        if c['status'] == 'reviewed':
            c['output_sha256'] = g.commit_candidate(Path(c['candidate_path']),
                g.safe_asset_path(stage, c['asset_name']), output_mode=c['attempt_output_mode'])
            g.transition_component(c, 'committed')
            g.guarded_write_progress(path, progress, **kw)
        if c['status'] == 'committed':
            g.mark_done_and_persist(path, progress, 'C01', **kw)
            c = progress['components'][0]
        final = phase != 'solid' or t._native_transparent(c, contract)
        delivery = t.deliver(output, component_id) if final else None
        return dict(component_id=component_id, phase=phase, attempt_id=attempt_id,
                    stage_done=True, delivered=final, delivery=delivery)


def reject_reviewed(output, *, component_id, phase, attempt_id, candidate_sha256,
                    reason, review, owner, run_id, fencing_token):
    """登记已观察到的失败；不创建调用、不重试、不移动候选。"""
    if (not isinstance(reason, str) or not reason.strip() or type(review) is not dict
            or review.get('content_status') not in {'pass', 'fail'}
            or not isinstance(review.get('details'), str) or not review['details'].strip()):
        raise g.GuardError('驳回需要明确原因与实际失败观察')
    with t.operation_guard(output):
        output, _, stage, progress, kw = _context(
            output, component_id, phase, attempt_id, owner, run_id, fencing_token)
        c = progress['components'][0]
        if (c['status'] not in {'saved', 'reviewed', 'rejected_content'}
                or candidate_sha256 != c.get('candidate_sha256')
                or g.sha256_file(Path(c['candidate_path'])) != candidate_sha256):
            raise g.GuardError('只能驳回当前已保存、已观察且摘要一致的候选')
        if c['status'] == 'rejected_content':
            if c.get('failure_reason') != reason.strip() or c.get('rejection_review') != review:
                raise g.GuardError('恢复驳回必须使用同一失败观察，不能覆盖历史')
        else:
            g.reject_content_and_persist(stage / 'component-progress.json', progress, 'C01',
                                         reason=reason, review=review, **kw)
        summary = t.status(output)
        return dict(state='rejected_content', component_id=component_id, phase=phase,
                    attempt_id=attempt_id, summary=_compact_status(summary))


def advance(output, *, owner, run_id, fencing_token, review=None, retry_check=None, seen_sha256=None):
    """推进到下一个模型边界；不重试未知调用，不产生视觉结论，最多消费一次新许可。"""
    seen = vi.seen_set(seen_sha256)
    if review is not None and (type(review) is not dict or set(review) != {
            'component_id', 'phase', 'attempt_id', 'review_note'}):
        raise g.GuardError('review 只接受当前已看图候选的标识和完整审核记录')
    output, contract = t._contract(output)
    kw = dict(owner=owner, run_id=run_id, fencing_token=fencing_token)
    completed = []
    if review is not None:
        result = commit_reviewed(output, **kw, **review)
        completed.append(dict(action='commit-reviewed', component_id=result['component_id'],
                              attempt_id=result['attempt_id'], delivered=result['delivered']))
    # 每轮只执行一个已有证据支持的动作；循环有界，未知调用和超时仍停在核对边界。
    for _ in range(2 * len(contract['rows']) + 2):
        resume_commit = None
        with t.operation_guard(output):
            g._assert_active_lock(output / '.workflow.lock', **kw)
            current = t.status(output)
            action = current['next_action']
            if not (output / 'workflow-paused.json').exists():
                context = t.retry_context(output, contract, current)
                if context is not None:
                    if retry_check is None:
                        return dict(boundary='retry_review', retry_context=context,
                            retry_context_sha256=g._canonical_sha256(context),
                            captured_at=int(time.time()), display_only=False,
                            artifact_integrity_rechecked=True,
                            summary=_compact_status(current), completed=completed)
                    t.validate_retry_check(context, retry_check)
            if action == 'review_without_resend' and not (output / 'workflow-paused.json').exists():
                target = current['next']
                cid, phase = target['component_id'], target['phase']
                row = next(r for r in contract['rows'] if r['组件编号'] == cid)
                progress = t._load_stage(output, contract, row, phase)
                c = progress['components'][0]
                stage = Path(target['directory'])
                _verify_dispatch(contract, stage, cid, phase, c)
                lock_path = stage / '.workflow.lock'
                lock = g._read_lock(lock_path)
                g._assert_active_lock(lock_path, owner, run_id, lock['fencing_token'])
                materials = _review_materials(contract, stage, cid, phase, progress, seen)
                return dict(boundary='review', captured_at=int(time.time()), display_only=False,
                            artifact_integrity_rechecked=True, summary=_compact_status(current),
                            completed=completed, **materials)
            if action == 'deliver_without_resend':
                cid = current['pending_delivery'][0]
                t.deliver(output, cid)
                completed.append(dict(action=action, component_id=cid))
                continue
            if action == 'mark_failed_without_resend':
                context = t.finalize_failure(output, **kw)
                completed.append(dict(action=action, component_id=context['row']['组件编号'],
                                      phase=context['phase']))
                continue
            if action in {'commit_without_resend', 'mark_done_without_resend'}:
                target = current['next']
                row = next(r for r in contract['rows'] if r['组件编号'] == target['component_id'])
                p = t._load_stage(output, contract, row, target['phase'])
                c = p['components'][0]
                resume_commit = dict(component_id=target['component_id'], phase=target['phase'],
                                     attempt_id=c['attempt_id'], review_note=c['review_note'])
            if action == 'resolve_rejection_without_resend' and not (output / 'workflow-paused.json').exists():
                try:
                    from . import standalone_acceptance as sa
                except ImportError:
                    import standalone_acceptance as sa
                if sa.enabled(output, contract):
                    if (output / sa.NAME).exists():
                        sa._read(output, contract)
                    ctx = t.prepare_next(output, **kw)
                    c = ctx['progress']['components'][0]
                    if c['status'] != 'rejected_content' or g._failure_exhausted(c):
                        raise g.GuardError('内容重试需要真实驳回和原剩余额度')
                    g.transition_component(c, 'pending')
                    g.guarded_write_progress(ctx['path'], ctx['progress'], **ctx['lock'])
                    completed.append(dict(action='prepare_authorized_content_retry', component_id=ctx['row']['组件编号']))
                    continue
        if resume_commit is not None:
            # 完整提交事务自行重新取锁核对，不能嵌套同一 Windows 文件锁。
            commit_reviewed(output, **resume_commit, **kw)
            completed.append(dict(action=action, component_id=resume_commit['component_id']))
            continue
        # 独立 reserve/claim_dispatch 仍完整检查暂停、锁、预算、熔断及冻结输入。
        paused = (output / 'workflow-paused.json').exists()
        if not paused and action in {'prepare_stage', 'reserve_new_call', 'reserve_existing_attempt'}:
            prepared = prepare_call(output, retry_check=retry_check, **kw)
            return dict(boundary='generate', prepared=prepared, completed=completed)
        boundary = ('paused' if paused else 'finished' if current['can_finish'] else
                    'review' if action == 'review_without_resend' else 'reconcile')
        if current['can_finish']:
            current = _checkpoint_from_status(output, current)['summary']
        return dict(boundary=boundary, captured_at=int(time.time()), display_only=False,
                    artifact_integrity_rechecked=True, summary=_compact_status(current),
                    completed=completed)
    raise g.GuardError('机械收尾未在有限步骤内到达边界；核对原账本，不重发')


def qualify(output, *, events, previous_sha256, owner, run_id, fencing_token):
    try:
        from . import delivery_qualification as q
    except ImportError:
        import delivery_qualification as q
    return q.record_review(output, events=events, previous_sha256=previous_sha256,
                           owner=owner, run_id=run_id, fencing_token=fencing_token)


def _with_qualification(output, summary):
    try:
        from . import standalone_acceptance as sa
    except ImportError:
        import standalone_acceptance as sa
    _, contract = t._contract(output)
    # 新版直接复用已有候选审核；旧版没有最终复核时仍保持待复核。
    if not sa.enabled(output, contract) and not (Path(output) / 'delivery-qualification.json').exists():
        if 'missing_components' not in summary:
            return summary
        result = dict(summary)
        result['qualification'] = dict(available=False,
            counts=dict(qualified=0, rejected=0, pending=sum(summary['delivered_types'].values()),
                        unavailable=len(summary['missing_components'])),
            all_qualified=False, review_complete=False)
        return result
    try:
        from . import delivery_qualification as q
    except ImportError:
        import delivery_qualification as q
    _, contract = t._contract(output)
    result = dict(summary)
    result['qualification'] = q.project(output, contract, summary)
    return result


def plan_acceptance(output, **kwargs):
    try:
        from . import standalone_acceptance as sa
    except ImportError:
        import standalone_acceptance as sa
    return sa.plan(output, **kwargs)


def defer_infrastructure(output, *, component_id, phase, attempt_id, kind, observed_error, owner, run_id, fencing_token):
    """记录已结束的工具异常，保留原预留和迟到回执入口。"""
    with t.operation_guard(output):
        output, contract, stage, progress, _ = _context(
            output, component_id, phase, attempt_id, owner, run_id, fencing_token)
        c = progress['components'][0]
        if (contract.get('infrastructure_failure_limit') != 5 or c['status'] != 'call_reserved'
                or c.get('dispatch_receipt') or kind not in t.INFRASTRUCTURE_ERRORS
                or not isinstance(observed_error, str) or not 3 <= len(observed_error.strip()) <= 4096):
            raise g.GuardError('需要五次异常策略、未返回的原调用以及真实工具错误')
        if contract.get('infrastructure_policy', {}).get('attempt_id') == attempt_id:
            raise g.GuardError('该调用已有冻结的异常补充记录')
        intent = t._read(stage / 'temp' / (attempt_id + '.dispatch-intent.json'))
        if (intent.get('state') != 'consumed' or intent.get('attempt_id') != attempt_id
                or intent.get('parent_contract_sha256') != contract['contract_sha256']
                or (intent.get('component_id'), intent.get('phase')) != (component_id, phase)):
            raise g.GuardError('仅可登记已消费原派发许可的调用')
        record = dict(schema='infrastructure-error-v1', parent_contract_sha256=contract['contract_sha256'],
                      component_id=component_id, phase=phase, attempt_id=attempt_id,
                      kind=kind, observed_error=observed_error)
        record['sha256'] = g._canonical_sha256(record)
        path = stage / 'temp' / (attempt_id + '.infrastructure.json')
        g._assert_no_reparse_chain(path)
        if path.exists():
            if t._read(path) != record:
                raise g.GuardError('同一调用已有不同异常记录')
        else:
            g.atomic_write_json(path, record)
        summary = t.status(output)
        return dict(state='blocked_infrastructure', component_id=component_id, phase=phase,
                    attempt_id=attempt_id, reservation_preserved=True, actual_calls=None,
                    circuit_open=summary['circuit_open'], next_action=summary['next_action'],
                    consecutive_infrastructure_failures=summary['consecutive_infrastructure_failures'])


def block_undispatched(output, *, component_id, phase, attempt_id, evidence, owner, run_id, fencing_token):
    with t.operation_guard(output):
        output, _, stage, progress, kw = _context(
            output, component_id, phase, attempt_id, owner, run_id, fencing_token)
        g.block_undispatched_and_persist(stage / 'component-progress.json', progress, 'C01',
                                        evidence=evidence, **kw)
        return dict(state='blocked_needs_user', component_id=component_id, phase=phase,
                    attempt_id=attempt_id, reservation_preserved=True, actual_calls=None,
                    next_action='advance_other_components')


def adopt_acceptance(output, **kwargs):
    try:
        from . import standalone_acceptance as sa
    except ImportError:
        import standalone_acceptance as sa
    return sa.adopt(output, **kwargs)


def review_standalone(output, **kwargs):
    try:
        from . import standalone_acceptance as sa
    except ImportError:
        import standalone_acceptance as sa
    return sa.record_reviews(output, **kwargs)


def checkpoint(output):
    """正式校验一次后保存展示快照；该文件不作为调度或交付依据。"""
    output = t._root(output)
    return _checkpoint_from_status(output, _qualified_status(output))


@g.validation_snapshot.operation(g.GuardError)
def _qualified_status(output):
    return _with_qualification(output, t.status(output))


def _checkpoint_from_status(output, summary):
    """只供本次权威读取后的内部展示写入使用，不作为调度许可。"""
    if 'qualification' not in summary:
        summary = _with_qualification(output, summary)
    snapshot = dict(schema='display-snapshot-v1', output=str(output), captured_at=int(time.time()),
                    display_only=True, summary=summary)
    path = output / 'status-snapshot.json'
    if path.exists():
        old = t._read(path)
        if old.get('schema') != snapshot['schema'] or old.get('output') != str(output):
            raise g.GuardError('快照目标已有不属于本任务的文件，禁止覆盖')
    g.atomic_write_json(path, snapshot)
    return snapshot


def _compact_status(status):
    """展示投影省略逐次调用与大段历史；绝不用于工作流决策。"""
    if not isinstance(status, dict):
        raise g.GuardError('展示快照缺少状态对象')
    modes = status.get('delivered_types', {})
    if (not isinstance(modes, dict)
            or any(type(value) is not int or value < 0 for value in modes.values())):
        raise g.GuardError('展示快照交付计数无效')
    for key in ('done', 'failed', 'blocked', 'pending_delivery', 'missing_components'):
        if not isinstance(status.get(key, []), list):
            raise g.GuardError('展示快照组件集合无效')
    if type(status.get('reserved_calls', 0)) is not int or status.get('reserved_calls', 0) < 0:
        raise g.GuardError('展示快照预留计数无效')
    keys = ('reserved_calls', 'call_limit', 'next', 'next_action', 'stop_reason',
            'delivered_types', 'workflow_ended', 'all_components_delivered',
            'all_preferred_format', 'circuit_open', 'can_finish',
            'budget_exhausted', 'phase_budget_exhausted', 'phase_call_limits', 'consecutive_timeouts',
            'consecutive_infrastructure_failures', 'infrastructure_failure_limit')
    result = {key: copy.deepcopy(status[key]) for key in keys if key in status}
    for key in ('done', 'failed', 'blocked', 'pending_delivery', 'missing_components'):
        result[key + '_count'] = len(status.get(key, []))
    evidence = status.get('call_evidence', {})
    if not isinstance(evidence, dict):
        raise g.GuardError('展示快照缺少调用证据对象')
    for key in ('recorded_return_receipts', 'verified_saved_candidates',
                'unknown_dispatch_calls', 'conflicting_attempts'):
        if evidence.get(key) is not None and (type(evidence[key]) is not int or evidence[key] < 0):
            raise g.GuardError('展示快照调用计数无效')
    result['call_evidence'] = {key: evidence.get(key) for key in (
        'evidence_scope', 'recorded_return_receipts', 'verified_saved_candidates',
        'unknown_dispatch_calls', 'conflicting_attempts')}
    if 'qualification' in status:
        q = status['qualification']
        if (not isinstance(q, dict) or type(q.get('available')) is not bool
                or type(q.get('counts')) is not dict
                or set(q['counts']) != {'qualified', 'rejected', 'pending', 'unavailable'}
                or any(type(n) is not int or n < 0 for n in q['counts'].values())
                or type(q.get('all_qualified')) is not bool or type(q.get('review_complete')) is not bool):
            raise g.GuardError('合格展示统计无效')
        delivered = sum(modes.values())
        counts = q['counts']
        additional = q.get('additional_deliveries', 0)
        missing_scope = (len(status['missing_components']) if 'missing_components' in status
                         else sum(counts.values()) - delivered)
        if (type(additional) is not int or additional < 0
                or additional > missing_scope):
            raise g.GuardError('补充交付数量与原生成缺件范围矛盾')
        if (sum(counts[k] for k in ('qualified', 'rejected', 'pending')) != delivered + additional
                or not q['available'] and (counts['qualified'] or counts['rejected'] or q['review_complete'])
                or q['all_qualified'] != (q['available'] and counts['qualified'] > 0
                                         and not any(counts[k] for k in ('rejected', 'pending', 'unavailable')))
                or q['review_complete'] != (q['available'] and counts['pending'] == 0)):
            raise g.GuardError('合格统计与文件提交数量或复核状态矛盾')
        result['qualification'] = {key: copy.deepcopy(q[key]) for key in
            ('available', 'counts', 'all_qualified', 'review_complete')}
        if additional:
            result['qualification']['additional_deliveries'] = additional
    result['actual_calls'] = None
    return result


def inspect(output):
    """完整核验但仅返回当前动作和计数；需要历史证据时使用原 status。"""
    return dict(captured_at=int(time.time()), display_only=False,
                artifact_integrity_rechecked=True, summary=_compact_status(_qualified_status(output)))


def summary(output, *, detail=False):
    """轻量读取历史展示快照；不声称再次核验了图片完整性。"""
    output = t._root(output)
    snapshot = t._read(output / 'status-snapshot.json')
    if (snapshot.get('schema') != 'display-snapshot-v1' or snapshot.get('output') != str(output)
            or snapshot.get('display_only') is not True or type(snapshot.get('captured_at')) is not int):
        raise g.GuardError('展示快照格式或归属无效')
    snapshot['age_seconds'] = max(0, int(time.time()) - snapshot['captured_at'])
    snapshot['artifact_integrity_rechecked'] = False
    if not detail:
        snapshot['summary'] = _compact_status(snapshot['summary'])
    return snapshot


def batch_summary(outputs):
    """只汇总显式目录的展示快照；缺快照保持未知，不自动触发全量审计。"""
    if not isinstance(outputs, list) or not outputs:
        raise g.GuardError('outputs 必须是非空图级目录列表')
    roots = [t._root(value) for value in outputs]
    if len(set(roots)) != len(roots):
        raise g.GuardError('图级目录重复，禁止重复统计')
    items = []
    counts = dict(delivered=0, reserved=0, recorded_returns=0)
    for root in roots:
        try:
            snapshot = summary(root)
        except (g.GuardError, OSError, ValueError, TypeError, KeyError) as exc:
            items.append(dict(output=str(root), snapshot_available=False, error=str(exc)))
            continue
        data = snapshot['summary']
        counts['delivered'] += sum(data.get('delivered_types', {}).values())
        counts['reserved'] += data.get('reserved_calls', 0)
        counts['recorded_returns'] += data['call_evidence'].get('recorded_return_receipts') or 0
        items.append(dict(output=str(root), snapshot_available=True,
                          captured_at=snapshot['captured_at'], age_seconds=snapshot['age_seconds'],
                          qualification=data.get('qualification'),
                          delivered_types=data.get('delivered_types', {}),
                          reserved_calls=data.get('reserved_calls'),
                          missing_components_count=data['missing_components_count'],
                          next_action=data.get('next_action'),
                          workflow_ended=data.get('workflow_ended'),
                          stop_reason=data.get('stop_reason'), circuit_open=data.get('circuit_open'),
                          consecutive_timeouts=data.get('consecutive_timeouts'),
                          unknown_dispatch_calls=data['call_evidence'].get('unknown_dispatch_calls'),
                          conflicting_attempts=data['call_evidence'].get('conflicting_attempts'),
                          recorded_returns=data['call_evidence'].get('recorded_return_receipts')))
    return dict(display_only=True, artifact_integrity_rechecked=False, actual_calls=None,
                qualified_total=sum((x.get('qualification') or {}).get('counts', {}).get('qualified', 0) for x in items),
                qualification_complete=all((x.get('qualification') or {}).get('available') is True
                    and (x.get('qualification') or {}).get('review_complete') is True for x in items),
                snapshot_totals=counts, totals_complete=all(x['snapshot_available'] for x in items),
                images=items)


def batch_changes(outputs, cursor):
    """只返回展示状态变化；游标不含任何调度授权，不能代替实时超时事件。"""
    cursor = rr._path(Path(cursor))
    if not cursor.name.endswith('.display-cursor.json') or not cursor.parent.is_dir():
        raise g.GuardError('展示游标使用现存独立目录内的 *.display-cursor.json')
    batch = batch_summary(outputs)
    roots = sorted(item['output'] for item in batch['images'])
    if any(cursor.is_relative_to(Path(root)) for root in roots):
        raise g.GuardError('展示游标必须位于图级目录之外')
    previous = None
    if cursor.exists():
        previous = rr._read_json(cursor, limit=2 * 1024 * 1024)
        if (not isinstance(previous, dict) or set(previous) != {'schema', 'roots', 'images'}
                or previous.get('schema') != 'batch-display-cursor-v1'
                or previous.get('roots') != roots or not isinstance(previous.get('images'), dict)
                or set(previous['images']) != set(roots)
                or any(not isinstance(item, dict) for item in previous['images'].values())):
            raise g.GuardError('展示游标格式或批次归属不符，禁止覆盖')
    # age 每次增长、相同状态的 checkpoint 更新时间，都不应重复输出整批列表。
    semantic = {item['output']: {k: v for k, v in item.items() if k not in {'age_seconds', 'captured_at'}}
                for item in batch['images']}
    changes = [item for item in batch['images']
               if previous is None or previous['images'].get(item['output']) != semantic[item['output']]]
    state = dict(schema='batch-display-cursor-v1', roots=roots, images=semantic)
    changed = previous != state
    if changed:
        g.atomic_write_json(cursor, state)
    times = [item['captured_at'] for item in batch['images'] if item['snapshot_available']]
    return dict(display_only=True, artifact_integrity_rechecked=False, actual_calls=None,
                changed=bool(changes), changes=changes, snapshot_totals=batch['snapshot_totals'],
                qualified_total=batch['qualified_total'], qualification_complete=batch['qualification_complete'],
                totals_complete=batch['totals_complete'], observed_at=int(time.time()),
                snapshot_time_range=[min(times), max(times)] if times else None)


def return_issue(exc):
    return 'ownership_uncertain' if isinstance(exc, rr.OwnershipError) else 'file_or_save_error'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['plan-acceptance', 'adopt-acceptance', 'review-standalone', 'block-undispatched', 'defer-infrastructure', 'reject-reviewed', 'qualify', 'advance', 'prepare-call', 'accept-return', 'commit-reviewed', 'checkpoint', 'summary', 'batch-summary', 'batch-changes', 'inspect'])
    parser.add_argument('--request', type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        g._assert_no_reparse_chain(args.request)
        if args.request.stat().st_size > 256 * 1024:
            raise g.GuardError('请求只允许路径、摘要和审核记录，不允许内嵌完整生图结果')
        request = json.loads(args.request.read_text(encoding='utf-8'))
        if type(request) is not dict:
            raise g.GuardError('请求必须是 JSON 对象')
        action = globals()[args.operation.replace('-', '_')]
        started = time.perf_counter()
        result = action(**request)
        if args.operation == 'checkpoint':
            result['summary'] = _compact_status(result['summary'])
        result['local_seconds'] = round(time.perf_counter() - started, 6)
        print(json.dumps(result, ensure_ascii=True, default=str))
        return 0
    except (g.GuardError, OSError, ValueError, TypeError) as exc:
        detail = {'error': str(exc)}
        if args.operation == 'accept-return':
            detail.update(issue=return_issue(exc), next_action='reconcile_same_attempt_no_resend')
        print(json.dumps(detail, ensure_ascii=True), file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

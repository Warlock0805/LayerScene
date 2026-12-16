"""只读投影原组件 skill 归档，保留原账本和审核的绑定。"""
import json
import sys
from pathlib import Path

from canvas_skill_file_scope import restrict_reads


def modified_ms(path):
    try:
        return Path(path).stat().st_mtime_ns // 1_000_000
    except (OSError, ValueError, TypeError):
        return None


def stage_usage(component, record, receipts):
    # 只复用本次已验证的冻结输入和调用证据。文件时间跨度包含等待，不能当作模型耗时。
    ids = component.get('reserved_attempt_ids', [])
    start = min((modified_ms(b['path']) or 0 for b in component.get('generation_input_bindings', [])), default=0)
    end = modified_ms(record)
    return dict(reserved=component.get('lifetime_imagegen_calls'), attemptIds=ids,
                receipts=sum((str(Path(record).parent), aid) in receipts for aid in ids),
                images=[dict(attemptId=item['attempt_id'], sha256=item['dispatch_receipt']['image_sha256'])
                        for item in [*component.get('rejection_history', []), component]
                        if (str(Path(record).parent), item.get('attempt_id')) in receipts and item.get('dispatch_receipt')],
                startedAtMs=start or None, finishedAtMs=end if start and end and end >= start else None)


def main():
    sys.path.insert(0, sys.argv[1])
    from scripts import delivery_qualification as dq, two_stage_workflow as t, workflow_guard as g
    if len(sys.argv) > 3:
        restrict_reads(sys.argv[3], sys.argv[1])

    @g.validation_snapshot.operation(g.GuardError)
    def read():
        output, contract = t._contract(Path(sys.argv[2]))
        summary = t.status(output)
        receipts = {(a['scope'], a['attempt_id']) for a in summary['call_evidence'].get('attempts', [])
                    if a.get('recorded_return_receipt')}
        qualification = {item['component_id']: item for item in dq.project(output, contract, summary)['entries']}
        pause = output / 'workflow-paused.json'
        paused = g.validation_snapshot.exists(pause, g._assert_no_reparse_chain)
        if paused and t._read(pause).get('parent_contract_sha256') != contract['contract_sha256']:
            raise g.GuardError('暂停记录与当前契约不匹配')
        members = []
        for row in contract['rows']:
            cid = row['组件编号']
            assets, stages = [], []
            final = qualification[cid]
            for phase in t.all_stages(row, contract):
                progress = t._load_stage(output, contract, row, phase)
                if not progress:
                    continue
                record = str(output / 'stages' / cid / phase / 'component-progress.json')
                component = progress['components'][0]
                state, attempt = component['status'], component.get('attempt_id')
                resume = g.build_resume_plan(progress)[0]
                reason = component.get('failure_reason')
                stages.append(dict(phase=phase, status=state, attemptId=attempt, recordPath=record,
                                   usage=stage_usage(component, record, receipts),
                                   reason=reason, nextAction=resume['action'],
                                   resultFingerprint=(component.get('dispatch_receipt') or {}).get('result_fingerprint')))
                rejected = component.get('rejection_history', [])
                for candidate in rejected:
                    assets.append(dict(kind='rejected', phase=phase, attemptId=candidate['attempt_id'], recordPath=record,
                                       path=candidate['candidate_path'], sha256=candidate['candidate_sha256'],
                                       reason=candidate['rejection_review'].get('details') or candidate['rejection_review'].get('transparency_code')))
                if component.get('candidate_path') and not any(item['attempt_id'] == attempt for item in rejected):
                    assets.append(dict(kind='candidate' if state == 'saved' else 'reviewed-candidate', phase=phase,
                                       attemptId=attempt, recordPath=record, path=component['candidate_path'],
                                       sha256=component['candidate_sha256'], reason=reason))
            for backup in summary.get('solid_backups', []):
                if backup['component_id'] == cid:
                    stage = next(item for item in stages if item['phase'] == 'solid')
                    assets.append(dict(kind='intermediate', phase='solid', attemptId=stage['attemptId'],
                                       path=backup['path'], sha256=backup['sha256'], recordPath=stage['recordPath']))
            if final['status'] == 'qualified':
                path = Path(final['path'])
                phase = summary.get('final_phases', {}).get(cid)
                stage = next((item for item in stages if item['phase'] == phase), None)
                if final.get('production_method'):
                    stage = None
                record = stage['recordPath'] if stage else str(output / (
                    'standalone-acceptance.json' if contract.get('routing_policy') else 'delivery-qualification.json'))
                assets.insert(0, dict(kind='qualified', phase=phase, attemptId=stage['attemptId'] if stage else None,
                                      modifiedAtMs=modified_ms(path),
                                      path=str(path), sha256=g.sha256_file(path), recordPath=record, reason=final['reason']))
            identity = contract.get('component_identities', {}).get(cid, {})
            observation = identity.get('observation', {})
            position = None
            if observation.get('status') == 'observed' and identity.get('source_sha256') == contract['source_sha256']:
                position = dict(referenceBBox=identity.get('bbox'), evidence=observation.get('location'))
            members.append(dict(row=row, assets=assets, stages=stages, qualification=final['status'],
                                reason=final['reason'], position=position, visualSpec=identity.get('visual_spec')))
        keys = ('reserved_calls', 'actual_calls', 'call_limit', 'phase_call_limits', 'next', 'next_action',
                'stop_reason', 'can_finish', 'workflow_ended', 'all_components_delivered', 'all_preferred_format',
                'pending_delivery', 'failed', 'blocked', 'circuit_open',
                'infrastructure_failure_limit', 'consecutive_infrastructure_failures', 'policy_sha256')
        receipt_keys = ('recorded_return_receipts', 'verified_saved_candidates', 'unknown_dispatch_calls',
                        'externally_confirmed_return_lower_bound')
        return dict(contractSha256=contract['contract_sha256'], sourcePath=contract['source_path'],
                    sourceSha256=contract['source_sha256'], listPath=contract['component_list_path'],
                    listSha256=contract['component_list_sha256'], listVersion=contract['revision'],
                    route=contract.get('routing_policy') or contract.get('recovery_policy'),
                    confirmation=contract['confirmation_receipt'], paused=paused, members=members,
                    summary={**{key: summary.get(key) for key in keys},
                             'call_evidence': {key: summary['call_evidence'].get(key) for key in receipt_keys}})

    return read()


try:
    print(json.dumps(main(), ensure_ascii=False))
except Exception as exc:
    print(json.dumps({'error': str(exc)}, ensure_ascii=False))
    sys.exit(1)

"""沿工作台确认进入原组件 skill 的制作事务。"""
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def main():
    sys.path.insert(0, sys.argv[1])
    from scripts import component_identity as identity, execution_ops as ops
    from scripts import two_stage_workflow as workflow, workflow_guard as guard, workflow_ops

    action = sys.argv[2]
    value = json.load(sys.stdin)
    output = Path(value['outputDirectory'])
    scope = value['scope']
    run_id = scope['id']
    owner = 'layerscene-batch-workbench'

    if action == 'initialize':
        source = Path(scope['sourcePath'])
        if guard.sha256_file(source) != scope['sourceSha256']:
            raise guard.GuardError('原图版字节已变化')
        listing = Path(value['frozenListPath'])
        receipt = guard.build_confirmation_receipt(
            [(listing, scope['listVersion'])], confirmation_id=run_id,
            confirmed_at=value['confirmedAt'], evidence_ref=value['evidence'],
            output_policy=scope['routingPolicy'])
        if receipt['entries'][0]['component_list_sha256'] != value['frozenListSha256']:
            raise guard.GuardError('冻结的五列制作清单已变化')
        floor = value['specs']
        with TemporaryDirectory(dir=listing.parent) as scratch:
            identities, fallbacks = {}, {}
            for index, member in enumerate(scope['members'], 1):
                stage_id = f'C{index:02d}'
                spec = floor[member['row']['id']]
                observed = member['observation']
                local = identity.make_reference(source, Path(scratch) / (stage_id + '.png'),
                                                observed['referenceBBox'])
                local.update(observation=dict(status='observed', location=spec.get('location') or observed['evidence'],
                                              reference_sha256=local['reference_sha256']),
                             visual_spec=spec['visualSpec'], effects_kind=spec['effectsKind'])
                identities[stage_id] = local
                if member['row']['outputType'] == '透明PNG':
                    fallbacks[stage_id] = spec['fallback']
            workflow.initialize(source, listing, output, receipt=receipt, owner=owner, run_id=run_id,
                                call_limit=scope['callLimit'], phase_call_limits=scope['phaseCallLimits'],
                                **({'infrastructure_failure_limit': 5} if 'five-consecutive-infrastructure-failures' in scope['stopConditions'] else {}),
                                identity_specs=identities, fallback_specs=fallbacks)
        return {'initialized': True}

    arguments = value.get('arguments', {})
    if action == 'resume':
        result = workflow_ops.resume(output, owner=owner, run_id=run_id, **arguments)
        return {'summary': result['summary']}
    lock = guard._read_lock(output / '.workflow.lock')
    credentials = dict(owner=owner, run_id=run_id, fencing_token=lock['fencing_token'])
    if action == 'advance':
        if scope['attemptPolicy'] == 'stop-on-first-failure':
            _, contract = workflow._contract(output)
            for row in contract['rows']:
                for phase in workflow.all_stages(row, contract):
                    progress = workflow._load_stage(output, contract, row, phase)
                    if progress and progress['components'][0].get('rejection_history'):
                        return {'boundary': 'first-failure', 'component_id': row['组件编号']}
        return ops.advance(output, **credentials, **arguments)
    if action == 'accept':
        path = Path(arguments['result_json_path'])
        root = (Path(value['frozenListPath']).parent / 'returns').resolve(strict=True)
        guard._assert_no_reparse_chain(path)
        if path.suffix.lower() != '.json' or root not in path.resolve(strict=True).parents:
            raise guard.GuardError('使用原请求的 returns 目录保存本次完整返回 JSON')
        arguments['result_json_path'] = path
    if action == 'defer-infrastructure':
        return ops.defer_infrastructure(output, **credentials, **arguments)
    operations = {'accept': ops.accept_return, 'commit': ops.commit_reviewed, 'reject': ops.reject_reviewed}
    return operations[action](output, **credentials, **arguments)


try:
    print(json.dumps(main(), ensure_ascii=False, default=str))
except Exception as exc:
    print(json.dumps({'error': str(exc)}, ensure_ascii=False))
    sys.exit(1)

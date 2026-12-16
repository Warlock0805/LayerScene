"""独立 alpha 复测：复用已审核中间图和可核对的原提示词，固定一次预算。"""
from __future__ import annotations
import argparse
import json
import re
import uuid
from pathlib import Path
try:
    from . import workflow_guard as g
    from . import two_stage_workflow as t
    from . import call_evidence
except ImportError:
    import workflow_guard as g
    import two_stage_workflow as t
    import call_evidence


def _baseline(parent, component_id, prompt, evidence_path, evidence_sha256, *, require_binding=True):
    parent, contract = t._contract(parent)
    row = next((r for r in contract['rows'] if r['组件编号'] == component_id), None)
    if not row or not t._foreground(row):
        raise g.GuardError('复测必须指定父契约中的两步前景组件')
    solid = t._load_stage(parent, contract, row, 'solid')
    alpha = t._load_stage(parent, contract, row, 'alpha')
    if not solid or solid['components'][0]['status'] != 'done' or not alpha:
        raise g.GuardError('缺少已审核 done 中间图或 alpha 基准')
    c = alpha['components'][0]
    if c['status'] not in {'done', 'rejected_content', 'failed_max_attempts'} or c['attempt_output_mode'] != '透明PNG':
        raise g.GuardError('alpha 基准必须已经返回并完成透明内容审核')
    review = c.get('review_note') if c['status'] == 'done' else c.get('rejection_review')
    if not review or not c.get('dispatch_receipt'):
        raise g.GuardError('alpha 基准缺少返回和审核证据')
    reference = parent / 'stages' / component_id / 'solid' / (row['组件英文名'] + '.png')
    evidence_path = t._root(evidence_path)
    if not isinstance(prompt, str) or not prompt.strip() or g.sha256_file(evidence_path) != evidence_sha256:
        raise g.GuardError('原冻结提示词证据缺失或摘要不一致')
    evidence = t._read(evidence_path)
    bindings = [b for b in c.get('generation_input_bindings', [])
                if b.get('attempt_id') == c['attempt_id'] and b.get('generation_revision') == c['generation_revision']]
    if require_binding and (contract.get('generation_input_policy') != 'reservation-bound-v1' or len(bindings) != 1
            or bindings[0].get('path') != str(evidence_path)
            or bindings[0].get('sha256') != evidence_sha256 or bindings[0].get('record') != evidence):
        raise g.GuardError('缺少预留事务绑定的原冻结输入；旧任务不得补写历史用于复测')
    policy_path = t._acceptance_policy_path(contract)
    expected = dict(parent_contract_sha256=contract['contract_sha256'], component_id=component_id,
                    attempt_id=c['attempt_id'], phase='alpha',
                    prompt=prompt, reference_path=alpha['source_copy_path'], reference_sha256=g.sha256_file(reference),
                    acceptance_policy_sha256=g.sha256_file(policy_path))
    if any(evidence.get(k) != v for k, v in expected.items()):
        raise g.GuardError('无法核对 alpha 基准实际冻结提示词、调用或参考图')
    # 只记录读取对象摘要；以后任何生产基准变化均要求人工核对，不跟随变化。
    paths = [parent/'two-stage-contract.json', parent/'stages'/component_id/'solid'/'component-progress.json',
             parent/'stages'/component_id/'alpha'/'component-progress.json', reference, evidence_path]
    candidate = Path(c['candidate_path'])
    if not candidate.is_file() or g.sha256_file(candidate) != c['candidate_sha256']:
        raise g.GuardError('alpha 基准候选证据缺失或已改变')
    paths.extend([candidate, policy_path])
    result = dict(parent=str(parent), parent_contract_sha256=contract['contract_sha256'], component_id=component_id,
                row=row, reference=str(reference), reference_sha256=g.sha256_file(reference),
                source_path=contract['source_path'], source_sha256=contract['source_sha256'],
                baseline_prompt=prompt, prompt_evidence_path=str(evidence_path), prompt_evidence_sha256=evidence_sha256,
                acceptance=dict(component_spec=t._stage_row(row, 'alpha'), baseline_review=review),
                readonly_files={str(p):g.sha256_file(p) for p in paths})
    if 'tool_options' in evidence:
        if evidence['tool_options'] != t._tool_options('alpha'):
            raise g.GuardError('原 alpha 透明输出参数不匹配')
        result['tool_options'] = evidence['tool_options']
    identity = contract.get('component_identities', {}).get(component_id)
    if identity:
        result['component_identity'] = identity
        result['readonly_files'][identity['reference_path']] = identity['reference_sha256']
    return result


def initialize(parent, component_id, output, *, test_id, evidence_ref, confirmation_id,
               prompt_evidence_path, prompt_evidence_sha256, owner, run_id, baseline_prompt=None):
    """output 是独立且未使用过的 test_id 目录；授权只允许一次 alpha 调用。"""
    output = t._root(output)
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,79}', test_id) or output.name != test_id:
        raise g.GuardError('独立输出目录名必须等于唯一 test_id')
    if not all(isinstance(v,str) and v.strip() for v in (evidence_ref, confirmation_id)):
        raise g.GuardError('新增一次复测必须有授权 evidence_ref 和 confirmation_id')
    if baseline_prompt is None:
        baseline_prompt = t._read(t._root(prompt_evidence_path)).get('prompt')
    baseline = _baseline(parent, component_id, baseline_prompt, prompt_evidence_path, prompt_evidence_sha256)
    parent = Path(baseline['parent'])
    _, original_contract = t._contract(parent)
    if confirmation_id == original_contract['confirmation_receipt']['confirmation_id']:
        raise g.GuardError('独立复测必须绑定新增确认，不能复用生产确认 ID')
    if output == parent or parent in output.parents or output in parent.parents:
        raise g.GuardError('复测目录必须独立于生产目录')
    if output.exists():
        raise g.GuardError('复测目录已存在，禁止重建或重置一次预算')
    output.mkdir(parents=True)
    lock = g.acquire_lock(output/'.workflow.lock', owner, run_id, 1800)
    listing = output/'component-list.md'
    listing.write_text(t._listing(t._stage_row(baseline['row'], 'alpha')), encoding='utf-8')
    receipt = g.build_confirmation_receipt([(listing,1)], evidence_ref=evidence_ref, confirmation_id=confirmation_id, output_policy=g.OUTPUT_POLICY)
    contract = dict(schema='alpha-repeat-v1', generation_input_policy='reservation-bound-v1', **baseline, test_id=test_id, evidence_ref=evidence_ref,
                    confirmation_id=confirmation_id, call_limit=1, max_imagegen_calls=1,
                    listing_sha256=g.sha256_file(listing))
    contract['contract_sha256'] = g._canonical_sha256(contract)
    g.atomic_write_json(output/'alpha-repeat-contract.json',contract)
    g.initialize_progress_and_lock(Path(baseline['reference']), listing, output/'alpha',
        confirmation_receipt=receipt,owner=owner,run_id=run_id,lease_seconds=1800,max_imagegen_calls=1)
    return lock


def _load(output):
    output = t._root(output)
    d = t._read(output/'alpha-repeat-contract.json')
    unsigned = dict(d); digest = unsigned.pop('contract_sha256',None)
    if d.get('schema') != 'alpha-repeat-v1' or digest != g._canonical_sha256(unsigned):
        raise g.GuardError('独立复测契约损坏')
    if d['call_limit'] != 1 or d['max_imagegen_calls'] != 1 or output.name != d['test_id']:
        raise g.GuardError('独立复测预算或身份不一致')
    for path, sha in d['readonly_files'].items():
        if g.sha256_file(t._root(path)) != sha:
            raise g.GuardError('只读生产基准或冻结证据已改变')
    current = _baseline(d['parent'],d['component_id'],d['baseline_prompt'],d['prompt_evidence_path'],d['prompt_evidence_sha256'],
                        require_binding=d.get('generation_input_policy') == 'reservation-bound-v1')
    if any(d[k] != v for k,v in current.items()):
        raise g.GuardError('复测基准绑定不一致')
    listing = output/'component-list.md'
    if g.sha256_file(listing) != d['listing_sha256'] or g.parse_component_list(listing) != [t._stage_row(d['row'],'alpha')]:
        raise g.GuardError('复测清单必须由父组件派生为内部 alpha')
    p = t._read(output/'alpha'/'component-progress.json'); g.validate_progress(p,output/'alpha')
    c = p['components'][0]
    if (len(p['components']) != 1 or c['component_spec'] != t._stage_row(d['row'],'alpha')
        or c.get('max_imagegen_calls') != 1 or c['generation_revision'] != 1
        or c['lifetime_imagegen_calls'] > 1 or c['timeout_retries'] or c.get('fallback_evidence')
        or c['attempt_output_mode'] != '透明PNG' or p['source_path'] != d['reference']
        or p['source_sha256'] != d['reference_sha256']
        or p['confirmation_receipt']['confirmation_id'] != d['confirmation_id']
        or p['confirmation_receipt']['evidence_ref'] != d['evidence_ref']):
        raise g.GuardError('复测阶段规格、引用或一次预算已改变')
    if d.get('component_identity') and c['status'] in {'reviewed', 'committed', 'done', 'artifact_missing'}:
        t.identity.require_visual_pass((c.get('review_note') or {}).get('identity_review'),
                                       d['component_identity'], c['candidate_path'], alpha=True)
    return output,d,p


def status(output):
    output,d,p = _load(output); c=p['components'][0]; state=c['status']
    done = state == 'done'; failed = state == 'failed_max_attempts'
    final = g.safe_asset_path(output,d['row']['组件英文名'])
    if final.exists() and (not done or g.sha256_file(final) != c['output_sha256']):
        raise g.GuardError('复测交付文件与审核结果不一致')
    pending = done and not final.exists()
    action = g.build_resume_plan(p)[0]['action']
    if state == 'rejected_content': action='mark_failed_without_resend'
    if state in {'pending','prepared','deferred_timeout'} and c['lifetime_imagegen_calls'] >= 1: action='stop_at_approved_limit'
    if pending: action='deliver_without_resend'
    if (done and not pending) or failed: action=None
    return dict(reserved_calls=c['lifetime_imagegen_calls'],actual_calls=None,call_limit=1,
                call_evidence=call_evidence.summarize_progress(p, output/'alpha'),
                budget_exhausted=c['lifetime_imagegen_calls']>=1,next_action=action,
                can_finish=(done and not pending) or failed,done=[d['component_id']] if done else [],
                failed=[d['component_id']] if failed else [],pending_delivery=[d['component_id']] if pending else [],
                next=dict(component_id=d['component_id'],phase='alpha',state=state))


def prepare_next(output, *, owner, run_id, fencing_token):
    output,d,p = _load(output)
    g.refresh_lock(output/'.workflow.lock',owner,run_id,fencing_token,lease_seconds=1800)
    path = output/'alpha'/'component-progress.json'
    lock = g._read_lock(path.parent/'.workflow.lock')
    kw=dict(lock_path=path.parent/'.workflow.lock',owner=owner,run_id=run_id,fencing_token=lock['fencing_token'])
    g._assert_active_lock(**kw)
    g.refresh_lock(**kw,lease_seconds=1800)
    g.guarded_write_progress(path,p,**kw)
    p=t._read(path)
    return dict(progress=p,path=path,lock=kw,phase='alpha',row=d['row'],reference=p['source_copy_path'],
                baseline_prompt=d['baseline_prompt'],acceptance=d['acceptance'], tool_options=d.get('tool_options'))


def prompt_for(ctx):
    return ctx['baseline_prompt']


def reserve(output, *, owner, run_id, fencing_token):
    if status(output)['reserved_calls'] >= 1:
        raise g.GuardError('独立复测一次预算已预留，禁止重复预留或重发')
    ctx=prepare_next(output,owner=owner,run_id=run_id,fencing_token=fencing_token)
    c=ctx['progress']['components'][0]
    if c['status']=='pending':
        g.transition_component(c,'prepared',attempt_id=uuid.uuid4().hex)
        g.guarded_write_progress(ctx['path'],ctx['progress'],**ctx['lock'])
    if c['status']!='prepared': raise g.GuardError('先保存审核现有结果，禁止重发')
    g.reserve_call_and_persist(ctx['path'],ctx['progress'],'C01',c['attempt_id'],**ctx['lock'])
    return ctx


def deliver(output, component_id):
    output,d,p=_load(output)
    if component_id != d['component_id'] or p['components'][0]['status']!='done':
        raise g.GuardError('复测未审核完成，不能交付')
    return g.commit_candidate(g.safe_asset_path(output/'alpha',d['row']['组件英文名']),
                              g.safe_asset_path(output,d['row']['组件英文名']),output_mode='透明PNG',
                              allowed_links=[p['components'][0]['candidate_path']])


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command',choices=['status','can-finish']);parser.add_argument('output',type=Path)
    args=parser.parse_args();result=status(args.output)
    print(json.dumps(result,ensure_ascii=False,indent=2))
    return 0 if args.command=='status' or result['can_finish'] else 3

if __name__=='__main__': raise SystemExit(main())


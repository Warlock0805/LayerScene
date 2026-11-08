"""已审合格中间图的只读权威核验；在独立普通 Python 中加载前次冻结版本。"""
from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys

OLD_VERSION = 'black-white-pair-ui-assets-2026-11-07-successor'
OLD_FINGERPRINT = '7669e5735542fdb2c90311a46b7b4541b033fe45acf609e03dd9f4716cac101a'
VERSION = 'black-white-pair-ui-assets-2026-11-08-alpha-intermediate'
POLICY = 'reviewed-solid-alpha-intermediate-v1'
LIMITS = {'direct': 0, 'solid': 0, 'alpha': 2}


def inspect(output, expected=None, *, skill_root=None):
    """返回前次独立后继的完整权威快照；读取不授予许可、不更新旧文件。"""
    old_root = Path(__file__).resolve().parents[2] / OLD_VERSION
    if skill_root is not None and Path(skill_root).resolve() != old_root:
        raise ValueError('中间图必须来自随工具保留的前次冻结版本')
    process = subprocess.run([sys.executable, '-B', str(Path(__file__).resolve()),
        '--inspect', str(old_root), str(Path(output).absolute())],
        input=json.dumps(expected if expected is not None else {}, ensure_ascii=False),
        capture_output=True, text=True, encoding='utf-8', timeout=60)
    try:
        result = json.loads(process.stdout)
    except (ValueError, TypeError) as exc:
        raise ValueError('前次冻结版本核验未返回完整结果；保留现场核对') from exc
    if process.returncode or result.get('error'):
        raise ValueError(result.get('error', '合格中间图核验失败；禁止新增调用'))
    return result


def _inspect_original(output, expected, g, t, lr):
    from scripts import successor_workflow as successor, result_receipt as rr

    @g.validation_snapshot.operation(g.GuardError)
    def read():
        nonlocal output
        root = Path(t.__file__).resolve().parents[1]
        manifest = t._read(root / 'manifest.json')
        files = manifest.get('files', {})
        fingerprint = hashlib.sha256(json.dumps(dict(sorted(files.items())),
            separators=(',', ':')).encode('utf-8')).hexdigest()
        if (manifest.get('version') != OLD_VERSION or fingerprint != OLD_FINGERPRINT
                or files != {k.replace('\\', '/'): v for k, v in lr.runtime_manifest().items()}):
            raise g.GuardError('前次冻结版本或文件指纹不符')
        output, contract = t._contract(output)
        predecessor = contract['successor_predecessor']
        prior = successor.inspect(predecessor['output'], predecessor)
        if prior['predecessor'] != predecessor:
            raise g.GuardError('原 direct 权威材料已经变化')
        summary = t.status(output)
        if g.validation_snapshot.exists(output / 'workflow-paused.json', g._assert_no_reparse_chain):
            raise g.GuardError('前次后继已暂停，禁止透明续作')
        if (summary.get('circuit_open') or summary.get('blocked') or summary.get('done')
                or summary.get('pending_delivery') or summary.get('next') is not None
                or not summary.get('can_finish') or summary.get('failed') != ['C01']
                or summary.get('reserved_calls') != 3 or not summary.get('budget_exhausted')):
            raise g.GuardError('前次后继须已审核失败结束并耗尽原3次，且仍缺透明组件')
        evidence = summary['call_evidence']
        if (evidence['unknown_dispatch_calls'] or evidence['conflicting_attempts']
                or evidence['reservations_without_attempt_details'] or evidence['issues']
                or evidence['verified_saved_candidates'] != 3):
            raise g.GuardError('前次后继存在未知调用、冲突或未保存返回')
        row = contract['rows'][0]
        identity = contract['component_identities']['C01']
        if (contract.get('acceptance_profile') != 'standalone-components-v1'
                or identity.get('schema') != 'component-identity-v3'):
            raise g.GuardError('透明续作须沿用原单件验收及v3组件身份')
        solid = t._load_stage(output, contract, row, 'solid')
        alpha = t._load_stage(output, contract, row, 'alpha')
        sc = solid['components'][0] if solid else {}
        ac = alpha['components'][0] if alpha else {}
        if (sc.get('status') != 'done' or sc.get('lifetime_imagegen_calls') != 1
                or not sc.get('review_note') or t._native_transparent(sc, contract)
                or ac.get('status') != 'failed_max_attempts'
                or ac.get('lifetime_imagegen_calls') != 2
                or len(ac.get('rejection_history', [])) != 2 or not g._failure_exhausted(ac)):
            raise g.GuardError('须有真实合格且仍需透明化的solid及两次失败alpha审核')
        paths = [output / 'two-stage-contract.json', output / 'layerscene-runtime.json',
            Path(contract['source_path']), Path(contract['source_copy_path']),
            Path(contract['component_list_path']), output / 'component-list.md',
            Path(identity['reference_path'])]
        if t._read(output / 'layerscene-runtime.json') != lr.runtime_manifest():
            raise g.GuardError('前次后继冻结运行库与原版不符')
        parent_lock_path = output / '.workflow.lock'
        parent_lock = g._read_lock(parent_lock_path)
        paths.append(parent_lock_path)
        for phase, progress in (('solid', solid), ('alpha', alpha)):
            stage = output / 'stages' / 'C01' / phase
            lock_path = stage / '.workflow.lock'
            lock = g._read_lock(lock_path)
            if (any(parent_lock[k] != progress[k] for k in ('owner', 'run_id'))
                    or any(lock[k] != progress[k] for k in ('owner', 'run_id', 'fencing_token'))
                    or lock['generation'] != progress['lock_generation']):
                raise g.GuardError('前次后继父锁、阶段锁与原owner/run归属不符')
            paths.extend([lock_path, stage / 'component-progress.json',
                Path(progress['source_path']), Path(progress['source_copy_path'])])
            c = progress['components'][0]
            records = [c] if phase == 'solid' else c['rejection_history']
            for record in records:
                _verify_return(output, stage, record, paths, g, t, rr)
            paths.extend(Path(b['path']) for b in c['generation_input_bindings'])
        # 原direct的完整对象与PNG同样只读核验；不将历史记录改为本期阶段。
        direct_stage = Path(predecessor['output']) / 'stages' / 'C01' / 'direct'
        direct_progress = t._read(direct_stage / 'component-progress.json')
        _verify_return(Path(predecessor['output']), direct_stage,
            direct_progress['components'][0]['rejection_history'][0], paths, g, t, rr)
        paths.extend(Path(p) for p in predecessor['evidence_files'])
        reference = output / 'stages' / 'C01' / 'solid' / (row['组件英文名'] + '.png')
        if (g.sha256_file(reference) != sc['candidate_sha256']
                or sc.get('output_sha256') != sc['candidate_sha256']):
            raise g.GuardError('合格solid原PNG与已审核候选不一致')
        paths.append(reference)
        authority = dict(output=str(output), workflow_version=OLD_VERSION,
            workflow_fingerprint=OLD_FINGERPRINT, contract_sha256=contract['contract_sha256'],
            source_sha256=contract['source_sha256'], component_list_sha256=contract['component_list_sha256'],
            identity_sha256=g._canonical_sha256(identity), attempt_id=sc['attempt_id'],
            candidate_path=str(reference), candidate_sha256=sc['candidate_sha256'],
            review_sha256=g._canonical_sha256(sc['review_note']),
            call_limit=3, reserved_calls=3, predecessor=predecessor,
            ancestor_confirmation_id=contract['successor_predecessor_confirmation_id'],
            evidence_files={str(p): g.sha256_file(p) for p in paths})
        if (not isinstance(expected, dict)
                or any(k not in authority or authority[k] != v for k, v in expected.items())):
            raise g.GuardError('合格中间图权威材料与冻结摘要不符')
        return dict(eligible=True, intermediate=authority, identity=identity,
            fallback=contract['fallback_specs']['C01'], row=row,
            confirmation_id=contract['confirmation_receipt']['confirmation_id'],
            solid_review=sc['review_note'], status=summary, dispatchGranted=False)
    return read()


def _verify_return(output, stage, record, paths, g, t, rr):
    aid = record['attempt_id']
    candidate = Path(record['candidate_path'])
    receipt_path = stage / 'temp' / ('C01.' + aid + '.result-receipt.json')
    receipt = t._read(receipt_path)
    dispatch = {k: record['dispatch_receipt'][k]
        for k in ('result_fingerprint', 'image_sha256', 'forwarded')}
    if (receipt.get('component_id') != 'C01' or receipt.get('attempt_id') != aid
            or receipt.get('candidate_path') != str(candidate) or receipt.get('receipt') != dispatch
            or dispatch['image_sha256'] != record['candidate_sha256']
            or g.sha256_file(candidate) != record['candidate_sha256']):
        raise g.GuardError('历史原返回接收回执与候选不符')
    raw_path = output.parent / 'returns' / (aid + '.json')
    raw = rr._read_json(raw_path)
    if (type(raw) is not dict or set(raw) - {'image_url', 'output_hint'}
            or not isinstance(raw.get('image_url'), str) or not raw['image_url'].startswith(rr.PREFIX)
            or ('output_hint' in raw and not isinstance(raw['output_hint'], str))
            or rr.result_fingerprint(raw) != dispatch['result_fingerprint']):
        raise g.GuardError('历史完整原返回对象缺失或摘要不符')
    try:
        png = base64.b64decode(raw['image_url'][len(rr.PREFIX):].rstrip('\r\n'), validate=True)
    except ValueError as exc:
        raise g.GuardError('历史完整原返回PNG编码损坏') from exc
    if hashlib.sha256(png).hexdigest() != dispatch['image_sha256']:
        raise g.GuardError('历史完整原返回PNG与已审核候选不符')
    g.validate_png(candidate)
    paths.extend([candidate, receipt_path, raw_path])


def main():
    sys.dont_write_bytecode = True
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        if len(sys.argv) != 4 or sys.argv[1] != '--inspect':
            raise ValueError('只支持前次冻结后继的只读核验')
        root = Path(sys.argv[2]).resolve()
        if root != Path(__file__).resolve().parents[2] / OLD_VERSION:
            raise ValueError('前次冻结版本路径不符')
        sys.path.insert(0, str(root))
        from scripts import workflow_guard as g, two_stage_workflow as t, local_runner as lr
        print(json.dumps(_inspect_original(Path(sys.argv[3]), json.loads(sys.stdin.read()), g, t, lr), ensure_ascii=False))
    except Exception as exc:
        print(json.dumps(dict(error=str(exc)), ensure_ascii=False))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())


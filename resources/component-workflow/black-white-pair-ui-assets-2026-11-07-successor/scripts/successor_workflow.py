"""独立后继的前驱只读核验；原冻结模块始终在独立普通 Python 进程内加载。"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import subprocess
import sys

OLD_VERSION = 'black-white-pair-ui-assets-2026-10-27'
OLD_FINGERPRINT = 'b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24'
VERSION = 'black-white-pair-ui-assets-2026-11-07-successor'
POLICY = 'reviewed-direct-failure-successor-v1'
LIMITS = {'direct': 0, 'solid': 1, 'alpha': 2}


def inspect(output, expected=None, *, skill_root=None):
    """只读调用原版本；不导入、混用或修改当前进程的工作流模块。"""
    old_root = Path(__file__).resolve().parents[2] / OLD_VERSION
    if skill_root is not None and Path(skill_root).resolve() != old_root:
        raise ValueError('前驱必须使用随工具保留的原冻结版本')
    process = subprocess.run([sys.executable, '-B', str(Path(__file__).resolve()),
        '--inspect', str(old_root), str(Path(output).absolute())],
        input=json.dumps(expected or {}, ensure_ascii=False), capture_output=True,
        text=True, encoding='utf-8', timeout=60)
    try:
        result = json.loads(process.stdout)
    except (ValueError, TypeError) as exc:
        raise ValueError('原冻结前驱核验未返回完整结果；保留现场核对') from exc
    if process.returncode or result.get('error'):
        raise ValueError(result.get('error', '原冻结前驱核验失败；禁止新增调用'))
    return result


def _inspect_original(output, expected, g, t, lr):
    @g.validation_snapshot.operation(g.GuardError)
    def read():
        nonlocal output
        root = Path(t.__file__).resolve().parents[1]
        manifest = t._read(root / 'manifest.json')
        files = manifest.get('files', {})
        fingerprint = hashlib.sha256(json.dumps(dict(sorted(files.items())),
            separators=(',', ':')).encode('utf-8')).hexdigest()
        if (manifest.get('version') != OLD_VERSION or fingerprint != OLD_FINGERPRINT
                or files != {key.replace('\\', '/'): value for key, value in lr.runtime_manifest().items()}):
            raise g.GuardError('前驱原冻结版本或文件指纹不符')
        output, contract = t._contract(output)
        if (not t._direct_first(contract) or len(contract['rows']) != 1
                or contract['rows'][0]['组件编号'] != 'C01'
                or contract['rows'][0]['输出类型'] != '透明PNG'):
            raise g.GuardError('后继只支持原透明优先单件 C01 direct 失败')
        if (contract.get('acceptance_profile') != 'standalone-components-v1'
                or contract.get('component_identities', {}).get('C01', {}).get('schema') != 'component-identity-v3'):
            raise g.GuardError('后继须沿用 standalone-components-v1 单件验收版本及 v3 组件身份')
        summary = t.status(output)
        if g.validation_snapshot.exists(output / 'workflow-paused.json', g._assert_no_reparse_chain):
            raise g.GuardError('前驱已暂停，禁止创建或派发后继')
        if summary.get('circuit_open') or summary.get('blocked'):
            raise g.GuardError('前驱熔断或归属阻塞，禁止后继调用')
        if (summary['reserved_calls'] != contract['call_limit'] or not summary['budget_exhausted']
                or summary.get('done') or summary.get('pending_delivery')):
            raise g.GuardError('前驱必须已耗尽原批准且尚未交付')
        evidence = summary['call_evidence']
        if (evidence['unknown_dispatch_calls'] or evidence['conflicting_attempts']
                or evidence['reservations_without_attempt_details'] or evidence['issues']
                or evidence['verified_saved_candidates'] != summary['reserved_calls']):
            raise g.GuardError('前驱存在未知调用、冲突或未保存候选，须核对原事务')
        row = contract['rows'][0]
        direct = t._load_stage(output, contract, row, 'direct')
        component = direct['components'][0] if direct else {}
        if (component.get('status') not in {'rejected_content', 'failed_max_attempts'}
                or not component.get('rejection_history') or not g._failure_exhausted(component)):
            raise g.GuardError('前驱缺少已保存 direct 真实失败审核或阶段耗尽证据')
        if any(t._load_stage(output, contract, row, phase) is not None for phase in ('solid', 'alpha')):
            raise g.GuardError('前驱已经进入回退阶段，不能另建后继')
        if len(component['rejection_history']) != 1:
            raise g.GuardError('前驱 direct 失败历史不唯一')
        rejection = component['rejection_history'][0]
        if rejection['attempt_id'] != component['attempt_id']:
            raise g.GuardError('前驱当前 attempt 与实际失败审核不符')
        identity = contract['component_identities']['C01']
        stage = output / 'stages' / 'C01' / 'direct'
        parent_lock_path, stage_lock_path = output / '.workflow.lock', stage / '.workflow.lock'
        for lock_path in (parent_lock_path, stage_lock_path):
            g.sha256_file(lock_path)
        parent_lock, stage_lock = g._read_lock(parent_lock_path), g._read_lock(stage_lock_path)
        if (any(parent_lock[key] != direct[key] for key in ('owner', 'run_id'))
                or any(stage_lock[key] != direct[key] for key in ('owner', 'run_id', 'fencing_token'))
                or stage_lock['generation'] != direct['lock_generation']):
            raise g.GuardError('前驱父锁、阶段锁与原执行归属不符')
        runtime_path = output / 'layerscene-runtime.json'
        if t._read(runtime_path) != lr.runtime_manifest():
            raise g.GuardError('前驱任务冻结运行库与原版不符')
        receipt_path = stage / 'temp' / ('C01.' + rejection['attempt_id'] + '.result-receipt.json')
        receipt = t._read(receipt_path)
        if (receipt.get('component_id') != 'C01' or receipt.get('attempt_id') != rejection['attempt_id']
                or receipt.get('candidate_path') != rejection['candidate_path']
                or receipt.get('receipt') != {k: rejection['dispatch_receipt'][k]
                    for k in ('result_fingerprint', 'image_sha256', 'forwarded')}):
            raise g.GuardError('前驱原返回接收回执与失败候选不符')
        paths = [output / 'two-stage-contract.json', runtime_path, parent_lock_path, stage_lock_path,
            Path(contract['source_path']), Path(contract['source_copy_path']),
            Path(contract['component_list_path']), output / 'component-list.md',
            Path(identity['reference_path']), stage / 'component-progress.json',
            Path(rejection['candidate_path']), receipt_path]
        paths.extend(Path(binding['path']) for binding in component['generation_input_bindings'])
        predecessor = dict(output=str(output), workflow_version=OLD_VERSION,
            workflow_fingerprint=OLD_FINGERPRINT, contract_sha256=contract['contract_sha256'],
            source_sha256=contract['source_sha256'], component_list_sha256=contract['component_list_sha256'],
            identity_sha256=g._canonical_sha256(identity), attempt_id=rejection['attempt_id'],
            candidate_sha256=rejection['candidate_sha256'],
            review_sha256=g._canonical_sha256(rejection['rejection_review']),
            call_limit=contract['call_limit'], reserved_calls=summary['reserved_calls'],
            evidence_files={str(path): g.sha256_file(path) for path in paths})
        if not isinstance(expected, dict) or any(k not in predecessor or predecessor[k] != v for k, v in expected.items()):
            raise g.GuardError('前驱权威材料与冻结摘要不符，禁止后继调用')
        return dict(eligible=True, predecessor=predecessor, identity=identity,
            fallback=contract['fallback_specs']['C01'], row=row,
            confirmation_id=contract['confirmation_receipt']['confirmation_id'],
            rejection_review=rejection['rejection_review'], status=summary, dispatchGranted=False)
    return read()


def main():
    sys.dont_write_bytecode = True
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        if len(sys.argv) != 4 or sys.argv[1] != '--inspect':
            raise ValueError('只支持原冻结前驱只读核验')
        root = Path(sys.argv[2]).resolve()
        if root != Path(__file__).resolve().parents[2] / OLD_VERSION:
            raise ValueError('前驱原版本路径不符')
        sys.path.insert(0, str(root))
        from scripts import workflow_guard as g, two_stage_workflow as t, local_runner as lr
        expected = json.loads(sys.stdin.read())
        print(json.dumps(_inspect_original(Path(sys.argv[3]), expected, g, t, lr), ensure_ascii=False))
    except Exception as exc:
        print(json.dumps(dict(error=str(exc)), ensure_ascii=False))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

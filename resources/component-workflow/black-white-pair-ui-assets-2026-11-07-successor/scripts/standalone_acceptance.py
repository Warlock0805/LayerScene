"""版本化单件验收与显式迁移；不修改契约、阶段、原 PNG 或旧合格历史。"""
from pathlib import Path
import copy
import time

try:
    from . import workflow_guard as g, two_stage_workflow as t, result_receipt as rr
    from . import component_identity as ci
except ImportError:
    import workflow_guard as g, two_stage_workflow as t, result_receipt as rr
    import component_identity as ci

PROFILE = 'standalone-components-v1'
NAME = 'standalone-acceptance.json'
CHECKS = ('subject_style', 'internal_geometry', 'colors_material', 'details_orientation',
          'completeness_exclusions')


def _binding(value):
    if (type(value) is not dict or set(value) != {'path', 'sha256'}
            or not isinstance(value['path'], str) or not Path(value['path']).is_absolute()
            or not g.HASH_RE.fullmatch(str(value['sha256']))):
        raise g.GuardError('证据需要绝对路径与 SHA-256')
    path = rr._path(Path(value['path']))
    if not path.is_file() or g.sha256_file(path) != value['sha256']:
        raise g.GuardError('证据缺失或发生改变')
    return path


def _read(output, contract):
    path = output / NAME
    if not g.validation_snapshot.exists(path, g._assert_no_reparse_chain):
        return None
    digest = g.sha256_file(path)
    data = rr._read_json(rr._path(path))
    if g.sha256_file(path) != digest:
        raise g.GuardError('读取期间验收记录发生变化')
    if (type(data) is not dict or data.get('schema') != PROFILE
            or data.get('contract_sha256') != contract['contract_sha256']
            or data.get('output') != str(output)
            or data.get('scope') != [r['组件编号'] for r in contract['rows']]
            or type(data.get('reviews')) is not list):
        raise g.GuardError('单件验收记录与本图、契约或范围不符')
    _binding(data.get('authorization'))
    old = output / 'delivery-qualification.json'
    if (g.sha256_file(old) if old.exists() else None) != data.get('legacy_record_sha256'):
        raise g.GuardError('迁移后旧合格记录发生变化，核对新增结论后再处理')
    return data


def enabled(output, contract):
    return contract.get('acceptance_profile') == PROFILE or (Path(output) / NAME).exists()


def _delivery(event, row, *, check_files=True):
    """核对已授权的复用/派生交付；不制作图片、不复制文件、不判定视觉通过。"""
    value = event.get('delivery')
    if value is None:
        return None
    if (type(value) is not dict or set(value) != {
            'method', 'artifact', 'authorization', 'specification', 'sources'}
            or value['method'] not in {'raw_reuse', 'local_derived'}
            or type(value['sources']) is not list or not value['sources']):
        raise g.GuardError('补充交付需要方法、成品、有效授权、规格修订和来源绑定')
    for binding in [value['artifact'], value['authorization'], value['specification'], *value['sources']]:
        if (type(binding) is not dict or set(binding) != {'path', 'sha256'}
                or not isinstance(binding['path'], str) or not Path(binding['path']).is_absolute()
                or not g.HASH_RE.fullmatch(str(binding['sha256']))):
            raise g.GuardError('补充交付文件需要绝对路径和 SHA-256')
        if check_files:
            _binding(binding)
    artifact = Path(value['artifact']['path'])
    if (artifact.name != row['组件英文名'] + '.png'
            or value['artifact']['sha256'] != event['artifact_sha256']):
        raise g.GuardError('补充交付必须绑定本组件英文名和实际审核的成品')
    if value['method'] == 'raw_reuse':
        if event['artifact_sha256'] not in {b['sha256'] for b in value['sources']}:
            raise g.GuardError('原字节复用必须与明确来源字节相同')
    elif artifact.resolve() in {Path(b['path']).resolve() for b in value['sources']}:
        raise g.GuardError('本地派生成品必须另存，不能覆盖来源')
    return value


def has_alternate_delivery(output, contract, component_id):
    """交付与生成事实分别保留；显式采用其他方法后不自动恢复旧生成路线。"""
    journal = _read(Path(output), contract)
    for event in reversed(journal['reviews'] if journal else []):
        if event['component_id'] == component_id:
            return 'delivery' in event
    return False


def _review(event, output, contract, rows, *, check_files=True, alpha=None):
    required = {'component_id', 'artifact_sha256', 'source_sha256', 'identity_sha256',
                'verdict', 'reviewer', 'checks', 'evidence', 'policy'}
    if (type(event) is not dict or set(event) not in (required, required | {'delivery'}) or event.get('policy') != PROFILE
            or event.get('component_id') not in rows
            or event.get('source_sha256') != contract['source_sha256']
            or event.get('verdict') not in {'pass', 'fail', 'pending'}
            or not ci._text(event.get('reviewer'))
            or not g.HASH_RE.fullmatch(str(event.get('artifact_sha256', '')))):
        raise g.GuardError('单件复核缺少版本、原图、候选绑定或实际观察者')
    cid = event['component_id']
    if 'delivery' in event:
        if event['delivery'] is None:
            raise g.GuardError('补充交付信息不能为空')
        _delivery(event, rows[cid], check_files=check_files)
    identity = contract.get('component_identities', {}).get(cid)
    if event['identity_sha256'] != (g._canonical_sha256(identity) if identity else None):
        raise g.GuardError('单件复核身份摘要改变')
    if alpha is None:
        alpha = rows[cid]['输出类型'] != '单图'
    expected = set(CHECKS) | (set(ci.SINGLE_ALPHA_FIELDS) if alpha else set())
    checks = event['checks']
    if type(checks) is not dict or set(checks) != expected:
        raise g.GuardError('单件复核不得省略样式、内部比例、细节、完整性或透明观察')
    for check in checks.values():
        if (type(check) is not dict or set(check) != {'status', 'observed'}
                or check.get('status') not in {'pass', 'fail', 'pending'}
                or not ci._text(check.get('observed'))):
            raise g.GuardError('每项复核需要具体观察及显式状态')
    states = {v['status'] for v in checks.values()}
    verdict = 'fail' if 'fail' in states else 'pending' if 'pending' in states else 'pass'
    if event['verdict'] != verdict:
        raise g.GuardError('单件总评与逐项观察不一致')
    if type(event['evidence']) is not list or not event['evidence']:
        raise g.GuardError('单件复核必须保留实际观察证据')
    if check_files:
        for binding in event['evidence']:
            _binding(binding)
    return cid


def validate_stage_note(component, contract=None, *, content_only=False):
    """允许已明确采用新验收的旧冻结输入使用单件观察；只改变验收，不改生图规格。"""
    parent = component.get('parent_stage') or {}
    output, loaded = t._contract(parent.get('output', ''))
    contract = loaded if contract is None else contract
    if not enabled(output, contract):
        raise g.GuardError('旧契约尚未明确采用单件验收')
    if (output / NAME).exists():
        _read(output, contract)
    note = component.get('review_note') or {}
    event = copy.deepcopy(note.get('standalone_review'))
    rows = {r['组件编号']: r for r in contract['rows']}
    alpha = parent.get('phase') in {'direct', 'alpha'} or note.get('native_transparent') is not None
    if content_only:
        if type(event) is not dict or type(event.get('checks')) is not dict or set(event['checks']) - set(CHECKS) - set(ci.SINGLE_ALPHA_FIELDS):
            raise g.GuardError('内容失败证据格式无效')
        event['checks'] = {k: v for k, v in event['checks'].items() if k in CHECKS}
        event['verdict'] = 'pass'
        alpha = False
    cid = _review(event, output, contract, rows, alpha=alpha)
    if (cid != parent.get('component_id') or event['verdict'] != 'pass'
            or event['artifact_sha256'] != component.get('candidate_sha256')
            or g.sha256_file(Path(component['candidate_path'])) != event['artifact_sha256']):
        raise g.GuardError('单件阶段审核必须全部通过并绑定当前原候选')
    if alpha:
        g.validate_output_png(Path(component['candidate_path']), '透明PNG')


@g.validation_snapshot.operation(g.GuardError)
def project(output, contract, summary):
    output = Path(output).resolve()
    journal = _read(output, contract)
    rows = {r['组件编号']: r for r in contract['rows']}
    latest = {}
    for event in journal['reviews'] if journal else []:
        _review(event, output, contract, rows, check_files=False)
        latest[event['component_id']] = event
    done = set(summary.get('done', [])) - set(summary.get('pending_delivery', []))
    counts = dict(qualified=0, rejected=0, pending=0, unavailable=0)
    entries = []
    additional_deliveries = 0
    # 原生新契约的单件审核由阶段门禁证明；迁移契约必须显式逐件复核，不能批量抹掉旧失败。
    native = contract.get('acceptance_profile') == PROFILE
    old_record = output / 'delivery-qualification.json'
    for cid, row in rows.items():
        status, reason = 'unavailable', '未正式交付；候选或归档不自动转为成品'
        final = g.safe_asset_path(output, row['组件英文名'])
        event = latest.get(cid)
        if event and 'delivery' in event:
            _review(event, output, contract, rows)
            final = Path(event['delivery']['artifact']['path'])
            if event['verdict'] == 'pass':
                g.validate_output_png(final, '单图' if row['输出类型'] == '单图' else '透明PNG')
            status = {'pass': 'qualified', 'fail': 'rejected', 'pending': 'pending'}[event['verdict']]
            reason = '已授权补充交付的单件实际观察：' + event['verdict']
            additional_deliveries += int(cid not in done)
        elif cid in done:
            status, reason = 'pending', '等待本版本单件复核'
            phase = summary.get('final_phases', {}).get(cid)
            if phase is None and not t._governed(contract):
                # 早期固定两步没有 final_phases；最终阶段由其冻结路线唯一确定。
                phase = t._stages(row, contract)[-1]
            if phase is None:
                raise g.GuardError('已交付组件缺少最终阶段，不猜测审核来源')
            p = t._load_stage(output, contract, row, phase)
            c = p['components'][0] if p else {}
            if (c.get('status') != 'done' or not final.is_file()
                    or g.sha256_file(final) != c.get('output_sha256')):
                raise g.GuardError('单件交付缺少阶段审核或原始 PNG 证据链')
            event = latest.get(cid)
            if event:
                if event['artifact_sha256'] == g.sha256_file(final):
                    _review(event, output, contract, rows)
                    if event['verdict'] == 'pass':
                        g.validate_output_png(final, '单图' if row['输出类型'] == '单图' else '透明PNG')
                    status = {'pass': 'qualified', 'fail': 'rejected', 'pending': 'pending'}[event['verdict']]
                    reason = '本版本单件实际观察：' + event['verdict']
            elif (native and not g.validation_snapshot.exists(old_record, g._assert_no_reparse_chain)) or (c.get('review_note') or {}).get('schema') == 'standalone-policy-review-v1':
                g.validate_output_png(final, '单图' if row['输出类型'] == '单图' else '透明PNG')
                status, reason = 'qualified', '复用当前候选已通过的单件阶段审核'
        counts[status] += 1
        entries.append(dict(component_id=cid, status=status, reason=reason,
                            path=str(final) if status == 'qualified' else None,
                            **({'production_method': event['delivery']['method']} if event and 'delivery' in event else {})))
    return dict(available=True, profile=PROFILE, counts=counts, entries=entries,
                **({'additional_deliveries': additional_deliveries} if additional_deliveries else {}),
                all_qualified=bool(rows) and counts['qualified'] == len(rows),
                review_complete=counts['pending'] == 0, evidence_scope='bound_single_component_reviews',
                current_authority=False)


@g.validation_snapshot.operation(g.GuardError)
def plan(output, *, archive_paths=None):
    """只读列出影响；归档仅接收明确路径，绝不扫描共享生图目录。"""
    output, contract = t._contract(output)
    summary = t.status(output)
    result = dict(output=str(output), contract_sha256=contract['contract_sha256'],
                  from_profile=contract.get('acceptance_profile', 'legacy-composition-v1'),
                  to_profile=PROFILE, scope=[r['组件编号'] for r in contract['rows']],
                  official=[], candidates=[], archives=[], missing=summary.get('missing_components', []),
                  reserved_calls=summary['reserved_calls'], actual_calls=None,
                  mutations=[], requires_explicit_acceptance_authorization=True)
    old = output / 'delivery-qualification.json'
    old_events = rr._read_json(old).get('events', []) if old.exists() else []
    latest = {e['component_id']: e for e in old_events}
    for row in contract['rows']:
        cid = row['组件编号']
        if cid in summary.get('done', []) and cid not in summary.get('pending_delivery', []):
            path = g.safe_asset_path(output, row['组件英文名'])
            result['official'].append(dict(component_id=cid, path=str(path), sha256=g.sha256_file(path),
                previous_verdict=latest.get(cid, {}).get('verdict', 'unrecorded'),
                previous_composition=latest.get(cid, {}).get('composition', 'unrecorded'),
                action='review_under_new_policy'))
        for phase in t.all_stages(row, contract):
            p = t._load_stage(output, contract, row, phase)
            c = p['components'][0] if p else {}
            if c.get('candidate_path'):
                result['candidates'].append(dict(component_id=cid, phase=phase, state=c['status'],
                    path=c['candidate_path'], sha256=c.get('candidate_sha256'), action='preserve_only'))
    if archive_paths is not None and type(archive_paths) is not list:
        raise g.GuardError('archive_paths 必须为显式文件绑定数组')
    for binding in archive_paths or []:
        _binding(binding)
        result['archives'].append(dict(**binding, action='no_automatic_restore'))
    return result


def adopt(output, *, authorization, scope, contract_sha256, owner, run_id, fencing_token):
    """只新增验收版本；原授权仍用于生成，新授权仅覆盖改变的验收口径。"""
    with t.operation_guard(output):
        output, contract = t._contract(output)
        g._assert_active_lock(output / '.workflow.lock', owner, run_id, fencing_token)
        _binding(authorization)
        if contract_sha256 != contract['contract_sha256'] or scope != [r['组件编号'] for r in contract['rows']]:
            raise g.GuardError('验收迁移须精确绑定本图契约和完整组件范围')
        path = rr._path(output / NAME)
        if path.exists():
            current = _read(output, contract)
            if current['authorization'] != authorization:
                raise g.GuardError('已有验收版本，不能覆盖授权历史')
            return dict(state='acceptance_adopted', idempotent=True, record_sha256=g.sha256_file(path))
        t.status(output)  # 先核验当前账本，不消费许可或调用。
        old = output / 'delivery-qualification.json'
        data = dict(schema=PROFILE, output=str(output), contract_sha256=contract_sha256,
                    scope=copy.deepcopy(scope), authorization=copy.deepcopy(authorization),
                    legacy_record_sha256=g.sha256_file(old) if old.exists() else None,
                    adopted_at=int(time.time()), reviews=[])
        g.atomic_write_json(path, data)
        return dict(state='acceptance_adopted', idempotent=False, record_sha256=g.sha256_file(path))


def record_reviews(output, *, events, previous_sha256, owner, run_id, fencing_token):
    with t.operation_guard(output):
        output, contract = t._contract(output)
        g._assert_active_lock(output / '.workflow.lock', owner, run_id, fencing_token)
        path = output / NAME
        current = _read(output, contract)
        if current is None or g.sha256_file(path) != previous_sha256:
            raise g.GuardError('先建立验收版本，或核对已变化的复核记录')
        if type(events) is not list or not events:
            raise g.GuardError('复核事件不能为空')
        rows = {r['组件编号']: r for r in contract['rows']}
        ids = [_review(e, output, contract, rows) for e in events]
        if len(set(ids)) != len(ids):
            raise g.GuardError('单次复核组件不能重复')
        summary = t.status(output)
        done = set(summary['done']) - set(summary['pending_delivery'])
        for event in events:
            cid = event['component_id']
            alternate = _delivery(event, rows[cid])
            final = Path(alternate['artifact']['path']) if alternate else g.safe_asset_path(output, rows[cid]['组件英文名'])
            if (not alternate and cid not in done) or g.sha256_file(final) != event['artifact_sha256']:
                raise g.GuardError('复核只能绑定当前正式交付 PNG，不能把候选或归档冒充成品')
            if event['verdict'] == 'pass':
                g.validate_output_png(final, '单图' if rows[cid]['输出类型'] == '单图' else '透明PNG')
        current['reviews'].extend(copy.deepcopy(events))
        if g.sha256_file(path) != previous_sha256:
            raise g.GuardError('复核写入前记录发生变化')
        g.atomic_write_json(path, current)
        return dict(qualification=project(output, contract, summary), record_sha256=g.sha256_file(path))

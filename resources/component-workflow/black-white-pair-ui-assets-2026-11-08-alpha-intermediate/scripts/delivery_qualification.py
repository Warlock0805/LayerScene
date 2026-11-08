"""最终合格记录的单一投影；保留阶段账本、PNG、预算和全部审核历史。"""
from pathlib import Path
import copy
import time

try:
    from . import workflow_guard as g, two_stage_workflow as t, result_receipt as rr
except ImportError:
    import workflow_guard as g, two_stage_workflow as t, result_receipt as rr

NAME = 'delivery-qualification.json'


def _text(value):
    return isinstance(value, str) and len(value.strip()) >= 4 and value.strip().lower() not in {
        'pass', 'true', '检查通过', '保持原样', '与原图一致'}


def _file(binding, dependencies):
    if (type(binding) is not dict or set(binding) != {'path', 'sha256'}
            or not isinstance(binding['path'], str) or not Path(binding['path']).is_absolute()
            or not g.HASH_RE.fullmatch(str(binding['sha256']))):
        raise g.GuardError('合格证据需要绝对路径和 SHA-256')
    path = rr._path(Path(binding['path']))
    digest = g.sha256_file(path)
    if digest != binding['sha256']:
        raise g.GuardError('合格证据已改变')
    dependencies[path] = digest
    return path


def _event(event, rows):
    if (type(event) is not dict or set(event) != {
            'component_id', 'artifact_sha256', 'verdict', 'composition',
            'reviewer', 'observed', 'evidence', 'qa'}
            or not isinstance(event.get('component_id'), str) or event['component_id'] not in rows
            or not g.HASH_RE.fullmatch(str(event.get('artifact_sha256', '')))
            or event.get('verdict') not in {'pass', 'fail', 'pending'}
            or event.get('composition') not in {'pass', 'fail', 'pending', 'not_applicable'}
            or not _text(event.get('reviewer')) or not _text(event.get('observed'))
            or type(event.get('evidence')) is not list or not event['evidence']):
        raise g.GuardError('合格记录缺少具体观察、文件绑定或合法状态')
    if event['verdict'] == 'pass' and event['composition'] not in {'pass', 'not_applicable'}:
        raise g.GuardError('配套失败或未审，不能计作最终合格')
    if event['composition'] in {'pass', 'fail'} and not event['qa']:
        raise g.GuardError('组合结论必须引用实际组合 QA')
    if event['composition'] in {'pending', 'not_applicable'} and event['qa'] is not None:
        raise g.GuardError('无组合结论时不附组合通过证据')


def project(output, contract, summary, *, record=None):
    """使用本次已校验状态；未记录、证据失效和未交付件均不计合格。"""
    try:
        from . import standalone_acceptance as sa
    except ImportError:
        import standalone_acceptance as sa
    if sa.enabled(output, contract):
        if record is not None:
            raise g.GuardError('单件验收使用 review-standalone，不追加旧组合结论')
        return sa.project(output, contract, summary)
    output = Path(output).resolve()
    rows = {row['组件编号']: row for row in contract['rows']}
    path = output / NAME
    dependencies = {}
    if record is None and path.exists():
        g._assert_no_reparse_chain(path)
        dependencies[path] = g.sha256_file(path)
        record = rr._read_json(path)
    latest, has_composition = {}, set()
    if record is not None:
        if (type(record) is not dict or record.get('schema') != 'delivery-qualification-v1'
                or record.get('output') != str(output)
                or record.get('contract_sha256') != contract['contract_sha256']
                or type(record.get('events')) is not list or not record['events']):
            raise g.GuardError('合格记录不属于当前契约或缺少历史')
        for event in record['events']:
            _event(event, rows)
            key = (event['component_id'], event['artifact_sha256'])
            if key in has_composition and event['composition'] == 'not_applicable':
                raise g.GuardError('已有实际配套结论的同一 PNG 不能改称无配套')
            if event['composition'] in {'pass', 'fail'}:
                has_composition.add(key)
            latest[event['component_id']] = event
    done = set(summary.get('done', [])) - set(summary.get('pending_delivery', []))
    entries, counts, verified_qa = [], {'qualified': 0, 'rejected': 0, 'pending': 0, 'unavailable': 0}, {}
    for cid, row in rows.items():
        status, reason = ('pending', '缺少最终合格复核') if cid in done else ('unavailable', '未正式交付')
        event = latest.get(cid)
        final = g.safe_asset_path(output, row['组件英文名'])
        if event and cid in done:
            if not final.is_file() or g.sha256_file(final) != event['artifact_sha256']:
                status, reason = 'pending', '复核绑定的正式 PNG 已失效'
            else:
                dependencies[final] = event['artifact_sha256']
                for binding in event['evidence']:
                    _file(binding, dependencies)
                if event['qa']:
                    qa_path = _file(event['qa'], dependencies)
                    qa = verified_qa.get(qa_path)
                    if qa is None:
                        qa = rr._read_json(qa_path)
                        if (type(qa) is not dict or qa.get('schema') != 'composition-qa-v1'
                                or type(qa.get('inputs')) is not list or not qa['inputs']
                                or set(qa.get('preview_sha256', {})) != {'light', 'dark'}):
                            raise g.GuardError('组合证据格式无效')
                        for item in qa['inputs']:
                            _file({'path': item['path'], 'sha256': item['sha256']}, dependencies)
                        for name, digest in qa['preview_sha256'].items():
                            _file({'path': str(qa_path.parent / (name + '.png')), 'sha256': digest}, dependencies)
                        verified_qa[qa_path] = qa
                    if event['artifact_sha256'] not in {item['sha256'] for item in qa['inputs']}:
                        raise g.GuardError('组合预览没有使用当前组件 PNG')
                status = {'pass': 'qualified', 'fail': 'rejected', 'pending': 'pending'}[event['verdict']]
                reason = event['observed']
        counts[status] += 1
        entries.append(dict(component_id=cid, status=status, reason=reason,
                            path=str(final) if status == 'qualified' else None))
    for dependency, digest in dependencies.items():
        if g.sha256_file(dependency) != digest:
            raise g.GuardError('合格投影期间依赖改变')
    return dict(available=record is not None, counts=counts, entries=entries,
                all_qualified=bool(rows) and counts['qualified'] == len(rows),
                review_complete=record is not None and counts['pending'] == 0,
                evidence_scope='local_review_bindings', current_authority=False)


def record_review(output, *, events, previous_sha256, owner, run_id, fencing_token):
    """单一持锁写入者追加复核事件；CAS 防止旧请求覆盖新结论，不重置生成状态。"""
    with t.operation_guard(output):
        output, contract = t._contract(output)
        g._assert_active_lock(output / '.workflow.lock', owner, run_id, fencing_token)
        path = output / NAME
        g._assert_no_reparse_chain(path)
        actual = g.sha256_file(path) if path.exists() else None
        if actual != previous_sha256:
            raise g.GuardError('合格记录已更新，请核对原记录，不覆盖')
        if type(events) is not list or not events or len({e.get('component_id') for e in events if isinstance(e, dict)}) != len(events):
            raise g.GuardError('每次复核需非空且不重复的组件事件')
        old = rr._read_json(path) if path.exists() else dict(
            schema='delivery-qualification-v1', output=str(output),
            contract_sha256=contract['contract_sha256'], events=[])
        summary = t.status(output)
        record = copy.deepcopy(old)
        if type(record) is not dict or type(record.get('events')) is not list:
            raise g.GuardError('既有合格历史损坏，不覆盖')
        record['events'].extend(copy.deepcopy(events))
        projection = project(output, contract, summary, record=record)
        states = {e['component_id']: e['status'] for e in projection['entries']}
        if any(states[e['component_id']] == 'unavailable'
               or e['verdict'] != 'pending' and states[e['component_id']] == 'pending' for e in events):
            raise g.GuardError('复核只能绑定当前已交付的正式 PNG')
        if (g.sha256_file(path) if path.exists() else None) != actual:
            raise g.GuardError('写入前合格记录已改变')
        record['updated_at'] = int(time.time())
        g.atomic_write_json(path, record)
        return dict(qualification=projection, record_path=str(path), record_sha256=g.sha256_file(path))

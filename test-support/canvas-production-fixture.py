"""通过原 skill 的公开事务生成受控回归资料，不调用图像工具。"""
import base64
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, sys.argv[1])
from scripts import component_identity as ci, execution_ops as ops, result_receipt as rr
from scripts import two_stage_workflow as t, workflow_guard as g

action, root, source, listing, output = sys.argv[2:7]
root, source, listing, output = map(Path, (root, source, listing, output))
owner, run_id = 'canvas-test', 'fixture-run'
progress_path = output / 'stages/C01/direct/component-progress.json'
variant = '-revision' if '返修' in output.name else ''
raw = root / f'fixture-raw-result{variant}.json'
png = root / f'fixture-return{variant}.png'
if action in ('initialize', 'initialize-approved'):
    approval = json.loads(sys.argv[7]) if action == 'initialize-approved' else None
    if approval:
        variant = '-approved'
    identity = ci.make_reference(source, root / f'fixture-reference{variant}.png', [4, 3, 34, 25])
    identity.update(observation=dict(status='observed', location='受控局部矩形', reference_sha256=identity['reference_sha256']),
                    visual_spec=dict(subject='独立底板', geometry='连续四边闭合的矩形',
                                     appearance='浅色主体', details='受控夹具边框',
                                     exclusions='排除签到数字', completion='仅采用可见范围',
                                     effects='边缘清晰，没有外发光'), effects_kind='none')
    receipt = g.build_confirmation_receipt([(listing, 1), *((Path(path), 1) for path in ([] if approval else sys.argv[7:]))],
                                           confirmed_at=1, evidence_ref='受控确认记录，不用于真实制作',
                                           confirmation_id=approval['id'] if approval else 'fixture-approval', output_policy=g.DIRECT_FIRST_POLICY)
    t.initialize(source, listing, output, receipt=receipt, owner=owner, run_id=run_id, call_limit=1,
                 **({'infrastructure_failure_limit': 5} if approval else {}),
                 phase_call_limits=approval['phaseCallLimits'] if approval else {'direct': 1, 'solid': 1, 'alpha': 1}, identity_specs={'C01': identity},
                 fallback_specs={'C01': {'background': 'black', 'reason': '受控流程使用浅色边框夹具'}})
else:
    if len(sys.argv) > 7 and sys.argv[7].startswith('{'):
        bound = json.loads(sys.argv[7])
        owner, run_id = bound['owner'], bound['runId']
    lock = dict(owner=owner, run_id=run_id, fencing_token=g._read_lock(output / '.workflow.lock')['fencing_token'])
    if action == 'reserve':
        ops.prepare_call(output, **lock)
    else:
        progress = json.loads(progress_path.read_text(encoding='utf-8'))
        component = progress['components'][0]
        attempt = component['attempt_id']
        if action == 'interrupt-save':
            image = Image.new('RGBA', (36, 28))
            fill = (115, 152, 206, 255) if variant else (75, 129, 191, 255)
            ImageDraw.Draw(image).rectangle([3, 3, 32, 24], fill=fill)
            image.save(png)
            tool_result = {'image_url': 'data:image/png;base64,' + base64.b64encode(png.read_bytes()).decode('ascii')}
            raw.write_text(json.dumps(tool_result), encoding='utf-8')
            saved = rr.accept_result(raw, progress_path.parent, component_id='C01', attempt_id=attempt,
                                     expected_result_fingerprint=g._canonical_sha256(tool_result),
                                     expected_image_sha256=g.sha256_file(png), forwarded=True)
            stage_lock = {**lock, 'fencing_token': g._read_lock(progress_path.parent / '.workflow.lock')['fencing_token']}
            g.confirm_dispatch_and_persist(progress_path, progress, 'C01', attempt, receipt=saved['receipt'],
                                           lock_path=progress_path.parent / '.workflow.lock', **stage_lock)
        elif action == 'accept':
            ops.accept_return(output, component_id='C01', phase='direct', attempt_id=attempt,
                              result_json_path=raw, expected_result_fingerprint=g._canonical_sha256(json.loads(raw.read_text())),
                              expected_image_sha256=g.sha256_file(png), forwarded=True, **lock)
        elif action == 'approve':
            contract = json.loads((output / 'two-stage-contract.json').read_text(encoding='utf-8'))
            identity = contract['component_identities']['C01']
            note = dict(schema='single-component-review-v1',
                        identity_review=dict(status='pass', reviewer='受控流程夹具',
                                             candidate_sha256=g.sha256_file(png), identity_sha256=g._canonical_sha256(identity),
                                             checks={key: {'status': 'pass', 'observed': '受控夹具主体边缘符合本项预期'} for key in ci.VISUAL_IDS},
                                             transparency={key: {'status': 'pass', 'observed': '受控夹具透明边缘清晰'}
                                                           for key in ('light_background', 'dark_background', 'holes_edges')}),
                        output=dict(mode='透明PNG', status='pass', details='受控夹具仅用于软件验证'))
            ops.commit_reviewed(output, component_id='C01', phase='direct', attempt_id=attempt, review_note=note, **lock)
        elif action == 'reject':
            ops.reject_reviewed(output, component_id='C01', phase='direct', attempt_id=attempt,
                                candidate_sha256=g.sha256_file(png), reason='受控观察：候选边框断开',
                                review=dict(content_status='fail', details='受控观察：底部连续边框断开'), **lock)

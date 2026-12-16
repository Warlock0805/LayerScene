"""在隔离的单件透明测试契约中模拟退回与中间图审核。只准备 alpha 受控样本。"""
import base64
import json
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized'))
from scripts import component_identity as ci, execution_ops as ops, result_receipt as rr
from scripts import two_stage_workflow as t, workflow_guard as g


def sample(directory, phase):
    png = directory / f'{phase}.png'
    raw = directory / f'{phase}.json'
    image = Image.new('RGBA', (36, 28), (0, 0, 0, 0 if phase == 'alpha' else 255))
    ImageDraw.Draw(image).rectangle([3, 3, 18 if phase == 'direct' else 32, 24], fill=(75, 129, 191, 255))
    with png.open('xb') as target:
        image.save(target, format='PNG')
    response = dict(image_url=rr.PREFIX + base64.b64encode(png.read_bytes()).decode('ascii'))
    with raw.open('x', encoding='utf-8') as target:
        json.dump(response, target)
    return dict(result_json_path=str(raw), expected_result_fingerprint=rr.result_fingerprint(response),
                expected_image_sha256=g.sha256_file(png))


def prepare(output):
    output = output.resolve(strict=True)
    if not any(output.is_relative_to(p.resolve()) for p in (ROOT/'.runtime', Path(tempfile.gettempdir()))):
        raise ValueError('仅允许临时验收工程')
    _, contract = t._contract(output)
    state = t.status(output)
    if (len(contract['rows']) != 1 or state['reserved_calls'] != 0 or state['call_limit'] != 6
            or state['next']['component_id'] != 'C01' or state['next']['phase'] != 'direct'):
        raise ValueError('需要全新单件透明夹具契约、上限 6 次')
    directory = output / 'qa-returns'
    directory.mkdir()
    lock = g._read_lock(output / '.workflow.lock')
    kw = {key: lock[key] for key in ('owner', 'run_id', 'fencing_token')}
    for phase in ('direct', 'solid'):
        response = sample(directory, phase)
        request = ops.advance(output, **kw)['prepared']
        assert request['phase'] == phase
        attempt = {key: request[key] for key in ('component_id', 'phase', 'attempt_id')}
        work = ops.accept_return(output, **attempt, **response, **kw, forwarded=True)
        if phase == 'direct':
            assert work['preflight']['issue'] == 'missing_transparency'
            ops.reject_reviewed(output, **attempt, **kw, candidate_sha256=work['image_sha256'],
                                reason='夹具矩形右侧缺失且黑底不透明',
                                review=dict(content_status='fail', details='蓝色矩形右侧缺失近半，背景黑色不透明'))
        else:
            identity = contract['component_identities']['C01']
            note = dict(schema='single-component-review-v1',
                        identity_review=dict(status='pass', reviewer='离线受控夹具',
                                             candidate_sha256=work['image_sha256'],
                                             identity_sha256=g._canonical_sha256(identity),
                                             checks={k:dict(status='pass', observed='夹具蓝色矩形边缘连续，保留完整轮廓')
                                                     for k in ci.VISUAL_IDS}),
                        output=dict(mode='单图', status='pass', details='离线夹具单件蓝色矩形，背景为纯黑'))
            ops.commit_reviewed(output, **attempt, **kw, review_note=note)
    state = t.status(output)
    assert state['next']['phase'] == 'alpha' and state['next_action'] == 'prepare_stage'
    assert state['reserved_calls'] == 2
    return dict(phase='alpha', next_action=state['next_action'], reserved_calls=state['reserved_calls'],
                png_path=str(directory/'alpha.png'), **sample(directory, 'alpha'))


if __name__ == '__main__':
    print(json.dumps(prepare(Path(sys.argv[1]))))

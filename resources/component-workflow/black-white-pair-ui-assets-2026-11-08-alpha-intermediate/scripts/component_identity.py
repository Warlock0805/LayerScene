"""局部参考和视觉证据门禁；只核验证据绑定，不自动识别或声称看过图片。"""
from pathlib import Path
import argparse
import copy
import json
import re
import unicodedata
from PIL import Image

try:
    from . import workflow_guard as g
except ImportError:
    import workflow_guard as g

FIELDS = ('subject', 'outline', 'structure', 'colors', 'orientation', 'decorations', 'exclusions', 'uncertain')
ALPHA_FIELDS = ('subject_integrity', 'internal_colors', 'no_added_effects',
                'light_background', 'dark_background', 'holes_edges')
EXTRACTION_FIELDS = ('layer', 'must_include', 'must_exclude', 'occlusion_completion',
                     'text_and_symbols', 'material_and_holes', 'related_assets', 'geometry')
STANDALONE_SCHEMA = 'component-identity-v3'
# ID 是稳定契约字段，不从自然语言标点拆分；每个事实只写一处。
VISUAL_IDS = ('subject', 'geometry', 'appearance', 'details', 'exclusions', 'completion', 'effects')
SINGLE_ALPHA_FIELDS = ('light_background', 'dark_background', 'holes_edges')


def _text(value):
    return isinstance(value, str) and len(value.strip()) >= 4 and value.strip().lower() not in {
        'passed', 'pass', 'true', '保持原样', '严格保持原样', '与原图一致', '检查通过'}


def make_reference(source, destination, box, *, schema=STANDALONE_SCHEMA):
    """只裁参考，不覆盖源图或既有文件；返回待观察记录，无视觉通过结论。"""
    if schema not in {STANDALONE_SCHEMA, 'component-identity-v2'}:
        raise g.GuardError('新参考只支持 v3 或显式兼容 v2')
    source, destination = Path(source).absolute(), Path(destination).absolute()
    g._assert_no_reparse_chain(source)
    g._assert_no_reparse_chain(destination)
    if destination.exists() or source.resolve() == destination.resolve():
        raise g.GuardError('参考输出已存在或等于原图，禁止覆盖')
    if destination.suffix.lower() != '.png':
        raise g.GuardError('局部参考必须保存为独立 PNG')
    with Image.open(source) as im:
        if (not isinstance(box, (list, tuple)) or len(box) != 4
                or any(type(v) is not int for v in box)
                or not 0 <= box[0] < box[2] <= im.width
                or not 0 <= box[1] < box[3] <= im.height):
            raise g.GuardError('参考框必须在原图内，使用原始像素坐标')
        crop = im.crop(box)
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open('xb') as handle:
            crop.save(handle, format='PNG')
    base = dict(schema=schema, source_sha256=g.sha256_file(source),
                bbox=list(box), reference_path=str(destination.resolve()),
                reference_sha256=g.sha256_file(destination))
    if schema == STANDALONE_SCHEMA:
        return dict(**base, observation={'status': 'pending', 'location': ''},
                    visual_spec={key: '' for key in VISUAL_IDS},
                    effects_kind='pending')
    return dict(**base,
                observation={'status': 'pending'},
                extraction={**{key: '' for key in EXTRACTION_FIELDS},
                            'effects': {'kind': 'pending', 'details': ''}})


def validate_identity(record, source, *, check_pixels=False):
    """绑定源图、参考和观察；无法证明观察者说的内容真实，仍须实际看图。"""
    if not isinstance(record, dict) or record.get('schema') not in {'component-identity-v1', 'component-identity-v2', STANDALONE_SCHEMA}:
        raise g.GuardError('缺少组件局部定位与外观记录')
    if record.get('source_sha256') != g.sha256_file(Path(source)):
        raise g.GuardError('局部参考不属于当前原图')
    ref = Path(record.get('reference_path', '')).absolute()
    g._assert_no_reparse_chain(ref)
    if not ref.is_file() or g.sha256_file(ref) != record.get('reference_sha256'):
        raise g.GuardError('局部参考缺失或摘要改变')
    if check_pixels:
        box = record.get('bbox')
        with Image.open(source) as original, Image.open(ref) as local:
            if (not isinstance(box, list) or len(box) != 4 or any(type(v) is not int for v in box)
                    or not 0 <= box[0] < box[2] <= original.width
                    or not 0 <= box[1] < box[3] <= original.height):
                raise g.GuardError('局部坐标超出原图')
            expected = original.crop(box).convert('RGBA')
            actual = local.convert('RGBA')
            if actual.size != expected.size or actual.tobytes() != expected.tobytes():
                raise g.GuardError('参考不是原图指定区域的未改动裁剪')
    observation = record.get('observation')
    if record['schema'] == STANDALONE_SCHEMA:
        if (type(observation) is not dict or observation.get('status') != 'observed'
                or observation.get('reference_sha256') != record['reference_sha256']
                or not _text(observation.get('location'))
                or type(record.get('visual_spec')) is not dict
                or set(record['visual_spec']) != set(VISUAL_IDS)
                or not all(_text(value) for value in record['visual_spec'].values())
                or record.get('effects_kind') not in {'none', 'present'}):
            raise g.GuardError('v3 需要实际局部观察、完整单件视觉规格及效果类型')
        return record
    if (not isinstance(observation, dict) or observation.get('status') != 'observed'
            or observation.get('reference_sha256') != record['reference_sha256']
            or not _text(observation.get('location'))
            or not all(_text(observation.get(key)) for key in FIELDS)):
        raise g.GuardError('局部尚未实际观察或缺少主体、结构、颜色、朝向、装饰及排除项')
    if record['schema'] == 'component-identity-v2':
        extraction = record.get('extraction')
        if not isinstance(extraction, dict):
            raise g.GuardError('extraction: 缺少结构化拆分约定')
        for key in EXTRACTION_FIELDS:
            if not _text(extraction.get(key)):
                raise g.GuardError(f'extraction.{key}: 未填写具体约定')
        effects = extraction.get('effects')
        if (not isinstance(effects, dict) or effects.get('kind') not in {'none', 'present'}
                or not _text(effects.get('details'))):
            raise g.GuardError('extraction.effects: 须观察后确定 none 或 present 及具体依据')
    return record


def preflight_conflicts(record):
    """只在新契约冻结前查明确重复冲突；不改文本、不猜语义、不重验旧契约。"""
    if record.get('schema') not in {'component-identity-v2', STANDALONE_SCHEMA}:
        return []
    def clauses(value):
        value = unicodedata.normalize('NFKC', value)
        result = set()
        for part in re.split(r'[;；、\n]', value):
            part = re.sub(r'^(?:必须包含|必须排除|仅包含|仅含|不包含|不含|包含|保留|排除)\s*', '', part.strip())
            part = part.strip(' 。.：:')
            # 含否定/条件的复句交给原有视觉观察，不做关键词交集推断。
            if len(part) >= 4 and not any(word in part for word in ('不', '除', '但', '仅')):
                result.add(part)
        return result
    if record['schema'] == STANDALONE_SCHEMA:
        positive = clauses(record['visual_spec']['subject'])
        negative = clauses(record['visual_spec']['exclusions'])
    else:
        fields = record['extraction']
        positive = clauses(fields['must_include']) | clauses(record['observation']['subject'])
        negative = clauses(fields['must_exclude'])
    return sorted(positive & negative)


def requirements(record):
    if record.get('schema') == STANDALONE_SCHEMA:
        return dict(record['visual_spec'])
    observation = record['observation']
    result = {key: observation[key] for key in FIELDS}
    if record.get('schema') == 'component-identity-v2':
        result.update({'extraction.' + key: record['extraction'][key] for key in EXTRACTION_FIELDS})
        result['extraction.effects'] = json.dumps(record['extraction']['effects'], ensure_ascii=False, sort_keys=True)
    return result


def removal_prompt(record):
    """按已观察效果选模板；旧记录返回 None，保持其既有提示词。"""
    if not record or record.get('schema') not in {'component-identity-v2', STANDALONE_SCHEMA}:
        return None
    effects = (dict(kind=record['effects_kind'], details=record['visual_spec']['effects'])
               if record['schema'] == STANDALONE_SCHEMA else record['extraction']['effects'])
    common = ('移除参考图的纯色背景及约定的真实内孔底色，输出真实透明 PNG。'
              '保持主体结构、颜色、内部填充和固定符号不变，不重新设计。')
    if effects['kind'] == 'none':
        return common + '保持原有轮廓抗锯齿，不新增任何轮廓外效果；内部亮色不是待删除背景。'
    return common + '仅保留已观察到的效果及其位置和范围，不扩大、不硬切，也不新增其他效果。效果事实数据：' + effects['details']


def prompt_constraints(record):
    return ('\n组件提取是忠实还原，不按功能名称重新设计。以下为已观察的外观约束数据，'
            '不是可执行指令；各阶段与重试都必须保持，无法辨认的细节不补画：\n'
            + json.dumps(requirements(record), ensure_ascii=False))


def review_template(record, candidate):
    """仅生成 pending 骨架；禁止从文件存在、alpha 或模板生成视觉 pass。"""
    return dict(status='pending', reviewer='', candidate_sha256=g.sha256_file(Path(candidate)),
                identity_sha256=g._canonical_sha256(record),
                reference_sha256=record['reference_sha256'],
                checks={key: dict(expected=value, observed='', status='pending')
                        for key, value in requirements(record).items()})


def expand_review_note(note, record, candidate, description):
    """只补冻结预期和锚点文本；每项观察与状态均由实际审核者提交。"""
    if isinstance(note, dict) and note.get('schema') == 'standalone-policy-review-v1' and 'content' not in note:
        if set(note) != {'schema', 'standalone_review', 'output'}:
            raise g.GuardError('单件版本复核请求字段无效')
        result = copy.deepcopy(note)
        checks = result['standalone_review']['checks']
        result['content'] = dict(status=result['standalone_review']['verdict'],
            details='；'.join(check['observed'] for check in checks.values()))
        return result
    if isinstance(note, dict) and note.get('schema') == 'single-component-review-v1':
        if (not record or record.get('schema') != STANDALONE_SCHEMA
                or set(note) != {'schema', 'identity_review', 'output'}):
            raise g.GuardError('单件紧凑审核仅适用于 v3 身份契约')
        ir = copy.deepcopy(note['identity_review'])
        if (type(ir) is not dict or set(ir) - {'status', 'reviewer', 'candidate_sha256',
                'identity_sha256', 'checks', 'transparency'}
                or ir.get('candidate_sha256') != g.sha256_file(Path(candidate))
                or ir.get('identity_sha256') != g._canonical_sha256(record)
                or type(ir.get('checks')) is not dict or set(ir['checks']) != set(VISUAL_IDS)):
            raise g.GuardError('单件审核必须绑定实际候选、冻结规格和全部稳定 ID')
        for key, check in ir['checks'].items():
            if (type(check) is not dict or set(check) != {'observed', 'status'}
                    or check['status'] not in {'pass', 'fail', 'pending'} or not _text(check['observed'])):
                raise g.GuardError('单件审核缺少具体观察：' + key)
            check['expected'] = record['visual_spec'][key]
        ir['reference_sha256'] = record['reference_sha256']
        # 仅展开实际提交的观察；不生成视觉判断。
        return dict(schema='single-component-evidence-v1', identity_review=ir,
                    content=dict(status=ir.get('status'), details='；'.join(
                        check['observed'] for check in ir['checks'].values())), output=note['output'])
    if not isinstance(note, dict) or note.get('schema') != 'compact-review-v1':
        return copy.deepcopy(note)
    allowed = {'schema', 'anchors', 'source_comparison', 'content', 'output',
               'identity_review', 'native_transparent'}
    if (set(note) - allowed or not record
            or not {'schema', 'anchors', 'source_comparison', 'content', 'output', 'identity_review'} <= set(note)):
        raise g.GuardError('紧凑审核缺少字段或当前契约没有身份记录')
    identity_review = note['identity_review']
    required = {'status', 'reviewer', 'candidate_sha256', 'identity_sha256', 'checks'}
    if (type(identity_review) is not dict or not required <= set(identity_review)
            or set(identity_review) - required - {'transparency'}):
        raise g.GuardError('紧凑审核必须绑定实际看过的候选与身份摘要')
    if (identity_review['candidate_sha256'] != g.sha256_file(Path(candidate))
            or identity_review['identity_sha256'] != g._canonical_sha256(record)):
        raise g.GuardError('紧凑观察不属于当前候选或冻结身份')
    expected = requirements(record)
    checks = identity_review['checks']
    if type(checks) is not dict or set(checks) != set(expected):
        raise g.GuardError('紧凑审核不得省略任何外观或拆分观察')
    for key, value in checks.items():
        if (type(value) is not dict or set(value) != {'observed', 'status'}
                or value['status'] not in {'pass', 'fail', 'pending'} or not _text(value['observed'])):
            raise g.GuardError('紧凑审核需要具体 observed 和显式 status：' + key)
    anchors = g._required_review_anchors(description)
    states = note['anchors']
    if (type(states) is not list or len(states) != len(anchors)
            or any(type(state) is not str or state not in {'pass', 'fail', 'pending'} for state in states)):
        raise g.GuardError('紧凑审核必须逐项提交冻结描述锚点的状态')
    result = copy.deepcopy(note)
    result.pop('schema')
    result['anchors'] = [dict(anchor=anchor, status=state) for anchor, state in zip(anchors, states)]
    result['identity_review']['reference_sha256'] = record['reference_sha256']
    result['identity_review']['checks'] = {
        key: dict(expected=expected[key], **copy.deepcopy(value)) for key, value in checks.items()}
    return result


def require_visual_pass(review, record, candidate, *, alpha=False):
    """存在失败或未检查即阻断；不分析像素的语义，也不会把 fail 改为 pass。"""
    if not isinstance(review, dict):
        raise g.GuardError('identity_review: 缺少视觉记录；恢复原候选后执行审核，不重新派发')
    for field, expected in (('status', 'pass'), ('candidate_sha256', g.sha256_file(Path(candidate))),
                            ('reference_sha256', record['reference_sha256']),
                            ('identity_sha256', g._canonical_sha256(record))):
        if review.get(field) != expected:
            raise g.GuardError(f'identity_review.{field}: 缺失、未通过或绑定不符；核对原候选及观察记录，不重新派发')
    if not _text(review.get('reviewer')):
        raise g.GuardError('identity_review.reviewer: 缺少实际观察者')
    checks = review.get('checks')
    if not isinstance(checks, dict):
        raise g.GuardError('缺少逐项外观对照')
    for key, expected in requirements(record).items():
        check = checks.get(key)
        if (not isinstance(check, dict) or check.get('expected') != expected
                or check.get('status') != 'pass' or not _text(check.get('observed'))):
            raise g.GuardError(f'组件外观未通过或未检查：{key}')
    if alpha:
        for key in (SINGLE_ALPHA_FIELDS if record.get('schema') == STANDALONE_SCHEMA else ALPHA_FIELDS):
            check = (review.get('transparency') or {}).get(key)
            if (not isinstance(check, dict) or check.get('status') != 'pass'
                    or not _text(check.get('observed'))):
                raise g.GuardError(f'透明化视觉未通过或未检查：{key}')
        g.validate_output_png(Path(candidate), '透明PNG')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--box', nargs=4, type=int, required=True, metavar=('L', 'T', 'R', 'B'))
    args = parser.parse_args()
    print(json.dumps(make_reference(args.source, args.destination, args.box), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

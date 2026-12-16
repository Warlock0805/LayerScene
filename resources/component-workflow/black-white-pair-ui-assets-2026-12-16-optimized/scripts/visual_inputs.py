"""按用途提供审核图路径与校验结果，不改变原始 PNG、冻结输入或审核状态。"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import sys

from PIL import Image

try:
    from . import workflow_guard as g, result_receipt as rr
except ImportError:
    import workflow_guard as g, result_receipt as rr


def seen_set(values):
    if values is None:
        return set()
    if type(values) is not list or any(not isinstance(v, str) or not g.HASH_RE.fullmatch(v) for v in values):
        raise g.GuardError('只接受当前上下文已实际观察的 SHA-256 数组')
    return set(values)


def evidence(path, digest, seen):
    path = rr._path(path, must_exist=True)
    if g.sha256_file(path) != digest:
        raise g.GuardError('视觉依据 SHA-256 不匹配，请核对原文件')
    return dict(path=str(path), sha256=digest, require_view=digest not in seen)


def _store(image, directory, seen):
    # 文件名按实际 PNG 字节寻址，复用前再次核对，缓存损坏时保留现场。
    buffer = io.BytesIO()
    image.save(buffer, format='PNG')
    payload = buffer.getvalue()
    digest = hashlib.sha256(payload).hexdigest()
    path = directory / (digest + '.png')
    g._assert_no_reparse_chain(path)
    if not path.exists():
        try:
            from .execution_ops import _install_bytes
        except ImportError:
            from execution_ops import _install_bytes
        _install_bytes(path, payload)
    return dict(**evidence(path, digest, seen), size=list(image.size))


def prepare(*, source, source_sha256, directory, boxes, seen_sha256=None, style=True):
    """按本图已选成员提供原始像素局部。风格概览只用于观察，不得传入生图。"""
    source = rr._path(source, must_exist=True)
    directory = rr._path(directory)
    seen = seen_set(seen_sha256)
    if type(boxes) is not dict or type(style) is not bool:
        raise g.GuardError('需要本次已选成员的原图观察框')
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != source_sha256:
        raise g.GuardError('源图 SHA-256 不匹配，请重查本次任务包')
    with Image.open(io.BytesIO(data)) as original:
        for cid, box in boxes.items():
            if not (re.fullmatch(r'C[0-9]{2,3}', cid) and type(box) is list and len(box) == 4
                    and all(type(v) is int for v in box)
                    and 0 <= box[0] < box[2] <= original.width
                    and 0 <= box[1] < box[3] <= original.height):
                raise g.GuardError('请提供本次成员的原图像素范围 [左,上,右,下]')
        directory.mkdir(parents=True, exist_ok=True)
        g._assert_no_reparse_chain(directory)
        images = {}
        if style:
            overview = original.convert('RGBA')
            overview.thumbnail((960, 960), Image.Resampling.LANCZOS)
            images['style'] = _store(overview, directory, seen)
        for cid, box in boxes.items():
            images[cid] = dict(**_store(original.crop(box), directory, seen), bbox=box)
    if g.sha256_file(source) != source_sha256:
        raise g.GuardError('提取局部期间源图发生变化')
    return dict(source_sha256=source_sha256, observation_only=True, visual_inputs=images)


def review_inputs(contract, component_id, phase, progress, preview, seen):
    """调用方已验证父契约、阶段身份与原始审核图。仅给协调者返回当前视觉依据。"""
    component = progress['components'][0]
    identity = contract.get('component_identities', {}).get(component_id)
    local = (identity['reference_path'], identity['reference_sha256']) if identity else (
        contract['source_copy_path'], contract['source_sha256'])
    inputs = dict(local=evidence(*local, seen))
    if phase == 'alpha':
        inputs['intermediate'] = evidence(progress['source_path'], progress['source_sha256'], seen)
    if component['attempt_output_mode'] == '透明PNG' or preview['alpha0'] or preview['partial']:
        for name, path in preview['previews'].items():
            inputs[name] = evidence(path, preview['preview_sha256'][name], seen)
    else:
        inputs['candidate'] = evidence(component['candidate_path'], component['candidate_sha256'], seen)
    return inputs


def preflight(component, preview):
    """根据已解码的同一 PNG 完整 alpha 分布分类，不填视觉结论，不触发内容重试。"""
    width, height = preview['size']
    visible = width * height - preview['alpha0']
    transparent = component['attempt_output_mode'] == '透明PNG'
    issue = ('empty_content' if not visible else
             'missing_transparency' if transparent and not preview['alpha0'] else None)
    return dict(issue=issue, visible_pixels=visible, requires_transparency=transparent,
                next_action='inspect_issue_without_resend' if issue else 'visual_review')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request', type=Path, required=True)
    args = parser.parse_args()
    try:
        result = prepare(**rr._read_json(args.request.absolute(), limit=256*1024))
        print(json.dumps(result, ensure_ascii=True))
        return 0
    except (g.GuardError, OSError, TypeError, ValueError, Image.DecompressionBombError) as exc:
        print(json.dumps(dict(error=str(exc))), file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

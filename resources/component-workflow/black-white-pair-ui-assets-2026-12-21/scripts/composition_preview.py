"""按显式图层布局生成深浅底 QA 预览；不修改、裁边或覆盖输入 PNG。"""
from pathlib import Path
import argparse
import json
from PIL import Image
try:
    from . import workflow_guard as g
except ImportError:
    import workflow_guard as g


def build(spec, destination):
    """布局由源图/引擎约定提供；不自动居中、拉伸或猜测锚点，不自动视觉通过。"""
    destination = Path(destination).absolute()
    g._assert_no_reparse_chain(destination)
    if destination.exists():
        raise g.GuardError('QA 输出目录已存在，禁止覆盖')
    canvas = spec.get('canvas')
    if (not isinstance(canvas, list) or len(canvas) != 2
            or any(type(n) is not int or not 1 <= n <= 8192 for n in canvas)):
        raise g.GuardError('canvas: 必须提供实际约定的画布宽高')
    layers = spec.get('layers')
    if not isinstance(layers, list) or not layers:
        raise g.GuardError('layers: 至少一个有明确位置与尺寸的图层')
    images, inputs, issues = [], [], []
    for index, layer in enumerate(layers):
        path = Path(layer['path']).absolute()
        g._assert_no_reparse_chain(path)
        digest = g.sha256_file(path)
        if digest != layer.get('sha256'):
            raise g.GuardError(f'layers[{index}].sha256: 图片已改变或未绑定')
        g.validate_output_png(path, '透明PNG')
        rect = layer.get('rect')
        if (not isinstance(rect, list) or len(rect) != 4 or any(type(n) is not int for n in rect)
                or min(rect) < 0 or rect[2] == 0 or rect[3] == 0
                or rect[0]+rect[2] > canvas[0] or rect[1]+rect[3] > canvas[1]):
            raise g.GuardError(f'layers[{index}].rect: 图层将被画布裁断或尺寸非法')
        with Image.open(path) as im:
            original = im.convert('RGBA')
        x, y, width, height = rect
        if abs(width * original.height / original.width - height) > 1:
            raise g.GuardError(f'layers[{index}].rect: 非等比缩放，不能用预览修正错误素材')
        # 等比例缩放只发生在独立 QA 画布，不生成可替换的资产文件。
        image = original.resize((width, height), Image.Resampling.LANCZOS)
        allowed = layer.get('allowed_rect')
        if allowed is not None:
            if (not isinstance(allowed, list) or len(allowed) != 4
                    or any(type(n) is not int for n in allowed) or min(allowed) < 0
                    or allowed[2] <= 0 or allowed[3] <= 0):
                raise g.GuardError(f'layers[{index}].allowed_rect: 有效区域格式非法')
            bbox = image.getchannel('A').getbbox()
            if bbox and (x+bbox[0] < allowed[0] or y+bbox[1] < allowed[1]
                         or x+bbox[2] > allowed[0]+allowed[2] or y+bbox[3] > allowed[1]+allowed[3]):
                issues.append(dict(layer=index, code='outside_allowed_region'))
        images.append((image, x, y))
        inputs.append(dict(path=str(path), sha256=digest, original_size=list(original.size), rect=rect))
    previews = {}
    for name, color in [('light', (240, 240, 240, 255)), ('dark', (32, 32, 32, 255))]:
        image = Image.new('RGBA', tuple(canvas), color)
        for layer, x, y in images:
            image.alpha_composite(layer, (x, y))
        previews[name] = image
    for item in inputs:
        if g.sha256_file(Path(item['path'])) != item['sha256']:
            raise g.GuardError('预览期间输入改变，停止保存')
    destination.mkdir(parents=True, exist_ok=False)
    hashes = {}
    for name, image in previews.items():
        path = destination / (name + '.png')
        with path.open('xb') as handle:
            image.save(handle, format='PNG')
        hashes[name] = g.sha256_file(path)
    report = dict(schema='composition-qa-v1', spec=spec, inputs=inputs, preview_sha256=hashes,
                  geometry_issues=issues, visual_status='pending', verdict=None,
                  purpose='仅组合验收预览，不是成品，不证明引擎已适配')
    g.atomic_write_json(destination / 'qa.json', report)
    return report


def measure_geometry(spec):
    """源主体与候选主体的只读量化；边界由观察者指定，alpha 包围盒仅作提示。"""
    if type(spec) is not dict or set(spec) != {'source', 'candidate'}:
        raise g.GuardError('几何测量需要 source 与 candidate 两份绑定')
    measured, dependencies = {}, []
    for role in ('source', 'candidate'):
        binding = spec[role]
        if (type(binding) is not dict or set(binding) != {'path', 'sha256', 'subject_box'}
                or not isinstance(binding['path'], str) or not Path(binding['path']).is_absolute()):
            raise g.GuardError('几何输入需要绝对路径、摘要和已观察的主体框')
        path = Path(binding['path'])
        g._assert_no_reparse_chain(path)
        digest = g.sha256_file(path)
        if digest != binding['sha256']:
            raise g.GuardError('几何输入摘要不符')
        with Image.open(path) as im:
            box = binding['subject_box']
            if (type(box) is not list or len(box) != 4 or any(type(v) is not int for v in box)
                    or not 0 <= box[0] < box[2] <= im.width
                    or not 0 <= box[1] < box[3] <= im.height):
                raise g.GuardError('主体框须为原图内的 [left,top,right,bottom]')
            alpha = im.convert('RGBA').getchannel('A')
            measured[role] = dict(subject_box=box, width=box[2]-box[0], height=box[3]-box[1],
                                  canvas=list(im.size), alpha_nonzero_bbox=alpha.getbbox(),
                                  alpha_at_least_128_bbox=alpha.point(lambda v: 255 if v >= 128 else 0).getbbox())
        dependencies.append((path, digest))
    source, candidate = measured['source'], measured['candidate']
    at_width = candidate['height'] * source['width'] / candidate['width']
    at_height = candidate['width'] * source['height'] / candidate['height']
    for path, digest in dependencies:
        if g.sha256_file(path) != digest:
            raise g.GuardError('测量期间输入改变')
    return dict(schema='subject-geometry-v1', inputs=spec, measured=measured,
                at_source_width=dict(width=source['width'], height=at_width,
                                     height_delta=at_width-source['height']),
                at_source_height=dict(width=at_height, height=source['height'],
                                      width_delta=at_height-source['width']),
                visual_status='pending', verdict=None,
                limitation='主体框来自观察记录，alpha 包围盒不代表实体边界；数值不自动判通过或失败，不修改 PNG。')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spec', type=Path)
    parser.add_argument('destination', type=Path, nargs='?')
    parser.add_argument('--measure', action='store_true')
    args = parser.parse_args()
    try:
        if args.measure == (args.destination is not None):
            raise g.GuardError('测量只读不传输出目录；组合预览必须传全新输出目录')
        spec = json.loads(args.spec.read_text(encoding='utf-8'))
        report = measure_geometry(spec) if args.measure else build(spec, args.destination)
        print(json.dumps(report, ensure_ascii=False))
    except (g.GuardError, OSError, ValueError, TypeError, KeyError) as exc:
        print(json.dumps({'error': str(exc)}, ensure_ascii=False))
        return 2
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

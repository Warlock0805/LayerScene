"""共用原尺寸深浅底预览；只生成审核材料，不修改候选或填写视觉结论。"""
from pathlib import Path
import hashlib
import io
from PIL import Image

try:
    from . import workflow_guard as g
except ImportError:
    import workflow_guard as g

COLORS = {'light': (246, 244, 237, 255), 'dark': (28, 33, 40, 255)}


def read_candidate(path, digest):
    path = Path(path).absolute()
    g._assert_no_reparse_chain(path)
    payload = path.read_bytes()
    if hashlib.sha256(payload).hexdigest() != digest:
        raise g.GuardError('审核候选摘要改变')
    with Image.open(io.BytesIO(payload)) as image:
        rgba = image.convert('RGBA')
    return rgba, rgba.getchannel('A').histogram()


def composite(rgba, name):
    background = Image.new('RGBA', rgba.size, COLORS[name])
    background.alpha_composite(rgba)
    return background.convert('RGB')


def write_previews(rgba, paths, install):
    for name, path in paths.items():
        image = composite(rgba, name)
        encoded = io.BytesIO()
        image.save(encoded, format='PNG')
        install(Path(path), encoded.getvalue())


def verify_previews(rgba, paths, hashes, install):
    """完整材料不重写；缺失文件只从同一候选恢复，已有异常不覆盖。"""
    if type(hashes) is not dict or set(hashes) != set(COLORS) or set(paths) != set(COLORS):
        raise g.GuardError('预览摘要字段不完整')
    missing = []
    for name, path in paths.items():
        path = Path(path).absolute()
        g._assert_no_reparse_chain(path)
        if not path.exists():
            missing.append((name, path))
            continue
        payload = path.read_bytes()
        if hashlib.sha256(payload).hexdigest() != hashes[name]:
            raise g.GuardError('既有预览摘要改变，不覆盖旧证据')
        expected = composite(rgba, name)
        with Image.open(io.BytesIO(payload)) as actual:
            if (actual.format != 'PNG' or actual.mode != 'RGB'
                    or actual.size != rgba.size or actual.tobytes() != expected.tobytes()):
                raise g.GuardError('既有预览不对应原候选的原尺寸深浅底合成')
        if g.sha256_file(path) != hashes[name]:
            raise g.GuardError('核验期间预览改变')
    for name, path in missing:
        encoded = io.BytesIO()
        composite(rgba, name).save(encoded, format='PNG')
        payload = encoded.getvalue()
        if hashlib.sha256(payload).hexdigest() != hashes[name]:
            raise g.GuardError('缺失预览不能按原摘要恢复，保留原记录')
        install(path, payload)

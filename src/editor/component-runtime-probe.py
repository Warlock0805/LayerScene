"""检查组件工作流使用的 PNG、裁区、透明及合成能力，不写素材。"""
import io
import json
import sys

result = dict(python=list(sys.version_info[:3]), executable=sys.executable,
              pillow=None, capabilities=False)
try:
    import PIL
    from PIL import Image, features

    result['pillow'] = PIL.__version__
    result['jpeg'] = features.check('jpg')
    result['webp'] = features.check('webp')
    original = Image.new('RGBA', (2, 2), (0, 0, 0, 0))
    original.putpixel((0, 0), (200, 100, 50, 128))
    original.putpixel((1, 0), (0, 0, 0, 255))
    data = io.BytesIO()
    original.save(data, format='PNG')
    with Image.open(io.BytesIO(data.getvalue())) as verify:
        verify.verify()
    with Image.open(io.BytesIO(data.getvalue())) as image:
        image.load()
        rgba = image.convert('RGBA')
        alpha = rgba.getchannel('A')
        assert image.format == 'PNG' and image.size == (2, 2)
        assert rgba.crop((0, 0, 1, 1)).getpixel((0, 0)) == (200, 100, 50, 128)
        assert alpha.getextrema() == (0, 255) and alpha.histogram()[0] == 2
        assert alpha.getbbox() == (0, 0, 2, 1)
        light = Image.alpha_composite(Image.new('RGBA', rgba.size, 'white'), rgba)
        dark = Image.alpha_composite(Image.new('RGBA', rgba.size, 'black'), rgba)
        assert light.getpixel((0, 0)) == (227, 177, 152, 255)
        assert dark.getpixel((0, 0)) == (100, 50, 25, 255)
        assert rgba.resize((4, 4), Image.Resampling.LANCZOS).size == (4, 4)
        assert isinstance(Image.DecompressionBombError, type)
    result['capabilities'] = True
except Exception as exc:
    result['capabilityError'] = str(exc) or type(exc).__name__

print(json.dumps(result))

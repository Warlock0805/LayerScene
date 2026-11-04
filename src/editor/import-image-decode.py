import io
import sys
import warnings

try:
    from PIL import Image, ImageFile
    Image.MAX_IMAGE_PIXELS = 32_000_000
    ImageFile.LOAD_TRUNCATED_IMAGES = False
    warnings.simplefilter('error', Image.DecompressionBombWarning)
    data = sys.stdin.buffer.read(25 * 1024 * 1024 + 1)
    if len(data) > 25 * 1024 * 1024:
        raise ValueError('图片超过 25 MB')
    expected = sys.argv[1]
    with Image.open(io.BytesIO(data)) as image:
        if image.format != expected:
            raise ValueError('图片格式与文件名不符')
        width, height = image.size
        if min(width, height) < 1 or max(width, height) > 8192 or width * height > 32_000_000:
            raise ValueError('图片尺寸超过 8192 像素或总像素超过 3200 万')
        if getattr(image, 'n_frames', 1) != 1:
            raise ValueError('请选择单帧界面图片')
        image.verify()
    with Image.open(io.BytesIO(data)) as image:
        image.load()
        output = io.BytesIO()
        image.convert('RGBA').save(output, format='PNG')
        if output.tell() > 25 * 1024 * 1024:
            raise ValueError('PNG 工作副本超过 25 MB，请缩小图片后重试')
        sys.stdout.buffer.write(output.getvalue())
except ImportError:
    sys.stderr.write('图片解码依赖未安装，请在批量导入面板点击“准备图片解码依赖”后重试')
    sys.exit(1)
except Exception as error:
    sys.stderr.write('图片解码失败，文件可能损坏：' + str(error))
    sys.exit(1)

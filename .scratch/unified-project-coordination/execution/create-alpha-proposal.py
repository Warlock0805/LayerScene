from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import math

root = Path(__file__).resolve().parent.parent / 'samples' / 'alpha-proposal'
root.mkdir(exist_ok=True)
destination = root / 'violet.png'
if destination.exists():
    raise RuntimeError('保留已有样本，不覆盖')
image = Image.new('RGBA', (640, 480), '#182633')
draw = ImageDraw.Draw(image)
title = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 28)
text = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)
draw.text((64, 64), '紫晶徽章 · 透明组件', font=title, fill='#edf5ff')
points = []
for index in range(48):
    angle = math.pi * index / 24 - math.pi / 2
    radius = 88 if index % 6 in (0, 1, 2) else 76
    points.append((320 + math.cos(angle) * radius, 240 + math.sin(angle) * radius))
draw.polygon(points, fill='#584078', outline='#d8b5ff', width=4)
draw.ellipse((255, 175, 385, 305), fill='#382c53', outline='#9d7bd2', width=3)
draw.ellipse((296, 204, 344, 252), fill='#182633', outline='#d6bdff', width=3)
draw.polygon([(309, 246), (331, 246), (339, 279), (301, 279)], fill='#182633')
draw.line([(310, 250), (303, 277), (337, 277), (330, 250)], fill='#d6bdff', width=3)
draw.text((196, 354), '齿缘与钥匙孔使用透明背景', font=text, fill='#abbfce')
image.save(destination)
print(destination)

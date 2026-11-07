from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

root = Path(__file__).resolve().parent.parent / 'samples'
root.mkdir(exist_ok=True)
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 28)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)

def scene(title):
    im = Image.new('RGBA', (640, 480), '#182633')
    d = ImageDraw.Draw(im)
    d.text((64, 64), title, font=font, fill='#edf5ff')
    return im

for name, title, fill, edge in [
    ('teal', '导航 · 普通状态', '#266c79', '#a4ede6'),
    ('teal2', '导航 · 按下状态', '#174551', '#62bdb5'),
]:
    im = scene(title)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((120, 180, 440, 260), radius=24, fill=fill, outline=edge, width=4)
    d.line((147, 193, 413, 193), fill='#87cec5', width=2)
    d.text((247, 201), '继续', font=font, fill='#ffffff')
    d.rounded_rectangle((508, 60, 572, 124), radius=18, fill='#38566c', outline='#d0e8fa', width=3)
    d.line((528, 80, 552, 104), fill='#edf5ff', width=5)
    d.line((552, 80, 528, 104), fill='#edf5ff', width=5)
    d.text((120, 314), '状态与标题使用独立文字层', font=small, fill='#abbfce')
    im.save(root / f'{name}.png')

im = scene('徽章 · 独立系列')
glow = Image.new('RGBA', im.size)
g = ImageDraw.Draw(glow)
g.ellipse((232, 150, 408, 326), outline=(255, 178, 55, 130), width=16)
im = Image.alpha_composite(im, glow.filter(ImageFilter.GaussianBlur(12)))
d = ImageDraw.Draw(im)
d.ellipse((242, 160, 398, 316), fill='#ac641c', outline='#ffdf84', width=5)
d.ellipse((260, 178, 380, 298), fill='#182633', outline='#f0bb55', width=3)
d.polygon([(320, 136), (336, 161), (320, 176), (304, 161)], fill='#ffe5a0', outline='#d48c26', width=3)
d.text((212, 354), '环形主体与柔光独立保留', font=small, fill='#abbfce')
im.save(root / 'amber.png')

contact = Image.new('RGB', (960, 240), '#ffffff')
for i, name in enumerate(['teal', 'teal2', 'amber']):
    tile = Image.open(root / f'{name}.png').convert('RGB').resize((320, 240))
    contact.paste(tile, (i * 320, 0))
contact.save(root / 'sample-preview.png')
print(root)

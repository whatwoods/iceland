# 把若干截图拼成对照图：python3 tools/sheet.py 输出.jpg 列宽 列数 图1 图2 ...
import sys
from PIL import Image, ImageDraw
out, w, cols, files = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
ims = [Image.open(f).convert('RGB') for f in files]
ims = [i.resize((w, round(i.height * w / i.width)), Image.LANCZOS) for i in ims]
h = max(i.height for i in ims); rows = -(-len(ims) // cols)
s = Image.new('RGB', (w * cols, h * rows)); d = ImageDraw.Draw(s)
for k, i in enumerate(ims):
    at = (k % cols * w, k // cols * h); s.paste(i, at); d.text((at[0] + 8, at[1] + 6), '/'.join(files[k].split('/')[-2:]), fill=(255, 0, 80))
s.save(out, quality=90)

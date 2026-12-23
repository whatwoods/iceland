# 塞里雅兰：掏空的崖脚里面高程仍在往上爬，从步道看是一道锯齿状的碎石坡。把檐下压成缓坡，陡起的部分留在内壁后面。
# 在原始 relief-seljalandsfoss.png 上跑一次：
# git show dec0368:public/data/relief-seljalandsfoss.png > public/data/relief-seljalandsfoss.png && python3 tools/heroes/carve_seljalandsfoss.py
import json, math
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
rad = math.pi / 180
a, f = 6378137, 1 / 298.257222101
e = math.sqrt(f * (2 - f))
m = lambda p: math.cos(p) / math.sqrt(1 - (e * math.sin(p)) ** 2)
t = lambda p: math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)
p1, p2 = 64.25 * rad, 65.75 * rad
n = math.log(m(p1) / m(p2)) / math.log(t(p1) / t(p2))
F = a * m(p1) / (n * t(p1) ** n)
rho0 = F * t(65 * rad) ** n

d = json.loads((root / 'docs/data/landmarks.json').read_text())
s = next(x for x in (d if isinstance(d, list) else d['landmarks']) if x['id'] == 'seljalandsfoss')
r, th = F * t(s['lat'] * rad) ** n, n * (s['lon'] + 19) * rad
sx, sy = 500000 + r * math.sin(th), 500000 + rho0 - r * math.cos(th)
ang = math.pi - (s['facing_deg'] - n * (s['lon'] + 19)) * rad
cs, sn = math.cos(ang), math.sin(ang)
p = next(p for p in json.loads((root / 'src/generated/relief.json').read_text()) if p['name'] == 'seljalandsfoss')
file = root / 'public/data/relief-seljalandsfoss.png'
img = np.array(Image.open(file).convert('RGB'))
h = (img[:, :, 0].astype(float) * 256 + img[:, :, 1]) * .1
j, i = np.indices(h.shape)
dx, dy = p['x'] + 10 * i - sx, p['y'] + 10 * j - sy
u, v = dx * cs + dy * sn, dx * sn - dy * cs
base = h[int(round((sy - p['y']) / 10)), int(round((sx - p['x']) / 10))]
bench = base + .3 + 2.7 * np.clip((-v - 4) / 18, 0, 1)
back = np.where(np.abs(u) < 32, 27, np.where(np.abs(u) < 48, 18, 0))
new = np.where((v < -3) & (v > -back), np.minimum(h, bench), h)
out = np.round(new * 10).astype(int)
img[:, :, 0], img[:, :, 1] = out // 256, out % 256
Image.fromarray(img).save(file, optimize=True)
print(int((new != h).sum()), '格')

# 古佛斯：高程里下层瀑布后面是一片敞开的谷底，实地是一道横着的窄缝。把缝对面的台地填起来，缝底和出水沟挖到原谷底。
# 与 src/world/falls.js 的 gullfoss 一致。对原始 relief-gullfoss.png 跑一次：
# git show e7f78c6:public/data/relief-gullfoss.png > public/data/relief-gullfoss.png && python3 tools/heroes/carve_gullfoss.py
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
s = next(x for x in (d if isinstance(d, list) else d['landmarks']) if x['id'] == 'gullfoss')
r, th = F * t(s['lat'] * rad) ** n, n * (s['lon'] + 19) * rad
sx, sy = 500000 + r * math.sin(th), 500000 + rho0 - r * math.cos(th)
ang = math.pi - (s['facing_deg'] - n * (s['lon'] + 19)) * rad
cs, sn = math.cos(ang), math.sin(ang)
p = next(p for p in json.loads((root / 'src/generated/relief.json').read_text()) if p['name'] == 'gullfoss')
file = root / 'public/data/relief-gullfoss.png'
img = np.array(Image.open(file).convert('RGB'))
h = (img[:, :, 0].astype(float) * 256 + img[:, :, 1]) * .1
j, i = np.indices(h.shape)
dx, dy = p['x'] + 10 * i - sx, p['y'] + 10 * j - sy
u, v = dx * cs + dy * sn, dx * sn - dy * cs
base = h[int(round((sy - p['y']) / 10)), int(round((sx - p['x']) / 10))]

def ss(lo, hi, x):
    k = np.clip((x - lo) / (hi - lo), 0, 1)
    return k * k * (3 - 2 * k)

new = h.copy()
# 缝对面的台地。
# 台地原记作河面，falls-ground.js 的 fallsDry 按陆地画。
block = ss(-90, -74, u) * (1 - ss(46, 58, u)) * ss(23, 29, v) * (1 - ss(125, 175, v))
new = np.where(block > 0, h + (np.maximum(h, base + 21) - h) * block, new)
# 横缝和出水沟。
exit_x = 69 + np.clip(v - 24, 0, None) * .22
slot = ((u > -62) & (u < 86) & (v > -4) & (v < 23)) | ((np.abs(u - exit_x) < 13) & (v >= 20) & (v < 84))
new = np.where(slot, np.minimum(new, base - 3.2), new)
out = np.round(new * 10).astype(int)
img[:, :, 0], img[:, :, 1] = out // 256, out % 256
Image.fromarray(img).save(file, optimize=True)

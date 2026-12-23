# 黛提：高程里坝上坝下只差 25 米（实地 44 米），下游又被缓成一个坑。按实地切出一条向下游延伸四百米的直壁峡谷：
# 峡底比原高程深 19 米，两岸台地削平到崖顶高度，外侧再过渡回原地形。峡谷中线和半宽与 src/world/falls.js 的 canyon 一致。
# 对原始 relief-dettifoss.png 跑一次：git show f74d919^:public/data/relief-dettifoss.png > public/data/relief-dettifoss.png && python3 tools/heroes/carve_dettifoss.py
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
s = next(x for x in (d if isinstance(d, list) else d['landmarks']) if x['id'] == 'dettifoss')
r, th = F * t(s['lat'] * rad) ** n, n * (s['lon'] + 19) * rad
sx, sy = 500000 + r * math.sin(th), 500000 + rho0 - r * math.cos(th)
ang = math.pi - (s['facing_deg'] - n * (s['lon'] + 19)) * rad
cs, sn = math.cos(ang), math.sin(ang)
p = next(p for p in json.loads((root / 'src/generated/relief.json').read_text()) if p['name'] == 'dettifoss')
file = root / 'public/data/relief-dettifoss.png'
img = np.array(Image.open(file).convert('RGB'))
h = (img[:, :, 0].astype(float) * 256 + img[:, :, 1]) * .1
j, i = np.indices(h.shape)
dx, dy = p['x'] + 10 * i - sx, p['y'] + 10 * j - sy
u, v = dx * cs + dy * sn, dx * sn - dy * cs
base = h[int(round((sy - p['y']) / 10)), int(round((sx - p['x']) / 10))]

def ss(lo, hi, x):
    k = np.clip((x - lo) / (hi - lo), 0, 1)
    return k * k * (3 - 2 * k)

# 中线偏移和半宽：瀑布处最宽，往下游略收并轻轻摆动。
centre = 22 * np.sin(np.clip(v, 0, None) / 170) * ss(20, 140, v)
half = 68 - 8 * ss(30, 160, v)
d = np.abs(u - centre)
floor, top = base - 19, base - 19 + 39
canyon = np.where(d < half + 4, np.minimum(h, floor - 3), floor - 3 + (top - floor + 3) * ss(half + 4, half + 15, d))
canyon = np.where(d > half + 75, top + (h - top) * ss(half + 75, half + 150, d), canyon)
# 瀑布以上只削两岸，河道保持原样。
upstream = np.where(d > half + 15, canyon, h)
new = np.where(v >= -6, canyon, upstream)
edge = np.minimum(np.minimum(i, h.shape[1] - 1 - i), np.minimum(j, h.shape[0] - 1 - j))
w = ss(0, 5, edge) * ss(-90, -40, v)
out = np.round((h + (new - h) * w) * 10).astype(int)
img[:, :, 0], img[:, :, 1] = out // 256, out % 256
Image.fromarray(img).save(file, optimize=True)

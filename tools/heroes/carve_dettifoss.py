# 黛提：高程里坝上坝下只差 25 米（实地 44 米），把坝下河床和峡底往下挖 19 米。
# 只改低于坝下水面十米内的格子，原有峡壁不动。对原始 relief-dettifoss.png 跑一次：python3 tools/heroes/carve_dettifoss.py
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

edge = np.minimum(np.minimum(i, h.shape[1] - 1 - i), np.minimum(j, h.shape[0] - 1 - j))
w = (1 - ss(8, 16, h - base)) * ss(-12, 3, v) * ss(0, 7, edge)
out = np.round((h - 19 * w) * 10).astype(int)
img[:, :, 0], img[:, :, 1] = out // 256, out % 256
Image.fromarray(img).save(file, optimize=True)

# Almannagjá：30 米级高程抹掉了裂谷，把谷底压平、西侧立成陡坎。改写 public/data/relief-almannagja.png。
# 坐标框架和 src/world/rift.js 一致：u 向西北（上坡），v 沿裂谷向北东北。10 米格，范围内没有公路。
import json, math, pathlib, subprocess
import numpy as np
from PIL import Image

root = pathlib.Path(__file__).resolve().parents[2]
path = root / 'public/data/relief-almannagja.png'
js = "import('./src/world/projection.js').then(p=>console.log(JSON.stringify([...p.project(64.2585,-21.1247),p.convergence(-21.1247)])))"
cx, cy, conv = json.loads(subprocess.check_output(['node', '-e', js], cwd=root))
a = math.pi - math.radians(34 - conv)
cs, sn = math.cos(a), math.sin(a)
image = np.array(Image.open(path).convert('RGB')).astype(np.int64)
old = (image[..., 0] * 256 + image[..., 1]) * .1
patch = next(p for p in json.loads((root / 'src/generated/relief.json').read_text()) if p['name'] == 'almannagja')

def sample(u, v):
    x = (cx + cs * u + sn * v - patch['x']) / 10
    y = (cy + sn * u - cs * v - patch['y']) / 10
    i, j = int(x), int(y)
    s, t = x - i, y - j
    return (old[j, i] * (1 - s) + old[j, i + 1] * s) * (1 - t) + (old[j + 1, i] * (1 - s) + old[j + 1, i + 1] * s) * t

rows = np.arange(-260, 261, 10)
floor = np.array([np.median([sample(u, v) for u in (-28, -22, -16)]) for v in rows])
floor = np.convolve(np.pad(floor, 4, mode='edge'), np.ones(9) / 9, mode='valid')
ramp = lambda a, b, x: min(1, max(0, (x - a) / (b - a)))
new = old.copy()
for j in range(old.shape[0]):
    for i in range(old.shape[1]):
        dx, dy = patch['x'] + i * 10 - cx, patch['y'] + j * 10 - cy
        u, v = cs * dx + sn * dy, sn * dx - cs * dy
        t = 1 - ramp(200, 255, abs(v))
        if t <= 0 or u < -55 or u > 75:
            continue
        f = float(np.interp(v, rows, floor))
        top = max(old[j, i], f + 18)
        if u < -2:
            goal = old[j, i] + (f - old[j, i]) * ramp(-55, -36, u)
        elif u < 10:
            goal = f + (top - f) * ramp(-2, 10, u)
        else:
            goal = top + (old[j, i] - top) * ramp(40, 75, u)
        new[j, i] = old[j, i] + (goal - old[j, i]) * t
value = np.rint(new * 10).astype(np.int64)
image[..., 0], image[..., 1] = value // 256, value % 256
Image.fromarray(image.astype(np.uint8)).save(path, optimize=True)
print('changed', int((np.abs(new - old) > .5).sum()), 'max', float(np.abs(new - old).max()))

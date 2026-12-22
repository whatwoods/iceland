"""把 island-color.webp 里春雪和云影的底色换成八月的颜色。

哨兵二号的拼图多在五月，高地一片白。大尺度颜色改用 NASA Blue Marble 2004 年 8 月（公有领域，500 米），
哨兵图只留下没有雪的地方的地物纹理。
取图：https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi 图层 BlueMarble_NextGeneration，
TIME=2004-08-01，BBOX=-25.5,63,-12.5,67，2600×1720。
用法：python3 island-summer.py <blue-marble.png> <原 island-color.webp> <输出目录>
"""
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
layout = json.loads((root / 'src/world/imagery-layout.json').read_text())
west, south, east, north = layout['island']
rad = np.pi / 180
a, f = 6378137, 1 / 298.257222101
e = np.sqrt(f * (2 - f))
m = lambda p: np.cos(p) / np.sqrt(1 - (e * np.sin(p)) ** 2)
t = lambda p: np.tan(np.pi / 4 - p / 2) / ((1 - e * np.sin(p)) / (1 + e * np.sin(p))) ** (e / 2)
n = np.log(m(64.25 * rad) / m(65.75 * rad)) / np.log(t(64.25 * rad) / t(65.75 * rad))
F = a * m(64.25 * rad) / (n * t(64.25 * rad) ** n)
rho0 = F * t(65 * rad) ** n


def unproject(x, y):
    dx, dy = x - 500000, rho0 - (y - 500000)
    ts = (np.hypot(dx, dy) / F) ** (1 / n)
    phi = np.pi / 2 - 2 * np.arctan(ts)
    for _ in range(5):
        q = e * np.sin(phi)
        phi = np.pi / 2 - 2 * np.arctan(ts * ((1 - q) / (1 + q)) ** (e / 2))
    return phi / rad, -19 + np.arctan2(dx, dy) / (n * rad)


def blur(img, r):
    k = int(r * 3) + 1
    w = np.exp(-.5 * (np.arange(-k, k + 1) / r) ** 2)
    w /= w.sum()
    for axis in (0, 1):
        pad = [(k, k) if i == axis else (0, 0) for i in range(img.ndim)]
        s = np.pad(img, pad, mode='edge')
        img = sum(w[i] * np.take(s, np.arange(i, i + img.shape[axis]), axis) for i in range(2 * k + 1))
    return img


marble = np.asarray(Image.open(sys.argv[1]).convert('RGB'), float) / 255


def summer(x, y):
    lat, lon = unproject(x, y)
    u = (lon + 25.5) / 13 * marble.shape[1] - .5
    v = (67 - lat) / 4 * marble.shape[0] - .5
    u, v = np.clip(u, 0, marble.shape[1] - 2), np.clip(v, 0, marble.shape[0] - 2)
    i, j = u.astype(int), v.astype(int)
    p, q = (u - i)[..., None], (v - j)[..., None]
    c = (marble[j, i] * (1 - p) + marble[j, i + 1] * p) * (1 - q) + (marble[j + 1, i] * (1 - p) + marble[j + 1, i + 1] * p) * q
    # 原片按夏季强光压暗，提到和近景反照率一个档位；苔原偏灰黄，略收绿。
    grey = c @ [.25, .61, .14]
    c = c ** .80 * 1.10
    return np.clip(c + .24 * (grey[..., None] ** .8 * [1.10, 1.08, .92] - c) * (grey[..., None] < .5), 0, 1)


def season(photo, x, y, reach):
    warm = summer(x, y)
    luma = photo @ [.25, .61, .14]
    white = np.clip((photo.min(-1) - .30) / .12, 0, 1)
    violet = np.clip((photo[..., 2] - photo[..., 1] - .012) / .05, 0, 1) * (luma > .13)
    bad = np.clip(blur(np.maximum(white, violet), 1.2) * 3, 0, 1)
    good = 1 - bad
    sea = np.clip((.17 - luma) / .06, 0, 1) * np.clip((photo[..., 2] - photo[..., 0]) / .05, 0, 1)
    # 岸边只和陆地比明暗，海水算进来会给海岸描一圈亮边
    land = good * (1 - sea)
    around = blur(luma * land, reach) / np.maximum(blur(land, reach), .02)
    texture = np.clip(luma / np.maximum(around, .03), .55, 1.7) ** .85
    texture = 1 + (texture - 1) * good
    grey = warm @ [.25, .61, .14]
    ground = warm * texture[..., None]
    # 近处的分幅保留一部分田块自己的颜色
    tint = photo / np.maximum(luma, .02)[..., None]
    own = np.clip(tint, .5, 1.7) * (grey * texture)[..., None]
    keep = .30 * good * (reach > 12)
    ground = ground * (1 - keep[..., None]) + own * keep[..., None]
    lake = np.clip((photo[..., 1] - photo[..., 0] - .05) / .05, 0, 1) * np.clip((photo[..., 2] - photo[..., 0] - .05) / .05, 0, 1) * (reach > 12)
    water = np.maximum(sea, lake) * good
    return ground * (1 - water[..., None]) + photo * water[..., None]


old = np.asarray(Image.open(sys.argv[2]).convert('RGB'), float) / 255
size = old.shape[0]
half = size // 2
out = old.copy()
yy, xx = np.mgrid[:half, :size] + .5
out[:half] = season(old[:half], west + xx / size * (east - west), north - yy / half * (north - south), 6)
for k, (cx, cy) in enumerate(layout['centers']):
    # 冰河湖一幅拍在少雪的季节，冰舌和湖水的边界比八月图清楚
    if k == 4:
        continue
    x0, x1 = round(k % 3 * size / 3), round((k % 3 + 1) * size / 3)
    y0 = half + k // 3 * size // 4
    y1 = y0 + size // 4
    yy, xx = np.mgrid[y0:y1, x0:x1] + .5
    px = cx + ((xx / size * 3) % 1 - .5) * layout['width']
    py = cy + (.5 - (yy - y0) / (size // 4)) * layout['height']
    out[y0:y1, x0:x1] = season(old[y0:y1, x0:x1], px, py, 40)
img = Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype('u1'))
img.save(Path(sys.argv[3]) / 'island-color.webp', quality=84, method=6)
small = Image.open(root / 'public/tex/island-color-preview.webp').size
img.resize(small, Image.LANCZOS).save(Path(sys.argv[3]) / 'island-color-preview.webp', quality=80, method=6)

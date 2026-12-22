"""远山用的 30 米高程残差，按地块懒加载。

原始数据是哥白尼 GLO-30（和流水线里的基础高程同源），放在 data-raw/dem/<纬度>_<经度>.tif。
存的是「30 米实测 − 游戏里 200 米网格的插值」，量化级和道路细节瓦片相同。
道路、水面、海岸、房屋和地标周围乘零：车、路、房的落点只由开机就读到的高程决定，
这一层晚到或读失败都不会让东西浮空或陷地。
用法：python3 fine-dem.py [dem 目录]
"""
import base64
import json
import math
import re
import sys
import zlib
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, map_coordinates

ROOT = Path(__file__).resolve().parents[2]
DEM = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'data-raw/dem'
OUT = ROOT / 'public/data/fine'
CELL, CELLS, SHEET = 30, 128, 8
SPAN = CELL * CELLS
STEP = 2.0  # 一个量化级的米数
REACH = 11000  # 离最近道路超过这么远的地块不出

to_geo = Transformer.from_crs(3057, 4326, always_xy=True)
project = Transformer.from_crs(4326, 3057, always_xy=True)


def module(name):
    text = (ROOT / 'src/generated' / name).read_text()
    return json.loads(text[text.index('{'):text.rindex('}') + 1])


ALPHABET = {c: i for i, c in enumerate('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_')}


def decode_line(line, x=0, y=0):
    cursor, out = 0, []

    def read():
        nonlocal cursor
        value = shift = 0
        while True:
            digit = ALPHABET[line[cursor]]
            cursor += 1
            value += (digit & 31) << shift
            shift += 5
            if digit < 32:
                return -(value + 1) // 2 if value % 2 else value // 2

    while cursor < len(line):
        x += read()
        y += read()
        out.append((x, y))
    return out


def residual(code):
    k = code - 128
    v = np.abs(k)
    return np.sign(k) * np.where(v <= 64, v, 64 + (v - 64) * (1 + (v - 64) / 12))


LEVELS = residual(np.arange(256))


def quantise(value):
    scaled = value / STEP
    i = np.clip(np.searchsorted(LEVELS, scaled), 1, 255)
    i -= (scaled - LEVELS[i - 1]) < (LEVELS[i] - scaled)
    return i.astype(np.uint8)


# 游戏里的 200 米高程和 100 米地类，按 data.js 的解法还原。
manifest = module('manifest.js')
west, south, east, north = manifest['bounds']
W, H = (east - west) // 200, (north - south) // 200
base = np.zeros((H // 4, W // 4), np.float32)
coarse = np.zeros((H, W), np.float32)
coast = np.zeros((H, W), np.float32)
surface = np.zeros((H * 2, W), np.uint8)


def pixels(i, layer):
    return np.asarray(Image.open(ROOT / f'public/data/{layer}-{i}.png'))


for i, entry in enumerate(manifest['core']):
    layer, x, y, w, h = entry[:5]
    data = pixels(i, layer)
    if layer == 'base':
        v = data[..., 0].astype(np.int32) * 256 + data[..., 1]
        base[y:y + h, x:x + w] = np.where(v > 0, v / 2 - 100, 0)
    elif layer == 'coast':
        coast[y:y + h, x:x + w] = (data.astype(np.float32) - 127) * 3
    elif layer == 'surface':
        sw, sh = entry[6], entry[7]
        packed = data.reshape(-1)
        out = np.empty(sw * sh, np.uint8)
        src = dst = 0
        while dst < out.size:
            cmd = int(packed[src])
            src += 1
            n = (cmd & 127) + 1
            if cmd >= 128:
                out[dst:dst + n] = packed[src]
                src += 1
            else:
                out[dst:dst + n] = packed[src:src + n]
                src += n
            dst += n
        surface[y:y + sh, x:x + sw] = out.reshape(sh, sw)
for i, entry in enumerate(manifest['core']):
    layer, x, y, w, h = entry[:5]
    if layer != 'height':
        continue
    code = pixels(i, layer).astype(np.int32)
    yy, xx = np.mgrid[y:y + h, x:x + w]
    predicted = map_coordinates(base, [yy / 4, xx / 4], order=1, mode='nearest')
    coarse[y:y + h, x:x + w] = np.where(code > 0, predicted + 2 * residual(code), 0)

# 地类每字节两列 100 米格。
kind = np.empty((H * 2, W * 2), np.uint8)
kind[:, 0::2] = surface >> 4
kind[:, 1::2] = surface & 15
water_distance = distance_transform_edt(~((kind == 0) | (kind == 1))) * 100

graph = module('roads.js')
nodes = decode_line(graph['nodes'])
roads = []
for a, b, k, line in graph['edges']:
    roads.append(np.array([nodes[a], *decode_line(line, *nodes[a]), nodes[b]], np.float64))
# 按 30 米点打散，建查询格。
dense = []
for p in roads:
    for q, r in zip(p[:-1], p[1:]):
        n = max(1, int(np.hypot(*(r - q)) / 25))
        dense.append(q + (r - q) * (np.arange(n + 1) / n)[:, None])
dense = np.concatenate(dense)
bucket = {}
keys = np.floor(dense / SPAN).astype(np.int64)
order = np.lexsort((keys[:, 1], keys[:, 0]))
edges = np.flatnonzero(np.any(np.diff(keys[order], axis=0), axis=1)) + 1
for group in np.split(order, edges):
    bucket[tuple(keys[group[0]])] = dense[group]

# 有房子的 256 米格。
built = set()
places, extra = module('places.js'), module('settlements.js')
for source in (places.get('cells', {}), places.get('structure', {}), extra.get('cells', {})):
    for k in source:
        built.add((int(k) % 8192, int(k) // 8192))

sites = []
for s in json.loads((ROOT / 'docs/data/landmarks.json').read_text()):
    x, y = project.transform(s['lon'], s['lat'])
    if s['type'] not in ('mountain', 'glacier'):
        sites.append((x, y, 350, 650))
    cx, cy = project.transform(s['camera']['lon'], s['camera']['lat'])
    sites.append((cx, cy, 120, 300))

tiles = {}


def dem(lat, lon):
    out = np.zeros(lat.shape, np.float32)
    for a in range(math.floor(lat.min()), math.floor(lat.max()) + 1):
        for b in range(math.floor(lon.min()), math.floor(lon.max()) + 1):
            use = (np.floor(lat) == a) & (np.floor(lon) == b)
            if not use.any():
                continue
            if (a, b) not in tiles:
                path = DEM / f'{a}_{b}.tif'
                if path.exists():
                    with rasterio.open(path) as ds:
                        tiles[a, b] = (ds.read(1), ds.transform)
                else:
                    tiles[a, b] = None
            if tiles[a, b] is None:
                continue
            data, t = tiles[a, b]
            col = (lon[use] - t.c) / t.a - .5
            row = (lat[use] - t.f) / t.e - .5
            out[use] = map_coordinates(data, [row, col], order=1, mode='nearest')
    return out


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def tile(tx, ty):
    jj, ii = np.mgrid[0:CELLS, 0:CELLS]
    x = (tx * CELLS + ii) * CELL
    y = (ty * CELLS + jj) * CELL
    u, v = (x - west) / 200, (y - south) / 200
    if u.max() < 0 or v.max() < 0 or u.min() > W - 1 or v.min() > H - 1:
        return None
    ground = map_coordinates(coarse, [v, u], order=1, mode='nearest')
    if ground.max() < 40:
        return None
    w = smooth(60, 260, map_coordinates(coast, [v, u], order=1, mode='nearest'))
    w *= smooth(40, 180, map_coordinates(water_distance, [(y - south) / 100, (x - west) / 100], order=1, mode='nearest'))
    # 道路。
    pad = 12
    mark = np.ones((CELLS + pad * 2, CELLS + pad * 2), bool)
    near = [bucket[k] for k in ((tx + i, ty + j) for i in (-1, 0, 1) for j in (-1, 0, 1)) if k in bucket]
    if near:
        p = np.concatenate(near)
        i = np.rint(p[:, 0] / CELL).astype(int) - tx * CELLS + pad
        j = np.rint(p[:, 1] / CELL).astype(int) - ty * CELLS + pad
        use = (i >= 0) & (j >= 0) & (i < mark.shape[1]) & (j < mark.shape[0])
        mark[j[use], i[use]] = False
    if not mark.all():
        d = distance_transform_edt(mark)[pad:-pad, pad:-pad] * CELL
        w *= smooth(75, 250, d)
    for bx in range((tx * SPAN - 300) // 256, ((tx + 1) * SPAN + 300) // 256 + 1):
        for by in range((ty * SPAN - 300) // 256, ((ty + 1) * SPAN + 300) // 256 + 1):
            if (bx, by) not in built:
                continue
            d = np.hypot(np.maximum(0, np.maximum(bx * 256 - x, x - bx * 256 - 256)),
                         np.maximum(0, np.maximum(by * 256 - y, y - by * 256 - 256)))
            w *= smooth(40, 180, d)
    for sx, sy, inner, outer in sites:
        if abs(sx - (tx + .5) * SPAN) < SPAN and abs(sy - (ty + .5) * SPAN) < SPAN:
            w *= smooth(inner, outer, np.hypot(x - sx, y - sy))
    if w.max() <= 0:
        return None
    lon, lat = to_geo.transform(x.astype(float), y.astype(float))
    r = (dem(lat, lon) - ground) * w
    if np.abs(r).max() < 9 or np.percentile(np.abs(r), 98) < 7:
        return None
    return quantise(r)


def wanted():
    seen = set()
    reach = int(REACH // SPAN) + 1
    for tx, ty in bucket:
        for i in range(-reach, reach + 1):
            for j in range(-reach, reach + 1):
                if math.hypot(i, j) * SPAN <= REACH:
                    seen.add((int(tx) + i, int(ty) + j))
    return sorted(seen)


OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob('*.webp'):
    old.unlink()
sheets = {}
for tx, ty in wanted():
    code = tile(tx, ty)
    if code is not None:
        sheets.setdefault((tx // SHEET, ty // SHEET), []).append((tx, ty, code))
entries, total = [], 0
for (sx, sy), members in sorted(sheets.items()):
    image = np.full((CELLS * SHEET, CELLS * SHEET), 128, np.uint8)
    for tx, ty, code in members:
        i, j = tx % SHEET, ty % SHEET
        image[j * CELLS:(j + 1) * CELLS, i * CELLS:(i + 1) * CELLS] = code
        rgba = np.full((CELLS, CELLS, 4), 255, np.uint8)
        rgba[..., :3] = code[..., None]
        entries += [tx + 1024 * ty, zlib.crc32(rgba.tobytes())]
    path = OUT / f'{sx}_{sy}.webp'
    Image.fromarray(image).save(path, lossless=True, method=6)
    total += path.stat().st_size
(ROOT / 'src/generated/fine.js').write_text(
    'export default ' + json.dumps({'step': STEP, 'tiles': entries}, separators=(',', ':')) + ';\n')
print('地块', len(entries) // 2, '图集', len(sheets), '字节', total)

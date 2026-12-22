"""远山细高程不得动到路面和房屋脚下：新旧地面之差就是这一层的残差，超过 0.5 米的列出来。"""
import base64
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]

fine = json.loads((ROOT / 'src/generated/fine.js').read_text()[len('export default '):].rstrip(';\n'))
have = set(fine['tiles'][0::2])
sheets = {}


def module(name):
    text = (ROOT / 'src/generated' / name).read_text()
    return json.loads(text[text.index('{'):text.rindex('}') + 1])


def code_grid(i, j):
    out = np.full(i.shape, 128, np.int32)
    tx, ty = i // 128, j // 128
    for key in np.unique(tx + 1024 * ty):
        if int(key) not in have:
            continue
        x, y = int(key) % 1024, int(key) // 1024
        sheet = (x // 8, y // 8)
        if sheet not in sheets:
            sheets[sheet] = np.asarray(Image.open(ROOT / f'public/data/fine/{sheet[0]}_{sheet[1]}.webp').convert('L'))
        use = (tx == x) & (ty == y)
        out[use] = sheets[sheet][(y % 8) * 128 + j[use] % 128, (x % 8) * 128 + i[use] % 128]
    return out


def height(points):
    u, v = points[:, 0] / 30, points[:, 1] / 30
    i, j = np.floor(u).astype(np.int64), np.floor(v).astype(np.int64)
    a, b = u - i, v - j

    def at(di, dj):
        k = code_grid(i + di, j + dj) - 128
        m = np.abs(k)
        return np.sign(k) * np.where(m <= 64, m, 64 + (m - 64) * (1 + (m - 64) / 12)) * fine['step']

    return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b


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


graph = module('roads.js')
nodes = decode_line(graph['nodes'])
road = []
for a, b, k, line in graph['edges']:
    p = np.array([nodes[a], *decode_line(line, *nodes[a]), nodes[b]], np.float64)
    for q, r in zip(p[:-1], p[1:]):
        d = r - q
        length = np.hypot(*d)
        t = np.arange(int(length / 10) + 1) / (int(length / 10) + 1)
        side = np.array([-d[1], d[0]]) / max(length, 1e-6)
        for off in (-17, -8, 0, 8, 17):
            road.append(q + d * t[:, None] + side * off)
road = np.concatenate(road)

places, extra = module('places.js'), module('settlements.js')
houses = []


def rows(k, data):
    i, j = int(k) % 8192, int(k) // 8192
    for n in range(0, len(data) - 4, 5):
        houses.append((i * 256 + data[n], j * 256 + data[n + 1]))


for k, v in places['cells'].items():
    rows(k, v)
for k, v in extra['cells'].items():
    rows(k, list(base64.b64decode(v)))
for k, v in places.get('structure', {}).items():
    data = base64.b64decode(v)
    n = shift = cursor = 0
    while True:
        b = data[cursor]
        cursor += 1
        n |= (b & 127) << shift
        shift += 7
        if not b & 128:
            break
    rows(k, list(data[cursor:cursor + n * 5]))
houses = np.array(houses, np.float64)

bad = 0
for name, points in (('路面（中线和两侧 17 米）', road), ('房屋', houses)):
    diff = np.abs(height(points))
    over = np.flatnonzero(diff > .5)
    bad += len(over)
    print(f'{name}: {len(points)} 点，最大差 {diff.max():.2f} 米，超过 0.5 米 {len(over)} 点')
    for k in over[np.argsort(-diff[over])][:12]:
        print('   ', points[k].round(), round(float(diff[k]), 2))
raise SystemExit(1 if bad else 0)

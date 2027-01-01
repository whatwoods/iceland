"""从 iceland.osm.pbf 生成实河槽。需 Node.js、osmium、shapely 2、pyproj、numpy、rasterio。"""
import base64
import json
import math
import os
import subprocess
from pathlib import Path

os.environ.setdefault('OSMIUM_POOL_THREADS', '1')
import numpy as np
import osmium
import pyproj
import shapely as sh
from rasterio.features import rasterize
from rasterio.transform import Affine

root = Path(__file__).resolve().parents[2]
project = pyproj.Transformer.from_crs(4326, 3057, always_xy=True)
factory = osmium.geom.WKBFactory()


def metric(wkb):
    return sh.transform(sh.from_wkb(wkb), lambda xy: np.column_stack(project.transform(*xy.T)))


def extract():
    lines, areas, bridges = [], [], []
    for obj in osmium.FileProcessor(root / 'data-raw/iceland.osm.pbf').with_locations().with_areas():
        tag = obj.tags
        if obj.is_way():
            if tag.get('waterway') in ('stream', 'river') and not tag.get('tunnel'):
                lines.append((dict(tag), metric(factory.create_linestring(obj))))
            if tag.get('bridge') and tag.get('highway'):
                bridges.append(metric(factory.create_linestring(obj)))
        if obj.is_area() and (tag.get('natural') == 'water' or tag.get('waterway') == 'riverbank'):
            areas.append((dict(tag), metric(factory.create_multipolygon(obj))))
    return lines, areas, bridges


def put(data, n):
    while n >= 128:
        data.append(128 | (n & 127))
        n >>= 7
    data.append(n)


def raster(shapes, x, y, w, h, step):
    return rasterize(shapes, (h, w), transform=Affine(step, 0, x, 0, step, y), dtype='uint8')


def footprint(rivers, banks, lakes):
    # 哪些旧水域格归还河滩。多留一格盖住百米地类的双线性插值，避开湖泊。
    def grid(shapes):
        return raster(shapes, 224000, 288000, 2752, 2048, 200)

    mask = grid(banks + [g for _, g in rivers])
    mask = np.maximum.reduce([np.roll(mask, (i, j), (0, 1)) for i in range(-1, 2) for j in range(-1, 2)])
    mask[grid(lakes) > 0] = 0
    # 特写水体有单独的水线、落差和材质。
    for x, y, r in [(445759, 425410, 1450), (619586, 593274, 1450), (566620, 576890, 950),
                    (637702, 397165, 4600), (474558, 336456, 320), (450974, 346035, 240),
                    (296192, 498726, 130), (590974, 565134, 1500), (330619, 379716, 1300)]:
        a, b = (x-224000)//200, (y-288000)//200
        n = math.ceil(r/200)
        mask[b-n:b+n+1, a-n:a+n+1] = 0
    runs = bytearray()
    last = 0
    for end in np.flatnonzero(np.diff(mask.ravel(), prepend=0, append=0)):
        put(runs, int(end)-last)
        last = int(end)
    return runs


def transects(points, banks, index):
    # 以局部中线的法向量向两岸量宽，窄河先用标注宽度或按等级估计。
    x, y = points.min(axis=0) - 820
    w, h = np.ceil((points.max(axis=0)+820-[x, y])/10).astype(int)
    ids = index.query(sh.box(x, y, x+w*10, y+h*10))
    if not len(ids):
        return np.zeros((len(points), 2)), None
    bed = raster([banks[i] for i in ids], x, y, w, h, 10)
    tangent = np.gradient(points, axis=0)
    normal = tangent[:, ::-1] * [-1, 1] / np.maximum(1, np.linalg.norm(tangent, axis=1)[:, None])
    side = np.arange(0, 81) * np.array([[-1], [1]])
    u, v = np.moveaxis((points[:, None, None, :]-[x, y])/10+normal[:, None, None, :]*side[..., None], -1, 0)
    wet = bed[v.astype(int), u.astype(int)]
    wet[:, :, -1] = 0
    return np.maximum(0, np.argmin(wet, axis=2)*10-5), normal


def smooth(arr, passes):
    for _ in range(passes):
        arr = .5*arr + .25*(arr[np.maximum(0, np.arange(len(arr))-1)] +
                            arr[np.minimum(len(arr)-1, np.arange(len(arr))+1)])
    return arr


def branches(points, distance, sides, normals, sandur):
    # 以整段河谷定下游方向，避免法线在急弯内侧相交、把支流折回上游。
    axis = smooth(normals, 14)
    axis /= np.maximum(.55, np.linalg.norm(axis, axis=1)[:, None])
    for i, sign in enumerate((-1, 1)):
        room = sides[:, i]
        if room.max() < 65:
            continue
        bank = smooth(room, 5)
        for j, (length, scale) in enumerate([(1020, .72), (630, .40), (425, .24), (1420, .94)]):
            # 沿程错开汇入口。外汊也回到主槽，不沿河谷边界画一条平行线。
            phase = distance/length + i*.37 + j*.24 + .21*np.sin(distance*.005+j+i)
            wave = np.sin(np.pi*phase)**2
            sway = .11*np.sin(distance*.019+j)+.06*np.sin(distance*.037+i)
            spread = np.minimum(length*.22, bank*scale)*(wave+sway-.09)
            if sandur:
                # 宽谷中的外汊向相邻水道汇入，不让所有支流都绕同一条主槽。
                base = (0, .16, .07, .46)[j]
                turn = .14*np.sin(distance*.011+i+j)+.045*np.sin(distance*.032-j)
                spread = bank*(base+(.65,.38,.28,.38)[j]*wave+turn)
            active = bank > (54 if j < 2 else 135)
            for a, b in np.flatnonzero(np.diff(active, prepend=False, append=False)).reshape(-1, 2):
                if b-a < 5:
                    continue
                # 分汊从主槽分出再汇回，横向摆幅随可用河长收缩。
                d = distance[a:b]
                reach = np.minimum(d-d[0], d[-1]-d)*.43
                move = np.minimum(reach, np.minimum(spread[a:b], room[a:b]*.88))
                part = smooth(points[a:b]+(sign*move[:, None])*axis[a:b], 4 if sandur else 2)
                part[0], part[-1] = points[a], points[b-1]
                curve = sh.LineString(part).simplify(2 if sandur else 6.5, preserve_topology=False)
                path = sh.get_coordinates(curve)
                size = np.clip(bank[a:b]*(.041-.005*j), 3, 13)
                size *= .94+.45*np.sin(d*.016+j+i)+.21*np.sin(d*.039-j)
                along = np.r_[0., np.cumsum(np.linalg.norm(np.diff(part, axis=0), axis=1))]
                yield path, 2*np.rint(np.maximum(2, np.interp(sh.line_locate_point(curve, sh.points(path)), along, size))*.5)


def estuary(banks):
    # Eyjafjarðará 河口有数道没有独立中线的汊口，按实测边界填入同一套线宽数据。
    mouth = sh.box(541900, 571150, 544500, 575100)
    bed = sh.union_all([bank.intersection(mouth) for bank in banks if bank.intersects(mouth)])
    for radius in (72, 24, 8):
        inner = bed.buffer(-radius)
        for y in range(571150 + radius, 575100, int(1.5*radius)):
            cross = sh.LineString([(541900, y), (544500, y)])
            for span in sh.get_parts(inner.intersection(cross)):
                if span.length > 0:
                    yield sh.get_coordinates(span), np.full(len(span.coords), radius)
        bed = bed.difference(inner.buffer(.6*radius))


def valley_paths(narrow, lines):
    # 支流汇到主河中段时也要共用端点，避免横移后悬空。
    ends = {p for _, line in lines for p in (line.coords[0], line.coords[-1])}
    paths = []
    for line, half in narrow:
        points = list(line.coords)
        start = 0
        for i in range(1, len(points)):
            if points[i] not in ends:
                continue
            part = sh.LineString(points[start:i+1]).simplify(1.6, preserve_topology=False)
            start = i
            # 削去稀疏折线的尖角，保留 OSM 原始河曲。
            p = sh.get_coordinates(sh.segmentize(part, 58))
            q = .78*p[:-1]+.22*p[1:]
            r = .22*p[:-1]+.78*p[1:]
            arc = sh.LineString(np.vstack([p[0], np.stack((q, r), axis=1).reshape(-1, 2), p[-1]]))
            pts = sh.get_coordinates(sh.segmentize(arc.simplify(2.5, preserve_topology=False), 80))
            paths.append((pts.tolist(), [half]*len(pts)))
    result = subprocess.check_output(['node', root / 'tools/data/river-valleys.mjs'],
                                     input=json.dumps(paths).encode(), cwd=root)
    for pts, radii in json.loads(result):
        yield np.array(pts), np.array(radii)


def courses(lines, banks, bridges):
    narrow = []
    yield from estuary(banks)
    index, spans = sh.STRtree(banks), sh.STRtree(bridges)
    for tag, line in lines:
        small = tag['waterway'] == 'stream'
        close = len(spans.query(line, predicate='dwithin', distance=45)) > 0
        width = tag.get('width', '').strip(' m')
        half = float(width)*.5 if width.replace('.', '', 1).isdigit() else (2 if small else 6)
        pts = sh.get_coordinates(line.simplify(5.5 if close else 10 if not small else 16, preserve_topology=False))
        if len(pts) < 2:
            continue
        if small:
            if half <= 8:
                narrow.append((line, half))
            else:
                yield pts, np.full(len(pts), half)
            continue
        # 南岸冰水冲积平原，稀疏折线在长直段也要量到收窄的桥口。
        x, y, east, north = line.bounds
        plain = east > 440000 and x < 685000 and y < 408000
        if plain:
            # Gígjukvísl 的 OSM 中线长直段达数百米，最宽的沙洲要分清支汊的转弯。
            sandur = tag.get('name') == 'Gígjukvísl'
            spacing = 24 if sandur else 85
            pts = sh.get_coordinates(sh.segmentize(sh.LineString(pts), spacing))
        sides, normals = transects(pts, banks, index)
        width = sides.sum(axis=1)
        if not plain and half <= 8 and width.max() <= 10:
            narrow.append((line, half))
            continue
        if not plain and width.max() <= 60:
            pts = sh.get_coordinates(sh.segmentize(line.simplify(4, preserve_topology=False), 105))
            sides, normals = transects(pts, banks, index)
            width = sides.sum(axis=1)
        radius = np.maximum(half, np.minimum(.43*width, sides.min(axis=1)+.12*width))
        if plain and width.max() >= 70:
            dist = np.r_[0., np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
            radius = np.minimum(radius, np.clip(width*.075, 8, 25)*(.88+.24*np.sin(dist*.014)))
            if width.max() > 120:
                shift = np.minimum(24, width*.054)*(np.sin(dist*.011)+.49*np.sin(dist*.025))
                shift[0] = shift[-1] = 0
                pts = pts + (shift*np.clip((width-85)/180, 0, 1))[:, None]*normals
                if sandur:
                    extent = np.clip((width-135)/260, 0, 1)
                    pts += (extent*(12*np.sin(dist*.022)+4*np.sin(dist*.041)))[:, None]*normals
                    radius *= 1 - extent*(.35+.19*np.sin(dist*.013))
                yield from branches(pts, dist, sides, normals, sandur)
                radius *= 1 + .29*np.sin(dist*.021)*np.clip((width-145)/220, 0, 1)
        yield pts, np.minimum(112, smooth(radius, 1))

    yield from valley_paths(narrow, lines)


def tiles(paths):
    # 同一 3 公里格起笔的短段连写，运行时只解码镜头附近的格。
    buckets = {}
    for pts, radii in paths:
        start = 0
        ids = pts.astype(int)//3000
        for end, (x, y) in enumerate(pts.tolist()):
            if end < len(pts)-1 and abs(x-pts[start, 0]) < 2200 and abs(y-pts[start, 1]) < 2200:
                continue
            if end > start:
                i, j = ids[start]
                buckets.setdefault(int(i+j*1024), []).append((pts[start:end+1], radii[start:end+1]))
            start = end
    return buckets


def encode(paths):
    # 三米差分，横坐标的最低位表示紧跟一个新半宽。
    data = bytearray()
    for pts, radii in paths:
        coords = np.rint(pts/3).astype(int).tolist()
        radii = np.clip(np.round(radii), 1, 120).astype(int).tolist()
        put(data, len(coords))
        x, y = coords[0]
        put(data, x)
        put(data, y)
        last = radii[0]
        data.append(last)
        for (u, v), r in zip(coords[1:], radii[1:]):
            dx, dy = u-x, v-y
            change = abs(last-r) > last*.23
            put(data, (dx*2 if dx >= 0 else -dx*2-1)*2 + change)
            if change:
                data.append(r)
                last = r
            put(data, dy*2 if dy >= 0 else -dy*2-1)
            x, y = u, v
    return data


def bake(lines, areas, bridges):
    banks, lakes = [], []
    for tag, g in areas:
        if tag.get('water') in ('river', 'stream') or tag.get('waterway') == 'riverbank':
            banks.append(g.simplify(5))
        elif g.area > 100000 or (g.area > 8000 and tag.get("water") in ("lake", "lagoon", "reservoir")):
            lakes.append(g.simplify(8))
    spans = sh.STRtree(bridges)
    lines = [(t, g) for t, g in lines if t['waterway'] == 'river' or 'name' in t
             or len(spans.query(g, predicate='dwithin', distance=45))]
    runs = footprint(lines, banks, lakes)
    paths = bytearray()
    index = bytearray()
    last = 0
    for key, group in sorted(tiles(courses(lines, banks, bridges)).items()):
        block = encode(group)
        put(index, key-last)
        put(index, len(block))
        last = key
        paths.extend(block)
    table = {k: base64.b64encode(v).decode() for k, v in [('runs', runs), ('index', index), ('paths', paths)]}
    out = root / 'src/generated/channels.js'
    content = 'export default ' + json.dumps(table, separators=(',', ':')) + ';\n'
    print(len(lines), 'ways,', len(content), 'bytes')
    if len(content) + (root / 'src/generated/rivers.js').stat().st_size > 2480000:
        raise ValueError('河道数据超过 2.48 MB')
    out.write_text(content)


if __name__ == '__main__':
    bake(*extract())

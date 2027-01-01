# 接 lagoon.mjs 输出。Shapely 2.0.7、numpy 2.0.2、triangle 20250106。
import base64
import json
import sys

import numpy as np
import shapely as s
from shapely.affinity import translate
from shapely.ops import orient
import triangle

source = json.load(sys.stdin)
ways = source['ways']
pools = []
for members in source['relations']:
    def polygons(role):
        lines = [s.LineString(ways[str(m['id'])]) for m in members if m['role'] == role]
        return s.get_parts(s.polygonize(lines))

    islands = polygons('inner')
    for pool in polygons('outer'):
        pools.append(s.Polygon(pool.exterior, [i.exterior for i in islands if pool.contains(i)]))
for way in ['947621803', '430122307']:
    pools.append(s.Polygon(ways[way]))
assert len(pools) == 6 and sum(len(p.interiors) for p in pools) == 9

# 先合并接壤的水面再统一绕向，岸线在顶点表最前，运行时按环读取。
lake = s.union_all(pools).simplify(.22).segmentize(4)
lake = orient(s.set_precision(translate(lake, -330800, -379800), .02))
xy, edges, rings = [], [], []
for p in lake.geoms:
    for r in [p.exterior, *p.interiors]:
        ids = np.arange(len(r.coords) - 1) + len(xy)
        rings.append(len(ids))
        edges.extend(zip(ids, np.roll(ids, -1)))
        xy.extend(r.coords[:-1])

# 硅砂脊与坡脚只加采样点。约束边只用水陆分界，窄地峡两侧的岸坡自然相接。
for dist in [1.25, 4.8]:
    for p in s.get_parts(lake.buffer(dist, quad_segs=3).simplify(.28).segmentize(4)):
        for r in [p.exterior, *p.interiors]:
            xy.extend(r.coords[:-1])
mesh = triangle.triangulate(dict(vertices=xy, segments=edges), 'pcYYq23a16')
v, f = mesh['vertices'], mesh['triangles']
d = s.distance(s.points(v), lake.boundary)
inside = s.contains(lake, s.points(v[f].mean(axis=1)))
wet = f[inside]
dry = f[~inside & (d[f].max(axis=1) < 6.5)]
for faces in [wet, dry]:
    assert set(range(sum(rings))) <= set(faces.flatten())
used, idx = np.unique(np.r_[wet, dry], return_inverse=True)
idx = idx.reshape(-1, 3)
with open('src/generated/lagoon.js', 'w') as out:
    print('// OSM 6402507、17214399、947621803、430122307。ISN93 相对坐标和岸距，单位 2 cm。', file=out)
    print('export const rings = ' + str(rings) + ';', file=out)
    for name, data in [('points', np.c_[v, d][used] * 50), ('water', idx[:len(wet)]), ('bank', idx[len(wet):])]:
        assert np.abs(data).max() < 32768
        encoded = base64.b64encode(np.round(data).astype('<i2').tobytes()).decode()
        print(f"export const {name} = '{encoded}';", file=out)

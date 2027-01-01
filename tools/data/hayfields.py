"""南岸田界、沟渠和未测区域的割幅。依赖 osmium / pyproj / shapely 2 / numpy。"""
from collections import defaultdict
from math import atan2, hypot, pi
from pathlib import Path
from random import Random
from struct import pack

import numpy as np
import osmium
from pyproj import Transformer
from shapely import LineString, Polygon, box, get_parts, ops
from shapely.affinity import affine_transform

project = Transformer.from_crs(4326, 3057, always_xy=True)
source = 'data-raw/iceland.osm.pbf'
fields, drains, roads = [], [], []
land = ('meadow', 'grass', 'farmland')
members, rings = {}, []
for rel in osmium.FileProcessor(source, osmium.osm.RELATION):
    if rel.tags.get('landuse') in land:
        ids = [(m.ref, m.role) for m in rel.members if m.type == 'w']
        rings.append(ids)
        members.update(dict.fromkeys(k for k, _ in ids))
for w in osmium.FileProcessor(source).with_locations('flex_mem').with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    a, b, c = w.tags.get('landuse'), w.tags.get('waterway'), w.tags.get('highway')
    if w.id not in members and a not in land and b not in ('ditch','drain') and c not in ('trunk','primary','secondary','tertiary'):
        continue
    if not (-21.35 < w.nodes[0].lon < -18.25 and 63.35 < w.nodes[0].lat < 63.97):
        continue
    path = LineString([project.transform(n.lon, n.lat) for n in w.nodes]).simplify(1.2)
    if w.id in members:
        members[w.id] = path
    if b in ('drain', 'ditch'):
        drains.append(path)
    elif a in land and path.is_ring:
        fields.append(Polygon(path))
    elif c and not w.tags.get('bridge'):
        roads.append(path)
for ids in rings:
    if ids and all(members[k] for k, _ in ids):
        holes = ops.unary_union(list(ops.polygonize([members[k] for k, role in ids if role == 'inner'])))
        for p in ops.polygonize([members[k] for k, role in ids if role == 'outer']):
            fields.extend(get_parts(p.difference(holes)))
print('measured',len(fields),len(drains))
rng = Random(4758)
out = defaultdict(bytearray)

# 田块按 32 公里分区，每个点相对区中心按米量化。跨界地块保留完整外轮廓。
def emit(pts, kind, axis, cut):
    coords = np.rint(pts).astype('i4')
    x,y = coords.mean(0)
    col, row = int((x-384000)//32000), int((y-320000)//32000)
    if not 0 <= col < 5 or not 0 <= row < 2:
        return
    coords -= [400000+col*32000,336000+row*32000]
    assert np.max(abs(coords)) < 32768
    angle = round((atan2(axis[1],axis[0]) % pi)*255/pi)
    out[col+5*row].extend(pack('<HBBB',len(coords),kind,angle,cut)+coords.astype('<i2').tobytes())

def strips(poly, direction, measured):
    # 用地块长边或道路建立田间坐标，让割草机沿长边走。大地块按同一条地头分组。
    dx, dy = direction / np.linalg.norm(direction)
    x,y = poly.centroid.coords[0]
    roll = affine_transform(poly, [dx,dy,-dy,dx,-dx*x-dy*y,dy*x-dx*y])
    left, south, right, north = roll.bounds
    v = south
    while v < north:
        width = rng.uniform(77,173)
        end = north if north-v < width+58 else v+width
        u = left
        while u < right:
            span = rng.uniform(365,860)
            stop = right if right-u < span+130 else u+span
            part = roll.intersection(box(u-1 if u==left else u,v-1 if v==south else v,stop+1 if stop==right else stop,end+1 if end==north else end))
            cut = rng.randrange(25,233)
            for shape in get_parts(part):
                if shape.area < 700: continue
                pts = affine_transform(shape,[dx,-dy,dy,dx,x,y])
                emit(pts.exterior.coords, measured, (dx,dy), cut)
                for hole in pts.interiors:
                    emit(hole.coords, 3, (dx,dy), 0)
            u = stop
        v = end

# 只有未测的低地草甸在运行时接收这些道路方向的条田。先写长段，局部支线在近路处覆盖。
segments = []
for road in ops.linemerge(roads).geoms:
    p = np.asarray(road.simplify(60).coords)
    for a,b in zip(p,p[1:]):
        length = hypot(*(b-a))
        if length > 275: segments.append((length,a,b))
for length,a,b in sorted(segments, key=lambda s:-s[0]):
    axis=(b-a)/length
    n=np.array([-axis[1],axis[0]])
    for side in (-1,1):
        across = n*side
        reach = rng.uniform(750,1970) if length>800 else rng.uniform(320,720)
        quad = Polygon([a+across*10,b+across*10,b+across*reach,a+across*reach])
        strips(quad,axis if rng.random()<.62 else across,0)
for shape in sorted(fields,key=lambda f:-f.area):
    if shape.area < 700: continue
    ring = np.asarray(shape.minimum_rotated_rectangle.exterior.coords)
    axes = np.diff(ring[:3],axis=0)
    strips(shape, max(axes,key=lambda v:hypot(*v)),1)
for line in drains:
    emit(line.coords,2,(1,0),0)
for tile,data in out.items():
    Path(f'src/world/hay-{tile}.bin').write_bytes(data)
print('bytes',sum(map(len,out.values())))

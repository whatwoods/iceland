"""OSM 航空区距离场，运行用 osmium、pyproj、shapely、numpy 和 Pillow。"""
from pathlib import Path

import numpy as np
import osmium
from PIL import Image
from pyproj import Transformer
from shapely import LineString, Polygon, ops

source = 'data-raw/iceland.osm.pbf'
project = Transformer.from_crs(4326, 3057, always_xy=True)
aprons, strips, taxi = [], [], []
relations, parts = [], {}
for rel in osmium.FileProcessor(source, osmium.osm.RELATION):
    if rel.tags.get('aeroway') == 'apron':
        ids = [(m.ref, m.role) for m in rel.members]
        relations.append(ids)
        parts.update(dict.fromkeys(k for k, _ in ids))

for way in osmium.FileProcessor(source).with_locations('flex_mem').with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    kind = way.tags.get('aeroway')
    if kind not in ('runway', 'taxiway', 'apron', 'stopway') and way.id not in parts:
        continue
    if not (-22.7 < way.nodes[0].lon < -22.56 and 63.95 < way.nodes[0].lat < 64.02):
        continue
    pts = [project.transform(n.lon, n.lat) for n in way.nodes]
    if way.id in parts:
        parts[way.id] = LineString(pts)
    if kind == 'apron':
        aprons.append(Polygon(pts))
    elif kind in ('runway', 'taxiway', 'stopway'):
        # 缺宽度的无名联络道沿用本场最常标出的 24 m。命名道参照 BIKF AD 2 机场图。
        ref = way.tags.get('ref')
        width = float(way.tags.get('width', '30' if ref in ('N1','N2','N3','K1','K2') else '24'))
        if kind == 'taxiway':
            taxi.append(LineString(pts).buffer(width / 2))
        else:
            strips.append(LineString([pts[0], pts[-1]]).buffer(width / 2, cap_style='flat'))
            print(way.tags.get('ref'), pts[0], pts[-1], width)
for ids in relations:
    if all(parts[k] for k, _ in ids):
        for p in ops.polygonize([parts[k] for k, role in ids if role == 'outer']):
            aprons.append(p.difference(ops.unary_union(list(ops.polygonize(
                [parts[k] for k, role in ids if role == 'inner'])))))
print(len(strips), len(taxi), len(aprons))

# 2.5 米采样，以 128 等值线重建边界。内侧六米后用高位区分混凝土。
import shapely
image = np.zeros((1664, 1664), 'u1')
site = ops.unary_union(strips + taxi + aprons)
concrete = ops.unary_union(aprons)
shapely.prepare(site)
shapely.prepare(concrete)
for row in range(0, len(image), 64):
    y, x = np.mgrid[row:row+64, :1664]
    x, y = 320400+x*2.5, 389200+y*2.5
    inside = shapely.contains_xy(site, x, y)
    # 仅算线段周围的窄带。
    dst = np.full(x.shape, 8.)
    for edge in shapely.get_rings(shapely.get_parts(site)):
        pts = np.asarray(edge.coords)
        for a, b in zip(pts, pts[1:]):
            if min(a[1], b[1]) > y[-1, 0]+8 or max(a[1], b[1]) < y[0, 0]-8:
                continue
            low, high = [((p-[320400,y[0,0]])/2.5).astype(int) for p in (np.minimum(a,b),np.maximum(a,b))]
            s = np.s_[max(0,low[1]-4):high[1]+5, max(0,low[0]-4):high[0]+5]
            u, v = x[s]-a[0], y[s]-a[1]
            dx, dy = b-a
            t = np.clip((u*dx+v*dy)/max(.0001,dx*dx+dy*dy),0,1)
            dst[s] = np.minimum(dst[s],np.hypot(u-t*dx,v-t*dy))
    value = 128 + np.where(inside, np.minimum(6, dst), -dst)*16
    value += (dst >= 6) * shapely.contains_xy(concrete, x, y)*31
    image[row:row+64] = np.rint(value)
Image.fromarray(image).save(Path('src/world/keflavik.png'), compress_level=9)

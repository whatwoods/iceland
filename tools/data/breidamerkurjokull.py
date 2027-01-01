"""冰湖和冰舌共用的 OSM 边线，输出 DEM 修正权重和冰前缘控制点。"""
import json
import osmium
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer
from shapely import LineString, ops

project = Transformer.from_crs(4326, 3057, always_xy=True)
source = 'data-raw/iceland.osm.pbf'
ids = {}
for r in osmium.FileProcessor(source, osmium.osm.RELATION):
    if r.id in (9044202, 13566300):
        for m in r.members:
            if m.role == 'outer':
                ids.setdefault(m.ref, []).append(r.id)
lake, edge = [], []
for w in osmium.FileProcessor(source).with_locations('flex_mem').with_filter(osmium.filter.IdFilter(ids.keys())).with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
    if 9044202 in ids[w.id]:
        pts = [project.transform(n.lon,n.lat) for n in w.nodes]
        lake.append(LineString(pts))
        if len(ids[w.id]) == 2: edge.extend(pts)

# u 沿崩解面向东北，v 朝湖心；按 10 m 采样。冰后留过渡带，将旧高程完全藏在冰崖内。
def local(p):
    x,y=p[0]-632800,p[1]-403200
    return (.8*x+.6*y,.6*x-.8*y)

shore = max(ops.polygonize(lake),key=lambda p:p.area)
mask = Image.new('L',(512,512))
draw = ImageDraw.Draw(mask)
def paint(points):
    draw.polygon([((u+2560)/10,(v+1600)/10) for u,v in points],fill=255)
paint(map(local,shore.exterior.coords))
front = sorted((round(u),round(v)) for u,v in map(local,edge))
print(json.dumps(front))
paint([(u,v+170) for u,v in front]+[(u,v-330) for u,v in reversed(front)])
mask = mask.filter(ImageFilter.GaussianBlur(5))
draw = ImageDraw.Draw(mask)
for j in range(512):
    for i in range(512):
        fade=min(1,min(i,511-i)/36,(511-j)/105)
        if fade < 1: mask.putpixel((i,j),round(mask.getpixel((i,j))*fade*fade*(3-2*fade)))
mask.save('src/world/ice-bed.png')

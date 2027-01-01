"""Bake the 2021 Sentinel-2 true-colour mosaic into the game's ISN93 terrain atlas."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

root = Path(__file__).resolve().parents[2]
cache = root / 'data-raw/sentinel-color'
layout = json.loads((root / 'src/world/imagery-layout.json').read_text())
island = layout['island']
to_geo = Transformer.from_crs(3057, 4326, always_xy=True)
tiles = [(lat, lon) for lat in range(63, 67) for lon in range(-25, -12)]

def fetch_map(path, bounds, w, h):
    if not path.exists():
        path = root / 'shots/sentinel-color' / path.name
        path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        query = urlencode(dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', STYLES='',
                               LAYERS='esa-worldcover-s2rgbnir-10m-2021-v2_tcc', TIME='2021-01-01',
                               CRS='EPSG:4326', BBOX=','.join(map(str,bounds)),
                               WIDTH=w, HEIGHT=h, FORMAT='image/png'))
        with urlopen('https://titiler.terrascope.be/wms?' + query, timeout=100) as response:
            data = response.read()
        with Image.open(BytesIO(data)) as im:
            im.verify()
        path.write_bytes(data)
    return path

def download(tile):
    lat, lon = tile
    dense = ((lat == 63 and -23 <= lon <= -19) or (lat == 64 and -18 <= lon <= -15)
             or (lat == 65 and -20 <= lon <= -18))
    width = 1024 if dense else 384
    return fetch_map(cache / f'{lat}_{lon}.png', (lat,lon,lat+1,lon+1),width,width*2)

def detail(center):
    x,y = center
    dx,dy = layout['width']*.5, layout['height']*.5
    yy,xx = np.indices((512, 684))
    lon,lat = to_geo.transform(x-dx+(xx+.5)*dx*2/684, y+dy-(yy+.5)*dy*2/512)
    bounds = (lat.min()-.001,lon.min()-.002,lat.max()+.001,lon.max()+.002)
    path = fetch_map(cache / f'local-{x}-{y}.png', bounds, 1100, 900)
    with Image.open(path) as im:
        img = np.asarray(im.convert('RGB'))
    s,w,n,e = bounds
    p = [(n-lat)/(n-s)*900-.5,(lon-w)/(e-w)*1100-.5]
    rgb = np.stack([map_coordinates(img[:,:,i],p,order=1) for i in range(3)],axis=2)
    return clean(rgb, lat, lon, layout['width']/684)

def project(bounds, width, height):
    west, south, east, north = bounds
    yy, xx = np.indices((height, width), dtype='float64')
    lon, lat = to_geo.transform(west+(xx+.5)*(east-west)/width, north-(yy+.5)*(north-south)/height)
    result = np.zeros((height, width, 3), np.uint8)
    for a,b in tiles:
        use = (lat >= a) & (lat < a+1) & (lon >= b) & (lon < b+1)
        if not np.any(use):
            continue
        with Image.open(download((a,b))) as im:
            source = np.asarray(im.convert('RGB'))
        h,w = source.shape[:2]
        p = [(a+1-lat[use])*h-.5, (lon[use]-b)*w-.5]
        result[use] = np.stack([map_coordinates(source[:,:,i], p, order=1, mode='nearest') for i in range(3)],axis=1)
    return clean(result, lat, lon, (east-west)/width)


def terrain(lat, lon, folder, step, scale):
    result = np.zeros(lat.shape, np.uint8 if folder == 'cover' else np.float32)
    for path in sorted((root / 'data-raw' / folder).glob('*.tif')):
        y,x = map(int,path.stem.split('_'))
        use = (lat >= y) & (lat < y+step) & (lon >= x) & (lon < x+step)
        if not use.any():
            continue
        with rasterio.open(path) as ds:
            row = (lat[use]-ds.transform.f)/ds.transform.e
            col = (lon[use]-ds.transform.c)/ds.transform.a
            # 全岛按金字塔降采样，近景只读覆盖到的窗口。
            i,j = max(0,int(row.min())),max(0,int(col.min()))
            h,w = min(ds.height,int(row.max())+1)-i,min(ds.width,int(col.max())+1)-j
            shape = (max(1,h//scale),max(1,w//scale))
            tile = ds.read(1,window=((i,i+h),(j,j+w)),out_shape=shape)
            result[use] = tile[np.clip(((row-i)*shape[0]/h).astype(int),0,shape[0]-1),
                               np.clip(((col-j)*shape[1]/w).astype(int),0,shape[1]-1)]
    return result


def clean(rgb, lat, lon, meters):
    cover = terrain(lat,lon,'cover',3,16 if meters>100 else 2)
    height = terrain(lat,lon,'dem',1,4 if meters>100 else 1)
    # 裸岩和黑沙本身会很暗。只修复缺测、低亮的蓝影，以及雪云和它们的蓝白边缘。
    a = rgb.astype(np.float32)
    red,green,blue = a.transpose(2,0,1)
    land = (cover != 0) & (cover != 70) & (cover != 80)
    luma = a.mean(2)
    white = np.clip((luma-115)/50,0,1) * np.clip((blue-red+48)/32,0,1)
    shade = np.maximum(np.clip((blue-red-3)/22,0,1),np.clip((26-green)/22,0,1))
    repair = np.maximum(white,shade) * land
    # 每 100 米高差折合约 2 公里的水平距离。冰川和水面不参与供色或过渡。
    rows,cols = np.indices(land.shape,dtype=np.float32)
    coords = np.stack((rows,cols,height*(20/meters)),axis=2)
    filled = a.copy()
    for code in np.unique(cover[land]):
        same = cover == code
        holes = same & (repair > 0)
        if not holes.any():
            continue
        valid = same & (repair == 0)
        if not valid.any():
            continue
        tree = cKDTree(coords[valid])
        _, nearest = tree.query(coords[holes],k=min(12,valid.sum()),eps=.1)
        filled[holes] = a[valid][nearest.reshape(holes.sum(),-1)].mean(1)
    weight = gaussian_filter(land.astype(np.float32),1.6)
    smooth = gaussian_filter(filled*land[:,:,None],(1.6,1.6,0))/np.maximum(.0001,weight[:,:,None])
    blend = np.maximum(repair,gaussian_filter(repair,1.1)*.65)*land
    a += (smooth-a)*blend[:,:,None]
    # 给海面留低彩度的独立底色，细图仍保留湖岸对比供 lakeBoundary 取样。
    water = (cover == 80) | (cover == 0)
    a[water] = (20,30,37) if meters>100 else np.clip(a[water],(12,19,24),(40,52,61))
    return Image.fromarray(np.rint(a).astype(np.uint8))


if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=2) as pool:
        for path in pool.map(download, tiles):
            print(path.name, flush=True)
    atlas = Image.new('RGB', (2048, 2048))
    atlas.paste(project(island, 2048, 1024))
    for i, im in enumerate(map(detail,layout['centers'])):
        left, right = round(i%3*2048/3), round((i%3+1)*2048/3)
        atlas.paste(im.resize((right-left,512),Image.Resampling.LANCZOS),(left,1024+i//3*512))
    out = root / 'public/tex'
    atlas.save(out/'island-color.webp', quality=82, method=6)
    atlas.resize((384,384),Image.Resampling.LANCZOS).save(out/'island-color-preview.webp', quality=69)

"""教会山要 10 米实测才有顶上那几级陡崖。局部地形一次只启用一块，所以把瀑布那块向北扩到整座山；
原来瀑布范围内的像素原样保留，水道和落点不变。在 landmark-dem.py 之后运行。
"""
import json
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

ROOT = Path(__file__).resolve().parents[2]
index = ROOT / 'src/generated/relief.json'
patches = json.loads(index.read_text())
patch = next(p for p in patches if p['name'] == 'kirkjufellsfoss')
image = ROOT / 'public/data/relief-kirkjufellsfoss.png'
old = np.asarray(Image.open(image).convert('RGB'))
if patch['size'] != 65:
    raise SystemExit('已经扩过了')

size = 241
west, south = patch['x'] - 90 * 10, patch['y']
px, py = Transformer.from_crs(3057, 3413, always_xy=True).transform(west + size * 5, south + size * 5)
tile = f'{math.floor(py / 100000) + 41:02d}_{math.floor(px / 100000) + 41:02d}'
url = f'https://pgc-opendata-dems.s3.us-west-2.amazonaws.com/arcticdem/mosaics/v4.1/10m/{tile}/{tile}_10m_v4.1_dem.tif'
height = np.full((size, size), np.nan, np.float32)
with rasterio.open(url) as ds:
    reproject(rasterio.band(ds, 1), height, dst_transform=from_origin(west - 5, south + size * 10 - 5, 10, 10),
              dst_crs='EPSG:3057', dst_nodata=np.nan, resampling=Resampling.bilinear)
# 游戏里局部地形的第一行在南边，椭球高对齐到原来那块的基准。
height = height[::-1]
i0, j0 = 90, 0
was = old[:, :, 0].astype(np.float32) * 25.6 + old[:, :, 1] * .1
inner = height[j0:j0 + 65, i0:i0 + 65]
offset = np.nanmedian(inner - was)
height = np.maximum(0, np.nan_to_num(height - offset))
# 原范围外 120 米内过渡。
jj, ii = np.mgrid[0:size, 0:size]
out = np.hypot(np.maximum(0, np.maximum(i0 - ii, ii - i0 - 64)), np.maximum(0, np.maximum(j0 - jj, jj - j0 - 64))) * 10
full = np.zeros_like(height)
full[j0:j0 + 65, i0:i0 + 65] = was
edge = full[j0 + np.clip(jj - j0, 0, 64), i0 + np.clip(ii - i0, 0, 64)]
seam = height[j0 + np.clip(jj - j0, 0, 64), i0 + np.clip(ii - i0, 0, 64)]
k = np.clip(1 - out / 120, 0, 1)
height = np.where(out == 0, edge, height + (edge - seam) * k)
with tempfile.TemporaryDirectory() as tmp:
    height.astype(np.float32).tofile(f'{tmp}/in')
    subprocess.run(['node', str(ROOT / 'tools/data/kirkjufell-blend.mjs'), str(west), str(south), str(size),
                    f'{tmp}/in', f'{tmp}/out'], check=True)
    height = np.fromfile(f'{tmp}/out', np.float32).reshape(size, size)
code = np.rint(np.maximum(0, height) * 10).astype(np.uint16)
result = np.zeros((size, size, 3), np.uint8)
result[..., 0] = code >> 8
result[..., 1] = code & 255
Image.fromarray(result).save(image, optimize=True)
patch.update(x=west, y=south, size=size, reach=3000)
index.write_text(json.dumps(patches, indent=2) + '\n')
print('偏移', offset, '最高', height.max(), image.stat().st_size)

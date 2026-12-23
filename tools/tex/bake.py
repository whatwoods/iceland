from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'docs/tex-src'
OUT = ROOT / 'public/tex'
OUT.mkdir(exist_ok=True)
SIZE = 512


def resample(a, size):
    return a.resize(size, Image.Resampling.LANCZOS)


# 从包内同源的 800 米 DEM 取八个方位的最大地平线仰角。
manifest = json.loads((ROOT/'src/generated/manifest.js').read_text().split('export default ')[1].strip().rstrip(';'))
west,south,east,north = manifest['bounds']
height = np.zeros(((north-south)//800,(east-west)//800),dtype='float32')
for i,(layer,x,y,w,h,*_) in enumerate(manifest['core']):
    if layer != 'base':
        continue
    p = np.array(Image.open(ROOT/f'public/data/base-{i}.png').convert('RGB'),dtype='float32')
    code = p[:,:,0]*256+p[:,:,1]
    height[y:y+h,x:x+w] = np.where(code>0,code*.5-100,0)
pad = np.pad(height, 24,mode='edge')
occlusion = np.zeros_like(height)
for dx,dy in [(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]:
    horizon = np.zeros_like(height)
    for d in (1,2,4,8,16,24):
        x,y = 24+d*dx,24+d*dy
        slope = (pad[y:y+height.shape[0],x:x+height.shape[1]]-height)/(800*d*np.hypot(dx,dy))
        horizon = np.maximum(horizon,slope)
    occlusion += horizon / np.sqrt(1+horizon*horizon)
Image.fromarray((255*np.exp(-2.75*occlusion/8)).astype('uint8')).save(OUT/'horizon-ao.webp',lossless=True,method=6)

resample(Image.open(SRC/'cabin-lamps.png').convert('RGB'),(512,512)).save(OUT/'cabin-lamps.webp',quality=79)

for name,width in [('cabin-lamps',128)]:
    with Image.open(OUT/(name+'.webp')) as full:
        resample(full,(width,round(full.height*width/full.width))).save(OUT/(name+'-preview.webp'),quality=77)

moss = Image.open(SRC/'moss.png').convert('RGB')
resample(moss,(768,768)).save(OUT/'lichen.webp',quality=78,method=6)
resample(moss,(96,96)).save(OUT/'lichen-preview.webp',quality=76)

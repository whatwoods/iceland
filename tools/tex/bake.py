from pathlib import Path
import json
import tempfile
import subprocess
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'docs/tex-src'
OUT = ROOT / 'public/tex'
OUT.mkdir(exist_ok=True)
SIZE = 512
sheet = Image.open(SRC / 'terrain.png').convert('RGB')


def resample(a, size):
    return a.resize(size, Image.Resampling.LANCZOS)


def periodic(a, axis, overlap):
    # 保留大部分原图，只在边缘选择颜色和纹理最接近的接缝。
    a = np.swapaxes(a, 0, axis)
    n = len(a) - overlap
    left, right = a[:overlap], a[n:]
    g = np.mean((left - right) ** 2, axis=2).T
    costs = g[0].copy()
    trace = []
    for row in g[1:]:
        paths = np.stack([np.r_[np.inf, costs[:-1]], costs, np.r_[costs[1:], np.inf]])
        trace.append(paths.argmin(axis=0) - 1)
        costs = row + paths.min(axis=0)
    seam = [int(costs.argmin())]
    for offsets in reversed(trace):
        seam.append(seam[-1] + offsets[seam[-1]])
    t = np.clip((np.arange(overlap)[:, None] - np.array(seam[::-1]) + 4) / 8, 0, 1)[..., None]
    return np.swapaxes(np.concatenate([right * (1-t) + left * t, a[overlap:n]]), 0, axis)


def rgba(rgb, alpha):
    return Image.fromarray(np.dstack([rgb, alpha]).clip(0, 255).astype('uint8'))


albedo, relief = [Image.new('RGBA', (SIZE*3, SIZE*3)) for _ in range(2)]
for i in range(9):
    x, y = i % 3, i // 3
    special = {0: 'moss', 1: 'sand', 3: 'turf'}.get(i)
    raw = Image.open(SRC / (special+'.png')) if special else sheet.crop((
        x*sheet.width//3+3, y*sheet.height//3+3, (x+1)*sheet.width//3-3, (y+1)*sheet.height//3-3))
    rgb = np.array(resample(raw.convert('RGB'), (576,576)), dtype='float32')
    rgb = periodic(periodic(rgb, 0, 64), 1, 64)
    lum = rgb @ [0.30, 0.59, 0.11]
    norm = np.clip((lum-np.percentile(lum, 2))/max(12,np.ptp(np.percentile(lum,[2,98]))), 0, 1)
    smooth = np.array(Image.fromarray((norm * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.35))) / 255
    h = .78*smooth + .22*norm
    strength = [4.3,1.3,3.0,2.6,5.4,3.1,2.9,1.4,2.4][i]
    dx,dy = [(np.roll(h,-1,axis=ax)-np.roll(h,1,axis=ax))*strength for ax in (1,0)]
    length = np.sqrt(1+dx*dx+dy*dy)
    rough = [190,140,175,214,195,196,160,185,82][i] + (norm-.5)*38
    cavity = np.clip(.78 + .22*h - np.maximum(0, smooth-norm)*.8, .53, 1)
    albedo.paste(rgba(rgb, 128+np.round(h*15)*8), (x*SIZE,y*SIZE))
    relief.paste(rgba(np.stack([128-120*dx/length,128-120*dy/length,rough],axis=-1), np.round(cavity*31)*8), (x*SIZE,y*SIZE))

for name, im in [('ground',albedo),('response',relief)]:
    if name == 'response':
        im = resample(resample(im,(528,528)),im.size)
    alpha = im.getchannel('A').resize((384,384),Image.Resampling.BOX)
    alpha = alpha.point(lambda a: min(255,round(a/8)*8))
    im.putalpha(alpha.resize(im.size,Image.Resampling.NEAREST))
    with tempfile.NamedTemporaryFile(suffix='.png') as tmp:
        im.save(tmp.name)
        subprocess.run(['cwebp','-quiet','-m','6','-q','70' if name=='ground' else '56',
                        '-alpha_q','18',tmp.name,'-o',str(OUT/(name+'.webp'))],check=True)
    resample(im,(96,96)).save(OUT / (name+'-preview.webp'),quality=80)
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

# 用照片同一块区域的亮度起伏给苔枕塑形，并保存每个顶点原来的采样位置。
moss = np.array(albedo.getchannel('A').crop((0,0,512,512)).filter(ImageFilter.GaussianBlur(4))) / 255
points, coords, indices = [], [], []
for j,(x,z,rx,rz,h,u,v) in enumerate([
        (0,0,.84,.69,.67,.29,.37),(.89,.45,.51,.62,.42,.70,.35),
        (-.88,.36,.57,.42,.45,.43,.69),(-.45,-.72,.41,.61,.33,.67,.66)]):
    pole=len(points)
    points.append((x,h,z));coords.append((u,v))
    for ring,(r,elev) in enumerate([(.46,.91),(.83,.60),(1,.17),(.88,-.27)]):
        for k in range(11):
            a = k*np.pi*2/11
            irregular = 1+.105*np.cos(a*3+j*7)+.075*np.sin(2*a+j)
            dx,dz = rx*r*irregular*np.cos(a),rz*r*irregular*np.sin(a)
            s,t = u+dx*.22,v+dz*.22
            displacement=(moss[int(t*511),int(s*511)]-.7)*.55
            points.append((x+dx,h*(elev+displacement),z+dz));coords.append((s,t))
            idx=pole+1+11*ring+k;other=pole+1+11*ring+(k+1)%11
            if not ring: indices.extend((pole,other,idx))
            else: indices.extend((idx-11,other,idx,idx-11,other-11,other))
rockmesh={'points':np.round(points,4).flatten().tolist(),'uv':np.round(coords,4).flatten().tolist(),'indices':indices}
(ROOT/'src/generated/outcrop.js').write_text('export default '+json.dumps(rockmesh,separators=(',',':'))+';\n')

for name,width in [('cabin-lamps',128)]:
    with Image.open(OUT/(name+'.webp')) as full:
        resample(full,(width,round(full.height*width/full.width))).save(OUT/(name+'-preview.webp'),quality=77)

moss = Image.open(SRC/'moss.png').convert('RGB')
resample(moss,(768,768)).save(OUT/'lichen.webp',quality=78,method=6)
resample(moss,(96,96)).save(OUT/'lichen-preview.webp',quality=76)

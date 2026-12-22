"""近地表图集。用法：python3 tools/tex/ground.py <素材目录>
素材目录里放 ambientCG 1K-JPG 的解压目录：Asphalt015 Gravel040 Gravel043 Rocks006（都是 CC0）。
ground.webp 是 3×4 格颜色；response.webp 是 2×2 格灰度高度，只存四块扫描材质，其余高度由运行时从亮度算。"""
from pathlib import Path
import sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT, SCAN = ROOT/'docs/tex-src', ROOT/'public/tex', Path(sys.argv[1])
N = 512
LUMA = np.array([.30, .59, .11])


def periodic(a, axis, overlap=64):
    # 只在边缘找颜色最接近的接缝
    a = np.swapaxes(a, 0, axis)
    n = len(a) - overlap
    left, right = a[:overlap], a[n:]
    g = np.mean((left - right) ** 2, axis=2).T
    cost, trace = g[0].copy(), []
    for row in g[1:]:
        paths = np.stack([np.r_[np.inf, cost[:-1]], cost, np.r_[cost[1:], np.inf]])
        trace.append(paths.argmin(axis=0) - 1)
        cost = row + paths.min(axis=0)
    seam = [int(cost.argmin())]
    for step in reversed(trace):
        seam.append(seam[-1] + step[seam[-1]])
    t = np.clip((np.arange(overlap)[:, None] - np.array(seam[::-1]) + 4) / 8, 0, 1)[..., None]
    return np.swapaxes(np.concatenate([right * (1 - t) + left * t, a[overlap:n]]), 0, axis)


def low(a, sigma):
    # 周期边界的高斯模糊
    f = np.fft.fftfreq(a.shape[0])
    k = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None] ** 2))
    k = k if a.ndim == 2 else k[..., None]
    return np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * k, axes=(0, 1)).real


def flatten(a, sigma, keep):
    # 去掉大块明暗，平铺时看不出重复
    wide = low(a, sigma)
    return a - (wide - a.mean((0, 1))) * (1 - keep)


def scan(name, mean, tint, contrast, crop=1024, sigma=40, keep=.2, rough=10):
    # crop 小于 1024 时只取一角放大，石子更大，边缘重新找接缝
    d = SCAN/name
    size = N if crop == 1024 else N + 64
    def read(kind, mode):
        im = Image.open(next(d.glob(f'*_{kind}.jpg'))).convert(mode).crop((0, 0, crop, crop))
        return np.array(im.resize((size, size), Image.Resampling.LANCZOS), float).reshape(size, size, -1) / 255
    a = np.concatenate([read('Color', 'RGB'), read('Displacement', 'L')], 2)
    if size > N:
        # 冰岛没有树：偏橙的细枝换成别处的石子
        twig = np.clip((low(a[..., 0] - a[..., 2] - np.median(a[..., 0] - a[..., 2]), 1.5) - .05) * 25, 0, 1)
        twig = np.clip(low(twig, 2) * 3, 0, 1)[..., None]
        a = a * (1 - twig) + np.roll(a, (190, 260), (0, 1)) * twig
        a = periodic(periodic(a, 0), 1)
    rgb, disp = a[..., :3], a[..., 3]
    lum = (rgb @ LUMA)[..., None]
    rgb = flatten(lum + (rgb - lum) * tint, sigma, keep)
    rgb = np.clip(((rgb / rgb.mean((0, 1)) - 1) * contrast + 1) * np.array(mean), .015, .96)
    h = flatten(disp, rough, .1)
    return rgb, np.clip((h - h.mean()) / (4.2 * h.std()) + .5, 0, 1)


def photo(name, sharpen=0, keep=1):
    sheet = {5: (2, 1), 2: (2, 0), 6: (0, 2), 7: (1, 2), 8: (2, 2)}
    if isinstance(name, int):
        im = Image.open(SRC/'terrain.png').convert('RGB')
        x, y = sheet[name]
        im = im.crop((x*im.width//3+3, y*im.height//3+3, (x+1)*im.width//3-3, (y+1)*im.height//3-3))
    else:
        im = Image.open(SRC/(name+'.png')).convert('RGB')
    a = np.array(im.resize((N+64, N+64), Image.Resampling.LANCZOS), float) / 255
    a = periodic(periodic(a, 0), 1)
    if sharpen:
        a = a + sharpen * (a - low(a, 1.2))
    return np.clip(flatten(a, 60, keep), 0, 1)


asphalt = scan('Asphalt015', (.345, .345, .342), .5, 1.0)
bed = scan('Gravel043', (.330, .319, .302), .40, 1.15, crop=720)
loose = scan('Gravel040', (.298, .290, .278), .42, 1.10, crop=600, rough=14)
shingle = scan('Rocks006', (.270, .270, .268), .45, .92)

sand = photo('sand', .3)
fine = np.array(Image.open(next((SCAN/'Asphalt015').glob('*_Color.jpg'))).convert('L').resize((N, N), Image.Resampling.LANCZOS), float) / 255
sand = np.clip(sand * (1 + .75 * (fine - low(fine, 6)) / fine.mean())[..., None], 0, 1)

# 中性色的格放在一起，色度下采样时不会互相渗色。顺序和 photo-textures.js 的 cells 一致。
cells = [photo('moss', .35, .8), photo('turf', .35, .8), photo(5, .2),
         photo(6, .2), photo(8), photo(7),
         photo(2, .25, .75), sand, asphalt[0],
         bed[0], loose[0], shingle[0]]
sheet = np.concatenate([np.concatenate(cells[i:i+3], 1) for i in range(0, 12, 3)])
heights = np.concatenate([np.concatenate([asphalt[1], bed[1]], 1), np.concatenate([loose[1], shingle[1]], 1)])
to = lambda a: Image.fromarray((a * 255 + .5).clip(0, 255).astype('uint8'))
q, hq = [int(v) for v in (sys.argv[2:4] or (66, 34))]
to(sheet).save(OUT/'ground.webp', quality=q, method=6)
to(heights).convert('RGB').save(OUT/'response.webp', quality=hq, method=6)
to(sheet).resize((96, 128), Image.Resampling.BOX).save(OUT/'ground-preview.webp', quality=80)
to(heights).convert('RGB').resize((64, 64), Image.Resampling.BOX).save(OUT/'response-preview.webp', quality=70)
for n in ('ground', 'response', 'ground-preview', 'response-preview'):
    print(n, (OUT/(n+'.webp')).stat().st_size)

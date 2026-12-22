"""路面近景贴图（只有高画质读）。用法：python3 tools/tex/road-detail.py <素材目录>
素材目录放 ambientCG 2K-JPG 的解压目录 Asphalt015、Gravel040（CC0）。
road-detail.webp 是 2×2 格，每格 1024：碎石封层颜色、高度，路肩碎石颜色、高度。法线由运行时从高度算。"""
from pathlib import Path
import sys
import numpy as np
from PIL import Image

OUT, SCAN = Path(__file__).resolve().parents[2]/'public/tex', Path(sys.argv[1])
N = 1024
LUMA = np.array([.30, .59, .11])


def periodic(a, axis, overlap=96):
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


def flatten(a, sigma, keep):
    f = np.fft.fftfreq(a.shape[0])
    k = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None] ** 2))
    k = k if a.ndim == 2 else k[..., None]
    wide = np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * k, axes=(0, 1)).real
    return a - (wide - a.mean((0, 1))) * (1 - keep)


def scan(name, mean, tint, contrast, crop=2048, sigma=80):
    d = SCAN/name
    size = N if crop == 2048 else N + 96
    def read(kind, mode):
        im = Image.open(next(d.glob(f'*_{kind}.jpg'))).convert(mode).crop((0, 0, crop, crop))
        return np.array(im.resize((size, size), Image.Resampling.LANCZOS), float).reshape(size, size, -1) / 255
    a = np.concatenate([read('Color', 'RGB'), read('Displacement', 'L')], 2)
    if size > N:
        a = periodic(periodic(a, 0), 1)
    rgb, disp = a[..., :3], a[..., 3]
    lum = (rgb @ LUMA)[..., None]
    rgb = flatten(lum + (rgb - lum) * tint, sigma, .2)
    rgb = np.clip(((rgb / rgb.mean((0, 1)) - 1) * contrast + 1) * np.array(mean), .015, .96)
    h = flatten(disp, 20, .1)
    return rgb, np.repeat(np.clip((h - h.mean()) / (4.2 * h.std()) + .5, 0, 1)[..., None], 3, 2)


chip = scan('Asphalt015', (.350, .342, .332), .55, 1.12)
gravel = scan('Gravel040', (.335, .310, .278), .55, 1.10, crop=1300)
sheet = np.concatenate([np.concatenate(chip, 1), np.concatenate(gravel, 1)])
Image.fromarray((sheet * 255 + .5).clip(0, 255).astype('uint8')).save(OUT/'road-detail.webp', quality=int(sys.argv[2]) if len(sys.argv) > 2 else 80, method=6)
print((OUT/'road-detail.webp').stat().st_size)

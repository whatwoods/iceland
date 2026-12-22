"""把 hillside.c 的两份坡面写成 public/tex/hillside.webp。

七格灰度竖排，每格 512：岩阶坡的横坡度、顺坡度、岩石、凹处明暗，再是冲沟坡的横坡度、顺坡度、凹处明暗。
拆成灰度是因为有损压缩会把颜色通道抹到一起。用法：python3 hillside.py <strata.f32> <gully.f32> <输出>
"""
import sys
import numpy as np
from PIL import Image

N = 512
rng = np.random.default_rng(5)


def blur(a, r):
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * (np.pi * r) ** 2 * (f[:, None] ** 2 + f[None] ** 2))
    return np.fft.ifft2(np.fft.fft2(a) * g).real


def stretched(rx, ry):
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * np.pi ** 2 * ((ry * f[:, None]) ** 2 + (rx * f[None]) ** 2))
    a = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * g).real
    return a / a.std()


def level(a, k):
    return np.clip(.5 + k * a, 0, 1)


def bilinear(a, x, y):
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    u, v = x - i, y - j
    at = lambda p, q: a[q % N, p % N]
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v


def planes(path, mean, strata):
    h, _, _ = np.fromfile(path, 'f4').reshape(3, N, N)
    h = blur(h, .55)
    hx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 4
    hy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 4
    steep = np.hypot(hx, hy + mean)
    ao = np.clip(.62 - .040 * (blur(h, 3) - h) - .020 * (blur(h, 12) - h), 0, 1)
    if strata:
        rock = np.clip((blur(steep, .7) - 1.15) / 1.1, 0, 1)
        # 岩面上的竖向节理，和崖脚断续的碎块
        joint = stretched(1.1, 7)
        hx = hx + rock * .42 * joint
        rock = np.clip(rock * (1 + .20 * joint) + .10 * np.clip(stretched(1, 1) - 1.2, 0, 1), 0, 1)
        # 大起伏会把岩阶带得上下飘。按低频起伏把整张图拉平，岩阶才近水平。
        y, x = np.mgrid[:N, :N].astype(float)
        low = blur(h, 22) / (2 * mean)
        at = y
        for _ in range(6):
            at = y - bilinear(low, x, at)
        hx, hy, rock, ao = (bilinear(p, x, at) for p in (hx, hy, rock, ao))
        return [level(hx, .38), level(hy, .30), rock, ao]
    return [level(hx, .34), level(hy, .42), ao]


stack = np.vstack(planes(sys.argv[1], 1.05, True) + planes(sys.argv[2], .62, False))
Image.fromarray((stack * 255 + .5).astype('u1')).convert('L').save(sys.argv[3], quality=int(sys.argv[4]) if len(sys.argv) > 4 else 40, method=6)

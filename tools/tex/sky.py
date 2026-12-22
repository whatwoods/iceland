"""把 Poly Haven 的 CC0 全景拆成云的不透明度和明暗，天空底色由 src/world/sky-light.js 现算。
用法：python3 tools/tex/sky.py <存 .hdr 的目录>（缺的会下载），输出 public/tex/cloud.webp（灰度图集）。"""
import sys
from pathlib import Path
from urllib.request import Request, urlopen
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
cache = Path(sys.argv[1])
W, POWER = 4096, .62
WIDE, QUALITY = 3072, 60


def load(name):
    path = cache / (name + '.hdr')
    if not path.exists():
        req = Request(f'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{name}_puresky_4k.hdr', headers={'User-Agent': 'Mozilla/5.0'})
        path.write_bytes(urlopen(req).read())
    b = path.read_bytes()
    i = b.index(b'\n\n') + 2
    k = b.index(b'\n', i) + 1
    h, w = int(b[i:k].split()[1]), int(b[i:k].split()[3])
    d = np.frombuffer(b, np.uint8)
    out = np.empty((h // 2, 4, w), np.uint8)
    for y in range(h // 2):
        k += 4
        for c in range(4):
            x, row = 0, out[y, c]
            while x < w:
                n = b[k]
                if n > 128:
                    row[x:x + n - 128] = b[k + 1]; x += n - 128; k += 2
                else:
                    row[x:x + n] = d[k + 1:k + 1 + n]; x += n; k += n + 1
    rgb = out[:, :3].astype(np.float32) * np.exp2(out[:, 3].astype(np.float32) - 136)[:, None]
    return rgb.transpose(0, 2, 1)


def blur(a, s):
    """水平绕圈、竖直贴边的高斯近似（三遍方框）。"""
    r = max(1, round(s))
    for _ in range(3):
        for axis in (1, 0):
            p = [(0, 0), (0, 0)]; p[axis] = (r + 1, r)
            c = np.cumsum(np.pad(a, p, mode='wrap' if axis else 'edge'), axis=axis, dtype=np.float64)
            n = a.shape[axis]
            a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis) - np.take(c, range(n), axis)) / (2 * r + 1)).astype(np.float32)
    return a


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def angles(rgb):
    h, w = rgb.shape[:2]
    el = (1 - (np.arange(h) + .5) / h)[:, None] * np.pi / 2
    lum = rgb @ [.2126, .7152, .0722]
    y, x = np.unravel_index(np.argmax(blur(np.minimum(lum, 60), 9)), lum.shape)
    az = ((np.arange(w) - x) / w * 2 * np.pi)[None]
    e0 = (1 - (y + .5) / h) * np.pi / 2
    mu = np.sin(el) * np.sin(e0) + np.cos(el) * np.cos(e0) * np.cos(az)
    return el, mu, x, lum


def split(name, white, floor, full, glare):
    """按「比同方向晴空白多少」定不透明度。晴空的红蓝比随高度角和离太阳的角度平滑变化，用没云的像素拟合。"""
    rgb = load(name)
    el, mu, x, lum = angles(rgb)
    ratio = np.log(np.maximum(rgb[..., 0], 1e-4) / np.maximum(rgb[..., 2], 1e-4))
    e, m = np.broadcast_to(el, mu.shape), np.arccos(np.clip(mu, -1, 1))
    basis = np.stack([np.ones_like(e), e, e * e, np.exp(-e * 7), np.exp(-e * 22), np.exp(-m * 2.2), np.exp(-m * 6), np.exp(-m * 16), m], -1)[::4, ::4].reshape(-1, 9)
    y = ratio[::4, ::4].ravel()
    keep = np.ones_like(y, bool)
    for step in range(24):
        k = np.linalg.lstsq(basis[keep], y[keep], rcond=None)[0]
        rest = y - basis @ k
        keep = (rest < max(.02, .22 - step * .012)) & (rest > -.35)
    clear = sum(k[i] * b for i, b in enumerate([1, e, e * e, np.exp(-e * 7), np.exp(-e * 22), np.exp(-m * 2.2), np.exp(-m * 6), np.exp(-m * 16), m]))
    clear = np.minimum(clear, white - .28)
    a = np.clip((ratio - clear - floor) / (white - clear - floor), 0, 1)
    # 太阳旁边天空本来就白，那一圈不算云。
    a *= 1 - glare * smooth(np.exp(-m * 9), .04, .36)
    a = np.clip(a / full, 0, 1)
    # 逆光那朵云中间透白，会被当成蓝天挖出洞来，四周都是云的地方补上。
    a = np.maximum(a, smooth(blur(a, 14), .50, .80) * glare)
    # 明暗只在云里有意义：没云的地方用邻近的云填平，缩小取样时边缘不发黑，也好压缩。
    core = smooth(a, .4, .9) + 1e-4
    wide = blur(core * np.log2(np.maximum(lum, 1e-3)), 90) / blur(core, 90)
    shade = np.clip(np.log2(np.maximum(lum, 1e-3)) - wide, -2, 2)
    for s in (24, 6):
        fill = blur(core * shade, s) / blur(core, s)
        shade = shade * smooth(a, .3, .85) + fill * (1 - smooth(a, .3, .85))
    return np.roll(a, W // 2 - x, 1), np.roll(shade, W // 2 - x, 1), keep.mean()


def rows(a, n):
    """竖直方向按高度角的 POWER 次方铺开，靠近地平线的行更密；上边是天顶。"""
    h = a.shape[0]
    v = 1 - (np.arange(n) + .5) / n
    y = (1 - v ** (1 / POWER)) * h - .5
    lo = np.clip(np.floor(y).astype(int), 0, h - 1); hi = np.minimum(lo + 1, h - 1); f = (y - np.floor(y))[:, None]
    span = np.maximum(1, np.gradient(y))
    out = a[lo] * (1 - f) + a[hi] * f
    for i in np.nonzero(span > 1.5)[0]:
        s = int(span[i] / 2) + 1
        out[i] = a[max(0, lo[i] - s):lo[i] + s + 1].mean(0)
    # 靠近天顶一圈很短，横向抹匀，免得抬头看见放射状条纹。
    for i in range(n):
        k = int(1.2 / max(.012, np.cos(min(1.5707, v[i] ** (1 / POWER) * np.pi / 2))))
        if k > 1:
            c = np.cumsum(np.pad(out[i], (k + 1, k), mode='wrap')); out[i] = (c[2 * k + 1:] - c[:-2 * k - 1])[:W] / (2 * k + 1)
    return out


if __name__ == '__main__':
    parts = []
    for name, white, floor, full, glare, n in [('kloofendal_48d_partly_cloudy', -.02, .10, .74, .95, 640), ('evening_road_01', .02, .10, .92, 0, 512)]:
        a, s, kept = split(name, white, floor, full, glare)
        print(name, '晴空像素', round(float(kept), 3), '云量', round(float(a.mean()), 3))
        parts += [rows(a, n), rows(np.clip(.5 + .36 * s, 0, 1), n)]
    rgb = load('overcast_soil')
    el, mu, x, lum = angles(rgb)
    deck = lum / blur(lum, 230)
    parts.append(rows(np.roll(np.clip(.5 + .62 * np.log2(deck), 0, 1), W // 2 - x, 1), 512))
    atlas = np.concatenate(parts)
    im = Image.fromarray((atlas * 255 + .5).astype('uint8'), 'L').convert('RGB')
    im = im.resize((WIDE, im.height * WIDE // W), Image.Resampling.LANCZOS)
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else root / 'public/tex'
    im.save(out / 'cloud.webp', quality=QUALITY, method=6)
    im.resize((704, im.height * 704 // WIDE), Image.Resampling.LANCZOS).save(out / 'cloud-preview.webp', quality=50)
    print(im.size, (out / 'cloud.webp').stat().st_size, (out / 'cloud-preview.webp').stat().st_size)

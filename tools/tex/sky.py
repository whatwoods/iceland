"""把 Poly Haven 的 CC0 全景拆成云的不透明度和明暗，天空底色由 src/world/sky-light.js 现算。
用法：python3 tools/tex/sky.py <存 .hdr 的目录>（缺的会下载），输出 public/tex/cloud.webp（灰度图集）。"""
import sys
from pathlib import Path
from urllib.request import Request, urlopen
import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[2]
cache = Path(sys.argv[1])
SIDE = 1536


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


def hemisphere(name, turn):
    """球极投影与着色器里的 v.xz/(1+v.y) 互逆。外圈预留 mip 边，天顶和方位角零点都在图内。"""
    rgb = load(name)
    h, w = rgb.shape[:2]
    p = ((np.arange(SIDE) + .5) / SIDE - .5) / .46
    radius = np.hypot(p[:, None], p)
    x = (np.arctan2(p[:, None], p) / (2 * np.pi) + turn) * w - .5
    y = np.clip(np.arctan(radius) * (4 * h / np.pi) - .5, 0, h - 1)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    row = np.minimum(h - 1, j + 1)
    def sample(k):
        a, b = rgb[k, i % w], rgb[k, (i + 1) % w]
        return a + (b - a) * (x - i).astype(np.float32)[..., None]
    a = sample(j)
    rgb = a + (sample(row) - a) * (y - j).astype(np.float32)[..., None]
    tone = np.log2(np.maximum(rgb @ np.array([.2126, .7152, .0722], np.float32), 1e-4))
    warmth = np.log(np.maximum(rgb[..., 0], .0001) / np.maximum(rgb[..., 2], .0001))
    return warmth, tone, radius


def cloud(name, turn, blue, white):
    ratio, value, r = hemisphere(name, turn)
    # 越近地平线，晴空本身的红蓝比越高。亮度去掉原照片的太阳光晕，保留云底自阴影。
    density = smooth(ratio - .37 * smooth(r, .76, 1), blue, white)
    value = np.minimum(value, np.median(value) + 2.8)
    weight = density + .035
    local = blur(value * weight, 85) / blur(weight, 85)
    # 透明边缘读到的主要是蓝天，不能把那里的低亮度当成一圈云影。
    body = smooth(density, .46, .95)
    residual = value - local
    filled = blur(body * residual, 5) / np.maximum(.001, blur(body, 5))
    light = .46 + .38 * (body * residual + (1 - body) * filled)
    if name == 'sunflowers':
        # 云的细部在缩小后仍需可见。大尺度保留灰底，局部亮边从原片的相对曝光恢复。
        light += .12 * body * (value - blur(value, 5)) - .058
        # 远处多排积云在视线上重叠，云底连成层，亮部逐渐没入霾里。
        haze = smooth(r, .865, .99)
        density = np.maximum(density, .9 * haze)
        light += (.38 - light) * haze
    return [density, light]


if __name__ == '__main__':
    parts = cloud('sunflowers', .261, -.75, -.04)
    parts += cloud('aristea_wreck', .755, -1.55, -.25)
    for name, turn, contrast in [('scythian_tombs', .20, .54), ('overcast_soil', .02, .64)]:
        _, tone, _ = hemisphere(name, turn)
        tone = np.minimum(tone, np.median(tone) + 1.7)
        parts.append(.5 + contrast * (tone - blur(tone, 120)))
    atlas = np.block([parts[i:i+2] for i in range(0, 6, 2)])
    im = Image.fromarray((np.clip(atlas, 0, 1) * 255 + .5).astype('uint8')).convert('RGB')
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else root / 'public/tex'
    im.save(out / 'cloud.webp', quality=83, method=6)
    im.resize((704, 1056), Image.Resampling.LANCZOS).save(out / 'cloud-preview.webp', quality=68)
    print(im.size, (out / 'cloud.webp').stat().st_size, (out / 'cloud-preview.webp').stat().st_size)

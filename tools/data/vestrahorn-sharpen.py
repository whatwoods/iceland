"""西角山的锯齿峰在 10 米局部地形里被重采样磨圆了，对 180 米以上做一次反锐化。
路和房屋都在二十米高程以下，不受影响。在 landmark-dem.py 之后运行一次。
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[2]
index = ROOT / 'src/generated/relief.json'
patches = json.loads(index.read_text())
patch = next(p for p in patches if p['name'] == 'vestrahorn')
if patch.get('sharpened'):
    raise SystemExit('已经锐化过了')
image = ROOT / 'public/data/relief-vestrahorn.png'
pixels = np.asarray(Image.open(image).convert('RGB')).copy()
height = pixels[..., 0] * 25.6 + pixels[..., 1] * .1
t = np.clip((height - 180) / 160, 0, 1)
weight = t * t * (3 - 2 * t)
detail = height - gaussian_filter(height, 5)
sharp = height + weight * (1.1 * detail + .6 * (height - gaussian_filter(height, 1.6)))
code = np.rint(np.clip(sharp, 0, 6500) * 10).astype(np.uint16)
pixels[..., 0] = code >> 8
pixels[..., 1] = code & 255
Image.fromarray(pixels).save(image, optimize=True)
patch['sharpened'] = True
index.write_text(json.dumps(patches, indent=2) + '\n')
print('最高', height.max(), '->', sharp.max(), '抬高最多', (sharp - height).max(), '削低最多', (height - sharp).max(), image.stat().st_size)

# 实录只用于测量。ref/map.json 对应游戏名、中文名、实录编号和替代说明。
import json
import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

base = Path(sys.argv[1])
out = base / 'compare'
ref = base / 'ref'
mapping = json.loads((ref / 'map.json').read_text())
sources = json.loads((ref / 'sources.json').read_text())
rows = json.loads((out / 'metrics.json').read_text())
fonts = {}
font = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
edges = [45, 100, 200, 400, 800, 1600, 3200, 6400, 10000]
hz = np.fft.rfftfreq(2048, 1 / 24000)
bins = np.geomspace(45, 10000, 121)
window = np.hanning(2048)


def measure(path):
    with wave.open(str(path)) as f:
        assert f.getframerate() == 24000 and f.getsampwidth() == 2
        x = np.frombuffer(f.readframes(f.getnframes()), '<i2').astype(float).reshape(-1, f.getnchannels()) / 32768
    end = len(x) // 2048 * 2048
    spec = np.abs(np.fft.rfft(x[:end].reshape(-1, 2048, x.shape[1]) * window[None, :, None], axis=1)) ** 2
    spec = spec.mean((0, 2))
    spec[(hz < 45) | (hz > 10000)] = 0
    spec /= spec.sum()
    bands = np.histogram(hz, edges, weights=spec)[0]
    curve = np.interp(np.log(bins), np.log(hz[1:]), spec[1:]) * bins
    y = 10 * np.log10(curve / curve.max() + 1e-8)
    env = 10 * np.log10(np.mean(x[:len(x) // 2400 * 2400].reshape(len(x) // 2400, -1) ** 2, 1) + 1e-12)
    return round(spec @ hz), bands, y, env - env.max(), len(x) / 24000


def chart(name, title, refname, proxy, left, right, delta):
    image = Image.new('RGB', (1180, 636), '#101820')
    draw = ImageDraw.Draw(image)

    def label(x, y, s, size=18, color='#b9c7d4'):
        if size not in fonts:
            fonts[size] = ImageFont.truetype(font, size)
        draw.text((x, y), s, font=fonts[size], fill=color)
    label(40, 21, title, 30, 'white')
    label(380, 29, ('替代参照 · ' + proxy if proxy else '同类实录') + '     频带能量分布差 %.1f%%' % delta, 20)
    for i, (mid, _, curve, env, duration) in enumerate((left, right)):
        x = 68 + 572 * i
        color = ['#55d5bd', '#ffb659'][i]
        label(x, 85, ['实录  /  ' + refname, '游戏  /  ' + name][i], 20, color)
        label(x, 119, '功率谱重心  %d Hz' % mid)
        for db in [0, -10, -20, -30, -40, -50]:
            y = 167 - db * 4
            label(x - 40, y - 9, str(db), 15)
            draw.line((x, y, x + 486, y), '#34414d')
        for tick in [50, 100, 250, 500, 1000, 2000, 5000, 10000]:
            at = x + 486 * np.log(tick / 45) / np.log(10000 / 45)
            label(at - 10, 378, str(tick) if tick < 1000 else str(tick // 1000) + 'k', 15)
        for data, y, h in [(curve, 167, 200), (env, 456, 88)]:
            draw.line([(x + j * 486 / (len(data) - 1), y - max(-50, value) * h / 50)
                       for j, value in enumerate(data)], color, 3)
        draw.line((x, 544, x + 486, 544), '#34414d')
        label(x, 415, '100 ms 包络   0–%.1f 秒' % duration, 17)
    label(39, 582, '横轴为对数频率 (Hz)    纵轴为相对峰值 (dB)    谱线按每倍频程功率绘制    两侧分别归一化    静音下限 -50 dB', 17)
    image.save(out / (name + '.png'), compress_level=2)


doc = ['# 声音对照', '', '点击场景名看图，点击 RMS 数值听游戏 WAV。实录仅用于分析。星号表示替代参照，不能据此判断还原度。',
       '', '24 kHz，双声道按功率平均，2048 点 Hann 窗。重心取 45–10,000 Hz。频带差为八段归一化能量占比之差的绝对值之和的一半，0% 表示分布相同。分界为 100、200、400、800、1600、3200、6400 Hz。起伏为 100 ms 包络的 P90−P10，静段截到相对峰值 −50 dB，含启动淡入和停顿。RMS 与峰值按浮点输出计算。',
       '', '|场景|实录或替代参照|实录 → 游戏重心 Hz|差 Hz|频带差|起伏 dB|游戏 RMS dBFS|峰值 dBFS|',
       '|---|---|---:|---:|---:|---:|---:|---:|']
used = set()
for name, row in rows.items():
    title, num, *why = mapping[name]
    used.add(num)
    refname, author, license, url = sources[str(num)]
    a = measure(ref / (str(num) + '.wav'))
    b = measure(out / (name + '.wav'))
    delta = 50 * np.abs(a[1] - b[1]).sum()
    chart(name, title, refname, why[0] if why else '', a, b, delta)
    env = ' → '.join('%.1f' % np.ptp(np.percentile(np.maximum(-50, v[3]), [10, 90])) for v in [a, b])
    desc = '＊' + why[0] if why else refname
    doc.append(f'|[{title}]({name}.png)|[{desc}]({url})|{a[0]} → {b[0]}|{b[0]-a[0]:+d}|{delta:.1f}%|{env}|'
               f'[{row["db"]:.1f}]({name}.wav)|{20*np.log10(row["peak"]):.1f}|')
doc.extend(['', '## 录音来源', '', '对照用单声道 WAV 由原录音转码，最长取开头 24 秒。[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [黄石国家公园公有领域声明](https://www.nps.gov/yell/learn/photosmultimedia/soundlibrary.htm)', ''])
for num in sorted(used):
    name, author, license, url = sources[str(num)]
    doc.append(f'- {num} · [{name}]({url}) · {author} · {license}')
(out / '对照.md').write_text('\n'.join(doc) + '\n')

"""将本作的 Sound 母带和驾驶内核音效制成随游戏分发的声库。

用法  python3 tools/pack-sound.py <Sound WAV 目录> [../drive-core]
依赖  numpy / scipy / ffmpeg + libmp3lame。日常构建直接用 public/audio，不需母带。
"""
from pathlib import Path
import json
import sys
import subprocess
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

root = Path(__file__).resolve().parents[1]
masters = Path(sys.argv[1])
kit = (Path(sys.argv[2]) if len(sys.argv) > 2 else root.parent / 'drive-core') / 'kit/sound-pack/samples'
out = root / 'public/audio'
out.mkdir(exist_ok=True)
bank = {}


def pack(name, start, seconds, fade, rms, *, music=False, src=None, directory=masters):
    # 只取事先核对过的 WAV。循环的头尾各多留 250ms 的同一段，
    # 即使浏览器没跳过 MP3 编码器的延迟，循环点两边也处于连续信号中。
    rate, pcm = wavfile.read(directory / ((src or name) + '.wav'))
    assert pcm.dtype == np.int16
    pcm = pcm.astype(np.float32).reshape(len(pcm), -1) / 32768
    if not music:
        pcm = pcm.mean(axis=1, keepdims=True)
    frames = round(seconds * rate)
    cross = round(fade * rate)
    i = round(start * rate)
    x = sosfilt(butter(2, 28 if music else 40, fs=rate, output='sos', btype='high'), pcm, axis=0)
    x = x[i:i+frames+cross]
    assert len(x) == frames + cross, name
    if cross:
        a = np.linspace(0., np.pi / 2, cross)[:, None]
        x[:cross] = x[frames:] * np.cos(a) + x[:cross] * np.sin(a)
        x = x[:frames]
    else:
        x[:round(.003*rate)] *= np.linspace(0., 1., round(.003*rate))[:, None]
        x[-round(.052*rate):] *= np.linspace(1., 0., round(.052*rate))[:, None]
    x *= 10 ** (rms/20) / max(np.mean(x**2) ** .5, 1e-5)
    if music:
        x *= min(1, .84/np.max(np.abs(x)))
    else:
        x = .85 * np.tanh(x/.85)
    if cross:
        x = np.pad(x, ((round(rate*.25),)*2, (0,0)), mode='wrap')
    target = out / (name + '.bin')
    hz, kb = (32000, 128) if music else (24000, 56)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(rate),
                    '-ac', str(x.shape[1]), '-i', '-', '-map_metadata', '-1', '-ar', str(hz),
                    '-c:a', 'libmp3lame', '-b:a', str(kb)+'k', '-f', 'mp3', str(target)],
                   input=x.astype('<f4').tobytes(), check=True)
    bank[name] = round(frames / rate, 7) if cross else 0
    print(name, target.stat().st_size, 'bytes', round(10*np.log10(np.mean(x*x)), 2), 'dBFS')


# 探索 120 BPM、竞速 135 BPM，两段各 32 小节加上探索的四小节过门。
pack('horizon', .62, 72, .38, -19, music=True)
pack('race', .25, 128*60/135, .19, -19.5, music=True)
pack('finish', 0, 4.8, 0, -22, music=True)
pack('coast', .4, 22, 1.4, -21)
pack('falls', 1.2, 16, 1.75, -21)
pack('wind', .85, 14, 1.4, -23)
pack('roof', .1, 13.6, 1.6, -23)
# 雨刮两个行程分别从触点起切，不循环，触发和速率跟随刮臂。
pack('sweep', .194, .799, 0, -24.5)
pack('return', 1.019, .805, 0, -24.5, src='sweep')
pack('stone', .48, 8.75, .84, -21)
# 轮拱碎石和桥缝均是单次撞击。保留起音，避免变速时把冲击拉成一条循环。
pack('chip', .372, .205, 0, -20, src='ping')
pack('chip2', 2.018, .226, 0, -21, src='ping')
pack('joint', .268, .319, 0, -20)
pack('joint2', 2.304, .317, 0, -20, src='joint')
pack('drift', 5.7, 6.4, .7, -22)
pack('flood1', .96, 1.31, 0, -21, src='splash')
pack('flood2', 5.14, 1.39, 0, -21, src='splash')
pack('wet', .06, 1.21, .18, -22, directory=kit)
pack('ice', .04, 1.5, .2, -22, directory=kit)
pack('spool', .02, 1., .13, -21, directory=kit)
pack('valve', 0, .75, 0, -21, directory=kit)
pack('crowd', .08, 3.1, .29, -22, directory=kit)
(root / 'src/generated/audio.js').write_text(
    '// tools/pack-sound.py 生成。循环的净时长，0 表示单次触发。\n'
    'export const loops = ' + json.dumps(bank, indent=2) + ';\n')
print('total bytes', sum((out / (k+'.bin')).stat().st_size for k in bank))

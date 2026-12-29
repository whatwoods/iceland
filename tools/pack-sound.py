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


def pack(name, start, seconds, fade, rms, *, music=False, src=None, directory=masters, splice=None):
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
    if splice:
        # 剪去过长的休止，保留前一小节的尾音和下一拍的起音。
        at, skip = (round(t * rate) for t in splice)
        n = round(.06 * rate)
        a = np.linspace(0, 1, n)[:, None]
        x[at:at+n] += a * (x[at+skip:at+skip+n] - x[at:at+n])
        x = np.concatenate((x[:at+n], x[at+skip+n:]))
    x = x[i:i+frames+cross]
    assert len(x) == frames + cross, name
    if cross:
        a = np.linspace(0., np.pi / 2, cross)[:, None]
        x[:cross] = x[frames:] * np.cos(a) + x[:cross] * np.sin(a)
        x = x[:frames]
    else:
        x[:round(.003*rate)] *= np.linspace(0., 1., round(.003*rate))[:, None]
        x[-round(.052*rate):] *= np.linspace(1., 0., round(.052*rate))[:, None]
    if music and not cross and seconds > 10:
        end = round(1.4 * rate)
        x[-end:] *= np.linspace(1., 0., end)[:, None]
        if name == 'embers':
            # 弦乐收束后独奏低了约 20 dB，在尾音里补回一部分，保留后段渐强。
            db = np.interp(np.arange(len(x))/rate, [0, 8, 16, 23, 26, 53.6, 55, 67, 78, 92, 107],
                           [2, 3, 4, 2, 0, 0, 14, 14, 11, 7, 5])
            x *= 10 ** (db[:, None]/20)
    x *= 10 ** (rms/20) / max(np.mean(x**2) ** .5, 1e-5)
    if name == 'embers':
        # 只有这首的钢琴起音远高于乐队，给瞬态留一个平滑的限幅区。
        peak = np.max(np.abs(x), axis=1, keepdims=True)
        x *= np.where(peak > .57, (.57 + .27 * np.tanh((peak-.57)/.27)) / np.maximum(peak, 1e-6), 1)
    elif music:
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
pack('headland', 0, 112, 0, -19.5, music=True)
pack('midnight', 0, 94.8, 0, -19, music=True, splice=(59.91, 1.2))
pack('tideline', 0, 100, 0, -19.5, music=True)
pack('embers', 1.18, 106.82, 0, -20, music=True)
pack('basalt', 0, 85.82, 0, -20, music=True, splice=(59.04, 4.18))
pack('whiteout', 0, 100.5, 0, -19.5, music=True)
# 环境长声截取平稳段循环，按需解码，缓存预算由播放端控制。
pack('coast', .4, 16, 1.4, -21)
pack('falls', 1.2, 12.5, 1.75, -21)
pack('wind', .85, 11.2, 1.4, -23)
pack('roof', .1, 10, 1.6, -23)
pack('glacier', .61, 9.2, 1.18, -24)
pack('steamfield', 2.6, 5.8, .96, -22)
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
pack('tread', 7.29, 5.3, .85, -23)
pack('wet', .32, 3.75, .56, -22, src='spray')
pack('turf', 2.81, 4.7, .48, -22, src='turfland')
pack('grind', .43, .92, .17, -22)
# 同一材质取两次独立的起音，车身冲量的低频层仍由内核提供。
pack('steel', .305, .98, 0, -21)
pack('steel2', 3.836, 1.15, 0, -21, src='steel')
pack('timber', .743, .68, 0, -21)
pack('timber2', 5.592, .66, 0, -21, src='timber')
pack('marker', .234, .42, 0, -22)
pack('marker2', 2.89, .51, 0, -22, src='marker')
pack('masonry', .273, .61, 0, -22)
pack('masonry2', 4.274, .88, 0, -22, src='masonry')
pack('landing', 1.805, .54, 0, -22)
pack('landing2', 5.878, .54, 0, -22, src='landing')
pack('panels', .021, .73, 0, -21)
pack('panels2', 4.048, .855, 0, -21, src='panels')
pack('lever', .212, .555, 0, -24, src='handbrake')
pack('unlatch', 3.308, .28, 0, -24, src='handbrake')
pack('shutter', .206, .405, 0, -23)
pack('shift', .329, .30, 0, -23, src='transmission')
pack('downshift', 5.306, .30, 0, -23, src='transmission')
# 草地马蹄两种落点，鼻息和惊飞取完整动作，跟动画同拍。
pack('hoof', .509, .128, 0, -21)
pack('hoof2', 1.046, .129, 0, -21, src='hoof')
pack('snort', .531, .268, 0, -22)
pack('wings', .028, .282, 0, -22)
# 近场叫声和动作取自 Sound，保持不同个体的起音和气息。
for name, take, start, length in [
    ('nicker','nicker',.26,1.29), ('neigh','neigh',.11,2.33), ('whinny','horse',2.26,1.75),
    ('baa','sheep',.60,1.19), ('ewe','ewe',.12,1.73), ('lamb','lamb',.98,.94), ('herd','herd',0,2.52),
    ('gull','gull',0,.42), ('gull2','gull',2.53,.42), ('flock','flock',.64,1.9),
    ('puffin','puffin',.6,.99), ('puffin2','puffin',2.81,.38),
    ('plover','plover',.83,.54), ('plover2','plover',4.85,.56),
    ('deer','buck',.21,.84), ('deer2','buck',1.16,1.09), ('stag','stag',.13,1.4),
    ('fox','fox',.11,.27), ('bark','bark',.33,.91),
    ('seal','seal',.96,.8), ('seal2','seal',3.79,.73),
    ('swan','swan',.59,.84), ('swan2','swan',1.57,.84), ('honk','honk',0,2.36),
    ('whale','songwhale',.17,2.52), ('spout','spout',.32,2.08), ('slap','slap',.13,1.99),
    ('dive','dive',.27,1.96), ('swim','swim',0,1.63),
    ('whalereply','whalereply',.23,2.14), ('trill','trill',.1,1.92), ('vixen','vixen',.6,1.02),
    ('paws','paws',.45,.64), ('scramble','paws',2.73,1.29),
]:
    pack(name, start, length, 0, -21, src=take)
pack('ice', .04, 1.5, .2, -22, directory=kit)
pack('spool', .02, 1., .13, -21, directory=kit)
pack('valve', 0, .75, 0, -21, directory=kit)
pack('crowd', .08, 3.1, .29, -22, directory=kit)
(root / 'src/generated/audio.js').write_text(
    '// tools/pack-sound.py 生成。循环的净时长，0 表示单次触发。\n'
    'export const loops = ' + json.dumps(bank, indent=2) + ';\n')
print('total bytes', sum((out / (k+'.bin')).stat().st_size for k in bank))

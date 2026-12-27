"""裁剪界面字体：只留界面和地名用到的字，写到 public/fonts/。

pip install fonttools brotli
npm pack @fontsource/smiley-sans @fontsource-variable/archivo（解包后把两个目录传进来）
python3 tools/fonts.py <smiley-sans 目录> <archivo 目录>
python3 tools/fonts.py --check     只检查有没有缺字

得意黑的保留名不能用在改过的字体上，裁剪后的字族改名叫 Gale；Archivo 定死窄体黑，叫 Gale Num。
"""
import pathlib, re, sys
from fontTools.merge import Merger
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/fonts'


def wanted():
    text = (ROOT / 'index.html').read_text()
    skip = {'roads.js', 'places.js', 'rivers.js', 'landuse.js', 'woodland.js', 'traffic.js', 'settlements.js', 'manifest.js'}
    for p in (ROOT / 'src').rglob('*.js'):
        if p.name in skip or 'core' in p.parts:
            continue
        # 注释里的字不进包
        text += re.sub(r'(?m)^\s*(//|\*|/\*).*$', '', p.read_text())
    text += (ROOT / 'docs/data/landmarks.json').read_text()
    han = {c for c in text if ord(c) > 0x2000}
    latin = {chr(c) for c in range(0x20, 0x180)}
    return han | latin | set('−×·★☆“”‘’…、。，！？：；（）《》—→←↑↓')


def rename(font, family):
    for rec in font['name'].names:
        if rec.nameID in (1, 16):
            rec.string = family
        elif rec.nameID in (3, 4, 6):
            rec.string = family.replace(' ', '')


def cut(font, chars, path):
    o = subset.Options(flavor='woff2', layout_features=['kern', 'tnum', 'lnum'], hinting=False, notdef_outline=True)
    o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    s = subset.Subsetter(o)
    s.populate(unicodes=[ord(c) for c in chars])
    s.subset(font)
    subset.save_font(font, str(path), o)
    print(path.name, path.stat().st_size // 1024, 'KiB')


def check():
    have = set(TTFont(OUT / 'gale.woff2').getBestCmap())
    miss = sorted(c for c in wanted() if 0x3400 <= ord(c) < 0xa000 and ord(c) not in have)
    print('缺字', ''.join(miss) or '无')
    return miss


if sys.argv[1] == '--check':
    sys.exit(bool(check()))
smiley, archivo = map(pathlib.Path, sys.argv[1:3])
OUT.mkdir(exist_ok=True)
# Fontsource 6 将得意黑拆为简体、额外字符和拉丁等分片，取枚举到的第一份可能没有汉字。
slices = sorted((smiley / 'files').glob('*-italic.woff2'))
f = Merger().merge([str(p) for p in slices]) if len(slices) > 1 else TTFont(slices[0])
# 分片合并后保留原始可用字集，先检查再覆盖以前的字体。
missing = sorted(c for c in wanted() if 0x3400 <= ord(c) < 0xa000 and ord(c) not in f.getBestCmap())
if missing:
    sys.exit('源字体缺字 ' + ''.join(missing))
rename(f, 'Gale')
cut(f, wanted(), OUT / 'gale.woff2')
f = TTFont(archivo / 'files/archivo-latin-wdth-normal.woff2')
f = instancer.instantiateVariableFont(f, {'wdth': 75, 'wght': 860})
rename(f, 'Gale Num')
cut(f, set('0123456789.,:+-−×/%ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ′″–'), OUT / 'gale-num.woff2')
for source, name in [(smiley, 'smiley-sans'), (archivo, 'archivo')]:
    lines = (source / 'LICENSE').read_text().splitlines()
    (OUT / f'LICENSE-{name}.txt').write_text(''.join(s.rstrip() + '\n' for s in lines))
sys.exit(bool(check()))

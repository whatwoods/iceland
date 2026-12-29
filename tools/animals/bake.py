"""在仓库根目录运行 python3 tools/animals/bake.py。产物随包发布，构建游戏不依赖 Python。"""
import base64
import struct
import zlib
from pathlib import Path
from wild import land, water
from stock import stock
from birds import bird


def pack(models):
    base = Path(__file__).resolve().parents[2]
    public = base/'public'/'animals'
    public.mkdir(exist_ok=True)
    embedded = {}
    for name, levels in models.items():
        data = []
        for mesh in levels:
            raw = mesh.binary()
            print(name, mesh.lod, *struct.unpack('<HH',raw[:4]), 'vertices / triangles',flush=True)
            data.append(raw)
        embedded[name] = base64.b64encode(zlib.compress(data.pop(), 9, -15)).decode()
        raw = b''.join(data)
        (public/(name+'.bin')).write_bytes(struct.pack('<I', len(raw))+zlib.compress(raw,9,-15))
    with (base/'src'/'generated'/'animals.js').open('w') as f:
        f.write('// python3 tools/animals/bake.py\nexport default {\n')
        for key, stream in embedded.items():
            f.write("  "+key+": '"+stream+"',\n")
        f.write('};\n')


if __name__ == '__main__':
    pack(dict(horse=stock(True),sheep=stock(False), gull=bird('gull'), puffin=bird('puffin'), plover=bird('plover'),
              deer=land(True), fox=land(False), swan=water('swan'), seal=water('seal'), whale=water('whale')))

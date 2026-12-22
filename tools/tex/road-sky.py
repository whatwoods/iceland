"""Pack the CC0 asphalt scan from Poly Haven into an offline texture. The sky is in sky.py."""
from pathlib import Path
from urllib.request import urlretrieve
from PIL import Image

root = Path(__file__).resolve().parents[2]
cache = root/'data-raw'
out = root/'public/tex'

def asset(name, url):
    path = cache/name
    if not path.exists():
        urlretrieve('https://dl.polyhaven.org/file/ph-assets/' + url, path)
    return Image.open(path).convert('RGB')

im = asset('asphalt_04_diff_1k.jpg','Textures/jpg/1k/asphalt_04/asphalt_04_diff_1k.jpg')
im.resize((512,512),Image.Resampling.LANCZOS).save(out/'asphalt.webp',quality=84,method=6)

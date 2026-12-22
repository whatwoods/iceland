from pathlib import Path
from PIL import Image, ImageOps
import numpy as np

root = Path(__file__).resolve().parents[2]
source = root / "docs/tex-src"
out = root / "public/tex"
for name in ["surfaces", "water-metal"]:
    image = Image.open(source / ("m2b2-" + name + ".png")).convert("RGB")
    ImageOps.fit(image, (512, 512), method=Image.Resampling.LANCZOS).save(
        out / ("hero-" + name + ".webp"), quality=89, method=6
    )
im = Image.open(source / "m2b2-facades.png").convert("RGB")
for i in [1]:
    strip = im.crop((0, i * im.height // 2, im.width, (i + 1) * im.height // 2))
    sheet = Image.new("RGB", (512, 512))
    for j in range(4):
        tile = strip.crop((j * strip.width // 4, 0, (j + 1) * strip.width // 4, strip.height))
        sheet.paste(tile.resize((256, 256), Image.Resampling.LANCZOS), (j % 2 * 256, j // 2 * 256))
    sheet.save(out / ("facade-" + str(i) + ".webp"), quality=86, method=6)
for f in (root / "data-raw").glob("m2b2-bake-*.npz"):
    if not (root / "public/hero" / (f.stem[10:] + ".js")).exists():
        continue
    data = np.load(f)
    Image.fromarray(data["rgb"]).save(
        root / "public/hero" / (f.stem[10:] + ".webp"), quality=89, method=6
    )

ImageOps.fit(Image.open(source / "m2b2-cliff.png").convert("RGB"), (512, 512)).save(
    out / "hero-cliff.webp", quality=88, method=6
)

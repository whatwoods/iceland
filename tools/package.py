import json
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


root = Path(__file__).resolve().parents[1]
dist = root / "dist"
release = root / "release"
release.mkdir(exist_ok=True)
allowed = {".html", ".css", ".js", ".png", ".jpg", ".webp", ".gif", ".svg", ".woff", ".json"}
# Finder 会往目录里写 .DS_Store，不进包
entries = sorted(p for p in dist.rglob("*") if p.is_file() and p.name != ".DS_Store")
if json.loads((dist / "mini_tool.json").read_bytes())["is_high_consumption_scene"] is not False:
    raise ValueError("高消耗标记错误")

subprocess.run(["node", "--expose-internals", str(root / "tools/audit-dist.cjs"), str(dist)], check=True)
target = release / "iceland-ring.zip"
with NamedTemporaryFile(dir=release, delete=False) as temporary:
    staged = Path(temporary.name)
try:
    # 构建输出的脚本统一做无损压缩，给车型细节留出发行包空间。
    scripts = [entry for entry in entries if entry.suffix == ".js"]
    names = [entry.relative_to(dist).as_posix() for entry in scripts]
    subprocess.run(["node", str(root / "tools/pack-entry.mjs"), staged, *names], cwd=dist, check=True)
    with ZipFile(staged, "a") as archive:
        for entry in entries:
            if entry in scripts:
                continue
            if entry.suffix.lower() not in allowed:
                raise ValueError("包内不支持 " + entry.name)
            name = entry.relative_to(dist).as_posix()
            item = ZipInfo(name, (2021, 1, 1, 0, 0, 0))
            item.external_attr = 0o100644 << 16
            archive.writestr(item, entry.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(staged) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError("zip 校验失败 " + bad)
        code = sum(e.compress_size for e in archive.infolist() if Path(e.filename).suffix in {".js",".html",".css"} and Path(e.filename).stem.split("-")[0] not in {"manifest","roads","places","events","touring","fleet","rivers","settlements"})
        if code > 1500000:
            raise ValueError(f"代码超出 1.5 MB：{code}")
        def compressed(prefix):
            return sum(e.compress_size for e in archive.infolist() if e.filename.startswith(prefix))
        if sum(e.compress_size for e in archive.infolist() if e.filename.startswith("js/index-") and e.filename.endswith(".js")) > 490000:
            raise ValueError("入口脚本超出 490 KB")
        if compressed("js/touring-") > 450000 or compressed("js/events-") > 100000:
            raise ValueError("车辆或赛事数据超出预算")
    size = staged.stat().st_size
    with ZipFile(staged) as archive:
        count = sum(1 for e in archive.infolist() if not e.is_dir())
    # 平台限制代码包最多 200 个文件
    if count > 190:
        raise ValueError(f"发行包文件数 {count} 超出 190（平台上限 200，留出余量）")
    if size > 9.5 * 1024 * 1024:
        raise ValueError(f"发行包超出 9.5 MiB：{size} 字节")
    with ZipFile(staged) as archive:
        if archive.read("music/coast.js") != (root/"public/music/coast.js").read_bytes():
            raise ValueError("发行包中的音乐与原文件不一致")
    staged.chmod(0o644)
    staged.replace(target)
    print(f"{target.relative_to(root)}  {size:,} 字节  {count} 个文件")
finally:
    staged.unlink(missing_ok=True)

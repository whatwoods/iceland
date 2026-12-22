// 从小红书同一份产物出 B 站 Toy 包：注入 SDK，脚本以外的资源按内容改名（Toy 按文件名复用线上缓存）。
// pnpm build:bili → dist-bili/、release/iceland-ring-bili.zip。只打包，不上传。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = path.join(import.meta.dirname, '..'), out = path.join(root, 'dist-bili');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'dist'), out, { recursive: true });
fs.rmSync(path.join(out, 'mini_tool.json'), { force: true });
const all = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const files = all(out).filter((f) => !f.endsWith('.DS_Store'));
for (const f of files.filter((f) => /\.(png|webp|jpg)$/.test(f))) {
  const b = fs.readFileSync(f);
  let w = 0, h = 0;
  if (f.endsWith('.png')) [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (Math.max(w, h) >= 10000) throw Error(f + ' 有一边不小于 10000 像素，Toy 不收');
}
const html = path.join(out, 'index.html');
// 数据文件名在运行时拼出来，逐个改名会漏；整个目录带上内容号，一次全换。
const stamp = createHash('sha256');
for (const f of files.sort()) if (f !== html) stamp.update(path.relative(out, f)).update(fs.readFileSync(f));
const dir = 'v' + stamp.digest('hex').slice(0, 10);
fs.mkdirSync(path.join(out, dir));
for (const name of fs.readdirSync(out)) if (name !== dir && name !== 'index.html') fs.renameSync(path.join(out, name), path.join(out, dir, name));
fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/<head>/, '<head><base href="./' + dir + '/"><script src="https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js"></script>'));
const zip = path.join(root, 'release/iceland-ring-bili.zip');
fs.mkdirSync(path.dirname(zip), { recursive: true });
execFileSync('python3', ['-I', '-c', 'import sys,pathlib,zipfile\nr=pathlib.Path(sys.argv[1])\nz=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED,compresslevel=9)\n[z.write(p,p.relative_to(r)) for p in sorted(r.rglob("*")) if p.is_file() and p.name!=".DS_Store"]\nz.close()', out, zip]);
console.log(path.relative(root, zip), fs.statSync(zip).size.toLocaleString(), '字节');

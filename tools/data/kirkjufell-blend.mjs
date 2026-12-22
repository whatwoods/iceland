// 扩大后的局部地形要让路和房屋原地不动：按游戏自己的高程算出它们周围原来的地面。
// 由 kirkjufell-dem.py 调用：node kirkjufell-blend.mjs 西 南 边长 输入.f32 输出.f32
import fs from 'node:fs';
import { world, objects } from '../drive/island.mjs';
const [west, south, size] = process.argv.slice(2, 5).map(Number), [input, output] = process.argv.slice(5);
const dem = new Float32Array(new Uint8Array(fs.readFileSync(input)).buffer);
const { geo, roads, focus } = await world();
await focus(west + size * 5, south + size * 5);
const houses = new Map();
for (let j = 0; j < size; j += 30) for (let i = 0; i < size; i += 30)
  for (const b of objects.nearBuildings(west + i * 10, south + j * 10)) houses.set(b[0] + ',' + b[1], b);
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const out = new Float32Array(dem.length), i0 = 90;
for (let j = 0; j < size; j++)
  for (let i = 0; i < size; i++) {
    const x = west + i * 10, y = south + j * 10, at = j * size + i;
    const now = geo.base(x, y);
    let near = roads.nearest(x, y, 240)?.d ?? 240;
    for (const b of houses.values()) near = Math.min(near, Math.hypot(b[0] - x, b[1] - y) - b[2] / 2);
    // 原来瀑布那一小块按它原先的边缘淡出合成，路边的水道和落点与改前一致。
    const edge = Math.min(i - i0, j, i0 + 64 - i, 64 - j);
    const was = edge > 0 ? now + (dem[at] - now) * smooth(0, 6, edge) : now;
    const h = was + (dem[at] - was) * smooth(45, 220, near);
    out[at] = h;
  }
fs.writeFileSync(output, new Uint8Array(out.buffer));
console.log('房屋', houses.size);
process.exit(0);

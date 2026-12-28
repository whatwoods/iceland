import * as T from 'three';
import { hash } from './meadow-plants.js';
import { seeded } from './tree-shapes.js';

// 阿库雷里阶边花圃。地标材质 56 是花土，57–60 是四格花簇，61 是台阶与矮墙。
export const stepStone = 61;

// 到教堂才画，离开随地标释放。白色舌状花、黄花和堇色小花各有疏密和朝向。
export function flowerAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  function oval(x, y, angle, w, h, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let tile = 0; tile < 4; tile++) {
    const r = seeded(20113 + tile * 7183), flowers = [];
    ctx.save();
    ctx.translate((tile % 2) * 256, (tile >> 1) * 256);
    ctx.beginPath();
    ctx.rect(3, 3, 250, 251);
    ctx.clip();
    for (let i = 0; i < 73; i++) {
      const side = r() + r() - 1, x = 128 + side * 98, tx = x + (r() - .5) * 48;
      const bloom = i < [15, 10, 18, 4][tile];
      const h = (bloom ? 145 + 85 * r() : 52 + 112 * r()) * (1 - .48 * side * side);
      ctx.strokeStyle = i < 40 ? '#28371e' : '#53642c';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(x, 254);
      ctx.quadraticCurveTo(x, 254 - h * .72, tx, 254 - h);
      ctx.stroke();
      for (let j = 0; j < 6; j++) {
        const t = (j + r()) / 6, dir = j % 2 ? 1 : -1;
        const c = (i / 73 + r() + t) / 3;
        const color = `rgb(${24 + c * 77},${39 + c * 90},${22 + c * 31})`;
        const u = x + (tx - x) * t * t, v = 254 - t * h * (bloom ? .62 : .94);
        oval(u + dir * 7, v - 7, -dir * (.43 + r() * .82), 9 + 8 * r(), 2 + 4 * r(), color);
      }
      if (bloom) flowers.push([tx, 254 - h, 6 + r() * 9]);
    }
    for (const [x, y, size] of flowers) {
      const petals = tile === 2 ? 5 : tile === 1 ? 7 : 11;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((r() - .5) * 1.5);
      ctx.scale(1, .45 + .55 * r());
      for (let j = 0; j < petals; j++) {
        const a = (j + r() * .18) * Math.PI * 2 / petals;
        const palette = tile === 2 ? ['#7b669e', '#b9a5da'] : tile === 1 ? ['#d58a1e', '#f6c737'] : ['#daced0', '#fffaeb'];
        oval(Math.cos(a) * size * .56, Math.sin(a) * size * .56, a, size * .51, size * 2.1 / petals, palette[+(r() > .36)]);
      }
      oval(0, 0, 0, size * .31, size * .31, tile === 1 ? '#983d13' : '#dda027');
      oval(-.8, -.9, 0, size * .20, size * .18, '#f6d365');
      ctx.restore();
    }
    ctx.restore();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  texture.flipY = false;
  return texture;
}

export function* stairBeds(m, grade, step, fine) {
  const z0 = 15.5 - step * .5;
  for (const side of [-1, 1]) {
    // 连续的土坡在平台旁绕开，内侧贴墙，外侧落到地形上。
    // 长屋墙从 z=56 米处开始，左侧花圃在屋角前一米收边。
    const count = side < 0 ? 37 : 52;
    const rim = Array.from({ length: count + 1 }, (_, i) => {
      const z = z0 + i * step;
      const landing = Math.min(i % 13, 13 - (i % 13));
      const x = side * (4.69 + 1.42 * Math.max(0, 1 - landing * .32) + .07 * hash(i, side, 1));
      const y = grade(0, z) + 1.15 + .08 * hash(i, side, 2);
      return { x, y, z, foot: Math.min(y - .44, grade(x + side * 1.05, z) - .18) };
    });
    function edge(u, v, end = 0) {
      const { x, y, z, foot } = rim[Math.round(v * count)], t = Math.round(5 * u);
      const px = x + side * [-1.12, -.66, -.16, .42, .73, .94][t], pz = z + end * .16;
      const py = end ? grade(px, pz) - .18 : [y - 1.36, y - .11, y, y - .09, y - .10, foot][t];
      return [px, py, pz];
    }
    m.grid(5, count, edge, (u, v) => {
      const shade = .65 + .37 * Math.sin(Math.PI * u) + .22 * hash(Math.round(5 * u), Math.round(count * v), side);
      return [.255 * shade, .307 * shade, .151 * shade];
    }, 56);
    for (const end of [-1, 1]) m.grid(5, 1, (u, v) => edge(u, end > 0 ? 1 : 0, end * v), 0x52534a, 61);
    // 台阶最下一段露出整面花圃挡墙。石块错缝砌到地面以下，上口收在灯柱的压顶旁。
    const end = rim[count], inner = end.x - side * 1.03, outer = end.x + side * .92;
    const bottom = Math.min(grade(inner, end.z), grade(outer, end.z)) - .19;
    const cap = end.y - .11;
    const courses = Math.max(1, Math.ceil((cap - bottom) / .31)), height = (cap - bottom) / courses;
    const across = t => inner + (outer - inner) * t;
    // 灰缝落在整块背墙上。砌块只露正面，不让每道横缝都积上一条白雪。
    m.barrier([across(.08), bottom, end.z + .094], [across(.92), bottom, end.z + .094],
      0, cap + .135 - bottom, 'concrete', .16);
    m.box(across(.5), bottom, end.z + .094, 1.95, cap - bottom, .208, 0x565650, stepStone);
    for (let row = 0; row < courses; row++) {
      const cuts = row % 2 ? [0, .19, .54, .83, 1] : [0, .34, .68, 1];
      for (let k = 1; k < cuts.length; k++) {
        const tint = [0xb1afa6, 0xa4a59c, 0x979890, 0xaaa79d][(row * 3 + k) % 4];
        const a = cuts[k - 1] + .005, b = cuts[k] - .005;
        m.grid(1, 1, (u, v) =>
          [across(a + (b - a) * u), bottom + height * row + (height - .020) * v, end.z + .205], tint, stepStone);
      }
    }
    for (let k = 0; k < 3; k++) m.box(across((k + .5) / 3), cap, end.z + .094, .631, .135, .34, 0xcac8c0, stepStone);
    for (let i = 0; i < count; i++) {
      if (i % 13 === 0) yield;
      const a = rim[i], b = rim[i + 1], patch = hash(Math.floor(i / 4), side, 473);
      const n = fine ? 4 : 2;
      for (let j = 0; j < n; j++) {
        const r = (k) => hash(i * 8 + j, side, k);
        const t = (j + r(4)) / n, across = (r(5) - .5) * 1.15;
        const cx = a.x + t * (b.x - a.x) + across, cz = a.z + t * step;
        const base = a.y + t * (b.y - a.y) - .06 - .35 * across * across;
        const kind = 57 + (r(6) < .24 ? 3 : Math.floor(3 * patch));
        const tall = .36 + .25 * r(7), wide = .68 + .41 * r(8);
        for (let k = 0; k < (fine ? 2 : 1); k++) {
          const az = r(9) * Math.PI + k * 1.45, dx = Math.cos(az), dz = Math.sin(az);
          const lean = k ? .32 : -.07;
          m.grid(1, 1, (u, v) => {
            const s = (u - .5) * wide;
            return [cx + dx * s + dz * lean * v, base + v * tall * (k ? .72 : 1), cz + dz * s - dx * lean * v];
          }, k ? 0xcbd6c3 : 0xffffff, k && r(10) < .62 ? 60 : kind);
        }
      }
    }
  }
}

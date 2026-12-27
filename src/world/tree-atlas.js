import * as T from 'three';
import { atlasRows, seeded, frondPoint } from './tree-shapes.js';

const tile = 256,
  panels = 4;
const twigBark = ['#8b8477', '#726d5e', '#696457'];
function line(ctx, x, y, endX, endY, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
}

// 同一枝梢先画木质部分，随后画夏叶。冬季取下一行的同一投影。
function broadSpray(ctx, variant, winter) {
  const random = seeded(3617 + variant * 137),
    leaves = [],
    twigs = [];
  function leaf(x, y, angle, len, value) {
    const dx = Math.cos(angle) * len,
      dy = Math.sin(angle) * len;
    const width = len * (0.32 + random() * 0.1);
    const nx = -Math.sin(angle) * width,
      ny = Math.cos(angle) * width;
    const k = Math.min(1, 0.80 * value + 0.24 * random());
    leaves.push([x, y, dx, dy, nx, ny, k]);
  }
  function shoot(x, y, angle, len, width, depth) {
    const dx = Math.cos(angle) * len,
      dy = Math.sin(angle) * len;
    twigs.push([x, y, x + dx, y + dy, width, twigBark[depth]]);
    if (depth < 2) {
      const steps = depth ? 6 : 8;
      for (let i = 1; i <= steps; i++) {
        const t = (i - 0.27 + random() * 0.2) / steps;
        const side = i % 2 ? 1 : -1;
        const open = depth ? 0.68 : 0.85;
        shoot(
          x + dx * t,
          y + dy * t,
          angle + side * (open + random() * 0.52),
          len * (depth ? 0.36 : 0.45) * (1.27 - 0.61 * t),
          depth ? 0.77 : 1.35,
          depth + 1,
        );
      }
    }
    if (depth > 0) {
      const n = depth === 2 ? 6 : 7;
      for (let i = 1; i <= n; i++) {
        const t = (i - 0.3 + random() * 0.2) / n,
          side = i % 2 ? 1 : -1;
        leaf(
          x + dx * t,
          y + dy * t,
          angle + side * (0.26 + random() * 1.45),
          4.2 + random() * 4.2,
          0.1 + 0.62 * (1 - (y + dy * t) / tile) + 0.34 * random() ** 1.6,
        );
      }
    }
  }
  const rootX = tile * 0.5,
    rootY = tile * 0.946;
  const spine = -Math.PI * 0.5 + (variant === 0 ? 0.14 : -0.19),
    long = tile * 0.86;
  shoot(rootX, rootY, spine, long, 2.35, 0);
  for (const [t, spread, len] of [
    [0.19, -0.88, 0.49],
    [0.44, 0.82, 0.39],
  ]) {
    const bx = rootX + Math.cos(spine) * long * t,
      by = rootY + Math.sin(spine) * long * t;
    shoot(bx, by, spine + spread * (variant ? 1 : -1), len * tile, 1.58, 0);
  }
  let half = 0,
    top = tile;
  for (const [x, y, dx, dy, nx, ny] of leaves) {
    half = Math.max(half, Math.abs(x - tile * 0.5) + Math.abs(dx) + Math.abs(nx));
    top = Math.min(top, y + Math.min(0, dy) - Math.abs(ny));
  }
  ctx.translate(tile * 0.5, tile * 0.982);
  ctx.scale((tile * 0.5 - 4) / half, (tile * 0.946 - 4) / (tile * 0.946 - top));
  ctx.translate(-tile * 0.5, -tile * 0.946);
  for (const stroke of twigs) {
    const [x, y, u, v, width] = stroke;
    line(ctx, x, y, u, v, winter ? width * 1.17 : width, stroke[5]);
    // 霜只积在横枝上缘，细梢留几粒赭色芽，不能把冬树刷成整片白色。
    if (!winter) continue;
    if (Math.abs(x - u) > Math.abs(y - v) && width > 1)
      line(ctx, x, y - width * .4, u, v - width * .4, width * .52, '#c0c0b1');
    if (width < 1 && random() < .25)
      line(ctx, u, v, u + .13 * (u - x), v + .13 * (v - y), 1.5, '#776044');
  }
  if (winter) return;
  leaves.sort((a, b) => a[6] - b[6]);
  for (const [x, y, dx, dy, nx, ny, k] of leaves) {
    ctx.fillStyle =
      'rgb(' + Math.round(39 + 91 * k) + ',' + Math.round(59 + 102 * k) + ',' + Math.round(36 + 36 * k) + ')';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + 0.17 * dx + nx,
      y + 0.17 * dy + ny,
      x + 0.6 * dx + nx,
      y + 0.6 * dy + ny,
      x + dx,
      y + dy,
    );
    ctx.bezierCurveTo(x + 0.68 * dx - nx, y + 0.68 * dy - ny, x + 0.08 * dx - nx, y + 0.08 * dy - ny, x, y);
    ctx.fill();
    ctx.fillStyle = k > 0.52 ? 'rgba(176,185,117,.16)' : 'rgba(41,60,36,.20)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 0.48 * dx + nx, y + 0.48 * dy + ny, x + dx, y + dy);
    ctx.closePath();
    ctx.fill();
    if (k > 0.62) line(ctx, x, y, x + dx * 0.73, y + dy * 0.73, 0.43, 'rgba(191,186,111,.30)');
  }
}

function needleSpray(ctx, variant) {
  const random = seeded(6523 + variant * 209);
  function plume(x, y, angle, len, thickness, sideBranch) {
    const dx = Math.cos(angle) * len,
      dy = Math.sin(angle) * len;
    line(ctx, x, y, x + dx, y + dy, thickness, sideBranch ? '#495445' : '#655d4a');
    const n = Math.ceil(len / (sideBranch ? 2.1 : 2.8));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      for (const side of [-1, 1]) {
        const az = angle + side * (0.47 + random() * 0.45);
        const reach = (sideBranch ? 3.6 : 5.4) * (1.35 - 0.57 * t) * (0.8 + random() * 0.68);
        const k = random() * 0.39 + t * 0.39 + (i > n - 3 ? 0.22 : 0);
        const color =
          'rgb(' +
          Math.round(57 + 94 * k) +
          ',' +
          Math.round(77 + 88 * k) +
          ',' +
          Math.round(54 + 76 * k) +
          ')';
        line(
          ctx,
          x + dx * t,
          y + dy * t,
          x + dx * t + reach * Math.cos(az),
          y + dy * t + reach * Math.sin(az),
          0.98 + random() * 0.56,
          color,
        );
      }
    }
  }
  const x = tile * 0.5,
    y = tile * 0.94,
    len = tile * 0.84,
    a = -Math.PI / 2 + (variant - 0.5) * 0.14,
    dx = Math.cos(a) * len,
    dy = Math.sin(a) * len;
  for (let i = 1; i <= 9; i++) {
    const t = (i - 0.4) / 9;
    for (const side of [-1, 1]) {
      if (i > 1 && random() < 0.14) continue;
      const az = a + side * (0.65 + random() * 0.45),
        reach = (0.51 - 0.36 * t) * len * (0.88 + random() * 0.22);
      const xx = x + dx * t,
        yy = y + dy * t + (random() - 0.5) * 7;
      for (let j = 1; j <= 4; j++) {
        const u = j / 4,
          sub = (0.32 - 0.16 * u) * reach;
        plume(
          xx + Math.cos(az) * reach * u,
          yy + Math.sin(az) * reach * u,
          az - side * (0.58 + random() * 0.18),
          sub,
          1.1,
          true,
        );
      }
      plume(xx, yy, az, reach, 1.72, false);
    }
  }
  plume(x, y, a, len, 2.5, false);
}

function paintBark(ctx, conifer) {
  const random = seeded(conifer ? 90889 : 1709);
  ctx.fillStyle = conifer ? '#696258' : '#bcbdb0';
  ctx.fillRect(0, 0, tile, tile);
  for (let i = 0; i < 430; i++) {
    const x = random() * tile,
      y = random() * tile,
      s = random();
    ctx.fillStyle = s < 0.48 ? 'rgba(52,48,43,.55)' : 'rgba(217,211,183,.36)';
    const w = conifer ? 0.65 + random() * 2 : 2 + random() ** 2 * 18,
      h = conifer ? 3 + random() ** 2 * 29 : 0.65 + random() ** 2 * 2.3;
    ctx.fillRect(x, y, w, h);
  }
}

function paintProfile(ctx, model, source, shade, angle, winter) {
  const { w, h } = model.scale,
    [ox, oy, oz] = model.origin || [0, -.5, 0],
    cs = Math.cos(angle),
    sn = Math.sin(angle),
    parts = [];
  function project(p) {
    return [
      (0.5 + ((cs * (p[0] - ox) - sn * (p[2] - oz)) * w) / 1.1) * tile,
      (1 - ((p[1] - oy) * h + 0.02) / 1.04) * tile,
    ];
  }
  const distance = (p) => p[0] * sn + p[2] * cs;
  for (const s of model.stems)
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1],
        b = s.points[i];
      parts.push({ a, b, r: (s.radii[i - 1] + s.radii[i]) / 2, depth: (distance(a) + distance(b)) * 0.5 });
    }
  for (const f of model.sprays) parts.push({ f, depth: distance(frondPoint(f, 0, 0.52)) });
  parts.sort((a, b) => a.depth - b.depth);
  for (const part of parts) {
    if (!part.f) {
      const a = project(part.a),
        b = project(part.b),
        thick = Math.max(0.62, (2 * part.r * tile * w) / 1.1);
      line(ctx, ...a, ...b, thick, model.tree === 2 ? '#635f54' : model.tree === 1 ? '#99968a' : '#877e6d');
      continue;
    }
    const f = part.f;
    const left = project(frondPoint(f, -1, 0)),
      right = project(frondPoint(f, 1, 0)),
      tip = project(frondPoint(f, -1, 1));
    const patch = f.patch + (winter ? 4 : 0),
      yy = Math.floor(patch / panels) * tile,
      xx = (patch % panels) * tile;
    ctx.save();
    ctx.transform(
      (right[0] - left[0]) / tile,
      (right[1] - left[1]) / tile,
      (left[0] - tip[0]) / tile,
      (left[1] - tip[1]) / tile,
      tip[0],
      tip[1],
    );
    const lit =
      f.root[1] * 0.8 + Math.cos(f.az - angle + 0.66) * 0.46 + part.depth * 0.67 + (f.light - 0.9) * 0.55;
    ctx.drawImage(lit < -0.15 ? shade : source, xx, yy, tile, tile, 0, 0, tile, tile);
    ctx.restore();
  }
}

function* paintAtlas(models, texture) {
  const canvas = document.createElement('canvas');
  canvas.width = panels * tile;
  canvas.height = atlasRows * tile;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = ctx.createImageData(canvas.width, canvas.height), data = pixels.data;
  function patch(slot, paint) {
    const x = slot % panels * tile, y = Math.floor(slot / panels) * tile;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(2, 2, tile - 4, tile - 4);
    ctx.clip();
    ctx.lineCap = 'round';
    paint();
    ctx.restore();
    // 部分 WebView 会将绘制延迟到读回时才执行。逐格取回，避免最后一起画完所有树冠。
    if (slot < 8) return;
    const rgba = ctx.getImageData(x, y, tile, tile).data;
    for (let i = 0; i < tile; i++)
      data.set(rgba.subarray(i * tile * 4, (i + 1) * tile * 4), ((y + i) * pixels.width + x) * 4);
  }
  for (let i = 0; i < 2; i++) {
    patch(i, () => broadSpray(ctx, i, false));
    yield;
    patch(i + 4, () => broadSpray(ctx, i, true));
    yield;
    patch(i + 2, () => needleSpray(ctx, i));
    yield;
    patch(i + 6, () => paintBark(ctx, i === 1));
    yield;
  }
  // 烘入冠形只读上方的枝梢。独立画布避免 drawImage 自拷贝时复制整张目标纹理。
  const source = document.createElement('canvas');
  source.width = canvas.width;
  source.height = 2 * tile;
  source
    .getContext('2d')
    .drawImage(canvas, 0, 0, source.width, source.height, 0, 0, source.width, source.height);
  yield;
  const shade = document.createElement('canvas');
  shade.width = source.width;
  shade.height = source.height;
  const sh = shade.getContext('2d');
  sh.drawImage(source, 0, 0);
  sh.globalCompositeOperation = 'source-atop';
  sh.fillStyle = 'rgba(16,28,24,.50)';
  sh.fillRect(0, 0, shade.width, shade.height);
  yield;
  for (const m of models) {
    patch(8 + m.tree, () => paintProfile(ctx, m, source, shade, 0.33, false));
    yield;
    if (m.tree < 2) patch(12 + m.tree, () => paintProfile(ctx, m, source, shade, 0.33, true));
    else patch(11, () => paintProfile(ctx, m, source, shade, 1.88, false));
    yield;
    for (const [j, crown] of m.crowns.entries()) {
      patch(14 + 2 * j, () => paintProfile(ctx, crown, source, shade, crown.angle, false));
      yield;
      patch(15 + 2 * j, () => paintProfile(ctx, crown, source, shade, crown.angle, true));
      yield;
    }
  }
  // 枝梢和树皮留到所有冠形都画完再读，避免提前读回改变半透明像素的合成结果。
  data.set(ctx.getImageData(0, 0, canvas.width, tile * 2).data);
  canvas.width = source.width = shade.width = 1;
  // 透明处填上本格的平均色，缩小后的叶缘不发黑。
  const words = new Uint32Array(data.buffer);
  for (let slot = 0; slot < panels * atlasRows; slot++) {
    yield;
    const from = (slot % panels) * tile + Math.floor(slot / panels) * tile * pixels.width, sum = [0, 0, 0, 1];
    for (let y = 0; y < tile; y += 3)
      for (let x = 0; x < tile; x += 3) {
        const i = 4 * (from + y * pixels.width + x), a = data[i + 3];
        for (let k = 0; k < 3; k++) sum[k] += data[i + k] * a;
        sum[3] += a;
      }
    const mean = (sum[0] / sum[3]) | ((sum[1] / sum[3]) << 8) | ((sum[2] / sum[3]) << 16);
    for (let y = 0; y < tile; y++)
      for (let x = 0, i = from + y * pixels.width; x < tile; x++, i++)
        if (words[i] >>> 24 < 40) words[i] = (words[i] & 0xff000000) | mean;
  }
  texture.image = pixels;
  texture.needsUpdate = true;
}

// 叶片和阴影共用一个纹理句柄。每画完一整格再交还主线程，避免打断同一格的半透明混合。
// 初始地形队列在第一帧前清空，以后进树林、切季节都只换取样位置。
export function treeAtlas(models, jobs) {
  const texture = new T.Texture();
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 2;
  const painting = paintAtlas(models, texture);
  if (jobs) jobs.add(painting, 1, 'treeAtlas');
  else for (const _ of painting);
  return texture;
}

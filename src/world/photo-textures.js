import * as T from 'three';
import { turfSwatch } from './turf.js';
import { waveSwatch } from './water-surface.js';
import { hillsideSwatch } from './mountain-light.js';

function image(name) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // 先在后台解码，免得第一次画到画布时在主线程同步解码（大图一张就要几十毫秒）
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img));
    img.onerror = () => reject(Error('无法读取纹理 ' + name));
    img.src = './tex/' + name + '.webp';
  });
}

// 图集 3×4 格，中性色的放在一起，压缩时相邻格的颜色不会渗过来。每格：颜色层、应答层、起伏、粗糙度、实测高度所在的格。
// 颜色第 4 层是 hero-cliff 的玄武岩崖，10 是水沫，12 是草叶；应答第 4、9、10 层是柏油、路基、碎石。
const cells = [
  [0, 0, 4.3, .75], [3, 3, 3, .84], [5, 5, 3.1, .77],
  [6, 6, 2.9, .63], [8, 8, 2.4, .32], [7, 7, 1.4, .73],
  [2, 2, 3.6, .69], [1, 1, 2.2, .55], [11, 4, 1.5, .80, 0],
  [13, 9, 1.9, .86, 1], [14, 10, 2.8, .84, 2], [9, -1, 0, 0, 3],
];

function layered(canvas, size, layers, anisotropy) {
  // WebGL2 按层从纵向画布上传，避免在驾驶堆上保留两份 RGBA 数组。
  const map = new T.DataArrayTexture(canvas, size, size, layers);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;
  return map;
}
function sheet(size, layers) {
  // 用 CPU 画布：上传成纹理时不必从 GPU 回读整张画布
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size * layers;
  return [canvas, canvas.getContext('2d', { willReadFrequently: true })];
}

// 颜色的 A 存高度，应答存法线、粗糙度和缝里的遮蔽。扫描材质用实测位移，其余从亮度估。
async function groundMaps(size, preview) {
  const tail = preview ? '-preview' : '';
  const [img, scans, cliff, shore] = await Promise.all(['ground' + tail, 'response' + tail, 'hero-cliff', 'hero-water-metal'].map(image));
  const [canvas, ctx] = sheet(size, 15), [answer, out] = sheet(size, 14);
  const cell = img.width / 3, half = scans.width / 2, n = size * size, mask = size - 1;
  const height = new Float32Array(n), scale = size / 512;
  ctx.drawImage(cliff, 0, 4 * size, size, size);
  ctx.drawImage(shore, 256, 256, 256, 256, 0, 10 * size, size, size);
  if (!preview && size >= 256) ctx.drawImage(turfSwatch(), 0, 12 * size, size, size);
  else {
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 12 * size, size, size);
  }
  for (let i = 0; i < 12; i++) {
    if (!preview) await new Promise(requestAnimationFrame);
    const [layer, answerLayer, bumpiness, dull, scan = -1] = cells[i], y0 = layer * size;
    if (scan >= 0) ctx.drawImage(scans, (scan % 2) * half, (scan >> 1) * half, half, half, 0, y0, size, size);
    const h = scan >= 0 && ctx.getImageData(0, y0, size, size).data;
    ctx.drawImage(img, (i % 3) * cell, Math.floor(i / 3) * cell, cell, cell, 0, y0, size, size);
    const face = ctx.getImageData(0, y0, size, size), rgb = face.data;
    if (h) for (let k = 0; k < n; k++) height[k] = h[k * 4] / 255;
    else {
      let sum = 0, square = 0;
      for (let k = 0; k < n; k++) {
        const l = height[k] = (rgb[k * 4] * .3 + rgb[k * 4 + 1] * .59 + rgb[k * 4 + 2] * .11) / 255;
        sum += l; square += l * l;
      }
      const mean = sum / n, spread = 1 / Math.max(.05, 4.1 * Math.sqrt(square / n - mean * mean));
      for (let k = 0; k < n; k++) height[k] = Math.min(1, Math.max(0, (height[k] - mean) * spread + .5));
    }
    for (let k = 0; k < n; k++) rgb[k * 4 + 3] = 128 + 127 * height[k];
    ctx.putImageData(face, 0, y0);
    if (answerLayer < 0) continue;
    const bump = out.createImageData(size, size), to = bump.data, strength = bumpiness * scale * .25;
    for (let y = 0; y < size; y++) {
      const up = ((y - 1) & mask) * size, row = y * size, down = ((y + 1) & mask) * size;
      for (let x = 0; x < size; x++) {
        const l = (x - 1) & mask, r = (x + 1) & mask, k = (row + x) * 4;
        const a = height[up + l], b = height[up + x], c = height[up + r], d = height[row + l], e = height[row + r],
          f = height[down + l], g = height[down + x], m = height[down + r], own = height[row + x];
        const dx = (c + 2 * e + m - a - 2 * d - f) * strength, dy = (f + 2 * g + m - a - 2 * b - c) * strength;
        const s = 120 / Math.sqrt(1 + dx * dx + dy * dy);
        const hollow = Math.max(0, (a + b + c + d + e + f + g + m) * .125 - own);
        to[k] = 128 - dx * s;
        to[k + 1] = 128 - dy * s;
        to[k + 2] = 255 * dull + 38 * (own - .5);
        to[k + 3] = 255 * Math.max(.53, Math.min(1, .80 + .30 * own - 1.1 * hollow));
      }
    }
    out.putImageData(bump, 0, answerLayer * size);
  }
  // 11、12 是岩阶坡和冲沟坡的起伏（mountain-light.js），13 是水面波纹。
  out.drawImage(waveSwatch(Math.min(256, size)), 0, 13 * size, size, size);
  if (preview) {
    out.fillStyle = 'rgb(128,128,0)';
    out.fillRect(0, 11 * size, size, 2 * size);
  } else hillsideSwatch(await image('hillside')).forEach((face, i) => out.drawImage(face, 0, (11 + i) * size, size, size));
  return [layered(canvas, size, 15, size >= 256 ? 6 : 1), layered(answer, size, 14, size >= 256 ? 2 : 1)];
}

async function picture(name, flipY, wrap, size) {
  let source;
  if (name.startsWith('cloud')) {
    const [weather, dusk] = await Promise.all([image(name), image(name.replace('cloud','dusk'))]);
    source = document.createElement('canvas');
    source.width = size || weather.width;
    source.height = source.width * (weather.height / weather.width + .25);
    const ctx = source.getContext('2d', { willReadFrequently: true });
    const row = source.width / 4;
    ctx.drawImage(dusk, 0, 0, source.width, row);
    ctx.drawImage(weather, 0, row, source.width, source.height-row);
  } else source = await image(name);
  if (size && source.width !== size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, size, size);
    source = canvas;
  }
  const t = new T.Texture(source);
  t.flipY = flipY;
  if (wrap) t.wrapS = T.RepeatWrapping;
  if (name.startsWith('lichen')) t.wrapT = T.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export async function photoTextures() {
  const photos = [
    ['cloudPhoto', 'cloud', true, true],
    ['islandPhoto', 'island-color', false, false],
    ['lichenPhoto', 'lichen', true, true],
    ['cabinPhoto', 'cabin-lamps', true, false],
  ];
  const previews = await Promise.all(
    photos.map(([, name, flip, wrap]) => picture(name + '-preview', flip, wrap)),
  );
  const [[ground, response], ao] = await Promise.all([
    groundMaps(32, true),
    picture('horizon-ao', false, false),
  ]);
  const u = { photoGround: { value: ground }, photoResponse: { value: response }, terrainAO: { value: ao } };
  photos.forEach(([key], i) => {
    u[key] = { value: previews[i] };
  });
  let sequence = 0,
    requested;
  async function change(profile) {
    if (requested === profile) return;
    requested = profile;
    const id = ++sequence;
    const size = { high: 512, mid: 256, low: 128 }[profile];
    const [maps, images] = await Promise.all([
      groundMaps(size, false),
      profile === 'low'
        ? previews
        : Promise.all(photos.map(([, name, flip, wrap]) =>
            picture(name, flip, wrap, profile === 'mid' && (name === 'island-color' || name === 'cloud') ? 1024 : 0))),
    ]);
    const slots = ['photoGround', 'photoResponse', ...photos.map(([key]) => key)];
    const textures = [...maps, ...images];
    // 每帧只换一张，把几张大图的上传分摊到不同帧
    for (let i = 0; i < textures.length; i++) {
      if (i) await new Promise(requestAnimationFrame);
      const texture = textures[i], uniform = u[slots[i]];
      const previous = id === sequence ? uniform.value : texture;
      if (!previews.includes(previous)) previous.dispose();
      if (id === sequence) uniform.value = texture;
    }
  }
  return { u, change };
}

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

async function arrayMap(name, size, preview) {
  const ground = name === 'ground';
  const [img, cliff, shore, asphalt] = await Promise.all([
    image(name + (preview ? '-preview' : '')),
    ground && image('hero-cliff'),
    ground && image('hero-water-metal'),
    ground && image('asphalt'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  const layers = ground ? 13 : 14;
  canvas.height = size * layers;
  // 用 CPU 画布：上传成纹理时不必从 GPU 回读整张画布
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cell = img.width / 3;
  for (let i = 0; i < 9; i++) {
    if (!preview) await new Promise(requestAnimationFrame);
    ctx.drawImage(img, (i % 3) * cell, Math.floor(i / 3) * cell, cell, cell, 0, i * size, size, size);
  }
  if (ground) {
    ctx.drawImage(cliff, 0, 4 * size, size, size);
    ctx.drawImage(asphalt, 0, 11 * size, size, size);
    if (!preview && size >= 256) ctx.drawImage(turfSwatch(), 0, 12 * size, size, size);
    else {
      ctx.fillStyle = 'rgb(128,128,128)';
      ctx.fillRect(0, 12 * size, size, size);
    }
    for (let i = 0; i < 2; i++)
      ctx.drawImage(shore, i * 256, 256, 256, 256, 0, (9 + i) * size, size, size);
  }
  if (!ground) {
    // 9、10 留给路基和碎石，11、12 是岩阶坡和冲沟坡的起伏（mountain-light.js），13 是水面波纹。
    ctx.drawImage(waveSwatch(Math.min(256, size)), 0, 13 * size, size, size);
    if (preview) {
      ctx.fillStyle = 'rgb(128,128,0)';
      ctx.fillRect(0, 11 * size, size, 2 * size);
    } else hillsideSwatch(await image('hillside')).forEach((face, i) => ctx.drawImage(face, 0, (11 + i) * size, size, size));
  }
  // WebGL2 按层从纵向画布上传，避免在驾驶堆上保留两份 RGBA 数组。
  const map = new T.DataArrayTexture(canvas, size, size, layers);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = name === 'ground' && size >= 256 ? 6 : 1;
  map.needsUpdate = true;
  return map;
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
  const [ground, response, ao] = await Promise.all([
    arrayMap('ground', 32, true),
    arrayMap('response', 32, true),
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
      Promise.all(['ground', 'response'].map((name) => arrayMap(name, size, false))),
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

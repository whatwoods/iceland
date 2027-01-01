import * as T from 'three';
import { turfSwatch } from './turf.js';
import { foamLayer, foamSwatch, waveLayer, waveSwatch } from './water-surface.js';
import { braidLayer, braidSwatch } from './braids.js';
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

// 直接解码为可裁切的位图，避免每次 drawImage 重新展开整张源图。
async function bitmap(name, resize) {
  if (typeof createImageBitmap !== 'function') return image(name);
  const response = await fetch('./tex/' + name + '.webp');
  if (!response.ok) throw Error('无法读取纹理 ' + name);
  return createImageBitmap(await response.blob(), resize ? { resizeWidth: resize, resizeHeight: resize } : {});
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

// 15–20 依次为草、苔、碎石、玄武岩、黑沙、山地草甸。每行是颜色、位移、GL 法线、AO/粗糙度。
// 应答第 21 层供近坡投影，RG 为苔的法线，B 为苔垫起伏，A 为砾石明暗。
function* scanLayers(img, size, ctx, out) {
  const [, temp] = sheet(size, 4);
  const means = [88,155,109,143,127,137], spread = [17,40,20,49,5,33];
  let slope;
  for (let i=0; i<6; i++) {
    for (let j=0; j<4; j++) {
      yield;
      temp.drawImage(img,j*512,i*512,512,512,0,j*size,size,size);
    }
    const plane = j => temp.getImageData(0,j*size,size,size);
    const color = plane(0), height = plane(1).data;
    yield;
    const normal = plane(2), arm = plane(3).data;
    for (let k=0; k<color.data.length; k+=4) {
      if (k % 16384 === 0) yield;
      // 画布预乘会丢掉低 alpha 处的颜色，位移和遮蔽都用上半段。
      color.data[k+3] = Math.max(128,192+27*(height[k]-means[i])/spread[i]);
      normal.data[k+1] = 255-normal.data[k+1];
      normal.data[k+2] = arm[k+1];
      normal.data[k+3] = 128+(arm[k]>>1);
    }
    ctx.putImageData(color,0,(15+i)*size);
    out.putImageData(normal,0,(15+i)*size);
    // 坡面要沿三个方向投影。把苔的法线、苔垫高低和砾石亮度打包，逐面只读一次。
    if (i===1) {
      slope = normal;
      for (let k=0; k<color.data.length; k+=4) {
        if (k % 16384 === 0) yield;
        slope.data[k+2] = color.data[k+3] + .52*(color.data[k+1]-107);
      }
    } else if (i===2) {
      // 以纹理对角线为轴转采碎石，两轴跨边仍回到同一像素。
      const rocks = color.data, mask = size-1;
      for (let y=0; y<size; y++) {
        if (y % 8 === 0) yield;
        for (let x=0; x<size; x++) {
          const k=4*(((x+y)&mask)*size+((x-y)&mask));
          const grain=.28*rocks[k]+.58*rocks[k+1]+.14*rocks[k+2]-74;
          slope.data[(y*size+x)*4+3] = 192+.8*grain+.36*(rocks[k+3]-192);
        }
      }
      out.putImageData(slope,0,21*size);
    }
  }
}

// 颜色的 A 存高度，应答存法线、粗糙度和缝里的遮蔽。扫描材质用实测位移，其余从亮度估。
async function groundMaps(jobs, size, preview) {
  const tail = preview ? '-preview' : '';
  const images = await Promise.all([
    bitmap('ground' + tail), bitmap('response' + tail), bitmap('hero-cliff', preview && size), !preview && bitmap('strata'),
    !preview && bitmap('hillside'),
  ]);
  try {
    return await jobs.add(paintGround(size, preview, images), 0, 'atlas');
  } finally {
    for (const source of images) source.close?.();
  }
}

function* paintGround(size, preview, [img, scans, cliff, strata, hillside]) {
  const layers = 21;
  const [canvas, ctx] = sheet(size, layers), [answer, out] = sheet(size, layers+1);
  const cell = img.width / 3, half = scans.width / 2, n = size * size, mask = size - 1;
  const height = new Float32Array(n), scale = size / 512;
  yield;
  ctx.drawImage(cliff, 0, 4 * size, size, size);
  if (preview) {
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, foamLayer * size, size, size);
  } else {
    yield;
    ctx.drawImage(yield* foamSwatch(Math.min(256, size)), 0, foamLayer * size, size, size);
  }
  if (!preview) ctx.drawImage(yield* turfSwatch(), 0, 12 * size, size, size);
  else {
    ctx.fillStyle = 'rgb(128,128,128)';
    ctx.fillRect(0, 12 * size, size, size);
  }
  for (let i = 0; i < 12; i++) {
    yield;
    const [layer, answerLayer, bumpiness, dull, scan = -1] = cells[i], y0 = layer * size;
    if (scan >= 0) ctx.drawImage(scans, (scan % 2) * half, (scan >> 1) * half, half, half, 0, y0, size, size);
    const h = scan >= 0 && ctx.getImageData(0, y0, size, size).data;
    ctx.drawImage(img, (i % 3) * cell, Math.floor(i / 3) * cell, cell, cell, 0, y0, size, size);
    yield;
    const face = ctx.getImageData(0, y0, size, size), rgb = face.data;
    if (h) {
      for (let k = 0; k < n; k++) {
        if (k % 8192 === 0) yield;
        height[k] = h[k * 4] / 255;
      }
    } else {
      let sum = 0, square = 0;
      for (let k = 0; k < n; k++) {
        if (k % 8192 === 0) yield;
        const l = height[k] = (rgb[k * 4] * .3 + rgb[k * 4 + 1] * .59 + rgb[k * 4 + 2] * .11) / 255;
        sum += l; square += l * l;
      }
      const mean = sum / n, spread = 1 / Math.max(.05, 4.1 * Math.sqrt(square / n - mean * mean));
      for (let k = 0; k < n; k++) {
        if (k % 8192 === 0) yield;
        height[k] = Math.min(1, Math.max(0, (height[k] - mean) * spread + .5));
      }
    }
    for (let k = 0; k < n; k++) {
      if (k % 8192 === 0) yield;
      rgb[k * 4 + 3] = 128 + 127 * height[k];
    }
    ctx.putImageData(face, 0, y0);
    if (answerLayer < 0) continue;
    const bump = out.createImageData(size, size), to = bump.data, strength = bumpiness * scale * .25;
    for (let y = 0; y < size; y++) {
      if (y % 4 === 0) yield;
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
  // 11、12 是岩阶坡和冲沟坡的起伏（mountain-light.js），13 是水面波纹，14 是辫状河的水道（braids.js）。
  yield;
  out.drawImage(yield* waveSwatch(Math.min(256, size)), 0, waveLayer * size, size, size);
  if (preview) {
    out.fillStyle = 'rgb(128,128,0)';
    out.fillRect(0, 11 * size, size, 2 * size);
    out.fillStyle = 'rgba(128,128,192,.75)';
    out.fillRect(0, 21 * size, size, size);
    out.fillStyle = 'rgb(0,255,0)';
    out.fillRect(0, braidLayer * size, size, size);
  } else {
    yield;
    out.imageSmoothingQuality = 'high';
    out.drawImage(yield* braidSwatch(), 0, braidLayer * size, size, size);
    const slopes = yield* hillsideSwatch(hillside);
    for (const [i, face] of slopes.entries()) {
      yield;
      out.drawImage(face, 0, (11 + i) * size, size, size);
    }
  }
  if (strata) yield* scanLayers(strata, size, ctx, out);
  else {
    // 首屏时，扫描图还没到，用对应地貌的小图占位。
    [3, 0, 2, 8, 1, 3].forEach((layer, i) => {
      for (const c of [ctx, out])
        c.drawImage(c.canvas, 0, layer*size, size, size, 0, (15+i)*size, size, size);
    });
  }
  return [layered(canvas, size, layers, size === 512 ? 6 : size === 128 ? 4 : 1), layered(answer, size, layers+1, size === 512 ? 2 : 1)];
}

// 路面近景单独一叠 1024 的图，只有高画质读；层序：碎石封层颜色和应答，路肩碎石颜色和应答。
// 解码后约 22 MB。其他画质留一张 1 像素的占位。
function placeholder() {
  return layered(Object.assign(document.createElement('canvas'), { width: 1, height: 4 }), 1, 4, 1);
}
function* roadMaps(img) {
  const size = 1024, mask = size - 1;
  const [canvas, ctx] = sheet(size, 4);
  for (let i = 0; i < 2; i++) {
    yield;
    ctx.drawImage(img, size, i * size, size, size, 0, 2 * i * size, size, size);
    yield;
    const h = ctx.getImageData(0, 2 * i * size, size, size).data;
    yield;
    ctx.drawImage(img, 0, i * size, size, size, 0, 2 * i * size, size, size);
    yield;
    const face = ctx.getImageData(0, 2 * i * size, size, size), rgb = face.data;
    for (let k = 3; k < rgb.length; k += 4) {
      if (k % 32768 === 3) yield;
      rgb[k] = 128 + (h[k - 3] >> 1);
    }
    ctx.putImageData(face, 0, 2 * i * size);
    yield;
    const bump = ctx.createImageData(size, size), to = bump.data, strength = i ? 1.2 : 1.5;
    const dull = i ? .86 : .80;
    for (let y = 0; y < size; y++) {
      if (y % 4 === 0) yield;
      const up = ((y - 1) & mask) * size, row = y * size, down = ((y + 1) & mask) * size;
      for (let x = 0; x < size; x++) {
        const l = (x - 1) & mask, r = (x + 1) & mask, k = (row + x) * 4;
        const a = h[(up + l) * 4], b = h[(up + x) * 4], c = h[(up + r) * 4], d = h[(row + l) * 4], e = h[(row + r) * 4],
          f = h[(down + l) * 4], g = h[(down + x) * 4], m = h[(down + r) * 4], own = h[k] / 255;
        const dx = (c + 2 * e + m - a - 2 * d - f) * strength / 255, dy = (f + 2 * g + m - a - 2 * b - c) * strength / 255;
        const s = 120 / Math.sqrt(1 + dx * dx + dy * dy);
        const hollow = Math.max(0, (a + b + c + d + e + f + g + m) / 2040 - own);
        to[k] = 128 - dx * s;
        to[k + 1] = 128 - dy * s;
        to[k + 2] = 255 * dull + 38 * (own - .5);
        to[k + 3] = 255 * Math.max(.53, Math.min(1, .80 + .30 * own - 1.1 * hollow));
      }
    }
    ctx.putImageData(bump, 0, (2 * i + 1) * size);
  }
  return layered(canvas, size, 4, 8);
}

// 一次展开整张云图再交给 WebGL 抽红通道会阻塞提交。按短条缩放并直接保留单通道。
function* unpack(source, size, cloud) {
  const width = size || source.width, height = Math.round(width * source.height / source.width);
  const rows = 16, scale = source.width / width;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = rows;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(width * height * (cloud ? 1 : 4));
  for (let y = 0; y < height; y += rows) {
    yield;
    const count = Math.min(rows, height - y);
    ctx.drawImage(source, 0, y * scale, source.width, count * scale, 0, 0, width, count);
    const pixels = ctx.getImageData(0, 0, width, count).data;
    if (cloud) {
      for (let i = 0; i < width * count; i++) data[y * width + i] = pixels[i * 4];
    } else data.set(pixels, y * width * 4);
  }
  const texture = new T.DataTexture(data, width, height);
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

async function picture(name, flipY, wrap, jobs, size) {
  const cloud = name.startsWith('cloud');
  let t;
  if (jobs) {
    const source = await bitmap(name);
    try {
      t = await jobs.add(unpack(source, size, cloud), 0, 'atlas');
    } finally {
      source.close?.();
    }
  } else t = new T.Texture(await image(name));
  t.flipY = flipY;
  // 云图只有灰度，单通道省显存。天空按像素张角取 mip，水面反射按浪坡大小取 mip。
  if (cloud) t.format = T.RedFormat;
  if (wrap) t.wrapS = T.RepeatWrapping;
  if (name.startsWith('lichen')) t.wrapT = T.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export async function photoTextures(jobs, renderer, nextFrame = requestAnimationFrame) {
  const photos = [
    ['cloudPhoto', 'cloud', false, true],
    ['islandPhoto', 'island-color', false, false],
    ['lichenPhoto', 'lichen', true, true],
    ['cabinPhoto', 'cabin-lamps', true, false],
  ];
  const previews = await Promise.all(
    photos.map(([, name, flip, wrap]) => picture(name + '-preview', flip, wrap)),
  );
  const [[ground, response], ao] = await Promise.all([
    groundMaps(jobs, 32, true),
    picture('horizon-ao', false, false),
  ]);
  const u = { photoGround: { value: ground }, photoResponse: { value: response }, terrainAO: { value: ao },
    roadDetail: { value: placeholder() }, roadHD: { value: 0 } };
  async function detail(profile, id) {
    if (profile !== 'high') {
      if (u.roadHD.value) {
        u.roadDetail.value.dispose();
        u.roadDetail.value = placeholder();
        u.roadHD.value = 0;
      }
    } else if (!u.roadHD.value) {
      const img = await bitmap('road-detail');
      const map = await jobs.add(roadMaps(img), 0, 'atlas').finally(() => img.close?.());
      await new Promise(nextFrame);
      if (id !== sequence || u.roadHD.value) return map.dispose();
      u.roadDetail.value.dispose();
      renderer.initTexture(map);
      u.roadDetail.value = map;
      u.roadHD.value = 1;
    }
  }
  photos.forEach(([key], i) => {
    u[key] = { value: previews[i] };
  });
  let sequence = 0, requested, loaded;
  async function change(profile) {
    if (requested === profile) return;
    requested = profile;
    const id = ++sequence;
    loaded = null;
    const size = { high: 512, mid: 256, low: 128 }[profile];
    const [maps, images] = await Promise.all([
      groundMaps(jobs, size, false),
      profile === 'low'
        ? previews
        : Promise.all(photos.map(([, name, flip, wrap]) =>
            picture(name, flip, wrap, jobs, profile === 'mid' && (name === 'island-color' || name === 'cloud') ? (name === 'cloud' ? 2048 : 1024) : 0))),
    ]);
    const slots = ['photoGround', 'photoResponse', ...photos.map(([key]) => key)];
    const textures = [...maps, ...images];
    // 每帧只换一张，过期任务不再排队。预览图降档时可从原图重新上传。
    for (let i = 0; i < textures.length; i++) {
      const texture = textures[i], uniform = u[slots[i]];
      if (texture === uniform.value) continue;
      await new Promise(nextFrame);
      if (id !== sequence) return;
      renderer.initTexture(texture);
      uniform.value.dispose();
      uniform.value = texture;
    }
    // 路面近景图放在最后，没到之前用共用图集。
    if (id !== sequence) return;
    await detail(profile, id);
    if (id === sequence) loaded = profile;
  }
  return { u, get loaded() { return loaded; }, change: async profile => {
    try { await change(profile); }
    catch (err) {
      if (requested === profile) requested = undefined;
      throw err;
    }
  } };
}

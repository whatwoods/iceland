// node tools/lighting-check.mjs             按五分钟扫描四季七种天气、天空表、显示曲线
// node tools/lighting-check.mjs --gpu       另用 Playwright 的 WebGL2 实跑一行色块，不加载地图和车库
// node tools/lighting-check.mjs --gpu --report  列出每个色块，方便同机位对照
// node tools/lighting-check.mjs --sky       另查云图加载、天顶、云影和微小转向
// node tools/look.mjs dist shots/light "$(node tools/lighting-check.mjs --views)" size=960x480
// 机位里的时刻是起始值，行车画面里的太阳和云仍随时间移动。固定光照下对比颜色用 --gpu。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as T from 'three';
import { lookTable } from '../src/render/looks.js';
import { toScene, toDisplay } from '../src/render/scene-color.js';
import { climate, airGLSL } from '../src/world/climate.js';
import { snowLightGLSL } from '../src/world/frozen-ground.js';
import { updateLamps } from '../src/world/lamps.js';

if (process.argv.includes('--views')) {
  const south = '63.523132,-19.538381,104.51', vik = '63.422837,-19.015439,138.5';
  const north = '65.656377,-16.978229,32.545791', fjord = '64.735502,-14.419839,325.50388';
  console.log([
    `south|${south}|15|clear|summer|chase|D`, `vik|${vik}|13|clear|winter|chase|D`,
    `night|${north}|0|clear|winter|chase|D`, 'cabin|64.140142,-21.927842,-31.410743|0|rain|autumn|cockpit|D',
    `fjord|${fjord}|13|cloudy|summer|chase|D`, `wet|${south}|15|rain|autumn|chase|D`,
    `snow|${vik}|13|snow|winter|chase|D`, `snowdark|${north}|0|snow|winter|chase|D`,
    `twilight|${fjord}|15.5|clear|winter|chase|D`,
    `cloud|${south}|15|clear|summer|photo,3.32,105,0,-11|D`,
    `sky|${south}|15|clear|summer|photo,3.32,105,0,18|D`,
  ].join(';'));
  process.exit(0);
}

const sun = new T.Vector3(), key = new T.DirectionalLight(), sky = new T.HemisphereLight();
const env = climate(null, sun, key, sky), { u } = env;
// 追车每帧先取灯束，再变换整场。过浮动原点时，旧矩阵会把光束留在千米之外。
{
  const car = { body: new T.Group(), wheels: [{ R: .37, z: 1.42 }, { R: .37, z: -1.42 }] };
  for (const x of [509, 511.7, -510.6, -508.9]) {
    car.body.position.set(x, 70, 14);
    car.body.rotation.set(-.04, x * .013, .09, 'YXZ');
    updateLamps(u, car);
    const expected = new T.Vector3(0, .70, 2.04).applyQuaternion(car.body.quaternion).add(car.body.position);
    assert(u.headP.value.distanceTo(expected) < 1e-8, '车灯位置用当前帧');
    const forward = new T.Vector3(0, -.012, 1).normalize().applyQuaternion(car.body.quaternion);
    assert(u.headF.value.distanceTo(forward) < 1e-8, '车灯朝向用当前帧');
  }
}
let samples = 0;
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  env.setSeason(season);
  for (const wx of ['clear', 'cloudy', 'rain', 'fog', 'wind', 'sandstorm', 'snow']) {
    env.setWeather(wx);
    let previous;
    const dir = new T.Vector3();
    for (let i = 0; i < 288; i++) {
      env.setTime(i / 12);
      const label = season + ' ' + wx + ' ' + i / 12;
      const light = [key.intensity, sky.intensity, u.daylight.value, u.moon.value.w, u.groundMist.value,
        ...u.beamTint.value, ...u.fillTint.value, ...sky.color, ...sky.groundColor];
      assert(light.every((v) => Number.isFinite(v) && v >= 0), label + ' 光强');
      assert(u.skyK.value.every((v) => v.toArray().every(Number.isFinite)), label + ' 天光');
      assert(sky.intensity >= .11 && sky.intensity < 1.5, label + ' 环境光');
      if (sun.y < -.02) assert.equal(u.beamTint.value.length(), 0, label + ' 日落后仍有直射光');
      if (dir.dot(u.keyDir.value) < 0) assert(Math.max(key.intensity, previous) < .02, label + ' 日月切换跳光');
      dir.copy(u.keyDir.value);
      previous = key.intensity;
      samples++;
    }
  }
}

const { width, data } = lookTable().image;
const step = (1 + width + width ** 2) * 4, gray = (i) => data.slice(i * step, i * step + 3);
for (let i = 1; i < width; i++) {
  const c = gray(i), prev = gray(i - 1);
  assert(c.every((v, j) => v > prev[j]), '灰阶压平 ' + i);
  assert(Math.max(...c) - Math.min(...c) <= 4, '灰阶偏色 ' + i);
}
assert(gray(0)[2] <= 3 && gray(1)[0] >= 9 && gray(width - 1)[0] === 255, '查找表黑白点');
for (let i = 0; i <= 254; i++) assert(Math.abs(toDisplay(toScene(i / 255)) * 255 - i) < 1e-5, '场景颜色往返 ' + i);
console.log(samples + ' 组光照、灰阶和显示曲线通过');

const patches = {
  flat: 'snowLight(snow,snowL,Y,1.,1.)',
  slope: 'snowLight(snow,snowL,N,1.,1.)',
  shadow: 'snowLight(snow,snowL,Y,0.,1.)',
  white: 'snowLight(vec3(.85),snowL,N,1.,1.)',
  ridge: 'snowLight(vec3(.92,.93,.93),snowL,N,1.,1.)',
  road: 'illuminate(vec3(.33),.55,1.)',
  shade: 'illuminate(vec3(.33),.55,0.)',
  near: 'haze(vec3(.20,.23,.22),V,1000.,50.)',
  mid: 'haze(vec3(.20,.23,.22),V,4000.,200.)',
  far: 'haze(vec3(.20,.23,.22),V,11000.,550.)',
  sky: 'skyColor(V)',
  air: 'horizonColor(V)',
  top: 'skyColor(Y)',
  sunlit: 'skyColor(sun)',
  sunBlocked: 'skyColor(sun,0.)',
  moonlit: 'skyColor(moon.xyz)',
  occulted: 'skyColor(moon.xyz,0.)',
  transfer: 'toDisplay(toScene(vec3(.10,.60,.96)))',
};
function probe(season, wx, t) {
  env.setSeason(season); env.setWeather(wx); env.setTime(t);
  const values = {};
  for (const [k, { value }] of Object.entries(u)) {
    if (typeof value === 'number') values[k] = [value];
    else if (value?.toArray) values[k] = value.toArray();
    else if (k === 'skyK') values[k] = value.flatMap((v) => v.toArray());
  }
  return [season + ' ' + wx + ' ' + t, values];
}

// 在同一片元程序中串起实际天空、空气与雪光，读出合成后、最终曝光和调色前的显示色。
const glsl = `#version 300 es
precision highp float;
uniform vec3 cameraPosition;
${airGLSL}
${snowLightGLSL}
out vec4 rgb;
void main(){
  vec3 Y=vec3(0.,1.,0.),V=normalize(vec3(1.,.05,.10)),N=normalize(Y+sun*.35);
  vec3 snow=vec3(.71,.75,.76),snowL=illuminate(snow,.33,1.);
  vec3 c=vec3(0.);
  int x=int(gl_FragCoord.x);
  ${Object.values(patches).map((p,i) => 'if(x==' + i + ') c=' + p + ';').join('\n')}
  rgb=vec4(c,1.);
}`;

async function render({ fragment, cases, keys, dome }) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = dome ? 480 : keys.length;
  const h = canvas.height = dome ? 240 : 1;
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw Error('需要 WebGL 2');
  const p = gl.createProgram();
  const vertex = '#version 300 es\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}';
  for (const [kind, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const sh = gl.createShader(kind);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  const values = new Uint8Array(w * h * 4), rows = {};
  gl.uniform3f(gl.getUniformLocation(p, 'cameraPosition'), 0, 2, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  if (dome) {
    const decode = (value) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const mipmap = () => {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    };
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, decode(dome.field));
    mipmap();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.uniform1i(gl.getUniformLocation(p, 'cloudPhoto'), 1);
    const image = await createImageBitmap(new Blob([decode(dome.photo)], { type: 'image/webp' }));
    if (image.width !== dome.width) throw Error('云图宽度错误');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    image.close();
    mipmap();
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0,0,0,255]));
  }
  let baseline;
  for (const [label, uniforms] of cases) {
    for (const [name, data] of Object.entries(uniforms)) {
      const loc = gl.getUniformLocation(p, name);
      if (loc !== null) gl['uniform' + (name === 'skyK' ? 3 : data.length) + 'fv'](loc, data);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, values);
    if (gl.getError() !== gl.NO_ERROR) throw Error('读回失败');
    if (dome) {
      if (label === 'pole') {
        const center = [];
        for (let y = h / 2 - 2; y < h / 2 + 2; y++) {
          for (let x = w / 2 - 2; x < w / 2 + 2; x++) center.push(values[4 * (y * w + x) + 1]);
        }
        rows.pole = Math.max(...center) - Math.min(...center);
        continue;
      }
      // WebGL 的原点在左下角。上方 70 行均在地平线之上，避开天际线与地面。
      let blue = 0, white = 0, delta = 0, peak = 0, min = 255, max = 0;
      const first = (h - 70) * w * 4;
      if (!baseline && !dome.reference) rows.reference = Array.from({ length: 70 * w }, (_, i) => values[first + 4 * i + 1]);
      for (let i = 0; i < values.length; i += 4) {
        min = Math.min(min, values[i + 3]);
        max = Math.max(max, values[i + 3]);
        if (i < first) continue;
        if (values[i + 2] - values[i] > 56) blue++;
        if (values[i] > 201 && values[i + 1] > 212) white++;
        const old = label === 'shift' ? baseline[i + 1] : dome.reference?.[(i - first) / 4];
        if (old === undefined) continue;
        const d = Math.abs(values[i + 1] - old);
        delta += d;
        peak = Math.max(peak, d);
      }
      baseline ??= values.slice();
      rows[label] = { blue, white, min, max, delta: delta / (70 * w), peak };
      continue;
    }
    rows[label] = Object.fromEntries(keys.map((k, i) => [k, Array.from(values.slice(i * 4, i * 4 + 3))]));
  }
  return rows;
}

async function checkDome(page) {
  await import('./drive/hooks.mjs');
  const { atmosphere } = await import('../src/world/landscape.js');
  const { readFile } = await import('node:fs/promises');
  const { surfaceField } = await import('../src/world/surface-field.js');
  const { project, convergence } = await import('../src/world/projection.js');
  const noise = surfaceField();
  let result;
  do { result = noise.next(); } while (!result.done);
  const field = Buffer.from(result.value.image.data).toString('base64');
  const [x, y] = project(63.523132, -19.538381);
  const yaw = (104.510607 - convergence(-19.538381)) * Math.PI / 180;
  env.update(0, x, y);
  const [, daylight] = probe('summer', 'clear', 15);
  const scene = new T.Scene(), image = { width: 704 };
  atmosphere(scene, { u: { ...u, cloudPhoto: { value: { image } }, detailLevel: { value: 2 }, movingClouds: { value: 1 } } });
  const mesh = scene.children[0];
  mesh.onBeforeRender();
  const roadView = {
    ...daylight, detailLevel: [2], movingClouds: [1], yaw: [yaw], pitch: [-11 * Math.PI / 180],
    windTravel: [7 * (4.2 + 10.8 * u.wind.value)], cloudBlend: mesh.material.uniforms.cloudBlend.value.toArray(),
  };
  const cases = [
    ['road', roadView], ['shift', { ...roadView, yaw: [yaw + .0006] }],
    ['pole', { ...roadView, pitch: [Math.PI / 2] }],
  ];
  const fragment = `#version 300 es
#define SKY_DOME 1
precision highp float;
uniform vec3 cameraPosition;
uniform float yaw,pitch;
${airGLSL}
out vec4 rgb;
void main(){
  vec2 uv=(gl_FragCoord.xy-vec2(240.,120.))*(.589045/120.);
  vec3 forward=vec3(sin(yaw)*cos(pitch),sin(pitch),-cos(yaw)*cos(pitch));
  vec3 right=vec3(cos(yaw),0.,sin(yaw));
  vec3 ray=normalize(forward+uv.x*right+uv.y*cross(right,forward));
  skyPixel=max(length(dFdx(ray)),length(dFdy(ray)));
  vec2 xy=cloudObserver+vec2(500000.,400000.)+uv*vec2(2200.,4000.);
  rgb=vec4(skyColor(ray),cloudShade(xy));
}`;
  let reference;
  for (const [name, width] of [['cloud-preview', 704], ['cloud', 3072]]) {
    const photo = await readFile(new URL('../public/tex/' + name + '.webp', import.meta.url), 'base64');
    if (reference) {
      image.width = width;
      mesh.onBeforeRender();
      cases.push(['arrival', { ...roadView, cloudBlend: mesh.material.uniforms.cloudBlend.value.toArray() }]);
    }
    const rows = await page.evaluate(render, { fragment, cases, dome: { photo, width, field, reference } });
    const { road, shift, pole, arrival } = rows;
    reference = rows.reference;
    console.log(name, { ...road, delta: +shift.delta.toFixed(3), peak: shift.peak, pole });
    assert(pole < 30, '天顶出现放射纹');
    if (arrival) {
      console.log('高清云图首帧变化', road.delta.toFixed(3), '→', arrival.delta.toFixed(3));
      assert(arrival.delta < .9 * road.delta && arrival.peak < road.peak, '高清云图到达时过锐');
    }
    assert(road.blue > 4800 && road.white > 900, '晴天缺少蓝天或积云');
    assert(road.min >= 100 && road.min < 140 && road.max >= 250, '晴天云影过重或缺失');
    assert(shift.delta > .005 && shift.delta < 1.1 && shift.peak < 45, '微小转向时云边跳变');
  }
}

if (process.argv.includes('--gpu') || process.argv.includes('--sky')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const cases = [
    probe('summer','clear',14), probe('summer','clear',20), probe('summer','clear',23), probe('summer','clear',0),
    probe('summer','cloudy',14), probe('summer','rain',14), probe('winter','clear',13), probe('winter','cloudy',13),
    probe('winter','snow',13), probe('winter','clear',14.5), probe('winter','clear',15.5), probe('winter','clear',16),
    probe('winter','clear',17), probe('winter','clear',0), probe('autumn','rain',0), probe('autumn','clear',0),
  ];
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const rows = await page.evaluate(render, { fragment: glsl, cases, keys: Object.keys(patches) });
    if (process.argv.includes('--report')) {
      console.log('场景', ...Object.keys(patches));
      for (const [label, row] of Object.entries(rows)) console.log(label, ...Object.values(row).map((rgb) => rgb.join('/')));
    }
    const day = rows['summer clear 14'], noon = rows['winter clear 13'], snow = rows['winter snow 13'];
    for (const row of [noon, rows['winter clear 14.5'], rows['winter cloudy 13'], snow]) {
      for (const [r, g, b] of [row.flat, row.slope, row.white, row.ridge]) {
        assert(r + b - 2 * g < 6 && r - g <= 6, '低太阳下雪面偏粉 ' + [r, g, b].join('/'));
      }
      assert(row.ridge[1] > row.white[1] && Math.max(...row.ridge) < 251, '雪脊曝光');
    }
    const cool = noon.shadow[2] - noon.shadow[0];
    assert(cool >= 20 && cool <= 44 && noon.slope[1] > noon.flat[1] + 20, '雪坡冷暖层次');
    assert(snow.flat[1] > snow.road[1] + 85, '雪天路面反差');
    assert(day.near[1] < day.mid[1] && day.mid[1] < day.far[1], '远山空气透视');
    assert(day.far[2] - day.far[0] > 30 && day.far[2] - day.far[0] < 63, '远景蓝雾');
    assert(day.sky[1] > day.top[1] + 65 && day.road[1] > day.shade[1] + 20, '天光或道路层次不足');
    const rain = rows['summer rain 14'];
    assert(day.sunlit[0] > day.sunBlocked[0] + 6, '晴天日面缺失');
    assert.deepEqual(rain.sunlit, rain.sunBlocked, '日面穿透雨云');
    assert.deepEqual(snow.sunlit, snow.sunBlocked, '日面穿透雪云');
    assert.deepEqual(rows['winter clear 15.5'].road, rows['winter clear 15.5'].shade, '日落后地面仍有日影');
    const night = rows['winter clear 0'], wet = rows['autumn rain 0'];
    assert(night.moonlit[1] > 200 && night.occulted[1] < 120 && wet.moonlit[1] < 50, '月面或遮挡');
    assert(night.shade[1] >= 14 && wet.shade[1] >= 9 && wet.road[1] < 24, '夜路明暗');
    assert(day.transfer.every((v, i) => Math.abs(v - [26,153,245][i]) <= 1), '片元颜色往返');
    console.log(cases.length * Object.keys(patches).length + ' 个 WebGL 色块通过');
    if (process.argv.includes('--sky')) await checkDome(page);
  } finally { await browser.close(); }
}

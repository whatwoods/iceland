// node tools/sunlight-check.mjs        检查遮挡贴图的格式、缓存与浮动原点
// node tools/sunlight-check.mjs --gpu  在 WebGL2 重放 Kerið 北缘相机下方的湖面光影
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as T from 'three';
import { createSunlight, localSunlightGLSL } from '../src/world/sunlight.js';
import { alignShadow } from '../src/world/town-shadow.js';

// 近影逐帧跟车，远影隔一段才重画。固定阳光下，同一根灯柱只能移动整数个阴影纹素。
for (const [span, size, stride] of [[68, 768, .17], [1640, 1024, 101]]) {
  const camera = new T.OrthographicCamera(-span/2, span/2, span/2, -span/2, 1, 3400);
  const dir = new T.Vector3(-.65, .33, .58).normalize(), target = new T.Vector3();
  const car = new T.Vector3(), pole = new T.Vector3(), previous = new T.Vector3();
  let origin = 0;
  for (let i = 0; i < 12; i++) {
    const x = 512 + stride * (i - 5), next = Math.round(x / 1024) * 1024;
    target.x += origin - next;
    origin = next;
    car.set(x - origin, 7 + i * .12, 20);
    alignShadow(target, car, dir, camera, size);
    assert(target.distanceTo(car) <= Math.SQRT1_2 * span / size);
    camera.position.copy(target).addScaledVector(dir, 1700);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    pole.set(512 - origin, 8, 20).project(camera).multiplyScalar(size / 2);
    if (i) for (const k of ['x', 'y']) {
      const move = pole[k] - previous[k];
      assert(Math.abs(move - Math.round(move)) < 1e-7, '阴影游移 ' + move);
    }
    previous.copy(pole);
  }
}

function check(ext) {
  const u = { keyDir: { value: new T.Vector3(-.65, .33, .58) }, movingClouds: { value: 0 },
    windTravel: { value: 0 }, cloud: { value: .33 } };
  const geo = { x: 224000, y: 288000, relief: {}, fine: {}, version: 0 };
  let bound, count = 0;
  const sunlight = createSunlight({
    extensions: { has: id => id === ext },
    getRenderTarget: () => bound,
    setRenderTarget: t => { bound = t; },
    render() { count++; },
  }, geo, { u });
  const update = (ox, oy) => sunlight.update(407925, 394552, ox, oy);
  update(407900, 394460);
  const map = u.sunVisibilityMap.value, g = u.sunVisibilityGrid.value;
  assert.equal(map.type, ext ? T.HalfFloatType : T.UnsignedByteType);
  assert.equal(g.z, (ext ? 1 : -1) / 6400);
  assert.equal(map.image.width, 160);
  assert.equal(map.image.height, 160);
  const [x, y] = g.toArray();
  update(408000, 394500);
  assert.equal(g.x, x - 100);
  assert.equal(g.y, y - 40);
  assert.equal(count, 1);
  geo.version++;
  update(408000, 394500);
  assert.equal(count, 2);
  assert.equal(g.w, 0);
  assert.equal(bound, undefined);
  return g.z;
}
const half = check('EXT_color_buffer_float'), byte = check(null);
assert.equal(half, check('EXT_color_buffer_half_float'));
console.log('太阳遮挡贴图浮点和字节回退、缓存、地形更新通过');
if (!process.argv.includes('--gpu')) process.exit(0);

async function checkGL({ glsl, half, byte }) {
  const canvas = document.createElement('canvas'), width = canvas.width = 1024;
  canvas.height = 1;
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw Error('需要 WebGL 2');
  const p = gl.createProgram();
  function shader(kind, source) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  shader(gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}');
  shader(gl.FRAGMENT_SHADER, glsl + `
    out vec4 result;
    void main(){
      float t=gl_FragCoord.x/1024.;
      vec2 uv=vec2(.25+.5*t,.5);
      vec4 v=mix(texelFetch(sunVisibilityMap,ivec2(0),0),texelFetch(sunVisibilityMap,ivec2(1,0),0),t);
      float range=24000.*v.b*v.b;
      float height=dot(v.rg,vec2(65280.,255.))/24.-96.;
      float ref=smoothstep(-2.5-.008*range,2.5+.008*range,53.94-height);
      vec2 pos=(uv-.5)/abs(sunVisibilityGrid.z);
      result=vec4(mappedSunlight(uv,53.94),ref,abs(sunlightUV(vec3(pos.x,0.,-pos.y)).x-uv.x),1.);
    }`);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  // 秋日 16.4 时，北 394460 m、东 407900 m 和 407940 m 的两格。湖高 53.94 m。
  const codes = new Uint8Array([14, 206, 14, 255, 13, 200, 19, 255]);
  const modes = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    ? [byte, half] : [byte];
  return modes.map(scale => {
    const fp = scale === half;
    gl.texImage2D(gl.TEXTURE_2D, 0, fp ? gl.RGBA16F : gl.RGBA8, 2, 1, 0,
      gl.RGBA, fp ? gl.FLOAT : gl.UNSIGNED_BYTE, fp ? Float32Array.from(codes, v => v / 255) : codes);
    gl.uniform4f(gl.getUniformLocation(p, 'sunVisibilityGrid'), 0, 0, scale, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(width * 4);
    gl.readPixels(0, 0, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('读取遮挡量失败');
    const values = new Set();
    let jump = 0, error = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      values.add(pixels[i]);
      error = Math.max(error, Math.abs(pixels[i] - pixels[i + 1]), pixels[i + 2]);
      if (i) jump = Math.max(jump, Math.abs(pixels[i] - pixels[i - 4]));
    }
    return { mode: fp ? 'RGBA16F' : 'RGBA8', jump, error, levels: values.size };
  });
}

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  const rows = await page.evaluate(checkGL, { glsl: localSunlightGLSL, half, byte });
  for (const row of rows) {
    console.log('Kerið 光影', row);
    assert(row.jump <= 8 && row.error <= 9 && row.levels >= 100);
  }
} finally {
  await browser.close();
}

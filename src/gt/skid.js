import { linearOutput } from '../render/scene-color.js';
// 取自半岛环线 app/src/render/skid.js；改动：每铺一段只上传那一段（原来整块重传）。
// 胎痕写进环形缓冲，胎烟复用固定数量的粒子。
import { AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, Mesh, Points, ShaderMaterial, SrcColorFactor, Vector3, ZeroFactor } from 'three';

const SEGS = 360;
const HALF_W = 0.12;
const STEP = 0.45;
const LIFE = 1.7;

export function createSkid(opts) {
  const N = SEGS * 2;
  const pos = new Float32Array(N * 4 * 3);
  const alpha = new Float32Array(N * 4);
  const idx = new Uint16Array(N * 6);
  for (let i = 0; i < N; i++) {
    const v = i * 4;
    idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  const g = new BufferGeometry();
  const posA = new BufferAttribute(pos, 3);
  const alphaA = new BufferAttribute(alpha, 1);
  g.setAttribute('position', posA);
  g.setAttribute('aA', alphaA);
  g.setIndex(new BufferAttribute(idx, 1));
  const marks = new Mesh(g, new ShaderMaterial({
    vertexShader: 'attribute float aA; varying float vA;\n'
      + 'void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    uniforms: { linearOutput },
    fragmentShader: 'uniform float linearOutput;varying float vA;\nvoid main() { gl_FragColor = vec4(vec3(pow(1.0 - vA, 1. + 1.2 * linearOutput)), 1.0); }',
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  marks.frustumCulled = false;
  marks.renderOrder = 1;
  let head = 0;
  const last = [null, null];

  function lay(w, x, y, z, a) {
    const L = last[w];
    if (L) {
      const dx = x - L.x;
      const dz = z - L.z;
      const d = Math.hypot(dx, dz);
      if (d < STEP) return;
      if (d > STEP * 6) { last[w] = null; return lay(w, x, y, z, a); }
      const rx = (dz / d) * HALF_W;
      const rz = (-dx / d) * HALF_W;
      const i = head;
      head = (head + 1) % N;
      const p = i * 12;
      pos[p] = L.x + L.rx; pos[p + 1] = L.y; pos[p + 2] = L.z + L.rz;
      pos[p + 3] = L.x - L.rx; pos[p + 4] = L.y; pos[p + 5] = L.z - L.rz;
      pos[p + 6] = x + rx; pos[p + 7] = y; pos[p + 8] = z + rz;
      pos[p + 9] = x - rx; pos[p + 10] = y; pos[p + 11] = z - rz;
      alpha[i * 4] = alpha[i * 4 + 1] = L.a;
      alpha[i * 4 + 2] = alpha[i * 4 + 3] = a;
      posA.addUpdateRange(p, 12); alphaA.addUpdateRange(i * 4, 4);
      posA.needsUpdate = true;
      alphaA.needsUpdate = true;
      last[w] = { x, y, z, rx, rz, a };
    } else last[w] = { x, y, z, rx: 0, rz: 0, a: 0 };
  }

  const M = opts.smoke || 0;
  let smoke = null;
  const sp = new Float32Array(Math.max(1, M) * 3);
  const sv = new Float32Array(Math.max(1, M) * 3);
  const sAge = new Float32Array(Math.max(1, M)).fill(-1);
  const sAgeA = new BufferAttribute(sAge, 1);
  const spA = new BufferAttribute(sp, 3);
  let next = 0;
  const emit = [0, 0];
  const uScale = { value: 400 };
  if (M) {
    const sg = new BufferGeometry();
    sg.setAttribute('position', spA);
    sg.setAttribute('aAge', sAgeA);
    smoke = new Points(sg, new ShaderMaterial({
      uniforms: { uScale, uCol: { value: new Color().fromArray(opts.color || [0.5, 0.5, 0.5]) } },
      vertexShader: 'attribute float aAge; uniform float uScale; varying float vA;\n'
        + 'void main() {\n'
        + '  vec4 p = modelViewMatrix * vec4(position, 1.0);\n'
        + '  float d = -p.z;\n'
        + '  float t = clamp(aAge, 0.0, 1.0);\n'
        + '  vA = aAge < 0.0 ? 0.0 : 0.3 * (1.0 - t) * smoothstep(0.0, 0.08, t) * smoothstep(4.0, 9.0, d);\n'
        + '  gl_PointSize = aAge < 0.0 ? 0.0 : (0.8 + 2.8 * sqrt(t)) * uScale / max(d, 0.5);\n'
        + '  gl_Position = projectionMatrix * p;\n'
        + '}',
      fragmentShader: 'uniform vec3 uCol; varying float vA;\n'
        + 'void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; float k = (1.0 - r) * (1.0 - r); gl_FragColor = vec4(uCol, vA * k); }',
      transparent: true,
      depthWrite: false,
    }));
    smoke.frustumCulled = false;
    smoke.renderOrder = 4;
  }

  const wp = new Vector3();
  const prevC = [new Vector3(), new Vector3()];
  let had = false;

  return {
    marks,
    smoke,
    shift(dx,dz) {
      for (const array of [pos,sp]) for(let i=0;i<array.length;i+=3) {array[i]+=dx;array[i+2]+=dz;}
      for(const p of [...prevC,...last]) if(p) {p.x+=dx;p.z+=dz;}
      posA.clearUpdateRanges();posA.addUpdateRange(0,pos.length);posA.needsUpdate=true;
      spA.needsUpdate=true;
    },
    // 生成胎痕前先更新车身的世界矩阵。
    update(carRoot, drift, dt, scale, jumped) {
      if (jumped) { last[0] = last[1] = null; had = false; }
      uScale.value = scale;
      for (let w = 0; w < 2; w++) {
        const c = opts.wheels[w];
        carRoot.localToWorld(wp.set(c[0], 0.02, c[1]));
        if (drift > 0.12) lay(w, wp.x, wp.y, wp.z, Math.min(0.55, drift * 0.6));
        else last[w] = null;
        if (smoke && had && dt > 0) {
          emit[w] += drift > 0.25 ? dt * 22 * drift * (M / 48) : 0;
          const vx = (wp.x - prevC[w].x) / dt;
          const vz = (wp.z - prevC[w].z) / dt;
          while (emit[w] >= 1) {
            emit[w] -= 1;
            const i = next;
            next = (next + 1) % M;
            sp[i * 3] = wp.x + (Math.random() - 0.5) * 0.4;
            sp[i * 3 + 1] = wp.y + 0.25;
            sp[i * 3 + 2] = wp.z + (Math.random() - 0.5) * 0.4;
            sv[i * 3] = vx * 0.3 + (Math.random() - 0.5) * 1.6;
            sv[i * 3 + 1] = 0.5 + Math.random() * 0.6;
            sv[i * 3 + 2] = vz * 0.3 + (Math.random() - 0.5) * 1.6;
            sAge[i] = 0;
          }
        }
        prevC[w].copy(wp);
      }
      had = true;
      if (!smoke) return;
      let live = false;
      const drag = Math.exp(-dt * 1.8);
      for (let i = 0; i < M; i++) {
        if (sAge[i] < 0) continue;
        sAge[i] += dt / LIFE;
        if (sAge[i] >= 1) { sAge[i] = -1; continue; }
        live = true;
        sv[i * 3] *= drag;
        sv[i * 3 + 2] *= drag;
        sp[i * 3] += sv[i * 3] * dt;
        sp[i * 3 + 1] += sv[i * 3 + 1] * dt;
        sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
      }
      smoke.visible = live;
      spA.needsUpdate = true;
      sAgeA.needsUpdate = true;
    },
  };
}

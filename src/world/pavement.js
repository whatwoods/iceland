import { advice } from './advice.js';
import * as T from 'three';
import { pavementGLSL } from './pavement-material.js';
import { foot } from './roads.js';
import { localFords } from './objects.js';
import { junctionEnd, drawJunction, trimJunctions } from './road-junction.js';
import { profiledRoad, roadJoinNormal, roadSurfaceHeight, vergeHeight } from './road-section.js';

// 一号路有不少路段不画边线；弯道和坡顶的中心虚线加密。返回值直接当材料号的小数部分。
function paintCode(s) {
  const edge = s.edge, segs = edge.segs;
  const a = segs[Math.max(0, s.i - 3)], b = segs[Math.min(segs.length - 1, s.i + 3)];
  const turn = Math.abs(Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy));
  const curve = turn / Math.max(60, b.along + b.len - a.along) > 1 / 420;
  const bare = (Math.imul(edge.id, 2654435761) >>> 0) / 4294967296 < (edge.attr[0] === '1' ? .45 : .72);
  return (bare ? .04 : 0) + (curve ? .08 : 0);
}

// 两套缓冲轮换，取消一轮生成时仍可继续绘制已发布的道路。
function stream(Type, width) {
  const page = 8192;
  let data = new Type(page);
  function resize(capacity, used) {
    if (data.buffer.transferToFixedLength) {
      data = new Type(data.buffer.transferToFixedLength(capacity * Type.BYTES_PER_ELEMENT));
    } else {
      const next = new Type(capacity);
      next.set(data.subarray(0, used));
      data = next;
    }
  }
  return {
    length: 0,
    push(a, b, c) {
      const start = this.length, size = arguments.length;
      if (start + size > data.length) resize(data.length + Math.max(page, Math.ceil(data.length / (4*page))*page), start);
      if (size === 3) {
        data[start] = a;
        data[start+1] = b;
        data[start+2] = c;
      } else for (let i=0; i<size; i++) data[start+i] = arguments[i];
      this.length += size;
    },
    attribute() {
      // 刚离开密集街区时归还多余容量，只改即将发布的后台缓冲。
      const capacity = Math.max(page, Math.ceil(this.length * 1.04 / page) * page);
      if (data.length > capacity + page) resize(capacity, this.length);
      return new T.BufferAttribute(data.subarray(0, this.length), width);
    },
  };
}

// 隧道内壁的拱形断面：横向按半宽，纵向是米。
const arch = [[-1, 0], [-1, 2.3], [-.93, 3.35], [-.75, 4.15], [-.45, 4.72], [0, 4.92], [.45, 4.72], [.75, 4.15], [.93, 3.35], [1, 2.3], [1, 0]];

// 横断面的外两条带是路肩，纵坐标以米累计，虚线不会跟随浮动原点移动。
export function pavement(scene, ground, jobs, climate) {
  const uniforms = {
    ...climate.u,

    car: { value: new T.Vector3() },
    carVisible: { value: 1 },
    axle: { value: new T.Vector2(.802,1.22) },
    routeAt: { value: 0 },
    routeSpeed: { value: 0 },
    lapLength: { value: 0 },
    forward: { value: new T.Vector2() },
    origin: { value: new T.Vector2() },
  };
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    vertexShader: `attribute vec3 section;varying vec3 roadData;varying vec3 local;
      void main(){roadData=section;local=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);}`,
    fragmentShader: pavementGLSL,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let navigation = null;
  let tag = '',
    sequence = 0,
    anchor = [0, 0];
  const buffers = Array.from({ length: 2 }, () => [
    stream(Float32Array, 3),
    stream(Float32Array, 3),
    stream(Uint32Array, 1),
  ]);
  let staging = 0;
  function* build(x, y, id) {
    if (id !== sequence) return;
    const [positions, section, indices] = buffers[staging];
    positions.length = section.length = indices.length = 0;
    const junctions = new Set();
    const profile = {};
    const offsets = new Float64Array(10);
    const rows = [];
    const tier = climate.u.detailLevel.value;
    const capital = Math.hypot(x - 358000, y - 407500) < 5900;
    const reach = capital && tier < .5 ? 1250 : 2320;
    const detailReach=capital?(tier<.5?125:260):(tier<.5?280:520);
    trimJunctions(ground.roads,x,y,reach,detailReach);
    for (const s of ground.roads.segments(x, y, reach)) {
      if (id !== sequence) return;
      const distance = foot(s, x, y).d;
      if (distance > reach) continue;
      const ux = s.dx / s.len, uy = s.dy / s.len;
      const left = [-uy, ux],
        attr = s.edge.attr;
      const e=s.edge;
      const approachA=s.along<41 ? junctionEnd(ground.roads,e,1) : null;
      const approachB=e.length-s.along-s.len<41 ? junctionEnd(ground.roads,e,-1) : null;
      for(const [node,approach] of [[e.a,approachA],[e.b,approachB]]){
        if(!approach?.cut || junctions.has(node))continue;
        junctions.add(node);
        drawJunction(ground,node,x,y,detailReach,positions,section,indices);
      }
      const lowT=Math.max(0,((approachA?.cut||0)-s.along)/s.len);
      const highT=Math.min(1,(e.length-(approachB?.cut||0)-s.along)/s.len);
      const shaped = profiledRoad(s);
      const n = Math.ceil(s.len / (capital && distance > 420 ? 32 : 16)) * (shaped && distance < 220 ? 2 : 1);
      rows.length = 0;
      if (highT > lowT) {
        rows.push(lowT);
        let t0 = lowT, h0 = ground.roadHeight(s, t0);
        const error = distance < 350 ? .018 : distance < 800 ? .055 : .13;
        for (let j = Math.floor(lowT * n) + 1; j <= Math.ceil(highT * n); j++) {
          const t1 = Math.min(highT, j / n), h1 = ground.roadHeight(s, t1);
          // 坡顶和坡底按弦高补截面，路面、路肩及路缘共用这些里程。
          if ((t1 - t0) * s.len > 4) {
            const mid = (t0 + t1) / 2, hm = ground.roadHeight(s, mid);
            const sag = Math.abs(hm - (h0 + h1) / 2);
            if (sag > error) {
              if (sag > 4 * error) rows.push((t0 + mid) / 2, mid, (mid + t1) / 2);
              else rows.push(mid);
            }
          }
          rows.push(t1);
          t0 = t1;
          h0 = h1;
        }
      }
      const start=lowT>0?left:roadJoinNormal(ground.roads,s,false,left);
      const end=highT<1?left:roadJoinNormal(ground.roads,s,true,left);
      const side = s.half + (s.edge.street || s.edge.access ? 0 : .85);
      // 相邻路段都在隧道内时，路网结点不形成采光口。
      const portalA=attr[5] && !ground.roads.links[e.a].some(([other])=>other!==e && other.attr[5]);
      const portalB=attr[5] && !ground.roads.links[e.b].some(([other])=>other!==e && other.attr[5]);
      function ribbon(low, high, y0, y1, materialId) {
        let a = positions.length / 3;
        const lining=materialId===3, tunnelFace=lining || materialId===.44;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j],
            px = s.x + s.dx * t,
            py = s.y + s.dy * t,
            norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const z = ground.roadHeight(s, t) + 0.04;
          positions.push(px - x + norm[0] * low, z + y0, y - py - norm[1] * low);
          positions.push(px - x + norm[0] * high, z + y1, y - py - norm[1] * high);
          const station=s.along+s.len*t;
          const depth=tunnelFace?Math.min(38,portalA?station:38,portalB?e.length-station:38):0;
          const surface=tunnelFace?materialId+.01*(1-depth/38):materialId;
          section.push(lining?y0:low/s.half,station,surface);
          section.push(lining?y1:high/s.half,station,surface);
          if (j) {
            indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
          }
          a += 2;
        }
      }
      const path = navigation?.segments.get(s);
      const materialId = s.edge.street ? -.25 : attr[5] ? 0.44 : attr[2] ? (s.edge.highland ? 1.25 : 1) : attr[3] === 1 ? 0.3 : paintCode(s);
      const raisedWalk = s.edge.street && (!capital || distance < (tier < .5 ? 125 : 260));
      const walk = s.edge.village ? .83 : 1.48;
      const edge = side + (s.edge.street && !raisedWalk ? walk : 0);
      if (shaped && highT>lowT) {
        const nearRange = tier < .5 ? 245 : tier < 1.5 ? 270 : 325;
        const nearBank = distance < nearRange;
        // 256 米流送格的对角半径为 181 米。只有车有可能看见的区域才建沟坡网格。
        const drawBank = distance < 185 + (tier < .5 ? 460 : tier < 1.5 ? 620 : 800);
        const columns = nearBank ? 10 : drawBank ? 7 : 3;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j];
          const px = s.x + s.dx * t, py = s.y + s.dy * t;
          const norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const blend = nearBank ? Math.max(0, Math.min(1, (nearRange-Math.hypot(px-x,py-y))/72)) : 0;
          for (const sign of [-1, 1]) {
            ground.roadSection(s, t, sign, profile);
            const rim = s.half + profile.shoulder, reach = profile.fillWidth;
            offsets[0] = 0;
            offsets[1] = s.half;
            offsets[2] = offsets[3] = rim;
            const bank = profile.ditchWidth || .21 * reach;
            if (drawBank) {
              offsets[4] = rim + .48 * bank;
              offsets[5] = rim + bank;
              if (nearBank) {
                offsets[6] = rim + bank + .19 * (reach - bank);
                offsets[7] = rim + bank + .39 * (reach - bank);
                offsets[8] = rim + bank + .85 * (reach - bank);
              }
              offsets[columns - 1] = rim + reach;
            }
            let bankZ = 0, toeZ = 0;
            for (let col = 0; col < columns; col++) {
              const d = offsets[col], side = sign * d;
              const wx = px + norm[0] * side, wy = py + norm[1] * side;
              const soil = col >= 3, u = reach > 0 ? (d - rim) / reach : 0;
              let h;
              if (col <= 3) h = roadSurfaceHeight(profile, d);
              else {
                const insideDitch = profile.ditchWidth > 0 && col <= 5;
                h = vergeHeight(profile, d, insideDitch ? profile.center : ground.natural(wx, wy)) + .025*(1-u);
                if (nearBank && blend < 1 && reach > bank) {
                  if (col === 5) {
                    bankZ = h;
                    toeZ = ground.natural(px+norm[0]*sign*(rim+reach),py+norm[1]*sign*(rim+reach));
                  } else if (col > 5 && col < columns-1) {
                    const line = bankZ + (toeZ-bankZ)*(d-rim-bank)/(reach-bank);
                    h = line + blend*(h-line);
                  }
                }
              }
              positions.push(wx - x, h, y - wy);
              const drainage = col === 4 ? Math.min(1, profile.ditchDepth * 2.8) : 0;
              section.push(soil ? u : side / s.half, s.along + s.len * t, soil ? 4.55 + .38 * drainage : -2 - materialId);
              if (j && col !== 0 && col !== 3) {
                const b = positions.length / 3 - 1, a = b - 2 * columns;
                indices.push(a - 1, a, b - 1, a, b, b - 1);
              }
            }
          }
          if ((j & 15) === 15) yield;
        }
      } else if(highT>lowT) ribbon(-edge, edge, 0, 0, materialId);
      if (highT>lowT && raisedWalk) for (const sign of [-1,1]) {
        ribbon(sign*side,sign*side,0,.14,-1);
        ribbon(sign*side,sign*(side+walk),.14,.15,-1);
      }
      if (path) {
        const begin = positions.length / 3;
        const from = Math.min(path.a, path.b),
          to = Math.max(path.a, path.b);
        const count = Math.max(1, Math.ceil(((to - from) * s.len) / 8));
        for (let j = 0; j <= count; j++) {
          const t = from + ((to - from) * j) / count,
            px = s.x + s.dx * t,
            py = s.y + s.dy * t;
          const normal = t === 0 ? start : t === 1 ? end : left;
          const station = path.start + Math.abs(t - path.a) * s.len, pace = advice(navigation, station) / 100;
          for (const off of [-1.45, 1.45]) {
            const h = shaped ? ground.roadSurface(s, t, off) + .056 : ground.roadHeight(s, t) + .096;
            positions.push(px - x + normal[0] * off, h, y - py - normal[1] * off);
            section.push(off, station, 6 + pace);
          }
          const k = begin + j * 2;
          if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
      if (highT<=lowT){yield;continue;}
      if (attr[4]) for (const sign of [-1, 1]) ribbon(sign * side, sign * side, 0, -0.6, 2);
      if (attr[5]) {
        for (let i = 1; i < arch.length; i++)
          ribbon(arch[i - 1][0] * side, arch[i][0] * side, arch[i - 1][1], arch[i][1], 3);
        // 两侧的混凝土路缘台，盖住墙脚露出来的地表。
        for (const sign of [-1, 1]) {
          ribbon(sign * (side - .75), sign * (side - .75), 0, .3, 3);
          ribbon(sign * (side - .75), sign * side, .3, .36, 3);
        }
        ribbon(-side * 0.96, side * 0.96, 5.43, 5.43, 4);
        for (const sign of [-1, 1]) ribbon(sign * side * 0.96, sign * (side + 9), 5.43, -1.2, 4);
        for (const end of [0, 1])
          if (end ? s.i === s.edge.segs.length - 1 : s.i === 0) {
            const z = ground.roadHeight(s, end),
              px = s.x + s.dx * end - x,
              py = y - s.y - s.dy * end;
            let k = positions.length / 3;
            const emit = (off, h, out = 0, finish = 2) => {
              positions.push(px + left[0] * off + ux * out, z + h, py - left[1] * off - uy * out);
              section.push(0, 0, finish);
            };
            for (const [o, h] of arch) {
              const wide = Math.abs(o) > .6 ? Math.sign(o) * (side + 1) : o * side * 1.6;
              emit(wide, h < 2 ? h : h < 3 ? 2.8 : h < 4 ? 4.3 : 5.55, 0, 2.3);
              emit(o * side, h, 0, 2.3);
            }
            for (let j = 0; j < arch.length * 2 - 2; j++) indices.push(k + j, k + j + 1, k + j + 2);
            // 洞口向外挑出一圈斜切的混凝土拱。
            k = positions.length / 3;
            const out = end ? 1 : -1;
            for (let i = 0; i < arch.length; i++) {
              const [o, h] = arch[i], reach = out * (2.8 - .34 * h);
              const oo = o * (side + .5), oh = h > 1 ? h + .5 : h;
              emit(o * side, h);
              emit(o * side, h, reach);
              emit(oo, oh, reach);
              emit(oo, oh);
              if (i) for (let col = 0; col < 3; col++) {
                const d = k + i * 4 + col, c = d - 4;
                indices.push(c, c + 1, d, c + 1, d + 1, d);
              }
            }
            for (const sign of [-1, 1]) {
              const start = positions.length / 3;
              const out = end ? 1 : -1;
              for (const [distance, spread, cap, rise] of [
                [0, side + 0.7, 5.5, 1],
                [3.5, side + 1.5, 3.05, 0.54],
                [9, side + 2.8, 0.22, 0],
              ]) {
                const wx = px + ux * out * distance + left[0] * spread * sign;
                const wz = py - uy * out * distance - left[1] * spread * sign;
                const dx = left[0] * sign,
                  dz = -left[1] * sign;
                const grade = ground.natural(wx + x, y - wz);
                const top = (z - grade) * rise + grade + cap;
                const reach = 2.5 + 5.8 * rise;
                const ex = wx + dx * reach,
                  ez = wz + dz * reach;
                const toe = ground.natural(ex + x, y - ez) - 0.31;
                positions.push(
                  wx,
                  Math.min(z, grade) - 0.7,
                  wz,
                  wx,
                  top,
                  wz,
                  wx + dx * 0.38,
                  top + 0.04,
                  wz + dz * 0.38,
                  wx + dx * 0.38,
                  top + 0.055,
                  wz + dz * 0.38,
                  ex,
                  toe,
                  ez,
                );
                section.push(0, distance, 2.3, 1, distance, 2.3, 1, distance, 2.3, 0, distance, 4, 1, distance, 4);
              }
              for (let row = 0; row < 2; row++) {
                const a = start + row * 5;
                for (const col of [0, 1, 3]) {
                  const b = a + col;
                  indices.push(b, b + 1, b + 5, b + 1, b + 6, b + 5);
                }
              }
            }
          }
      }
      yield;
    }
    for (const ford of localFords(x, y, 320)) {
      const q = ground.roads.nearest(ford[0], ford[1], 10);
      if (!q || q.s.edge.attr[4]) continue;
      const { s } = q, ux = s.dx / s.len, uy = s.dy / s.len, level = ground.roadHeight(s, q.t) + .03;
      const cols = 60, rows = 16, base = positions.length / 3;
      for (let j = 0; j <= rows; j++) {
        const along = (j / rows - .5) * 24;
        for (let i = 0; i <= cols; i++) {
          const side = (i / cols - .5) * 90;
          const px = q.x + ux * along - uy * side, py = q.y + uy * along + ux * side;
          const height = ground.height(px, py);
          // 路面底下的一段压在路面之下。
          const h = Math.abs(side) < s.half + 1 ? Math.min(height, level) - .09 : height + .2;
          positions.push(px - x, h, y - py);
          section.push(height - level, along, 1.7);
          if (i && j) {
            const b = base + j * (cols + 1) + i, a = b - cols - 1;
            indices.push(a - 1, a, b - 1, a, b, b - 1);
          }
        }
        yield;
      }
    }
    if (id !== sequence) return;
    const g = new T.BufferGeometry();
    g.setAttribute('position', positions.attribute());
    g.setAttribute('section', section.attribute());
    g.setIndex(indices.attribute());
    staging = 1 - staging;
    mesh.geometry.dispose();
    mesh.geometry = g;
    anchor = [x, y];
  }
  return {
    mesh,
    uniforms,
    navigate(route) {
      navigation = route;
      tag = '';
    },
    update(x, y, ox, oy, carHeight, heading, wheel, showCar = true, speed = 0) {
      const cx = Math.round(x / 256) * 256,
        cy = Math.round(y / 256) * 256,
        key = cx + ',' + cy + ',' + ground.geo.version + ',' + climate.u.detailLevel.value;
      if (tag !== key) {
        tag = key;
        jobs.add(build(cx, cy, ++sequence), 0, 'generate', build);
      }
      mesh.position.set(anchor[0] - ox, 0, oy - anchor[1]);
      uniforms.car.value.set(x - ox, carHeight, oy - y);
      uniforms.carVisible.value = +showCar;
      if (wheel) uniforms.axle.value.set(Math.abs(wheel.x), Math.abs(wheel.z));
      uniforms.routeAt.value=navigation?.progress || 0;
      uniforms.routeSpeed.value = Math.abs(speed);
      uniforms.lapLength.value=navigation?.lapLength || 0;
      uniforms.forward.value.set(Math.sin(heading), Math.cos(heading));
      uniforms.origin.value.set(ox, oy);
    },
  };
}

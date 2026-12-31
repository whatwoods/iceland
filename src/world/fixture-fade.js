import * as T from 'three';
import { windowReach } from './planting-window.js';

// 用到最近一个未登记格的距离限定视距。地块换格时，新旧批次或已全隐，或有相同的覆盖率。
// 灯杆和光晕读同一数值，商店门楣和招牌也是如此。一个字节一个实例。
function cutouts(mesh) {
  const attr = new T.InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count), 1, true);
  attr.setUsage(T.DynamicDrawUsage);
  mesh.geometry.setAttribute('fixtureCut', attr);
  const m = mesh.material, base = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + '|fixtureCut';
  m.onBeforeCompile = (s, r) => {
    base(s, r);
    s.vertexShader = 'attribute float fixtureCut;varying float vCut;\n' + s.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vCut=fixtureCut;');
    s.fragmentShader = 'varying float vCut;\n' + s.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\n if(vCut>0. && fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))+ditherPhase)<vCut)discard;');
  };
  return attr;
}

// 普通路段按 950 米方形采集，扣除半格和生成时间。预告牌可能提前 90 米。
// 洞灯和涉水牌按 560/700 米圆形范围采集，扣除半格对角线，涉水牌再扣掉距河心的 42 米。
const horizon = { box: 830, marker: 830, board: 830, warn: 730, tunnelLamp: 410, ford: 490 };

export function fixtureFade(batches, clock) {
  const cuts = {};
  for (const k of ['box','board','fence','marker','warn','tunnelLamp']) cuts[k] = cutouts(batches[k]);
  const { box: pieces, board: signs, fence: rails } = cuts, buffers = Object.values(cuts);
  let road = [], pending = [];
  let active = [], next = [], first = true, lastX, lastY;
  let known = new Map(), prepared = new Map(), deadline = 0;
  function record(x, y, low, high, batch, start, count, panel = -1, lamp) {
    // 在分帧生成时记下旧实例，提交时只交换两组缓冲。米制坐标量化到 1/16 米，
    // 低两位区分同一位置的围栏立柱和三条铁丝，只用于辨认是否需要淡入。
    const key = (Math.round(x*16)*2**24 + Math.round(y*16))*4 + count;
    const o = { x, y, low, high, batch, start, count, panel, lamp, cut: 0, until: known.get(key)?.until };
    next.push(o);
    prepared.set(key, o);
  }
  return {
    begin() { next.length = pending.length = 0; prepared.clear(); },
    // 牌面和桩、护栏和柱脚共享一处渐隐。
    road(kind, x, y, index, pole = -1, count = 1) {
      const radial = kind === 'ford' || kind === 'tunnelLamp';
      const batch = kind === 'ford' ? cuts.warn : cuts[kind];
      if (count) pending.push({ x, y, batch, index, pole, count, radial, end: horizon[kind], cut: 0 });
    },
    lamp(x, y, source, pole, count = 2) {
      record(x, y, windowReach(x, y, 0), windowReach(x, y, 1), pieces, pole, count, -1, source);
    },
    accessory(x, y, pole) {
      const reach = Math.min(80, windowReach(x, y, 0), windowReach(x, y, 1));
      record(x, y, reach, reach, pieces, pole, 3);
    },
    shop(x, y, homeX, homeY, pole, panel) {
      const d = windowReach(x, y, 0, homeX, homeY, 238);
      record(x, y, d, d, pieces, pole, pole < 0 ? 0 : 1, panel);
    },
    fence(x, y, slot, wire) {
      const low = windowReach(x, y, 0, x, y, wire ? 184 : 220);
      const high = windowReach(x, y, 1, x, y, wire ? 430*.55 : 430);
      record(x, y, low, high, rails, slot, wire ? 3 : 1);
    },
    commit() {
      // 高速时地块可能晚于预留的 12 米才提交。只淡入新增项，连续重建时沿用上次的结束时间。
      deadline = !first && clock ? clock.value + .24 : 0;
      [known, prepared] = [prepared, known];
      first = false;
      [active, next] = [next, active];
      [road, pending] = [pending, road];
      for (const attr of buffers) {
        attr.array.fill(0);
        attr.needsUpdate = true;
      }
    },
    update(x, y, level) {
      const t = Math.min(1, level), now = clock?.value ?? 0;
      const jump = lastX !== undefined && (x-lastX)**2 + (y-lastY)**2 > 32**2;
      lastX = x; lastY = y;
      if (jump) first = true;
      for (const o of road) {
        const dx = Math.abs(x-o.x), dy = Math.abs(y-o.y);
        const d = o.radial ? Math.sqrt(dx*dx+dy*dy) : Math.max(dx,dy);
        const cut = Math.round(255 * T.MathUtils.smoothstep(d, o.end*.88, o.end));
        if (o.cut === cut) continue;
        o.cut = cut;
        for (let i=0; i<o.count; i++) o.batch.array[o.index+i] = cut;
        o.batch.needsUpdate = true;
        if (o.pole >= 0) {
          pieces.array[o.pole] = cut;
          pieces.needsUpdate = true;
        }
      }
      for (const o of active) {
        const dx = x-o.x, dy = y-o.y, d = Math.sqrt(dx*dx + dy*dy);
        const lo = T.MathUtils.smoothstep(d, .74*o.low, o.low);
        const hi = T.MathUtils.smoothstep(d, .74*o.high, o.high);
        // 刚提交的近身实体已经参与碰撞，不能等淡入才看得到。
        if (jump || d < 10) o.until = 0;
        o.until ??= deadline;
        const arrival = o.until > now ? 1 - T.MathUtils.smoothstep(o.until-now, 0, .24) : 1;
        const cut = 255 - Math.round(255 * arrival * (1-lo-(hi-lo)*t));
        if (o.cut === cut) continue;
        o.cut = cut;
        if (o.lamp) o.lamp.cover = 1 - cut/255;
        if (o.panel >= 0) {
          signs.array[o.panel] = cut;
          signs.needsUpdate = true;
        }
        const b = o.batch;
        for (let i=0; i<o.count; i++) b.array[o.start+i] = cut;
        b.needsUpdate = true;
      }
    },
  };
}

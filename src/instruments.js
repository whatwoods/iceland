import * as T from 'three';
import { mirrorGlass, doorMirrors } from './world/rear-mirror.js';
import { originalDials, navigation, binnacles } from './dashboards.js';

// 数值为仪表台到转向轴末端的纵向距离，来自车模库 royale / raid-parts 的车内尺寸。
// 用转向轴为原点，底盘升高、原件落地和驾驶位调整时，表面仍然压在原来的表圈里。
const panels = {
  D: ['utility',0,220], C: ['heritage',0,240], box: ['utility',0,200], open:['sport',0,260],
  pickup:['gt',0,240], camper:['classic',.357,200], awd:['sport',0,300], B:['utility',.313,220],
  coupe:['heritage',0,260], gt:['gt',0,360], buggy:['gt',0,280], ev:['electric',0,320],
  classic:['heritage',0,300], super:['gt',0,400],
  mini: ['compact', .385, 240], giulia: ['classic', .347, 240], delta: ['sport', .355, 240],
  rx7: ['sport', .344, 300], s14: ['sport', .366, 280], stratos: ['sport', .341, 260],
  duster: ['utility', .393, 220], civic: ['gt', .388, 300], m3: ['sport', .375, 300],
  a45: ['gt', .347, 320], f150: ['utility', .345, 220], wrangler: ['utility', .347, 220],
  testa: ['classic', .327, 340], p959: ['classic', .337, 340], r8: ['gt', .345, 360],
  baja: ['raid', .344, 280], turbo: ['gt', .327, 400], raid: ['raid', .351, 280],
};
const ARC = 4.66;
const clamp = u => u < 0 ? 0 : u > 1 ? 1 : u;
const colors = { heritage: '#ffdf9a', electric:'#8ceafa', sport: '#ffbc66', classic: '#3a2717', gt: '#7ddfff', utility: '#bdffd7', compact: '#ffb257', raid: '#ffbc4d' };

// 刻度、单位和红线均为静态图集。两块副表也复用相同的 192px 表盘分区。
function paint(ctx, style, rpmLimit, maxRPM, maxSpeed, meters) {
  const ivory=style==='classic';
  const [face,ink,light,red]=meters?.palette || [ivory?'#e0ceaa':'#0d141c',ivory?'#2b2116':'#f6f8fa',colors[style],ivory?'#ad250f':'#ff4328'];
  const pale=parseInt(face.slice(1,3),16)>147;
  const digital=!pale && ['gt','electric','raid'].includes(style);
  ctx.clearRect(0, 0, 512, 512);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  function circle(r, color) {
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
  }
  function line(angle, from, to, width, color) {
    const a = Math.sin(angle), b = -Math.cos(angle);
    ctx.beginPath(); ctx.moveTo(a * from, b * from); ctx.lineTo(a * to, b * to);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  }
  function band(start,end,r,w,c) {
    ctx.beginPath();ctx.arc(0,0,r,start-Math.PI/2,end-Math.PI/2);
    ctx.lineWidth=w;ctx.strokeStyle=c;ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(96 + (i % 2) * 192, 96 + (i >> 1) * 192);
    circle(95, face);
    const haze=ctx.createLinearGradient(0,-94,0,94);
    haze.addColorStop(0,'rgba(0,0,0,.24)');
    haze.addColorStop(.23,'rgba(185,212,229,.045)');
    haze.addColorStop(.68,'rgba(0,0,0,.07)');
    haze.addColorStop(1,'rgba(0,0,0,.18)');
    circle(94,haze);
    const divisions = [maxRPM / 1000, maxSpeed / 20, 5, 0][i];
    if (i === 3) {
      ctx.font = 'bold 19px sans-serif'; ctx.fillStyle = light;
      ctx.fillText('GEAR', 0, -53);
      band(-2.42,2.42,84,2,light);
      line(-1.57,52,82,4,light);line(1.57,52,82,4,light);
    } else {
      const peak=i===0?ARC*(rpmLimit/maxRPM-.5):ARC*.5;
      if (i===0) band(peak,ARC*.5,87,9,red);
      if (digital) {
        band(-ARC*.5,peak,90,3,light);
        band(-ARC*.5,peak,69,1,light);
      }
      for (let j = 0; j <= divisions * 4; j++) {
        const u = j / (divisions * 4), a = ARC * (u - .5);
        const color = i === 0 && u * maxRPM >= rpmLimit ? red : j % 4 ? light : ink;
        line(a, j % 4 ? 82 : 73, 91, j % 4 ? 2 : 4, color);
        if (j % (i === 1 && divisions > 10 ? 8 : 4)) continue;
        ctx.fillStyle = color;
        const size=i===0?19:i===2?14:15;
        ctx.font = 'bold '+size+'px '+(pale?'serif':'sans-serif');
        const mark=i===0?j/4:j*5;
        ctx.fillText(String(mark),58*Math.sin(a),-58*Math.cos(a),Math.min(31,310/divisions*(i===1&&divisions>10?2:1)));
      }
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = light;
      ctx.fillText(['×1000', 'km/h', '%'][i], 0, -25);
    }
    ctx.restore();
  }
  ctx.font = 'bold 56px monospace'; ctx.fillStyle = ink;
  for (let n = 0; n < 12; n++) ctx.fillText((style === 'electric' ? '0123456789RD' : '0123456789RN')[n], 22 + 42 * n, 439);
  ctx.fillStyle = red; ctx.fillRect(409, 12, 54, 54);
  // 底图腾出的右下角竖向空间，横向采样时按屏幕宽高比还原。
  const shade = ctx.createLinearGradient(0,182,0,328);
  shade.addColorStop(0, '#172530'); shade.addColorStop(.5, face); shade.addColorStop(1, '#06080c');
  ctx.fillStyle = shade; ctx.fillRect(391,182,116,146);
  ctx.fillStyle = light;
  ctx.fillRect(435,188,28,2); ctx.fillRect(440,319,18,1);
  ctx.save(); ctx.translate(436, 109); circle(27, '#858b92'); circle(19, face); ctx.restore();
}

export function instruments(id, pivot, parent, daylight, meters) {
  const config = panels[id];
  if (!config) return;
  const [style, offset, maxSpeed] = config, [x, y, z] = pivot;
  const pale=meters ? parseInt(meters.palette[0].slice(1,3),16)>147 : style==='classic';
  const f = z + offset - .153;
  const compact = style === 'compact', raid = style === 'raid';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const ctx = canvas.getContext('2d');
  const geo = new T.BufferGeometry(), positions = [], coords = [], indices = [];
  const dials = [], glyphs = [];
  const layout=meters?.dials || originalDials[id];
  function uv(i, u, v, w, h) {
    const a = u / 512, b = 1 - v / 512, c = a + w / 512, d = b - h / 512;
    coords.splice(i * 2, 8, a, b, c, b, c, d, a, d);
  }
  let inclination = 0;
  function quad(cx, cy, cz, w, h, ...rect) {
    const i = positions.length / 3;
    const z1 = cz + inclination*h, z2 = cz - inclination*h;
    positions.push(cx+w,cy+h,z1, cx-w,cy+h,z1, cx-w,cy-h,z2, cx+w,cy-h,z2);
    indices.push(i, i+1, i+2, i, i+2, i+3);
    uv(i, ...rect);
    return i;
  }
  function dial(kind, cx, cy, cz, r, slope = 0) {
    inclination = slope;
    const t = ['rpm', 'speed', 'gas', 'gear'].indexOf(kind);
    quad(cx, cy, cz, r, r, t % 2 * 192, (t >> 1) * 192, 192, 192);
    if (kind !== 'gear') {
      const index = quad(cx, cy, cz - .001, 0, 0, 417, 23, 27, 27);
      dials.push({ t, cx, cy, cz:cz-.001, slope, r, index });
      quad(cx, cy, cz - .002, r * .125, r * .125, 405, 78, 62, 62);
    }
    if (kind === 'gas' || kind === 'rpm' && (layout ? layout.some(d=>d[0]==='gear') : compact || style==='gt')) return;
    const gear = kind !== 'speed', n = gear ? 1 : 3;
    const h = r * (kind === 'gear' ? .61 : .256);
    const yy = cy - r * (kind === 'gear' ? .1 : meters ? .436 : .5);
    for (let j = 0; j < n; j++) {
      const i = quad(cx + (n - 1 - 2*j) * h * .59, yy, cz - .002 + (yy-cy)*slope, h * .62, h, 2, 408, 40, 62);
      glyphs.push({ i, gear, divisor: 10 ** (n - j - 1), value: null });
    }
  }
  if (binnacles[id]) {
    const [a,b,c,w,h,slope] = binnacles[id];
    inclination = slope;
    quad(x+a/1000, y+b/1000, z+c/1000, w/1000, h/1000, 392,183,114,144);
  }
  if (layout) {
    for (const [kind,a,b,c,r,slope] of layout) dial(kind, x+a/1000, y+b/1000, z+c/1000, r/1000, slope);
  } else if (style === 'gt' || compact) {
    const a = compact ? 0 : x;
    dial(compact ? 'speed' : 'rpm', a, y + .051, f - .111, compact ? .089 : .073);
    dial('gear', a + .124, y + .045, f - .09, .041);
    dial(compact ? 'gas' : 'speed', a - .124, y + .045, f - .09, .041);
    if (compact) dial('rpm', x, y + .05, f - .101, .051);
  } else {
    for (const s of [1, -1]) dial(s === 1 ? 'rpm' : 'speed', x + s * (raid ? .075 : .081),
      y + (raid ? (s < 0 ? .037 : .045) : .043), f - (raid ? .054 : .094), raid ? .067 : style === 'utility' ? .064 : .069);
  }
  const pos = new T.Float32BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage);
  const tex = new T.Float32BufferAttribute(coords, 2).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position', pos); geo.setAttribute('uv', tex); geo.setIndex(indices);
  const mat = new T.MeshBasicMaterial({ map, alphaTest: .4, side: T.DoubleSide, toneMapped: false });
  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'instruments';
  parent.add(mesh);
  const mirror = mirrorGlass(id, pivot, z + offset, parent, meters?.mirror);
  const mirrors = doorMirrors(id, parent);
  if (mirror) mirrors.unshift(mirror);
  const navigator = navigation(id, pivot, parent, style, offset);
  let limit, maxRPM;
  return {
    mirror, mirrors, navigate: navigator?.draw,
    update(core, speed) {
      const { tel, spec } = core;
      if (spec.engine.redline !== limit) {
        limit = spec.engine.redline;
        maxRPM = Math.ceil((limit + 500) / 1000) * 1000;
        paint(ctx, style, limit, maxRPM, maxSpeed, meters);
        map.needsUpdate = true;
      }
      mat.color.setScalar(pale ? .51 + daylight.value * .36 : .74 + daylight.value * .26);
      const kmh = Math.abs(speed) * 3.6, rpm = tel.rpm || 0;
      const gear = speed < -.5 ? 10 : spec.engine.electric ? 11 : tel.gear > 0 ? Math.min(9, tel.gear) : 11;
      for (const d of dials) {
        const u = d.t === 0 ? rpm / maxRPM : d.t === 1 ? kmh / maxSpeed : tel.throttle || 0;
        const a = ARC * (clamp(u) - .5), dx = -Math.sin(a) * d.r, dy = Math.cos(a) * d.r;
        for (let j = 0; j < 4; j++) {
          const l = j < 2 ? .87 : -.14, w = (j === 0 || j === 3 ? 1 : -1) * (j < 2 ? .018 : .041);
          const v = dy*l - dx*w;
          pos.setXYZ(d.index + j, d.cx + dx*l + dy*w, d.cy + v, d.cz + d.slope*v);
        }
      }
      pos.needsUpdate = true;
      let changed = false;
      const v = Math.round(kmh);
      for (const g of glyphs) {
        const n = g.gear ? gear : g.divisor > 1 && v < g.divisor ? -1 : Math.floor(v / g.divisor) % 10;
        if (n === g.value) continue;
        g.value = n;
        tex.array[g.i * 2] = tex.array[g.i * 2 + 6] = (n < 0 ? 511 : 2 + n * 42) / 512;
        tex.array[g.i * 2 + 2] = tex.array[g.i * 2 + 4] = (n < 0 ? 511 : 42 + n * 42) / 512;
        changed = true;
      }
      if (changed) tex.needsUpdate = true;
    },
    dispose() {
      geo.dispose(); mat.dispose(); map.dispose(); navigator?.dispose();
      for (const pane of mirrors) { pane.geometry.dispose(); pane.material.dispose(); }
    },
  };
}

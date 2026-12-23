// 绕岛一圈：岛的轮廓加十三站，放在护照的旅途页。
import manifest from '../generated/manifest.js';
import { decodeLine } from '../world/line-codec.js';
import { points } from '../game/ring.js';
import { h, clock } from './kit.js';

const [west, , , north] = manifest.bounds;
const toBox = (x, y) => [(x - west) / 800, (north - y) / 800].map((v) => v.toFixed(1));
const path = (list) => list.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join('') + 'Z';
const outline = path(decodeLine(manifest.outline));

/** 接着上一站的方向走；还没定方向就找最近的一站。 */
function nextStop(r, car) {
  const n = points.length;
  if (r && r.last !== null && r.dir) return points[(r.last + r.dir + n) % n];
  const far = (pt) => Math.hypot(pt[0] - car.x, pt[1] - car.y);
  return points.filter((_, i) => i !== r?.last).reduce((a, b) => (far(b) < far(a) ? b : a));
}
export function ringBlock(p, car, navigate) {
  const r = p.ring, cert = p.certificate, mask = cert ? -1 : r?.mask || 0, at = points.map((pt) => toBox(...pt)), [cx, cy] = toBox(car.x, car.y);
  const been = points.filter((_, i) => mask & (1 << i)).length, map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  map.setAttribute('viewBox', '0 0 688 512');
  map.classList.add('ring-map');
  map.innerHTML = '<path class="coast" d="' + outline + '"/><path class="route" d="' + path(at) + '"/>' +
    at.map(([x, y], i) => '<circle class="stop' + (mask & (1 << i) ? ' on' : '') + '" cx="' + x + '" cy="' + y + '" r="9"/>').join('') +
    '<circle class="me" cx="' + cx + '" cy="' + cy + '" r="9"/>';
  return h('div.pp-ring', null, map, h('div', null,
    h('h3', null, '一号公路绕岛'),
    h('p', null, cert ? Math.round(cert.km) + ' 公里，' + cert.days + ' 天' : been + '/' + points.length + ' 站', r && !cert ? '　' + Math.round(r.km) + ' 公里　' + clock(r.seconds) : ''),
    cert ? '' : h('button', { onclick: () => navigate(nextStop(r, car)) }, '导航到下一站')));
}

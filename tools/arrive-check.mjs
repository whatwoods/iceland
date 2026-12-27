// 景点和温泉：从本区营地和本区每场赛事的起点沿导航开过去，进不进得了圈。遗车详查见 relic-check.mjs。
// node tools/arrive-check.mjs [--list] [--write]（--write：地标或路网变了，重写 src/generated/stops.js）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { world, project, coursePoint, nav, events as data } from './drive/island.mjs';
import { convergence } from '../src/world/projection.js';
import { arrived, place, RING } from '../src/game/arrive.js';
import { landmarkPosition } from '../src/game/discovery-models.js';

const { roads } = await world(), list = process.argv.includes('--list');
const t0 = performance.now();
const sites = JSON.parse(fs.readFileSync(new URL('../docs/data/landmarks.json', import.meta.url))).map((s) => place(roads, { ...s, start: landmarkPosition(s), view: project(s.camera.lat, s.camera.lon) }, null));
const cost = performance.now() - t0;
const stops = Object.fromEntries(sites.filter((s) => s.kind !== 'relic').map((s) => [s.id, (s.kind === 'sight' ? s.rings.slice(2) : [s.stop]).flat().map((v) => Math.round(v * 10) / 10)]));
const file = new URL('../src/generated/stops.js', import.meta.url);
if (process.argv.includes('--write')) fs.writeFileSync(file, '// tools/arrive-check.mjs --write 生成：景点、温泉旁最近的路。\nexport default ' + JSON.stringify(stops) + ';\n');
assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8').split('export default ')[1].slice(0, -2)), stops, '地标或路网变了，加 --write 重算');
const rad = Math.PI / 180;
/** 旧规则：进拍照机位的圈，车头还得朝着拍照的方向。 */
const before = (s, q) => Math.hypot(q.x - s.view[0], q.y - s.view[1]) < s.reach && Math.cos(Math.atan2(q.ux, q.uy) - (s.camera.heading_deg - convergence(s.camera.lon)) * rad) > 0.5;
const tally = { sight: [0, 0, 0, 0], hotspring: [0, 0, 0, 0] }, far = [], wildSprings = [];
for (const s of sites) {
  if (s.kind === 'relic') continue;
  if (s.far) { wildSprings.push(s.name_zh); continue; }
  const from = [data.camps.find((c) => c.id === s.region), ...data.events.filter((e) => e.region === s.region)];
  let hit = 0, old = 0, runs = 0;
  // 两种走法：护照给的（停在 stop 旁边）、地图上点图标的（图标旁最近的路）。
  for (const [i, goal] of [s.stop, s.start].entries()) for (const o of from) {
    const way = nav.trip(roads, [nav.snapRoad(roads, ...o.start), nav.snapRoad(roads, ...goal)]);
    // 游戏里离终点 15 米就算到了、收导航，之后不一定再往前开；温泉要停下来，只看停的地方。
    let ok = false, was = false;
    if (way.length < 14) { const h = nav.snapRoad(roads, ...goal); ok = arrived(s, h.x, h.y); }
    else for (let m = Math.max(0, way.length - (s.kind === 'sight' ? 3000 : 16)); m <= Math.max(0, way.length - 14); m += 2) {
      const q = coursePoint(way, m);
      if (arrived(s, q.x, q.y)) ok = true;
    }
    if (i && way.parts.length) for (let m = Math.max(0, way.length - 3000); m <= way.length; m += 5) { const q = coursePoint(way, m); if (s.kind === 'sight' ? before(s, q) : Math.hypot(q.x - s.start[0], q.y - s.start[1]) < RING.spring) was = true; }
    runs++;
    hit += ok;
    old += i && was;
    if (!ok) console.log('没触发：' + s.name_zh + ' 从 ' + (o.name || o.id));
  }
  const n = tally[s.kind], off = Math.hypot(s.stop[0] - s.start[0], s.stop[1] - s.start[1]);
  n[0]++; n[1] += hit === runs; n[2] += old === from.length; n[3] += runs;
  if (off > 1000) far.push([s.name_zh, (off / 1000).toFixed(1)]);
  if (list) console.log(s.kind === 'sight' ? '景点' : '温泉', s.name_zh, hit + '/' + runs, '（旧 ' + old + '/' + from.length + '）', '圈 ' + Math.round(s.reach) + ' 米，停在离图标 ' + Math.round(off) + ' 米');
}
for (const [k, [n, ok, old, runs]] of Object.entries(tally)) {
  console.log((k === 'sight' ? '景点 ' : '温泉 ') + n + ' 处，' + runs + ' 条路：每条都触发的 ' + ok + ' 处（旧规则 ' + old + ' 处）');
  assert.equal(ok, n);
}
assert.ok(wildSprings.length < 8);
console.log('要下路找的温泉 ' + wildSprings.length + ' 处：' + wildSprings.join('、'));
console.log('停车点离图标一公里以上的 ' + far.length + ' 处：' + far.map((v) => v.join(' ') + ' 公里').join('、'));
const relics = sites.filter((s) => s.kind === 'relic');
console.log('遗车 ' + relics.length + ' 处中，距最近道路不足 30 米的有 ' + relics.filter((s) => nav.snapRoad(roads, ...s.start).d < 30).length + ' 处');
console.log('现场给 60 处找路要 ' + cost.toFixed(0) + ' 毫秒');
console.log('景点检查全部通过');
process.exit(0);

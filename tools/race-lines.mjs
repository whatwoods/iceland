// 越野赛的线绕开深水和房子，可以重复跑：没毛病的线一个点也不动。
// node tools/race-lines.mjs [--check] [赛事号,…]：--check 只看不改。
// 用 m3-content.mjs 重新生成 events.js 以后，先跑它，再跑 race-tune.mjs。
import fs from 'node:fs';
import { world, events as data, buildCourse, coursePoint } from './drive/island.mjs';
const { nearBuildings, buildingHit } = await import('../src/world/objects.js'); // 要等 island.mjs 装好加载钩子

// ===== 数字都在这里 =====
const LINES = ['cross-02', 'cross-03', 'cross-04', 'cross-06', 'cross-08', 'cross-09']; // P7-LIST 第 2、19 条点名的五场，加上改用真实河网后进水的 cross-04
const DRY = 0.05; // 最矮的 Huracán 能涉 0.13 米，留一半多
const SIDE = 5; // 车在线两边会晃多少米；上了路只看 1.5 米（桥就这么宽）
const REACH = 140, GRID = 4; // 最多往旁边挪多少米、每格几米
const COST = { off: 0.004, turn: 0.12, road: 0.25, wet: 1e6, house: 1e6, steep: 40, beside: 6, tilt: 400 }; // beside：桥两边、路肩外就是水，能离远一点就离远一点
const TILT = 0.42; // 横着的坡超过这么陡，Hiace 会往下滑、爬不回来
const GRIDS = 4; // 发车区前几段两边都要干，不行就把起点往前收

const args = process.argv.slice(2), check = args.includes('--check'), only = args.find((a) => !a.startsWith('--'))?.split(',') || LINES;
const { ground, focus } = await world(), road = {}, near = { nearest: {} };
const onRoad = (x, y) => !!ground.contact(x, y, undefined, near).hit;
const wetAt = (x, y) => (onRoad(x, y) ? 0 : ground.geo.waterDepth(x, y));
/** 一小段线的毛病：水、房子、陡坎；走在公路上的米数。 */
function look([ax, ay], [bx, by]) {
  const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, n = Math.ceil(len / 4);
  let wet = 0, house = 0, steep = 0, paved = 0, beside = 0, tilt = 0, lean = 0, was = null, wasOn = false;
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n, y = ay + ((by - ay) * i) / n, on = onRoad(x, y), h = ground.height(x, y);
    paved += on;
    // 上下公路的路基也算陡坎，两头都在路上才不算。
    if (was !== null && !(on && wasOn)) steep += Math.max(0, Math.abs(h - was) / (len / n) - 0.25) * 4;
    was = h; wasOn = on;
    const side = on ? 0 : Math.abs(ground.height(x + uy * 4, y - ux * 4) - ground.height(x - uy * 4, y + ux * 4)) / 8;
    if (side > TILT) tilt++;
    lean += Math.max(0, side - TILT + 0.12);
    if (on) for (const o of [-SIDE, -3, 3, SIDE]) beside = Math.max(beside, wetAt(x + uy * o, y - ux * o));
    for (const o of on ? [-1.5, 0, 1.5] : [-SIDE, -2.5, 0, 2.5, SIDE]) {
      const px = x + uy * o, py = y - ux * o;
      wet = Math.max(wet, wetAt(px, py));
      if (buildingHit(px, py, nearBuildings(px, py))) house++;
    }
  }
  return { wet, house, steep, beside, tilt, lean, paved: paved / (n + 1), len };
}
async function survey(e) {
  let wet = 0, deep = 0, house = 0, tilt = 0, paved = 0, length = 0;
  for (let i = 1; i < e.points.length; i++) {
    if (i % 4 === 1) await focus(...e.points[i]);
    const v = look(e.points[i - 1], e.points[i]);
    if (v.wet > DRY) wet += v.len;
    deep = Math.max(deep, v.wet); house += v.house; tilt += v.tilt; paved += v.paved * v.len; length += v.len;
  }
  return { wet: Math.round(wet), deep: +deep.toFixed(2), house, tilt, paved: Math.round(paved), length: Math.round(length) };
}
async function reroute(e) {
  const pts = e.points, n = pts.length, K = REACH / GRID, W = 2 * K + 1;
  const side = pts.map((_, i) => { const a = pts[Math.max(0, i - 2)], b = pts[Math.min(n - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
  const at = (i, k) => [pts[i][0] + side[i][0] * (k - K) * GRID, pts[i][1] + side[i][1] * (k - K) * GRID];
  let cost = Float64Array.from({ length: W }, (_, k) => COST.off * Math.abs(k - K) * GRID);
  const from = [];
  for (let i = 1; i < n; i++) {
    if (i % 4 === 1) await focus(...pts[i]);
    const next = new Float64Array(W).fill(Infinity), back = new Int16Array(W);
    for (let k = 0; k < W; k++) for (let j = Math.max(0, k - 3); j <= Math.min(W - 1, k + 3); j++) {
      const flat = cost[j] + COST.off * Math.abs(k - K) * GRID + COST.turn * ((k - j) * GRID) ** 2 / 16;
      if (flat >= next[k]) continue;
      const v = look(at(i - 1, j), at(i, k)), all = flat + (v.wet > DRY || (i <= GRIDS && v.beside > DRY) ? COST.wet : 0) + (v.house ? COST.house : 0) + v.steep * COST.steep + v.lean * COST.tilt + (v.beside > DRY ? COST.beside : 0) + v.paved * COST.road;
      if (all < next[k]) { next[k] = all; back[k] = j; }
    }
    from.push(back); cost = next;
  }
  let k = cost.indexOf(Math.min(...cost));
  const path = [k];
  for (let i = n - 2; i >= 0; i--) path.unshift((k = from[i][k]));
  return pts.map((p, i) => {
    if (path[i] === K) return p;
    const q = at(i, path[i]), hit = onRoad(...q) && ground.roads.nearest(...q, 8);
    // 借公路过水的地方走路中间：桥窄，压着边就掉下去了。
    return (hit ? [hit.x, hit.y] : q).map(Math.round);
  });
}
let left = 0;
for (const e of data.events.filter((e) => e.points && only.includes(e.id))) {
  const was = await survey(e);
  if (!was.wet && !was.house && !was.tilt) { console.log(e.id, '没毛病，不动', JSON.stringify(was)); continue; }
  if (check) { left++; console.log(e.id, '有毛病', JSON.stringify(was)); continue; }
  const t = Date.now(), old = e.points;
  let now = was, cut = 0;
  // 发车区泡在水里：往前收，最多收八个点。
  await focus(...e.points[0]);
  const wetStart = () => { for (let i = 1; i <= GRIDS; i++) { const v = look(e.points[i - 1], e.points[i]); if (v.wet > DRY || v.beside > DRY) return true; } };
  while (cut < 8 && wetStart()) { e.points = e.points.slice(1); cut++; }
  // 一次最多挪 REACH，不够就从新线再挪。
  for (let turn = 0; turn < 3 && (now.wet || now.house || (now.tilt && !turn)); turn++) { e.points = await reroute(e); now = await survey(e); }
  const points = e.points, moved = points.filter((p) => !old.includes(p)).length;
  const first = coursePoint(buildCourse(ground.roads, e), 0, road);
  e.start = [Math.round(first.x), Math.round(first.y)];
  e.length = Math.round(buildCourse(ground.roads, e).length);
  e.rev = (e.rev || 0) + 1; // 旧的个人最佳和幽灵不再拿来比，奖牌留着（progress.js 的 retire）。
  if (now.wet || now.house) left++;
  console.log(e.id, `起点收了 ${cut} 个点，挪了 ${moved}/${points.length} 个点`, JSON.stringify(was), '→', JSON.stringify(now), ((Date.now() - t) / 1000).toFixed(0) + ' 秒');
}
if (!check) fs.writeFileSync(new URL('../src/generated/events.js', import.meta.url), 'export default ' + JSON.stringify(data) + ';\n');
process.exit(left ? 1 : 0);

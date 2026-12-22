// 真岛上的接口检查。任何一条不过退出码 1。
import { cars, world, motion, objects, waypoint, project, run, plain, STEP, OX, OY } from './island.mjs';
const w = await world(), { ground, roads, geo } = w;
let failed = 0;
const check = (name, ok, ...info) => { if (!ok) failed++; console.log(ok ? '过  ' : '没过', name, ...info); };
const num = (v, n = 2) => +v.toFixed(n);
{
  const [cx, cy] = project(63.419, -19.006);
  await w.focus(cx, cy);
  const all = objects.nearBuildings(cx, cy);
  const b = all.find((q) => {
    const nx = -Math.sin(q[4]), ny = Math.cos(q[4]);
    return q[2] > 8 && all.every((o) => o === q || Math.hypot(o[0] - q[0] - nx * 16, o[1] - q[1] - ny * 16) > 17 + o[2] / 2);
  });
  const nx = -Math.sin(b[4]), ny = Math.cos(b[4]), wall = b[3] * .46, m = motion(ground, 'C');
  m.reset(b[0] + nx * (wall + 22), b[1] + ny * (wall + 22), Math.atan2(-nx, -ny));
  m.settle(m.x, m.y, m.heading, 12);
  let hit = 0, near = 99;
  run(m, 5, (t) => {
    hit = Math.max(hit, m.impact);
    near = Math.min(near, (m.x - b[0]) * nx + (m.y - b[1]) * ny);
    return { gas: t < 1.2 ? .4 : 0 };
  });
  check('撞房停在墙外', hit > .2 && near > wall + 1.4 && m.collisions > 0, num(near), '墙面', num(wall), 'impact', num(hit), '次', m.collisions);
}
{
  const e = roads.edges.find((q) => q && q.attr[4] && q.length > 150 && q.attr[0] === '1'), s = e.segs[e.segs.length >> 1];
  await w.focus(s.x, s.y);
  const m = motion(ground, 'C'), a = Math.atan2(s.dx, s.dy) + .12;
  m.reset(s.x, s.y, a);
  m.settle(s.x, s.y, a, 22);
  let off = 0;
  run(m, 6, () => { off = Math.max(off, roads.nearest(m.x, m.y, 30)?.d ?? 99); return { gas: .6 }; });
  check('桥栏挡得住', off < s.half + .85, '最大离中线', num(off), '半宽', s.half, '末速', num(m.speed, 1));
}
const q = waypoint(roads, [63.45, -19.2, '1']), way = Math.atan2(q.s.dx, q.s.dy);
await w.focus(q.x, q.y);
{
  const m = motion(ground, 'C');
  m.reset(q.x, q.y, way);
  m.settle(q.x, q.y, way, 20);
  run(m, 1, () => ({ gas: .3 }));
  const x = m.x, v = Math.hypot(m.vx, m.vy);
  m.x += .8; m.vx *= .5; m.vy *= .5;
  run(m, STEP / 2);
  const v1 = Math.hypot(m.vx, m.vy);
  check('外面改的位置和速度带进刚体', m.x - x > .7 && Math.abs(v1 / v - .5) < .03, num(m.x - x), num(v1 / v));
  m.vz += 6;
  const h = m.h;
  let top = 0;
  run(m, 3, () => { top = Math.max(top, m.h - h); return {}; });
  check('弹起后落稳', top > 1.4 && top < 2.4 && Math.abs(m.roll) < .1 && m.core.tel.grounded === 4, num(top));
  m.reset(q.x, q.y, way);
  run(m, 4, () => ({ brake: 1 }));
  check('玩家按住刹车倒车', m.speed < -2, num(m.speed, 1));
  m.reset(q.x, q.y, way);
  run(m, 4, () => ({ brake: 1, pilot: true }));
  check('自动驾驶按住刹车不倒', Math.abs(m.speed) < .1);
  m.reset(q.x, q.y, way);
  run(m, 2, () => ({ gas: .5, steer: .5 }));
  const turned = Math.atan2(Math.sin(m.heading - way), Math.cos(m.heading - way));
  check('右打方向车头向右', turned > .1 && m.steer > 0, num(turned));
  m.mark();
  m.step(STEP, { gas: 1, brake: 0, steer: 0 });
  const end = m.x;
  m.beginView(.5);
  const mid = m.x;
  m.endView();
  check('插值取中点并还原', Math.abs(mid - (m.last.x + end) / 2) < 1e-6 && m.x === end);
}
for (const id of Object.keys(cars)) {
  const m = motion(ground, id);
  m.reset(q.x, q.y, way);
  run(m, 2);
  const sag = m.core.wheels.map((z) => z.shown - z.droop);
  check(id + ' 静止贴地', Math.abs(m.h - ground.contact(m.x, m.y).h) < .07 && sag.every((z) => Math.abs(z) < .05), num(m.h - ground.contact(m.x, m.y).h, 3), sag.map((z) => num(z, 3)).join());
}
{
  const m = motion(ground, 'camper');
  m.reset(q.x, q.y, 0);
  m.core.reset({ x: q.x - OX, z: OY - q.y, heading: 1, roll: 2.6, drop: 1.4 });
  m.pullOut();
  const t = run(m, 8, () => !m.righted && {});
  run(m, 1);
  check('翻车后自己扶正', m.righted === 1 && Math.abs(m.roll) < .2, num(t, 1) + ' s');
}
{
  // 水：深过涉水能力就熄火，1.25 秒后回到岸上。
  const f = plain(1);
  f.geo.waterDepth = (x, y) => (y - OY > 30 ? 1.4 : 0);
  f.geo.type = () => 4;
  const land = f.contact;
  f.contact = (x, y, h, r) => { land(x, y, h, r); r.hit = null; return r; };
  const m = motion(f, 'D');
  m.reset(OX, OY, 0);
  m.settle(OX, OY, 0, 12);
  run(m, 12, () => !m.recoveries && { gas: .8 });
  check('深水熄火后回岸', m.recoveries === 1 && m.y - OY < 31 && m.splashes === 1, num(m.y - OY, 1));
}
{
  const cold = { winter: () => false, wet: () => 0, cold: () => true }, stop = {};
  for (const snow of [0, .3, 1]) {
    const m = motion(plain(0), 'C', { climate: cold, roadAt: (o) => Object.assign(o, { snow, ice: 0 }) });
    m.reset(OX, OY, 0);
    m.settle(OX, OY, 0, 20);
    run(m, 20, () => m.speed > .2 && { brake: 1 });
    stop[snow] = num(m.y - OY, 1);
  }
  check('雪越多刹得越远', stop[0.3] > stop[0] * 1.1 && stop[1] > stop[0.3] * 1.3, JSON.stringify(stop));
}
process.exit(failed ? 1 : 0);

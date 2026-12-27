// 第三期的逻辑检查：改装、性能分、换套、天赋和连段。node tools/p3-check.mjs
// 有意改了某台车的出厂参数时，用 --print 打出新的 FACTORY 换上。
import './drive/hooks.mjs';
import { createHash } from 'node:crypto';
const { rig, measure, mark } = await import('./drive/measure.mjs');
const { run } = await import('./drive/island.mjs');
const { makeSpec, SPECS } = await import('../src/drive/specs.js');
const { default: hubs } = await import('../src/generated/garage.js');
const { default: sheet } = await import('../src/generated/parts-sheet.js');
const { default: limits } = await import('../src/generated/drive-limits.js');
const { cars, isTwoWheel } = await import('../src/drivetrain.js');
const P = await import('../src/drive/parts.js');
const W = await import('../src/game/workshop.js');
const M = await import('../src/game/mastery.js');
const { Combo, tricks } = await import('../src/game/activities.js');
const { newProgress, settleRace } = await import('../src/game/progress.js');
const { tell } = await import('../src/game/bus.js');

const ids = Object.keys(cars), sha = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12);
const factory = Object.fromEntries(ids.map((id) => [id, sha(makeSpec(id, hubs[id].hubs))]));
if (process.argv.includes('--print')) {
  console.log(JSON.stringify(factory));
  process.exit(0);
}
// 第一行除 Jimny 的 2H 标定和 Hiace 的直列标签外保留 e7f2271 原始参数，下面是扩充车库的标定。
const FACTORY = {
  D: '25561172db63', C: '1134732c2770', box: '0ae2c04c4d2f', open: 'a0a7264352a6', pickup: '872957a9a6ab', camper: '9eb4449c5219', awd: '111fba6e417a', B: '44a4820d9c0f', coupe: 'bddfaa3a1039', gt: 'ac841d6775e2', buggy: 'fd08aefa8e1a', ev: '033aa241fcf6', classic: 'e3300d35891f', super: 'c775a7d5626f',
  mini: '9c4ce28d7964', giulia: '167525d1ef63', delta: 'e619b60bee60', rx7: '8996cd657e24', s14: '065baf3c0798', stratos: '10863ce82362', duster: '2c7290b29c88',
  civic: 'e0c62851e4c4', m3: 'f34a34c45f0d', a45: '9e9feabb5d4a', f150: '887cf1bf0ce9', wrangler: 'bd0705b58986',
  testa: '8ce94f82f488', p959: '086a63ab0b2f', r8: '7d4d796b77aa', baja: '7d5fec43b9e3', turbo: '74f44d6c29a0', raid: '2a88b3e62c19',
};
let failed = 0, passed = 0;
const ok = (name, good, note = '') => {
  good ? passed++ : failed++;
  if (!good) console.log('不过  ' + name + (note ? '：' + note : ''));
};
const throws = (run) => { try { run(); } catch (e) { return e.message; } return ''; };
const fresh = (id, money = 1e7) => Object.assign(newProgress(id), { owned: [...ids], money });

// ===== 参数 =====
for (const [name, data] of Object.entries({ SPECS, SCORE: P.SCORE, FACTORY, hubs, sheet, limits }))
  ok('车型目录一致 ' + name, Object.keys(data).length === ids.length && ids.every((id) => data[id]));
for (const id of ids) {
  const { hubs: wheels, length, height, width } = hubs[id], [fl, fr, rl, rr] = wheels;
  const s = makeSpec(id, wheels), row = sheet[id];
  ok('出厂参数不变 ' + id, factory[id] === FACTORY[id], factory[id]);
  ok('空改装等于出厂 ' + id, sha(makeSpec(id, hubs[id].hubs, { tyres: 0, power: 0, lift: 0, brakes: 0, light: 0, gearbox: 0, tune: {} })) === factory[id]);
  ok('目录车级和分段一致 ' + id, cars[id].grade === P.gradeAt(P.SCORE[id]));
  ok('驱动形式和赛事分类一致 ' + id, isTwoWheel(id) === (s.drive !== 'awd'));
  const full = makeSpec(id, wheels, { power: 3, tyres: 3, brakes: 3, light: 3, lift: 3, gearbox: 3 });
  ok('改装保留驱动与动力形式 ' + id, full.drive === s.drive && full.engine.cylinders === s.engine.cylinders &&
    full.engine.electric === s.engine.electric && full.engine.rotors === s.engine.rotors && full.gearbox.ratios.length === s.gearbox.ratios.length);
  ok('各段动力逐级提升 ' + id, [0, 1, 2, 3].map(power => makeSpec(id, wheels, { power }).engine.power)
    .every((v, n, a) => Number.isFinite(v) && v > (a[n - 1] || 0)));
  if (id === 'D') ok('吉姆尼 2H 后驱四缸、五速、改装动力', s.drive === 'rwd' && s.engine.cylinders === 4 &&
    s.gearbox.ratios.length === 5 && s.engine.power === 75 && Math.abs(full.engine.power - 95.25) < .001);
  if (id === 'camper') ok('1982 Hiace 后驱直列四缸', s.drive === 'rwd' && s.engine.cylinders === 4 && s.engine.layout === 'inline');
  if (id === 'rx7') ok('RX-7 双转子后驱及点火脉冲', s.drive === 'rwd' && s.engine.rotors === 2 &&
    s.engine.cylinders === 2 * s.engine.rotors && s.engine.turbo && s.gearbox.ratios.length === 5);
  if (id === 'ev') ok('电驱四轮单速', s.drive === 'awd' && s.engine.electric && !s.engine.cylinders && s.gearbox.ratios.length === 1);
  ok('轮径与轴距 ' + id, s.wheelbase === fl[2] - rl[2] && s.front.radius === fl[1] && s.rear.radius === rl[1] && s.front.track === fl[0] - fr[0]);
  ok('车身和离地间隙 ' + id, s.size[0] >= Math.max(s.front.track, s.rear.track) && s.size[0] <= width + .01 && Math.abs(s.size[1] - height) < .05 && Math.abs(s.size[2] - length) < .01 && s.clearance === cars[id].clearance);
  // 老车的后轮距按前轮算，保留原标定。
  if (SPECS[id][2].rear?.track != null) ok('后轮距 ' + id, s.rear.track === rl[0] - rr[0]);
  ok('台架表完整 ' + id, row.base.length === 6 && row.base[1] >= mark(id) && row.base[0] < 60 && Object.values(row).flat(2).every((v) => v > 0 && Number.isFinite(v)));
  for (const key of [...Object.keys(P.PARTS), ...Object.keys(P.SLIDES)]) {
    const count = P.PARTS[key] ? P.PARTS[key].levels.length - 1 : 2;
    ok('改装台架表 ' + id + ' ' + key, row[key]?.length === count && row[key].every((v) => v.length === 6));
  }
  for (const level of ['easy', 'normal', 'sport', 'raw']) {
    const v = limits[id]?.[level];
    const required = level === 'easy' || level === 'normal' ? 0 : 2;
    ok('导航台架表 ' + id + ' ' + level, v?.length === 4 && v.every(Number.isFinite) && v.slice(required).every((n) => n > 0));
  }
}
// 四驱 V10 使用自吸扭矩曲线，峰值扭矩和峰值功率分别出现在两个转速区间。
{
  const { spec, powertrain } = rig('r8', {}).core;
  const { engine, gearbox } = spec;
  ok('R8 自吸 V10 和七速四驱', !engine.turbo && engine.cylinders === 10 && engine.layout === 'v' && gearbox.ratios.length === 7 && spec.drive === 'awd');
  ok('R8 5.2 FSI 扭矩与功率', Math.abs(powertrain.torqueAt(6500) - 540) < 1 && Math.abs(powertrain.torqueAt(8000) * 8000 * Math.PI / 30000 - 410) < 1);
}
// 驾驶特征要能在内核的满负荷曲线上测到。末列是峰值扭矩附近的转速和标称功率转速。
const curves = {
  mini: [240, 2600, 5500], giulia: [142, 4500, 6000], delta: [314, 2500, 5750],
  rx7: [294, 5000, 6500], s14: [265, 4800, 6400], stratos: [226, 4000, 7000], duster: [240, 1750, 4000],
  civic: [400, 3500, 6500], m3: [365, 4900, 7900], a45: [475, 3750, 6000],
  f150: [545, 3110, 5300], wrangler: [369, 2950, 5100], testa: [490, 4500, 6300],
  p959: [500, 5000, 6500], turbo: [800, 3250, 6750],
};
for (const [id, [torque, torqueAt, powerAt]] of Object.entries(curves)) {
  const { spec, powertrain } = rig(id, {}).core;
  const { engine, gearbox } = spec, pts = engine.curve;
  const peak = powertrain.torqueAt(powerAt) * powerAt * Math.PI / 30000;
  ok('扭矩曲线有序且覆盖红线 ' + id, pts[0][0] === 0 && pts.at(-1)[0] === 1 &&
    pts.every(([rpm, nm], i) => nm > 0 && (!i || rpm > pts[i - 1][0])));
  ok('满负荷扭矩及功率 ' + id, Math.abs(powertrain.torqueAt(torqueAt) / torque - 1) < .01 &&
    Math.abs(peak / engine.power - 1) < .01, [powertrain.torqueAt(torqueAt), peak].join(' '));
  ok('前进挡依次减小 ' + id, gearbox.ratios.every((r, i, all) => r > 0 && (!i || r < all[i - 1])));
}
// ===== 分数、价格、资格 =====
for (const id of ids) {
  let last = 0;
  for (let i = 0; i < 4; i++) {
    const s = P.scoreOf(id, { power: i, light: i, brakes: i, gearbox: i });
    ok('分数随档位涨 ' + id, s > last && s <= 999, String(s));
    last = s;
  }
  const old = { tyres: 1, power: 2, lift: 1 }, p = fresh(id);
  p.setup[id] = old;
  ok('老存档的件算买过 ' + id, ['tyres', 'power', 'lift'].every((k) => W.priceOf(id, k, old[k], old) === 0));
  ok('老存档换回再装不花钱 ' + id, (W.fitPart(p, id, 'power', 0), W.fitPart(p, id, 'power', 2)) === 0 && p.setup[id].power === 2);
  for (const key of Object.keys(P.PARTS)) W.fitPart(p, id, key, 3);
  const best = P.entryGrade(id, p.setup[id]);
  for (const key of Object.keys(P.PARTS)) W.fitPart(p, id, key, 0);
  ok('拆件不掉赛事资格 ' + id, P.entryGrade(id, p.setup[id]) === best && 'DCBAS'.indexOf(best) >= 'DCBAS'.indexOf(cars[id].grade));
}
{
  const p = fresh('D', 1000), cost = W.priceOf('D', 'power', 3);
  ok('钱不够说差多少', throws(() => W.fitPart(p, 'D', 'power', 3)).replace(/\D/g, '') === String(cost - 1000));
  ok('钱不够不扣也不装', p.money === 1000 && !p.setup.D?.power);
  p.owned = ['D'];
  ok('没有的车装不了', !!throws(() => W.fitPart(p, 'gt', 'power', 1)));
  ok('便宜车几千、超跑几万', W.priceOf('D', 'power', 1) < 10000 && W.priceOf('super', 'power', 3) > 30000, [W.priceOf('D', 'power', 1), W.priceOf('super', 'power', 3)].join(' '));
  ok('没跨级对手照旧', P.rivalStrength('D', {}) === 0.73 && P.rivalStrength('super', {}) === 1.2);
}
// ===== 滑块、三套 =====
{
  const p = fresh('D');
  ok('没装件滑块锁着', !!throws(() => W.slide(p, 'D', 'psi', 3)));
  W.fitPart(p, 'D', 'tyres', 1);
  W.fitPart(p, 'D', 'tyres', 2);
  W.fitPart(p, 'D', 'tyres', 0);
  W.slide(p, 'D', 'psi', 9);
  ok('滑块夹在正负五', p.setup.D.tune.psi === 5);
  p.setup.D.set = 'road';
  W.useSet(p, 'D', 'snow');
  ok('换雪地套带上钉胎', p.setup.D.tyres === 2);
  W.useSet(p, 'D', 'gravel');
  ok('换砂石套带上全地形', p.setup.D.tyres === 1);
  const back = JSON.parse(JSON.stringify(p));
  W.useSet(back, 'D', 'road');
  ok('存盘再读，公路套原样回来', back.setup.D.tyres === 0 && back.setup.D.tune.psi === 5);
  W.resetTune(back, 'D');
  ok('还原只动滑块', !Object.keys(back.setup.D.tune).length && back.setup.D.tyres === 0);
  ok('老存档按胎认套', W.activeSet({ tyres: 2 }) === 'snow' && W.activeSet({}) === 'road');
}
// ===== 每件每档都有差别，表和实测对得上 =====
const near = (a, b, k) => Math.abs(a / b - 1) < k;
for (const id of ids)
  for (const key of Object.keys(P.PARTS)) {
    // 悬挂升高主要换来涉水深度，这一项不在台架表里，单独并进来比。
    const rows = [[1, 1, 1, 1, 1, 1], ...sheet[id][key]].map((v, i) => [...v, W.figures(id, { [key]: i }).wade]);
    for (let i = 1; i < rows.length; i++) {
      const v = rows[i], prev = rows[i - 1], name = id + ' ' + key + i;
      ok('有差别 ' + name, v.some((a, n) => Math.abs(a - prev[n]) >= 0.01), v.join(' '));
      if (key === 'power' || key === 'light' || key === 'gearbox') ok('加速更快 ' + name, v[0] < prev[0]);
      if (key === 'power') ok('极速更高 ' + name, v[1] > prev[1]);
      if (key === 'brakes') ok('刹得更近 ' + name, v[2] < prev[2]);
    }
  }
for (const [id, setup] of [['D', {}], ['open', { power: 2 }], ['gt', { tyres: 3 }], ['box', { light: 3 }], ['m3', { light: 3 }], ['a45', { tyres: 1 }], ['turbo', { gearbox: 2 }]]) {
  const real = measure(id, setup), f = W.figures(id, setup), got = [f.acc, f.top, f.stop, f.grip, f.rough, f.snow];
  ok('表和实测一致 ' + id, real.every((v, i) => near(v, got[i], 0.03)), real.map((v) => v.toFixed(2)) + ' / ' + got.map((v) => v.toFixed(2)));
}
// ===== 极端组合不飘、不翻 =====
{
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), deg = 180 / Math.PI;
  let seed = 11;
  for (let i = 0; i < ids.length * 2; i++) {
    // 第一轮保留老检查，第二轮取高位，避免每次 12 次取值后低两位循环到同一套件。
    const r = (n) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return i < ids.length ? seed % n : Math.floor(seed / 2 ** 32 * n);
    }, end = () => r(2) * 10 - 5;
    const id = ids[i % ids.length], s = { power: r(4), light: r(4), tyres: r(4), lift: r(4), brakes: r(4), gearbox: r(4), tune: { psi: end(), stiff: end(), tail: end(), bias: end(), lock: end(), ratio: end() } };
    let m = rig(id, s), roll = 0, drift = 0;
    run(m, 12, () => ({ gas: 1 }));
    const h = m.heading;
    run(m, 4, () => { drift = Math.max(drift, Math.abs(wrap(m.heading - h)) * deg); return { gas: 1 }; });
    const b = m.heading;
    run(m, 7, () => m.speed > 1 && { brake: 1 });
    const pull = Math.abs(wrap(m.heading - b)) * deg;
    m = rig(id, s, 0, 80);
    run(m, 5, (t) => { roll = Math.max(roll, Math.abs(m.roll) * deg); return { gas: 0.6, steer: Math.floor(t / 1.1) % 2 ? -1 : 1 }; });
    ok('稳 ' + id, drift < 1 && pull < 4 && roll < 14, [drift, pull, roll].map((v) => v.toFixed(1)).join(' ') + ' ' + JSON.stringify(s));
  }
}
// ===== 天赋树 =====
const lasts = new Set();
for (const id of ids) {
  const t = M.tree(id), p = fresh(id);
  ok('九格 ' + id, t.length === 9 && new Set(t.map((n) => n.id)).size === 9);
  lasts.add(t.at(-1).name + t.at(-1).text);
  ok('一开始点不亮 ' + id, !!throws(() => M.light(p, id, 'a0')) && !!throws(() => M.light(p, id, 'x')));
  p.mastery[id] = { points: 99999, all: 99999, got: [], seen: [] };
  ok('要按顺序 ' + id, !!throws(() => M.light(p, id, 'a1')));
  for (const n of t) M.light(p, id, n.id);
  const spent = 99999 - p.mastery[id].points;
  ok('点满的点数 ' + id, spent > 3800 && spent < 4600, String(spent));
  ok('点满没有下一格 ' + id, M.nextNode(p, id) === null);
}
ok('每台车的最后一格各不相同', lasts.size === ids.length);
// ===== 每个效果真的作用在分上 =====
const lit = (id, ...nodes) => { const p = fresh(id); p.mastery[id] = { points: 0, all: 0, got: nodes, seen: [] }; return { p, q: M.perks(p, id) }; };
const only = (id) => lit(id, 'x').q;
const score = (q, moves, surface = 0) => { const c = new Combo(); c.perks = q; c.surface = surface; for (const m of moves) c.add(tricks[m], 100); return c; };
const pts = (...a) => score(...a).points, plain = (moves) => score(M.NONE, moves).points;
ok('Jimny 擦身三倍', pts(only('D'), ['near']) === 3 * plain(['near']));
ok('GTI 好弯三倍', pts(only('C'), ['bend']) === 3 * plain(['bend']));
ok('MX-5 好弯倍率加一', score(only('open'), ['near', 'bend']).multiplier === 2);
ok('Hiace 什么都双倍', ['near', 'drift', 'fast', 'rough'].every((k) => pts(only('camper'), [k]) === 2 * plain([k])));
ok('22B 只在冰雪上翻倍', pts(only('awd'), ['drift'], 5) === 2 * plain(['drift']) && pts(only('awd'), ['drift'], 0) === plain(['drift']));
ok('240Z 越漂越值', pts(only('coupe'), Array(20).fill('drift')) > 1.6 * plain(Array(20).fill('drift')));
ok('Model 3 贴尾三倍', pts(only('ev'), ['draft']) === 3 * plain(['draft']));
ok('猛禽飞跃翻倍', pts(only('buggy'), ['jump']) === 2 * plain(['jump']));
ok('S1 砂石多一半', pts(only('classic'), ['rough'], 1) === 1.5 * plain(['rough']) && pts(only('classic'), ['rough'], 2) === plain(['rough']));
ok('倍率上限加一', score(lit('open', 'b0', 'b1', 'b2').q, Array(30).fill('near')).multiplier === score(M.NONE, Array(30).fill('near')).multiplier + 1);
{
  const car = (o) => ({ id: 'box', speed: 5, impact: 0, water: 0, slip: 0, air: false, hit: true, surface: 0, ...o });
  const wet = (q) => { const c = new Combo(); c.perks = q; c.step(0.1, car({ water: 0.4 }), fresh('box')); return c.points; };
  ok('卫士涉水算连段', wet(only('box')) > 0 && wet(M.NONE) === 0);
  const bump = (q, times) => { const c = new Combo(), p = fresh('B'); c.perks = q; c.add(tricks.near, 500); for (let i = 0; i < times; i++) { c.step(0.1, car({ impact: 1 }), p); c.timer = 9; for (let k = 0; k < 12; k++) c.step(0.1, car(), p); } return c.points > 0; };
  ok('H1 撞不断', bump(only('B'), 5) && !bump(M.NONE, 1));
  const g = lit('D', 'b0', 'b1').q;
  ok('扛一下只扛一次', bump(g, 1) && !bump(g, 2));
  const quick = (q) => { const c = new Combo(), p = fresh('super'); c.perks = q; c.top = 60; for (let i = 0; i < 25; i++) c.step(0.1, car({ speed: 55 }), p); return c.points; };
  ok('Huracán 两秒一次全速', quick(only('super')) > 0 && quick(M.NONE) === 0);
  const hold = lit('open', 'b0', 'b1').q;
  ok('连段多撑一秒', score(hold, ['near']).timer === score(M.NONE, ['near']).timer + 1);
}
{
  const race = { success: true, rank: 1, rewound: false }, bonus = (id, r, ...nodes) => { const { p, q } = lit(id, ...nodes), gain = { money: 10000, xp: 1000 }, before = p.money; M.raceBonus(p, r, gain, q); return [gain.money, gain.xp, p.money - before]; };
  ok('Vantage 干净夺冠加五成', bonus('gt', race, 'x').join() === '15000,1000,5000');
  ok('用了倒带就没有', bonus('gt', { ...race, rewound: true }, 'x').join() === '10000,1000,0');
  ok('奖金车手加两成', bonus('open', race, 'a0', 'a1')[0] === 12000);
}
// ===== 熟练点从总线来 =====
{
  const p = fresh('D');
  let now = 'D', bonus = 0, ready = 0;
  const off = M.listen({ car: () => now, onGain: (_p, _id, _n, r) => (ready += r), onBonus: (m) => (bonus += m) });
  tell('chain', { p, points: 900, car: 'D', kinds: {} });
  ok('连段攒点', M.bond(p, 'D').points === M.GAIN.chain(900));
  p.owned = ['D'];
  tell('chain', { p, points: 900, car: 'super', kinds: {} });
  ok('借来的车不攒', !p.mastery.super);
  for (let i = 0; i < 4; i++) tell('race', { p, race: { success: true, elapsed: 180, medal: 3, event: { region: 'south' } }, car: 'D', first: !i });
  ok('够点时提示一次', ready >= 1 && M.readyNodes(p, 'D').length === 3);
  p.mastery.D.got = ['c0', 'c1'];
  const money = p.money;
  tell('find', { p, item: { region: 'north' }, kind: 'sight' });
  tell('find', { p, item: { region: 'north' }, kind: 'sight' });
  ok('寻宝和初来乍到各给各的，新区只给一次', bonus === p.money - money && bonus >= 3000 && bonus < 6000, String(bonus));
  p.mastery.D.got = [];
  const was = p.money;
  tell('challenge', { p, item: { type: 'speed', region: 'west' }, stars: 3, old: 0, car: 'D' });
  ok('没点天赋不多给', p.money === was);
  off();
}
// 点满要多久：一小时里跑 11 场三分钟的比赛（银牌上下）、路上攒 24 串、6 个挑战。只是推演，不是真人记录。
{
  const hour = 11 * M.GAIN.race(180, 2, false) + 24 * M.GAIN.chain(450) + 11 * M.GAIN.chain(1200) + 6 * M.GAIN.challenge(2, 0);
  const all = M.tree('D').reduce((n, x) => n + x.cost, 0);
  console.log('推演：每小时约 ' + hour + ' 熟练，第一格 ' + Math.round((M.COST[0] / hour) * 60) + ' 分钟，点满 ' + (all / hour).toFixed(1) + ' 小时');
  ok('第一格十分钟内', M.COST[0] / hour < 1 / 6);
  ok('点满四五小时', all / hour > 3.8 && all / hour < 5.2);
}
// ===== 赛事用时公平：奖牌和个人最佳不看天赋 =====
{
  const src = settleRace.toString();
  ok('结算不读天赋', !/mastery|perks/.test(src));
}
ok('老存档没有新字段也能读', (() => { const p = fresh('D'); delete p.mastery; return M.perks(p, 'D') === M.NONE; })());
console.log(failed ? failed + ' 项不过，' + passed + ' 项通过' : passed + ' 项全过');
process.exit(failed ? 1 : 0);

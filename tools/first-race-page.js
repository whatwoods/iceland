// 测驾驶旅程与界面的交接。地面按平地处理，模型载入和镜头由回调计数。
// 真实地形驾驶与相机姿态另跑 tools/view-drive.mjs 及 tools/view-check.mjs。
import { watchScreen } from '../src/ui/screen.js';
import { cars } from '../src/drivetrain.js';
import { Roads } from '../src/world/roads.js';
import graph from '../src/generated/roads.js';
import { trip, snapRoad } from '../src/world/navigation.js';
import { airport } from '../src/world/itineraries.js';
import { project } from '../src/world/projection.js';
import { newProgress } from '../src/game/progress.js';
import { coursePoint } from '../src/game/course.js';
import { journey } from '../src/game/journey.js';

export async function run(borders = false, travelCheck = null) {
  const check = (ok, name) => { if (!ok) throw Error(name); };
  function click(selector) {
    const el = document.querySelector(selector);
    check(el && !el.closest('[hidden]'), '未显示 ' + selector);
    el.click();
    game.draw();
  }
  watchScreen();
  const roads = new Roads();
  for (const _ of roads.build(graph)) {}
  const noop = () => {}, zero = () => 0, no = () => false;
  const ground = { roads, geo: { coarseHeight: zero, waterDepth: zero }, height: zero, contact: () => ({ h: 0 }) };
  const car = { id: 'D', spec: cars.D, x: 0, y: 0, h: 0, speed: 0, heading: 0, km: 0, water: 0, slip: 0, impact: 0 };
  const settings = { camera: 'chase', difficulty: 'normal', shake: 1 };
  const progress = newProgress();
  progress.intro = 3;
  const env = {
    u: { sun: { value: { y: .6 } }, ...Object.fromEntries(['rain', 'curtain', 'sand', 'wind', 'flakes'].map((k) => [k, { value: 0 }])) },
    season: () => 'summer', hour: () => 12, setTime: noop, setWeather: noop, setSeason: noop,
    read: () => ({ season: 'summer', hour: 12, weather: 'clear' }), checkpoint: () => noop,
  };
  let nav = null, left = 0, count = 0, start = 0, gifts = 0, finish = 0, open;
  const gate = new Promise((done) => { open = done; });
  const receipts = [];
  const game = journey({
    ceremony(s) {
      if (game.race) game.leave();
      game.screen.stamp(s, (drive) => receipts.push([s.id, s.car, drive]));
    },
    roads, ground, env, progress, car: () => car, settings: () => settings, save: noop, driveUI: noop,
    chime(id) { if (id === 'count') count++; if (id === 'start') start++; },
    raceMix: noop, quiet: no, rock: no, clearTraffic: noop, others: () => [], near: () => null,
    route: () => nav, setNav: (v) => (nav = v), roam: noop, onRoad: no, touring: no,
    navigate(h) { nav = trip(roads, [snapRoad(roads, car.x, car.y), h]); },
    place([x, y], angle = 0) {
      Object.assign(car, { x, y, heading: angle, speed: 0, slip: 0 });
      game.resetPosition();
    },
    raceStarted: noop, raceGo: noop,
    raceLeft() { left++; },
    raceDone(r) { finish++; r.shown = true; },
    async prize(id) {
      gifts++;
      await gate;
      game.leave();
      car.id = id;
      car.spec = cars[id];
      game.screen.prize(cars[id], () => game.actions.hop('capital', 2000));
    },
  });
  if (travelCheck) {
    const selectNav = (hit) => { nav = hit && trip(roads, [snapRoad(roads, car.x, car.y), hit]); };
    return travelCheck({ receipts, check, click, game, car, roads, ground, noop, settings, selectNav, nav: () => nav });
  }
  if (borders) {
    // 目标与最近营地分区不一致时，停在自己的路牌前看地图不能导致“下一步”换区。
    const camps = game.content.camps;
    const delta = (a, b) => Math.hypot(a.start[0] - b.start[0], a.start[1] - b.start[1]);
    const nearest = (s) => camps.reduce((x, c) => !x || delta(s, x) > delta(s, c) ? c : x, null);
    const border = game.content.challenges.filter((o) => nearest(o).id !== o.region);
    const jumps = [], stuck = [];
    for (const o of border) {
      const other = nearest(o), p = newProgress('C');
      p.intro = 5;
      p.camps = camps.map((k) => k.id);
      p.stamps = p.camps.filter((id) => id !== other.id && id !== o.region);
      p.career.aim = { region: o.region, id: o.id };
      p.finishes['road-01'] = { medal: 3, place: 1, seconds: 144 };
      nav = null;
      Object.assign(car, { x: o.start[0], y: o.start[1], speed: 0 });
      game.init(p);
      const before = game.goal();
      check(before.target?.id === o.id, '没找到原目标 ' + o.id);
      for (let i = 0; i < 95; i++) game.step(.05, false);
      const after = game.goal();
      if (before.region !== after.region) jumps.push(o.id);
      Object.assign(car, { x: other.start[0], y: other.start[1] });
      for (let i = 0; i < 95; i++) game.step(.05, false);
      if (game.goal().region !== other.id) stuck.push(o.id);
    }
    check(border.length && !jumps.length, '挑战前停车却换了区 ' + jumps.join());
    check(!stuck.length, '开到邻区营地却没换区 ' + stuck.join());
    return { cases: border.length, jumps, stuck };
  }
  const preview = () => {
    check(game.start('road-01', true, false, true), '首场可进场');
    game.draw();
  };
  function runRace() {
    for (let i = 0; i < 30 * 420 && game.race.phase !== 'result'; i++) game.step(1 / 30, true);
    game.draw();
    check(game.race.phase === 'result', '首场未正常结束');
    return game.race;
  }
  // 真正到达首赛图标时的速度门槛和进场按钮，后续场次走重试或直接进场。
  const intro = game.goal();
  check(intro.kind === 'intro' && intro.event.intro, '首场之前的下一步');
  // 按游戏导航从机场驶来，高速经过首场起点并越过导航终点，再回到起点减速。
  const airportSpot = snapRoad(roads, ...project(...airport));
  Object.assign(car, { x: airportSpot.x, y: airportSpot.y, speed: 100 / 3.6 });
  game.step(1 / 30, false);
  check(nav?.length > 2000, '新档应自动规划机场到首赛的路');
  const firstWay = nav, words = new Set();
  for (let d = 0; d < firstWay.length; d++) {
    const q = coursePoint(firstWay, d);
    firstWay.progress = d;
    Object.assign(car, { x: q.x, y: q.y, heading: Math.atan2(q.ux, q.uy), km: car.km + .001 });
    game.step(1 / car.speed, false);
    words.add(document.querySelector('#goal').textContent);
    const end = firstWay.parts.at(-1);
    if (Math.hypot(car.x - end.s.x - end.b * end.s.dx, car.y - end.s.y - end.b * end.s.dy) < 15) nav = null;
  }
  check(!nav, '驶过起点时导航应结束');
  const end = coursePoint(firstWay, firstWay.length);
  Object.assign(car, { x: end.x + 60 * end.ux, y: end.y + 60 * end.uy });
  for (let i = 0; i < 36; i++) game.step(1 / 30, false);
  words.add(document.querySelector('#goal').textContent);
  check([...words].some((w) => w.includes('夺冠领车')), '首场告诉玩家为什么出发');
  check([...words].some((w) => w.includes('30 公里/时')), '进场前说明速度上限');
  check(game.goal().text.includes('护照'), '错过入口提供还能直接报名的路径');
  Object.assign(car, { x: intro.start[0], y: intro.start[1], speed: 42 / 3.6 });
  for (let i = 0; i < 15; i++) game.step(1 / 30, false);
  check(document.querySelector('#entry').hidden, '掠过起点不应弹出进场按钮');
  settings.unit = 'mile';
  check(game.goal().text.includes('18 英里/时'), '英制进场速度提示');
  settings.unit = 'km';
  car.speed = 20 / 3.6;
  for (let i = 0; i < 15; i++) game.step(1 / 30, false);
  game.draw();
  check(game.goal().text.includes('进场'), '近处说明进场方法');
  // 手机的进场卡盖在通知上面，离开以后才真正显示讲解。
  const classes = document.body.classList, phone = classes.contains('phone');
  classes.add('phone');
  let seen = 0;
  game.screen.clearNotice(true);
  game.screen.tip('教学', '', 6, null, { present: () => { seen++; return ['教学', '可以看见了']; } });
  for (let i = 0; i < 140; i++) game.step(.05, false);
  check(!seen && document.querySelector('#activity').hidden, '进场卡下的教学被提前记为已读');
  car.speed = 42 / 3.6;
  for (let i = 0; i < 3600 && !seen; i++) game.step(.05, false);
  check(seen === 1 && !document.querySelector('#activity').hidden, '离开进场卡后显示教学');
  classes.toggle('phone', phone);
  game.screen.clearNotice(true);
  car.speed = 20 / 3.6;
  for (let i = 0; i < 15; i++) game.step(1 / 30, false);
  click('#entry .go');
  click('#grid .quit');
  check(!game.race && left === 1 && !nav, '退出预览应停镜并取消导航');
  preview();
  game.init(progress);
  game.draw();
  check(!game.race && left === 2, '从预览读档应停镜');
  preview();
  click('#grid .go');
  for (let i = 0; i < 90 * 30; i++) game.step(1 / 30, false);
  check(count === 3 && start === 1, '三声倒数，一声发车');
  const least = Math.min(...game.race.ai.map((d) => d.meters));
  check(least > 500, '玩家留在起点时对手不应排队堵死');
  const lost = runRace();
  check(!lost.success && lost.rank > 1 && progress.owned.join() === 'D' && progress.intro === 3, '首场失利不能提前领车');
  click('#race-result .go');
  check(game.race.phase === 'countdown' && game.race.count === 1.5 && !game.race.reward, '重开应跳过预览，旧奖不保留');
  const won = runRace();
  check(won.success && won.rank === 1 && won.reward.unlock && progress.owned.join() === 'D,C' && progress.intro === 4, '夺冠应解锁高尔夫');
  const { xp, money } = progress;
  for (let i = 0; i < 180; i++) game.step(1 / 200, true);
  check(progress.money === money && progress.xp === xp && finish === 2, '冲线慢放不能重复计奖');
  click('#race-result .go');
  click('#race-result .go');
  check(gifts === 1, '交车过渡期间重复按键');
  open();
  await gate;
  game.draw();
  click('#prize .go');
  const km = nav.length / 1000;
  check(!game.race && car.id === 'C' && Math.abs(km - 2) < .01, '开走后应导航到营地');
  const route = nav;
  for (let d = 0; d < route.length; d++) {
    const q = coursePoint(route, d);
    route.progress = d;
    Object.assign(car, { x: q.x, y: q.y, heading: Math.atan2(q.ux, q.uy), speed: 20, km: car.km + .001 });
    game.step(.05, false);
    if (d < 1880) check(progress.intro === 4, '提前触发营地');
  }
  check(progress.intro === 5 && progress.camps[0] === 'capital', '沿导航开进首营');
  car.speed = 0;
  const messages = [], notice = document.querySelector('#activity');
  for (let i = 0; i < 2400; i++) {
    game.step(.05, false);
    if (!notice.hidden && messages.at(-1)?.name !== notice.firstChild.textContent) {
      messages.push({ name: notice.firstChild.textContent, seconds: +(i * .05).toFixed(2) });
    }
  }
  game.draw();
  check(messages.filter((n) => n.name.includes('印记')).length === 1 && progress.career.seen?.includes('marks'), '首营讲解显示一次并记入存档');
  const next = game.goal();
  check(next.kind === 'marks' && next.target && document.querySelector('#goal').textContent.includes(next.name), '营地后推荐应与驾驶画面一致');
  preview();
  click('#grid .go');
  const repeat = runRace();
  check(repeat.success && !repeat.reward.unlock && gifts === 1, '重复夺冠不再发车');
  const button = [...document.querySelectorAll('#race-result footer button')].find((el) => el.textContent === '接着开');
  check(button && !button.closest('[hidden]'), '成绩页可回到驾驶');
  button.click();
  game.draw();
  check(!game.race && !document.body.classList.contains('settled'), '接着开后应关闭成绩页');
  // 先在岛上跑挑战再回营地，或开营地时印记够了但还没完赛。
  const rewards = [], say = game.screen.notify;
  let notes = [];
  game.screen.notify = (...args) => { notes.push(args.slice(0, 2).join(' ')); say(...args); };
  for (const [area, stars, expected] of [['capital', 2, 1], ['capital', 7, 2], ['golden', 9, 1]]) {
    const camp = game.content.camps.find((c) => c.id === area);
    const p = newProgress('C');
    p.intro = area === 'capital' ? 4 : 5;
    p.finishes['road-01'] = { medal: 3, place: 1, seconds: 148 };
    if (area !== 'capital') {
      p.stamps.push('capital');
      p.camps.push('capital');
    }
    for (const t of game.content.challenges.filter((t) => t.region === area).slice(0, stars)) p.best[t.id] = { score: 5000, stars: 3 };
    nav = null;
    notes = [];
    Object.assign(car, { x: camp.start[0], y: camp.start[1], speed: 0 });
    game.init(p);
    game.step(.05, false);
    check(p.career[area] === expected, '预先探索的印记漏发 ' + area + ' ' + stars);
    const marks = game.goal().marks;
    if (area === 'golden') {
      check(marks.full && !marks.ran && !marks.ready, '黄金圈先探索再参赛');
      check(notes.some((n) => n.includes('本区还需完赛一次')), '印记足够不再提示还差零个或负数');
    }
    check(!notes.some((n) => n.includes('还差 -')), '印记剩余为负数');
    rewards.push([area, marks.have, expected]);
    game.init(p);
    const money = p.money;
    game.step(.05, false);
    check(p.money === money, '读档后重新发小奖 ' + area);
  }
  game.screen.notify = say;
  return { rewards, airport: Math.round(firstWay.length), words: [...words], messages, next: next.name, slowest: Math.round(least), lost: lost.rank, won: won.rank, gifts, finish, km: +km.toFixed(2) };
}

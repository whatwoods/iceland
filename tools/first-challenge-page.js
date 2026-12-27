// 在与首赛相同的正式旅程、驾驶 HUD 和实际路网里检查进出挑战，不创建 WebGL 场景。
import { run as setup } from './first-race-page.js';
import { newProgress } from '../src/game/progress.js';
import { coursePoint } from '../src/game/course.js';
import { challengeMeter, challengeResult } from '../src/game/challenge-score.js';
import { follow } from '../src/world/navigation.js';
import { weekOf } from '../src/game/week.js';

export const run = () => setup(false, async ({ car, game, settings, nav, selectNav, check }) => {
  const challenges = game.content.challenges, zone = challenges.find((c) => c.id === 'zone-1');
  const goal = document.getElementById('goal');
  const title = () => goal.querySelector('b').textContent;
  const label = () => goal.querySelector('small').textContent;
  const result = [];
  const init = (intro = 5) => {
    selectNav(null);
    const p = newProgress('D');
    p.intro = intro;
    p.camps = game.content.camps.map((c) => c.id);
    for (const e of game.content.events.slice(0, 3)) p.finishes[e.id] = { medal: 3, place: 1, seconds: 200 };
    game.init(p);
    return p;
  };
  const frame = (d, speed = 25) => {
    const q = coursePoint(nav(), d);
    Object.assign(car, { x: q.x, y: q.y, heading: Math.atan2(q.ux, q.uy), vx: q.ux * speed, vy: q.uy * speed,
      speed, slip: .31, km: car.km + speed / 25000 });
    follow(nav(), car.x, car.y);
    game.step(.04, false);
  };
  function drive(c, config = {}) {
    Object.assign(settings, { unit: 'km', showGoal: true }, config);
    game.actions.approach(c);
    check(nav().challenge === c.id, '直接去未保留助跑方向');
    const route = nav();
    let approach = '', meter = '';
    for (let d = 0; d < route.length + 8; d++) {
      frame(d);
      if (!goal.hidden && label().includes('前方')) approach = title() + ' ' + label();
      if (!goal.hidden && label().includes('剩')) meter = title() + ' ' + label();
    }
    check(route === nav(), '计分不应改变导航');
    return { approach, meter, title: title(), detail: label() };
  }
  let p = init();
  const weekly = weekOf(p.week.i).spots[0];
  const first = drive(zone);
  check(first.approach && first.meter.includes('均速') && first.meter.includes('剩'), '区间未显示目标和均速');
  check(first.title.includes('★★☆') && first.title.includes('90 km/h') && first.detail.includes('733 克朗'), JSON.stringify(first));
  result.push(first);
  for (let i = 0; i < 100; i++) frame(nav().length, 0);
  check(!title().includes('★') && !label().includes('均速'), '结束后未还原护照目标');
  const record = drive(zone, { unit: 'mile' });
  check(record.meter.includes('英尺') && record.title.includes('mph') && !record.detail.includes('克朗'), '换单位误领');
  result.push(record);
  for (const id of ['drift-1', 'drift-22']) {
    const c = challenges.find((o) => o.id === id);
    const drift = drive(c);
    check(drift.meter.includes('分') && drift.title.includes('★★★') && p.best[id].stars === 3, id + JSON.stringify(drift));
    result.push(drift);
  }
  p = init();
  const duel = drive(weekly.item);
  check(duel.approach.includes('本周') && duel.approach.includes('二星'), '每周门槛 ' + JSON.stringify(duel));
  result.push(duel);

  for (const mode of ['未进营地', '关闭目标', '公路之旅']) {
    p = init(mode === '未进营地' ? 4 : 5);
    document.body.classList.toggle('touring', mode === '公路之旅');
    const g = drive(zone, { showGoal: mode !== '关闭目标' });
    check(!g.meter && !g.title.includes('★') && p.best[zone.id]?.stars === 2, mode + JSON.stringify(g));
  }
  document.body.classList.remove('touring');
  settings.showGoal = true;
  p = init();
  game.actions.approach(zone);
  for (let i = 0; i < 500; i++) frame(i);
  check(!!game.combo.challenges.active, '区间应处于进行中');
  game.start('road-01', true);
  check(!game.combo.challenges.active, '发车后应取消挑战');
  game.leave();
  game.step(.1, false);
  check(!label().includes('均速') && !p.best[zone.id], '离开后应清除计分');
  // 实际字号与字库。禁用出现动画，仅量稳定时的包围盒。
  await document.fonts.ready;
  goal.style.animation = 'none';
  const widths = [];
  for (const [w, k, pc] of [[568, .9, false], [844, 1, false], [1280, 1280 / 1440, true]]) {
    document.body.classList.toggle('pc', pc);
    document.body.classList.toggle('phone', !pc);
    document.documentElement.style.fontSize = k * 10 + 'px';
    let right = 0, name = '';
    for (const c of ['zone','speed','drift','jump'].map((t) => challenges.find((v) => v.type === t))) {
      const best = { score: c.type === 'drift' ? 1284.3 : 219.4, stars: 3 };
      for (const mile of [true, false]) {
        for (const g of [challengeMeter(c, best, null, 288, mile, 2), challengeMeter(c, best, null, 211, mile),
          challengeResult(c, best.score, 3, null, 1100, mile)]) {
          game.screen.goal(g);
          const x = goal.getBoundingClientRect().right;
          if (x > right) { right = x; name = g.name; }
        }
      }
    }
    widths.push([w, Math.ceil(right), name]);
    check(right < w * .5, '驾驶视线受到挑战条遮挡 ' + JSON.stringify(widths));
  }
  return { result, widths };
});

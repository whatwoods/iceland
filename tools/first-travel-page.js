// 真实首页、护照与地图，复用首赛的旅程和实路。同一处地点从导航切回、读档后仍须遵守价格。
import { createShell, home } from '../src/shell/index.js';
import { tree } from '../src/game/mastery.js';
import { fillFinish } from '../src/game/elite-ui.js';
import { settle } from '../src/game/elite.js';
import { newProgress, PHYS } from '../src/game/progress.js';
import { cars } from '../src/drivetrain.js';
import { snapRoad } from '../src/world/navigation.js';
import { run as setup } from './first-race-page.js';

export const run = () => setup(false, checkTravel);

function checkTravel({ receipts, check, click, game, car, roads, ground, noop, selectNav, nav }) {
  const $ = (s) => document.querySelector(s);
  const config = { journey: () => game, getCar: () => car, roads, startEvent: noop, startTrip: noop, startFinale: noop, show: noop, selectNav };
  const pages = createShell(config);
  const front = home({ ...config, geo: ground.geo, navTo: (p) => selectNav(snapRoad(roads, ...p)), openShell: (id) => pages.open(id) });
  const map = document.createElement('section');
  map.id = 'map';
  map.innerHTML = '<div class="map-top"><button id="discovery"></button></div>';
  document.body.append(map);
  pages.map.mount(map);
  const primary = () => $('.map-card button.primary');
  const card = (o) => pages.map.card({ kind: o.stars ? 'challenge' : o.kind, o, x: o.start[0], y: o.start[1] });
  const fare = () => +primary().querySelector('.num').textContent;
  const ps = game.content.camps.find((c) => c.id === 'capital');
  const startVisit = (id = 'C') => {
    const p = newProgress(id);
    p.intro = 5;
    p.camps.push('capital');
    p.money = 1000;
    p.finishes['road-01'] = { medal: 3, place: 1, seconds: 145 };
    selectNav(null);
    Object.assign(car, { id, spec: cars[id], x: ps.start[0], y: ps.start[1], speed: 0 });
    game.init(p);
    return p;
  };
  const first = game.content.events.find((e) => e.intro);
  const elite = game.content.events.filter((e) => e.elite);

  function fares() {
    const picks = ['speed', 'zone', 'drift', 'jump'].map((type) => game.content.challenges.find((o) => o.region === 'capital' && o.type === type))
      .concat(['sight', 'hotspring'].map((kind) => game.sites.find((o) => o.region === 'capital' && o.kind === kind && !o.far)));
    const manual = [];
    for (const o of picks) {
      const p = startVisit();
      card(o);
      check(fare() === 250, '地图初始价格 ' + o.id);
      click('.map-card .nav');
      game.step(.05, false);
      const dest = game.goal();
      check(p.career.aim.id === o.id && dest.start && !dest.target, '自选导航保留目的地 ' + o.id);
      const before = p.money;
      pages.map.chrome(noop, noop);
      click('.map-pane button.go');
      check(p.money === before, '地图快捷键不能悄悄扣钱');
      front.open();
      check($('.home-destination').textContent.includes(dest.name), '首页目标不同 ' + o.id);
      click('.home-destination');
      click('.home-stamps');
      check($('#journal .pp-slab footer').textContent === '导航', '收费点在护照里应只能导航');
      click('#journal .pp-slab footer .go');
      pages.closeAll();
      front.close();
      game.step(.05, false);
      check(p.money === before && game.actions.fare(o) === 250, '导航绕过费用 ' + o.id);
      const saved = JSON.parse(JSON.stringify(game.prepareSave()));
      game.init(saved);
      check(game.actions.fare(o) === 250, '读档绕过费用 ' + o.id);
      saved.money = 249;
      card(o);
      check(primary().disabled && !game.actions.dropIn(o) && saved.money === 249, '余额不足也能去');
      saved.money = 250;
      card(o);
      check(fare() === 250 && !primary().disabled, '地图价格 ' + o.id);
      click('.map-card button.primary');
      check(saved.money === 0 && nav()?.length, '实扣车费 ' + o.id);
      manual.push(o.id);
    }
    {
      const p = startVisit(), [a, b] = picks;
      const point = (o) => { card(o); click('.map-card .nav'); game.step(.05, false); };
      p.career.aim = { region: a.region, id: a.id };
      check(game.actions.fare(a) === 0, '旧档建议目标收费');
      point(b);
      check(game.actions.fare(b) === 250, '另选路线免单');
      point(a);
      check(game.actions.fare(a) === 0 && game.goal().target === a, '切回原建议不再免费');
      const before = p.money;
      pages.open('journal');
      check($('#journal .pp-slab footer .go').textContent === '直接去', '护照未提供直接去');
      click('#journal .pp-slab footer .go');
      check(p.money === before && nav()?.length, '护照免费出发');
      pages.closeAll();
      p.mastery.C = { all: 20, points: 0, got: tree('C').map((n) => n.id), seen: [] };
      point(b);
      check(game.actions.fare(b) === 0 && game.goal().target === b, '免费天赋丢失');
      const s = game.sites.find((o) => o.kind === 'relic');
      if (!p.camps.includes(s.region)) p.camps.push(s.region);
      check(game.actions.fare(s) === null && !game.actions.dropIn(s) && !game.actions.approach(s), '隐车不能直接落点');
    }
    return manual;
  }

  function nextCars() {
    // 低级车去过营地后，再切换为建议的已拥有车型。
    const after = [];
    for (const missing of ['winter', 'elite-06', 'elite-08', elite.find((e) => !e.rivals.length).id, 'full']) {
      const p = startVisit('D');
      p.owned = ['D', 'C', 'super'];
      if (missing !== 'winter') p.owned.push('baja');
      p.camps = game.content.camps.map((c) => c.id);
      p.stamps = [...p.camps, 'finale'];
      p.career.second = p.camps.slice(missing === 'winter' ? 1 : 0);
      p.finishes = Object.fromEntries(game.content.events.map((e) => [e.id, { medal: 3, place: 1, seconds: 132 }]));
      const wanted = elite.find((e) => e.id === missing);
      if (wanted) p.finishes[wanted.id] = { medal: wanted.rivals.length ? 3 : 1, place: wanted.rivals.length ? 2 : 1, seconds: 158 };
      else {
        p.career.elite = 2;
        p.owned.push(Object.keys(cars).find((id) => cars[id].source === 'elite'));
      }
      game.init(p);
      let g = game.goal();
      pages.open('journal', 'drive', 'log');
      const tag = [...document.querySelectorAll('#journal .pp-stats span')].find((span) => span.textContent === '场名路');
      const count = tag?.parentElement.querySelector('b').textContent;
      check(count === (wanted ? '9/10' : '10/10'), '旅途显示名路场次与拿下条件不同 ' + count);
      pages.closeAll();
      pages.open('journal');
      const go = $('#journal .pp-slab footer .go');
      if (missing === 'full') {
        check(g.kind === 'free' && !g.name && go.textContent === '再跑一圈', '全完成还有目标 ' + JSON.stringify(g));
        pages.closeAll();
        continue;
      }
      check(g.kind === 'garage' && p.camps.includes(g.garage) && go.textContent === '去营地' && !/奖励|解锁|送/.test(g.text), '未推荐换车 ' + missing + JSON.stringify(g));
      const before = p.owned.join(), money = p.money;
      click('#journal .pp-slab footer .go');
      check(before === p.owned.join() && p.money === money, '去营地更改奖励 ' + missing + [before, p.owned.join(), money, p.money].join(' | '));
      pages.closeAll();
      const id = p.owned.find((v) => g.text.endsWith(cars[v].short));
      check(id && id !== 'D', '推荐车应已拥有');
      Object.assign(car, { id, spec: cars[id] });
      g = game.goal();
      check(missing === 'winter' ? g.event?.winter : g.event?.id === missing, '换车后目标不符 ' + missing + JSON.stringify(g));
      after.push([missing, id]);
    }
    return after;
  }

  function awardSheet() {
    const sheet = document.createElement('section');
    const classes = (cls) => elite.filter((e) => e.class === cls);
    const A = classes('A'), S = classes('S');
    const awardText = [];
    for (let i = 0; i <= S.length; i++) {
      const p = startVisit('D');
      p.stamps = game.content.camps.slice(0, i ? 8 : 5).map((c) => c.id);
      const done = [...A, ...S.slice(0, i)];
      for (const e of done) p.finishes[e.id] = { medal: 2, place: 1, phys: PHYS, seconds: 205 };
      // 倒带有奖牌，但结算卷轴不能把这次用时当作 PB。
      p.finishes[A[0].id].phys = 0;
      const next = S[i];
      if (next) p.finishes[next.id] = { place: next.rivals.length ? 2 : 1, medal: next.rivals.length ? 3 : 1, phys: PHYS, seconds: 207 };
      let claimed = 0;
      const award = settle(p, game.content.events);
      const actions = { progress: () => p, events: () => game.content.events };
      fillFinish(sheet, award, actions, (drive) => { claimed += +drive; });
      const text = sheet.querySelector('.el-head p').textContent;
      const rows = sheet.querySelectorAll('.el-roll .num');
      check(rows[0].textContent === '—' && rows[1].textContent !== '—', '倒带不得当成干净用时');
      sheet.querySelector('.go').click();
      check(sheet.hidden && claimed === +!next, '只在十场拿下后接车');
      if (next) check(text.includes('还差 ' + (S.length - i) + ' 场 S 级') && !award.car, 'S 级余数错误 ' + text);
      else check(text.includes(cars[award.car].name) && p.owned.includes(award.car), '专属车未入库');
      check(!settle(p, game.content.events), '重复领奖');
      awardText.push(text);
    }
    return awardText;
  }

  function markers() {
    // 小地图标记。按 3 档缩放、朝北和随车旋转的可见边界采样。
    const arcs = [], probe = {
      beginPath: noop, moveTo: noop, lineTo: noop,
      arc(a, b, size) { arcs.push({ x: a, y: -b, size }); },
      fill: noop, stroke() { arcs.at(-1).stroke = true; },
    };
    const visible = (x, y, size, dx, dy, k = .16, span = 112 / k) => {
      arcs.length = 0;
      game.markers(probe, k, x + dx, y + dy, span);
      return arcs.find((o) => Math.hypot(o.x - x, o.y - y) < .01 && Math.abs(o.size - size) < .01);
    };
    let missingRings = 0, samples = 0, mistaken = 0;
    {
      const p = startVisit();
      const search = game.sites.filter((o) => o.kind === 'relic');
      for (const [i, o] of search.entries()) {
        const x = o.start[0] + 180 * Math.sin(i * 2.1), y = o.start[1] + 180 * Math.cos(i * 2.1);
        Object.assign(car, { x: x + 380, y: y + 300 });
        game.resetPosition();
        game.step(.05, false);
        for (const k of [.16, .125, .1]) for (const edge of [.5, Math.SQRT1_2]) {
          const d = 112 / k * edge + 275 - 25;
          for (let j = 0; j < 48; j++) {
            const a = j * Math.PI / 24;
            samples++;
            if (!visible(x, y, 275, Math.cos(a) * d, Math.sin(a) * d, k)) missingRings++;
          }
        }
        p.discoveries.push(o.id);
        check(!visible(x, y, 275, 0, 0), '找到后圈应消失');
      }
      p.camps = game.content.camps.map((c) => c.id);
      p.stamps = [...p.camps, 'finale'];
      for (const e of elite) {
        const sampled = () => visible(...e.start, 3.3 / .16, 0, 0, .16, 2200);
        p.finishes[e.id] = e.rivals.length ? { place: 2, medal: 3 } : { place: 1, medal: 1 };
        if (sampled()?.stroke) mistaken++;
        p.finishes[e.id] = { place: 1, medal: 2 };
        check(sampled()?.stroke, '拿下后应显示已完成 ' + e.id);
      }
    }
    check(!missingRings && !mistaken, '搜索圈边缘漏画 ' + missingRings + '，名路未赢先标记 ' + mistaken);
    return { samples, missingRings, mistaken };
  }

  function bestTimes() {
    const history = [];
    for (const phys of [PHYS - 1, 0, PHYS]) {
      const p = startVisit('D');
      p.finishes[first.id] = { place: 1, medal: 3, seconds: 119.7, phys };
      game.init(p);
      Object.assign(car, { x: first.start[0], y: first.start[1] });
      game.resetPosition();
      game.step(.05, false);
      game.draw();
      const facts = $('#entry .facts')?.textContent;
      pages.map.card({ kind: 'event', o: first, x: first.start[0], y: first.start[1] });
      const best = [...document.querySelectorAll('.map-card .stats .v')].at(-1).textContent;
      check(best === (phys === PHYS ? '1:59.7' : '—'), '地图显示过时成绩 ' + best);
      check(game.start(first, false, false, true), '复跑第一场');
      const tier = game.race.target.tier;
      game.leave();
      check(facts.endsWith(phys === PHYS ? '2:00最佳' : '2:00上次'), '时间进位或最佳提示错误 ' + facts);
      check(tier === (phys === PHYS ? 'pb' : 'tier2'), '旧物理或倒带成绩设为目标 ' + tier);
      history.push([phys, facts, tier]);
    }
    return history;
  }

  function ceremonies() {
    const transitions = [];
    for (const goal of ['winter', 'elite']) {
      const p = startVisit('super');
      p.owned = ['D', 'C', 'super'];
      p.camps = game.content.camps.map((c) => c.id);
      p.stamps = [...p.camps, 'finale'];
      p.career.second = p.camps.slice(goal === 'winter' ? 1 : 0);
      if (goal === 'elite') p.owned.push('baja');
      const last = elite.find((e) => !e.rivals.length);
      const ran = game.content.events.filter((e) => goal === 'winter' || e !== last);
      p.finishes = Object.fromEntries(ran.map((e) => [e.id, { medal: 3, place: 1, seconds: 180, phys: PHYS }]));
      p.career.elite = goal === 'winter' ? 2 : 1;
      game.init(p);
      const event = game.goal().event;
      check(event && (goal === 'winter' ? event.winter : event === last), '终章后目标');
      check(game.start(event, false, false, true), '冲线前进入');
      // 注入终点成绩，检查实际结算、入库与离场按钮，不模拟这几公里的驾驶。
      Object.assign(game.race, { phase: 'result', success: true, rank: 1, medal: 3, elapsed: 205, next: game.race.checks.length });
      game.step(.05, false);
      game.draw();
      const id = game.race.stamp?.car, count = receipts.length;
      check(id && cars[id].source === goal && p.owned.includes(id), '交车入库');
      const wallet = JSON.stringify([p.money, p.xp, p.owned]);
      click('#race-result .go');
      game.actions.ceremony();
      check(!game.race && !$('#stamp').hidden, '打开盖章页');
      const collect = $('#stamp footer .go');
      collect.click();
      collect.click();
      check(JSON.stringify([p.money, p.xp, p.owned]) === wallet, '重复确认不能改钱包');
      check(receipts.length === count + 1 && receipts.at(-1)[2], '连续确定触发多次交车');
      let drives = 0;
      game.screen.prize(cars[id], () => drives++);
      const drive = $('#prize .go');
      drive.click();
      drive.click();
      check(drives === 1, '交车开走时重复传送');
      transitions.push([goal, id, receipts.length - count, drives]);
      pages.closeAll();
    }
    return transitions;
  }

  function continueRace() {
    let follow;
    {
      const p = startVisit('super');
      const e = elite.find((o) => !o.rivals.length);
      p.camps = game.content.camps.map((c) => c.id);
      p.stamps = [...p.camps, 'finale'];
      p.career.second = [...p.camps];
      p.finishes = Object.fromEntries(game.content.events.filter((o) => o !== e).map((o) => [o.id, { medal: 3, place: 1, seconds: 180, phys: PHYS }]));
      game.init(p);
      check(game.start(first, false, false, true), '重赛第一场');
      Object.assign(game.race, { phase: 'result', success: true, rank: 1, medal: 3, elapsed: 132, next: game.race.checks.length });
      game.step(.05, false);
      game.draw();
      check(game.race.stop.event === e && game.race.stop.far, '下一站是远处待完成的名路');
      click('#race-result .go');
      check(game.race?.event === e && game.race.phase === 'grid', '应进入下一场预览');
      game.actions.goNext();
      follow = game.race?.phase;
      check(follow === 'grid', '连续确定导致下一场被退出');
      if (game.race) game.leave();
    }
    return follow;
  }

  return {
    manual: fares(), after: nextCars(), awardText: awardSheet(), ...markers(),
    history: bestTimes(), transitions: ceremonies(), follow: continueRace(),
  };
}

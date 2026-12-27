// 本周页。手机：左边一块强调色写季节，右边一次看一件，底下一排页签。电脑：右边六块全摊开。
import { cars } from '../drivetrain.js';
import { dailyBook, dayShare, share } from '../game/progress.js';
import { tripMedals, tripRoute, stopName } from '../game/trips.js';
import { challengeNames } from '../game/activities.js';
import { claim, clock as time, count, firstThing, has, listOf, pays, place, placePoints, points, roamSeason, score, seasonName, stage, standings, thisWeek, weekEnds, weekOf } from '../game/week.js';
import { cash, PITY, wallet } from '../game/prizes.js';
import { wearing } from '../game/liveries.js';
import { drawRidge } from '../ui/ridge.js';
import { onScreen, screen as device } from '../ui/screen.js';
import { carShot } from './car-shot.js';
import { swatch, wheel } from './wheel.js';
import { splitName } from '../game/drive-ui.js';
import { h, svg, num, iconButton } from './kit.js';
import './week.css';

export function timeLeft(i) {
  const hours = Math.max(0, Math.ceil((weekEnds(i) - time.now()) / 3600000)), days = Math.floor(hours / 24);
  return days ? days + ' 天' + (hours % 24 ? ' ' + (hours % 24) + ' 小时' : '') : hours + ' 小时';
}
const nth = ['第一场', '第二场', '第三场'];
const tabs = [['main', '主赛'], ['list', '单子'], ['spot', '挑战'], ['trip', '公路'], ['day', '今天'], ['wheel', '转盘']];

export function weekPage({ geo, journey, roads, getCar, show, startEvent, startTrip, takeCar, navTo, leave }) {
  const g = () => journey(), p = () => g().progress;
  const root = h('section.wk');
  const spin = wheel({ progress: p, getCar, actions: () => g().actions, close: () => render() });
  let tab = null, live = 0, shot = '';

  const cost = (n) => h('span.pay.num', null, '+' + num(cash(n)));
  const mark = (on) => h('i.tick' + (on ? '.on' : ''), { html: on ? svg('check') : '' });
  const button = (label, fn, cls = '.primary', props = {}) => h('button.btn' + cls, { onclick: fn, ...props }, label);

  // ===== 动作 =====
  /** 先换到要的车，再做事。 */
  async function driveIn(id, next) {
    if (id && getCar().id !== id && (await takeCar(id)) === false) return render();
    next();
  }
  /** 主赛：现在的车合适就用，不合适换自己车库里最好的那台。 */
  function rightCar(rule) {
    const now = getCar().id;
    if (rule.fits(now) && (p().owned.includes(now) || thisWeek(p()).car === now)) return now;
    return p().owned.filter(rule.fits).sort((a, b) => cars[b].price - cars[a].price)[0] || null;
  }
  function raceStage(week, n) {
    const { event, plan } = stage(week, n), id = rightCar(week.rule);
    if (id) driveIn(id, () => startEvent(event, true, plan));
  }

  // ===== 六块 =====
  const blocks = {
    main(w, week) {
      const table = standings(w), run = w.main.some(Boolean), next = w.main.findIndex((r) => !r), id = rightCar(week.rule);
      const here = id === getCar().id;
      const done = next < 0;
      return [
        h('div.top', null, h('h3', null, week.rule.name), h('p', null, week.rule.limit + ' · ' + week.sky.name)),
        h('ol.stages', null, week.races.map((e, n) => {
          const r = w.main[n];
          return h('li', null, h('button' + (n === next ? '.now' : ''), { disabled: !id || undefined, onclick: () => raceStage(week, n) },
            h('b.num', null, String(n + 1)), h('span', null, splitName(e.name)[0]), h('em.num', null, (e.length / 1000).toFixed(1) + ' 公里'),
            h('strong.num', null, r ? '+' + r.points : '')));
        })),
        h('ol.table', null, table.map((v, n) => h('li' + (v.me ? '.me' : ''), null, h('i.num', null, String(n + 1)), h('span', null, v.name), h('b.num', null, run ? String(v.points) : '—')))),
        h('div.act', null,
          h('p', null, done ? '总分第 ' + place(w) + (place(w) > 1 ? '，重跑能往上刷' : '') : '总分第一 ', done ? null : cost(pays.main[0])),
          id ? button((here ? '' : '换 ' + cars[id].name + '　') + (done ? '再跑一场' : nth[next]), () => raceStage(week, done ? worst(w) : next)) : button('还没有这样的车', null, '', { disabled: true })),
      ];
    },
    list(w, week) {
      const loan = !p().owned.includes(w.car);
      const list = listOf(week, w.car), at = list.findIndex((_, n) => !has(w, 'list', n)), it = list[at], away = getCar().id !== w.car;
      const act = !it ? null
        : it.kind === 'photo' ? button('导航', () => driveIn(w.car, () => navTo(week.sight.spots[1])))
          : it.kind === 'race' ? button('去跑', () => driveIn(w.car, () => startEvent(it.race, true)))
            : button(away ? loan ? '免费借用' : '换上它' : '上路', () => driveIn(w.car, () => show('drive')));
      return [
        h('div.top', null, h('h3', null, cars[w.car].name), h('p', null, loan ? '本周借用 · 不计入收藏' : '四件，挨着做')),
        h('ol.steps', null, list.map((v, n) => h('li' + (n === at ? '.now' : has(w, 'list', n) ? '.done' : ''), null, mark(has(w, 'list', n)),
          h('span', null, v.name), v.kind === 'feat' && n === at ? h('b.num', null, Math.min(w.count, v.need) + '/' + v.need) : null))),
        h('div.act', null, h('p', null, it ? '每件 ' : '四件都做完了', it ? cost(pays.list) : null), act),
      ];
    },
    spot(w, week) {
      return [
        h('div.top', null, h('h3', null, '三个挑战点'), h('p', null, '每个 ', cost(pays.spot))),
        h('div.spots', null, week.spots.map(({ item: c, need }, n) => {
          const done = has(w, 'spot', n), goal = c.stars[need - 1], unit = c.type === 'speed' || c.type === 'zone' ? 'km/h' : c.type === 'jump' ? '米' : '分';
          return h('button.trap' + (done ? '.done' : ''), { onclick: () => g().actions.approach(c) },
            h('b', null, challengeNames[c.type]), h('strong.num', null, String(goal), h('small', null, unit)),
            h('span.go', null, done ? [h('i', { html: svg('check') }), '做完了'] : ['直接去', h('i', { html: svg('next') })]));
        })),
      ];
    },
    trip(w, week) {
      const t = week.trip, done = has(w, 'trip');
      const line = h('canvas.ridge');
      let km = '', best = '';
      try {
        const route = tripRoute(roads, t);
        km = (route.length / 1000).toFixed(0);
        best = Math.round(tripMedals(t, route.length)[1] / 60) + '';
        requestAnimationFrame(() => line.isConnected && drawRidge(line, route, geo));
      } catch (err) {
        console.error(err);
      }
      return [
        h('div.top', null, h('h3', null, t.name), h('p', null, t.stops.map(stopName).filter(Boolean).join(' → '))),
        h('div.facts', null, h('div', null, h('b.num', null, km), h('span', null, '公里')), h('div', null, h('b.num', null, best), h('span', null, '分钟拿银牌'))),
        line,
        h('div.act', null, h('p', null, done ? '这周走过了' : '走完 ', done ? null : cost(pays.trip)), button(done ? '再走一趟' : '出发', () => startTrip(t))),
      ];
    },
    day(w) {
      const q = p(), d = dailyBook(q), t = d.tasks[0], v = Math.max(0, Math.min(t.target, d.done ? t.target : q[t.key] - t.start)), whole = !['km', 'offKm'].includes(t.key);
      return [
        h('div.top', null, h('h3', null, t.name + ' ' + t.target + ' ' + t.unit), h('p', null, d.done ? '今天的做完了' : '今天的小事')),
        h('div.meter', null, h('i', null, h('em', { style: 'width:' + ((v / t.target) * 100).toFixed(1) + '%' })), h('b.num', null, (whole ? Math.floor(v) : v.toFixed(1)) + '/' + t.target)),
        h('div.week-dots', null, Array.from({ length: 7 }, (_, n) => h('i' + (n < (q.streak ? ((q.streak - 1) % 7) + 1 : 0) ? '.on' : ''))), h('span', null, q.streak ? '连着 ' + q.streak + ' 天' : '连着七天多一张券')),
        h('div.act', null, h('p', null, d.done ? '明天换一件' : h('span.pay.num', null, '+' + num(share()[0] * dayShare))), d.done ? null : button('上路', () => show('drive'))),
      ];
    },
    wheel() {
      const q = p(), z = wallet(q);
      return [
        h('div.top', null, h('h3', null, '转盘'), h('p', null, '再抽 ' + (PITY - z.dry) + ' 次必出涂装或车')),
        h('div.tickets', null, h('b.num', null, String(q.spins)), h('span', null, '张券')),
        h('div.act', null, h('p', null, '每升五级一张'), button(q.spins ? '去抽' : '看看', () => spin.open(root))),
      ];
    },
  };
  /** 三场里得分最低的那场。 */
  const worst = (w) => w.main.reduce((low, r, n) => ((r?.points || 0) < (w.main[low]?.points || 0) ? n : low), 0);

  // ===== 进度和两份奖励 =====
  function track(w, week) {
    const now = score(w);
    return h('div.wk-track', null,
      h('div.sum', null, h('b.num', null, String(now)), h('span', null, '/ 100 分')),
      h('div.rail', null, h('em', { style: 'width:' + now + '%' }),
        pays.gifts.map((gift, k) => {
          const got = !!(w.gifts & (1 << k)), ready = !got && now >= gift.at;
          return h('button.gift' + (got ? '.got' : ready ? '.ready' : ''), { style: 'left:' + gift.at + '%', disabled: !ready || undefined, onclick: () => take(k) },
            h('b.num', null, String(gift.at)),
            h('span', null, got ? '收下了' : ready ? '收下' : gift.livery ? [swatch(week.livery), week.livery.name + ' + 券'] : num(cash(gift.share)) + ' + 券'));
        })));
  }
  function take(k) {
    const got = claim(p(), k);
    if (!got) return render();
    g().actions.save();
    g().actions.chime('medal', 3);
    render();
    const l = got.livery, canWear = l && p().owned.includes(getCar().id), box = h('div.wk-got' + (l ? '.wide' : ''), { onclick: (e) => e.target === box && box.remove() },
      h('div.card', null,
        h('h2', null, l ? l.name : '第一份'),
        l ? h('p', null, '涂装归你了') : null,
        h('div.facts', null, h('div', null, h('b.num', null, '+' + num(got.money)), h('span', null, '克朗')), h('div', null, h('b.num', null, '+' + got.tickets), h('span', null, '张券'))),
        h('div.btns', null, button('收下', () => box.remove(), canWear ? '' : '.primary'), canWear ? button('喷到这台车', () => { g().actions.wear(l); box.remove(); render(); }) : null)));
    root.append(box);
    box.querySelector('.btn.primary').focus({ preventScroll: true });
  }

  // ===== 左边那块：季节大字，前面停着这周的涂装 =====
  function slab(w, week) {
    const s = week.season, following = roamSeason(p()) === s, car = getCar().id, l = week.livery;
    const picture = h('img', { alt: '', hidden: true }), key = car + l.id;
    carShot(car, l).then((url) => {
      if (!url || !picture.isConnected) return;
      picture.src = url;
      picture.hidden = false;
      picture.className = shot === key ? '' : 'in';
      shot = key;
    });
    return h('aside.wk-slab', null,
      iconButton('back', '返回', () => leave()),
      h('div.left', null, h('span', null, '还剩'), h('b.num', null, timeLeft(w.i))),
      h('strong', null, seasonName[s]), picture,
      h('div.want', null, swatch(l), h('b', null, l.name), h('span', null, p().prizes.liveries?.includes(l.id) ? (wearing(p().setup[car], l) ? '正喷着' : '已经有了') : '80 分拿走')),
      p().intro >= 5 ? h('button.follow', { role: 'switch', 'aria-checked': String(following), onclick: () => { g().actions.followWeek(!following); render(); } }, h('i'), '全岛跟着入' + seasonName[s]) : null);
  }

  function block(k, w, week, first) {
    const kind = tabs.find(([key]) => key === k);
    return h('section.wk-block.b-' + k + (k === first ? '.first' : ''), null,
      h('div.cap', null, h('span', null, kind[1]), k === 'wheel' ? null : h('b.num', null, count(w, k) * points[k] + '/' + { main: 3, list: 4, spot: 3, trip: 1, day: 5 }[k] * points[k]), k === first ? h('em', null, '先做这个') : null),
      blocks[k](w, week));
  }
  function render() {
    if (!root.isConnected) return;
    const w = thisWeek(p()), week = weekOf(w.i);
    dailyBook(p());
    const first = firstThing(p(), w);
    if (!tab) tab = first;
    root.replaceChildren(slab(w, week), h('div.wk-main', null, track(w, week),
      device.pc
        ? h('div.wk-grid', null, tabs.map(([k]) => block(k, w, week, first)))
        : [block(tab, w, week, first), h('nav.wk-tabs', null, tabs.map(([k, name]) =>
          h('button' + (k === tab ? '.on' : ''), { onclick: () => ((tab = k), render()) }, name, k === 'wheel' ? (p().spins ? h('b.num', null, String(p().spins)) : null) : k === first && k !== tab ? h('i') : null)))]));
  }
  onScreen(() => live && !spin.on && render());

  return {
    root,
    open() {
      tab = null;
      clearInterval(live);
      live = setInterval(() => {
        const el = root.querySelector('.wk-slab .left b');
        if (el) el.textContent = timeLeft(p().week.i);
        // 正好赶上换周。
        if (el && !spin.on && weekEnds(p().week.i) <= time.now()) render();
      }, 20000);
      render();
      root.querySelector('.wk-block.first .btn')?.focus({ preventScroll: true });
    },
    close() {
      clearInterval(live);
      live = 0;
      spin.close();
      root.remove();
    },
    /** 有盖在上面的就先收掉它。 */
    back() {
      const box = root.querySelector('.wk-got');
      if (box) box.remove();
      else if (spin.on) spin.close();
      else return false;
      return true;
    },
  };
}

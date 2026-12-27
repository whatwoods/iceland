import { buildCourse } from '../game/course.js';
import { courseMap } from './course-map.js';
// 首页：实景绕车 + 模式入口；子页：赛事、公路之旅、本周
import { seasonAt, seasonName, score, thisWeek } from '../game/week.js';
import { weekPage, timeLeft } from './week.js';
import { trips, tripRoute, tripMedals, stopName } from '../game/trips.js';
import { cars } from '../drivetrain.js';
import { levelOf, levelXP, PHYS } from '../game/progress.js';
import { figures } from '../game/workshop.js';
import './home.css';
import { capitalOf, stampCount, tripMarks } from '../game/career.js';
import { titleOf } from '../game/feats.js';
import { fresh, opened, visited } from '../game/guide.js';
import { count, isElite } from '../game/elite.js';
import { tiersOf } from '../game/aurora-ui.js';
import { eliteCard, elitePage } from '../game/elite-ui.js';
import { screen as device } from '../ui/screen.js';
import { h, svg, clock, grade, medal, num, iconButton } from './kit.js';

export const regionName = {
  capital: '雷克雅未克',
  golden: '黄金圈',
  south: '南岸',
  southeast: '冰川东南',
  eastfjords: '东峡湾',
  north: '北部',
  snaefellsnes: '斯奈山',
  highlands: '高地',
};
const typeIcon = { road: 'curve', circuit: 'ring', rally: 'rough', cross: 'rough', expedition: 'flag', duel: 'car' };
const medalKinds = ['off', 'b', 's', 'g'];
const medals = (m) => [3, 2, 1].map((k) => medal(m >= k ? medalKinds[k] : 'off'));

const timed = record => record?.phys === PHYS && Number.isFinite(record.seconds);
export function home({ geo, journey, getCar, show, openShell, startEvent, takeCar, startTrip, navTo, roads, inRun }) {
  const g = () => journey();
  const p = () => g().progress;
  const root = h('section.home#home', { hidden: true });
  document.body.append(root);

  // ===== 首屏 =====
  // 手机：底下一排斜切按钮，拇指够得着。电脑：左边竖排大字，指到哪项右下角说哪项。
  const id = h('div.home-id'), info = h('div.home-info'), counts = {}, notes = {};
  const say = (key) => {
    const [value, unit, line] = notes[key] || [];
    info.replaceChildren(h('b.num', null, value || ''), h('span', null, unit || ''), h('p', null, line || ''));
  };
  const plate = h('div.home-car'), rows = {}, bars = {};
  const setBar = (key, value, total) => {
    bars[key].firstChild.style.transform = 'scaleX(' + Math.min(1, value / Math.max(total, 1)) + ')';
  };
  const row = (key, icon, name, fn, cls = '') => {
    counts[key] = h('span.n.num');
    bars[key] = h('span.hm-track', { 'aria-hidden': true }, h('span'));
    return rows[key] = h('button.hm-row' + cls, { onclick: () => { visited(p(), key); fn(); }, onpointerenter: () => say(key), onfocus: () => say(key) }, h('i', { html: svg(icon) }), h('b', null, name), counts[key], key === 'go' ? null : bars[key]);
  };
  const menu = h(
    'nav.home-menu',
    null,
    row('go', 'next', '继续上路', () => show('drive'), '.go'),
    row('events', 'flag', '赛事', () => page('events')),
    row('trips', 'road', '公路之旅', () => page('trips')),
    row('week', 'flame', '本周', () => page('week')),
    row('garage', 'car', '车库', () => openShell('garage')),
  );
  const tool = (icon, name, fn) => h('button.icon-btn', { 'aria-label': name, onclick: fn }, h('i', { html: icon === 'gear' ? gear : svg(icon) }), h('span', null, name));
  const corner = h(
    'div.home-corner',
    null,
    tool('pin', '地图', () => show('map')),
    tool('book', '护照', () => openShell('journal')),
    tool('gear', '设置', () => show('settings')),
  );
  const front = h('div.home-front', null, id, corner, menu, info, plate, h('div.home-hint', null, h('kbd', null, '↑'), h('kbd', null, '↓'), '选择', h('kbd', null, 'Enter'), '确定'));
  root.append(front);

  function refresh() {
    const q = p(), events = g().content.events, c = getCar(), aim = g().goal(), w = thisWeek(q);
    const n = (o, list) => list.filter((e) => o[e.id]).length;
    const level = levelOf(q.xp), start = levelXP(level), next = levelXP(level+1);
    const toNext = level < 50 ? '升到 ' + (level+1) + ' 级还差 ' + num(next-q.xp) + ' 经验' : '已满级';
    const ratio = level < 50 ? (q.xp-start)/(next-start) : 1;
    const badge = h('b.lv', { title: toNext, 'aria-label': level+' 级，'+toNext },
      h('span.num', null, level), '级', titleOf(q) ? h('i.ft-name', null, titleOf(q)) : null,
      h('span.lv-gauge', null, h('i', {style: 'transform:scaleX(' + ratio + ')'})));
    const canNav = aim.start && !g().race && !inRun?.() && Math.hypot(aim.start[0]-c.x, aim.start[1]-c.y)>60;
    const passport = q.intro > 4 ? h('button.home-stamps.num', { onclick: () => openShell('journal'),
      'aria-label':'护照，已盖'+stampCount(q)+'枚章' }, stampCount(q) + '/8') : null;
    const action = canNav ? h('button.home-destination', { 'aria-label':'导航至'+aim.name, onclick: () => {
      if (navTo(aim.start) === false) {
        action.replaceChildren(h('span', null, '路线不可用，查看地图'));
        action.onclick = () => show('map');
      }
    } }, h('span.goal-title', null, h('em', null, aim.text), h('b', null, aim.name)),
    h('span.goal-go', null, h('i', { html: svg('nav') }), h('span', null, '导航'))) : null;
    id.replaceChildren(badge, h('div.home-funds', null, h('span.money.num', null, num(q.money)), h('small', null, '克朗')),
      passport || action ? h('div.hm-goal', null, passport, action) : null);
    const hit = roads.nearest(c.x, c.y, 60), road = hit?.s.edge.attr;
    const won = n(q.finishes, events), gone = n(q.trips, trips);
    const current = cars[c.id], data = figures(c.id, q.owned.includes(c.id) ? q.setup[c.id] : undefined);
    plate.replaceChildren(h('span.class-block', null, grade(data.grade), h('b.num', null, data.score)),
      h('span.model', null, current.name));
    if (!q.owned.includes(c.id)) plate.append(h('span.loan', null, '借用'));
    plate.title = current.name;
    setBar('garage',q.owned.length,Object.keys(cars).length);
    setBar('events',won,events.length);
    setBar('trips',gone,trips.length);
    setBar('week',score(w),100);
    Object.assign(notes, {
      go: [road?.[0] || '', road?.[0] ? '号公路' : '', aim.name ? aim.text + '　' + aim.name : '从停车的地方接着开'],
      events: [won + '/' + events.length, '场跑过', nearestRace(events.filter(e => !isElite(e)), q, c)],
      trips: [gone + '/' + trips.length, '条走完', '沿真实的路，从一个地标开到另一个'],
      week: [String(score(w)), '/ 100 分', seasonName[seasonAt(w.i)] + '季周，还剩 ' + timeLeft(w.i)],
      garage: [q.owned.length + '/' + Object.keys(cars).length, '台车', '现在开的是' + cars[c.id].name],
    });
    for (const k of ['events', 'trips', 'week', 'garage']) counts[k].textContent = notes[k][0];
    for (const [k, el] of Object.entries(rows)) {
      el.hidden = !opened(q, k);
      el.classList.toggle('new', fresh(q, k));
    }
    counts.go.innerHTML = '';
    say('go');
    menu.firstChild.focus({ preventScroll: true });
  }
  function nearestRace(events, q, c) {
    let best = null, d = Infinity;
    for (const e of events) {
      if ((q.finishes[e.id]?.medal || 0) > 2 || g().eligible(e)) continue;
      const dd = Math.hypot(e.start[0] - c.x, e.start[1] - c.y);
      if (dd < d) [best, d] = [e, dd];
    }
    return best ? best.name + '　直线 ' + (d < 1000 ? Math.round(d) + ' 米' : (d / 1000).toFixed(1) + ' 公里') : '可参加的常规赛事都拿过金牌了';
  }

  // ===== 子页 =====
  const body = h('div.hp-body');
  const title = h('h2');
  const sheet = h('div.sheet.panel.lava.map-card.hp-sheet', { hidden: true });
  const sub = h(
    'div.hp',
    { hidden: true },
    h('header', null, iconButton('back', '返回', () => back()), title),
    body,
    sheet,
  );
  root.append(sub);
  let current = null,
    tab = null;
  function back() {
    if (!sheet.hidden && !sub.classList.contains('split')) return card(null);
    if (current === 'week' && weekly.back()) return;
    page(null);
  }
  function page(name) {
    const previous = current;
    current = name;
    sub.classList.toggle('split', device.pc && name === 'trips');
    sub.classList.toggle('trips', name === 'trips');
    if (name !== 'week') weekly.close();
    sub.hidden = !name;
    front.hidden = !!name;
    card(null);
    if (!name) {
      refresh();
      if (!rows[previous]?.hidden) rows[previous]?.focus({ preventScroll:true });
      return;
    }
    title.textContent = { events: '赛事', trips: '公路之旅', week: '本周' }[name];
    ({ events: eventsPage, trips: tripsPage, week: dailyPage })[name]();
    body.scrollTop = 0;
    if (name === 'trips') (body.querySelector('.picked') || body.querySelector('.hp-row'))?.focus({preventScroll:true});
  }
  // 右边的卡片说的是左边哪一行。
  const mark = (id) => body.querySelectorAll('.hp-row,.el-poster').forEach((el) => el.classList.toggle('picked', el.dataset.id === id));
  function card(content) {
    sheet.hidden = !content;
    if (!content) {
      const row = body.querySelector('.picked');
      if (current && row && sheet.contains(document.activeElement)) row.focus({ preventScroll:true });
      row?.classList.remove('picked');
    } else {
      sheet.replaceChildren(...content, iconButton('close','收起详情',()=>card(null),'.hp-dismiss'));
      sheet.scrollTop=0;
      if (!sub.classList.contains('split')) {
        const next = sheet.querySelector('.btns .primary:not(:disabled)') || sheet.querySelector('.btns button:not(:disabled)') || sheet.lastElementChild;
        next?.focus({ preventScroll:true });
      }
    }
  }
  const stat = (v, unit, icon) =>
    h('div', null, h('div.v.num', null, v, unit ? h('small', null, ' ' + unit) : null), h('div.k', { html: svg(icon) }));
  const stats = (list) => h('div.stats', { style: 'grid-template-columns:repeat(' + list.length + ',1fr)' }, list);

  // 赛事：按区域分页，压轴和名路单独成页。
  function eventsPage() {
    const q = p(),
      { events } = g().content;
    const keys = ['elite', ...Object.keys(regionName), 'cap'], within = (k) => events.filter((e) => (k === 'elite' ? isElite(e) : !isElite(e) && (k === 'cap' ? capitalOf(e) : e.region === k && !capitalOf(e))));
    if (!tab || !keys.includes(tab)) tab = nearestRegion();
    const chips = h(
      'div.hp-tabs',
      null,
      keys.map((k) => {
        const list = within(k);
        const done = k === 'elite' ? count(q, events) : list.filter((e) => q.finishes[e.id]).length;
        return h(
          'button.chip' + (k === tab ? '.on' : '') + (k === 'elite' ? '.el-chip' : ''),
          { 'aria-pressed':String(k===tab), onclick: () => ((tab = k), eventsPage()) },
          k === 'cap' ? h('span', { html: svg('star') }) : null,
          k === 'elite' ? '名路' : k === 'cap' ? '压轴' : regionName[k],
          h('small.num', null, done + '/' + list.length),
        );
      }),
    );
    const list = within(tab);
    if (tab === 'elite') body.replaceChildren(chips, elitePage(q, events, roads, geo, eventCard));
    else body.replaceChildren(
      chips,
      h(
        'div.hp-list',
        null,
        list.map((e) => {
          const f = q.finishes[e.id],
            lock = g().eligible(e);
          return h(
            'button.hp-row' + (e.special ? '.special' : ''),
            { 'data-id': e.id, onclick: () => eventCard(e) },
            h('span.evico' + (e.special ? '' : '.dim'), { html: svg(e.special ? 'star' : typeIcon[e.type]) }),
            h('span.nm', null, h('b', null, e.name), h('span.sub', null, grade(e.class), medals(f?.medal || 0), h('span.region.num', null, (e.length / 1000).toFixed(1) + ' 公里'))),
            device.pc ? courseMap(()=>buildCourse(roads,e),roads,geo,true) : null,
            h('span.rt.num', null, lock ? h('span.lock', { html: svg('lock') }) : timed(f) ? [h('small', null, '最佳'), clock(f.seconds)] : ''),
          );
        }),
      ),
    );
    // 电脑右边一直摆着卡片，先放一场现在能跑的。
    if (device.pc && tab !== 'elite') eventCard(list.find((e) => !g().eligible(e) && (q.finishes[e.id]?.medal || 0) < 3) || list[0]);
    else card(null);
    sub.classList.toggle('split', device.pc && tab !== 'elite');
    chips.querySelector('.on')?.focus({preventScroll:true});
    body.scrollTop=0;
    requestAnimationFrame(() => chips.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
  }
  function nearestRegion() {
    const c = getCar();
    let best = 'capital',
      d = Infinity;
    for (const camp of g().content.camps) {
      const dd = Math.hypot(camp.start[0] - c.x, camp.start[1] - c.y);
      if (dd < d) [best, d] = [camp.id, dd];
    }
    return best;
  }
  const ridge = get => courseMap(get,roads,geo);
  function eventCard(e) {
    mark(e.id);
    const q = p(),
      f = q.finishes[e.id],
      lock = g().eligible(e);
    const buttons = [];
    if (lock && !isElite(e) && !q.camps.includes(e.region) && !e.intro) {
      const camp = g().content.camps.find((c) => c.id === e.region);
      buttons.push(h('button.btn.nav', { onclick: () => navTo(camp.start) }, h('span', { html: svg('camp') }), '营地'));
    } else buttons.push(h('button.btn.nav', { onclick: () => navTo(e.start) }, h('span', { html: svg('nav') }), '导航'));
    buttons.push(
      h(
        'button.btn.primary',
        { disabled: !!lock || undefined, onclick: () => startEvent(e) },
        lock ? h('span', { html: svg('lock') }) : null,
        lock || '去跑',
      ),
    );
    if (isElite(e)) return card(eliteCard(q, e, roads, geo, buttons));
    card([
      h(
        'div.hd',
        null,
        h('div.evico', { html: svg(e.special ? 'star' : typeIcon[e.type]) }),
        h('div', null, h('h3', null, e.name), h('div.sub', null, grade(e.class), medals(f?.medal || 0))),
      ),
      ridge(() => buildCourse(roads, e)),
      stats([
        stat((e.length / 1000).toFixed(1), '公里', 'road'),
        stat(e.class, '级', 'trophy'),
        stat(timed(f) ? clock(f.seconds) : '—', '', 'ring'),
      ]),
      h('div.tiers', null, (tiersOf(e) || [...e.medals].reverse().map(clock)).map((t, i) => h('span.num', null, medal(['g', 's', 'b'][i]), t)), tiersOf(e) ? '平均亮度' : ''),
      h('div.btns', null, buttons),
    ]);
  }

  // 公路之旅
  function tripsPage() {
    const q = p();
    body.replaceChildren(
      h(
        'div.hp-list',
        null,
        trips.map((t) => {
          const b = q.trips[t.id];
          return h(
            'button.hp-row',
            { 'data-id': t.id, onclick: () => tripCard(t) },
            h('span.evico.blue', { html: svg('road') }),
            h(
              'span.nm',
              null,
              h('b', null, t.name),
              h('span.sub', null, h('span.region', null, regionName[t.region]), medals(b?.medal || 0)),
            ),
            h('span.rt.num', null, timed(b) ? [h('small', null, '最佳'), clock(b.seconds)] : ''),
          );
        }),
      ),
    );
    if (device.pc) tripCard(trips.find((t) => !q.trips[t.id]) || trips[0]);
  }
  function tripCard(t) {
    mark(t.id);
    const q = p(),
      b = q.trips[t.id];
    let route;
    try {
      route = tripRoute(roads, t);
    } catch (err) {
      console.error(err);
      return card([h('div.hd', null, h('h3', null, t.name)), h('p', null, err.message)]);
    }
    const lines = tripMedals(t, route.length);
    const names = t.stops.map(stopName).filter(Boolean);
    card([
      h(
        'div.hd',
        null,
        h('div.evico.blue', { html: svg('road') }),
        h('div', null, h('h3', null, t.name), h('div.sub.stops', null, names.join(' → '))),
      ),
      ridge(() => route),
      stats([
        stat((route.length / 1000).toFixed(1), '公里', 'road'),
        stat(String(names.length), '', 'pin'),
        stat(timed(b) ? clock(b.seconds) : '—', '', 'ring'),
        stat('+' + tripMarks(t, b?.medal), '印记', 'star'),
      ]),
      h('div.tiers', null, lines.map((s, i) => h('span.num', null, medal(['g', 's', 'b'][i]), clock(s)))),
      h('div.btns.one', null, h('button.btn.primary', { onclick: () => startTrip(t) }, '出发')),
    ]);
  }

  // 本周：另一个文件画，盖满整页。
  const weekly = weekPage({ geo, journey, roads, getCar, show, startEvent, startTrip, takeCar, navTo, leave: () => page(null) });
  function dailyPage() {
    body.replaceChildren(weekly.root);
    weekly.open();
  }

  return {
    root,
    open() {
      root.hidden = false;
      g().freshSeason();
      page(null);
    },
    close() {
      root.hidden = true;
      weekly.close();
      current = null;
    },
    back() {
      if (current) back();
    },
    get page() {
      return current;
    },
  };
}
const gear =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

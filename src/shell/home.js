import { buildCourse } from '../game/course.js';
import { drawRidge } from '../ui/ridge.js';
// 首页：实景绕车 + 模式入口；子页：赛事、公路之旅、环岛、每日
import manifest from '../generated/manifest.js';
import { decodeLine } from '../world/line-codec.js';
import { dailyBook, dateKey } from '../game/progress.js';
import { trips, tripRoute, tripMedals, stopName } from '../game/trips.js';
import { points as ringPoints } from '../game/ring.js';
import { h, svg, clock, grade, medal, levelRing, kr, iconButton } from './kit.js';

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
const [W0, , , N0] = manifest.bounds;
const toBox = (x, y) => [(x - W0) / 800, (N0 - y) / 800];
const medalKinds = ['off', 'b', 's', 'g'];
const medals = (m) => [3, 2, 1].map((k) => medal(m >= k ? medalKinds[k] : 'off'));

export function dailyEvent(events, today = dateKey()) {
  const pool = events.filter((e) => !e.special && !e.intro);
  let seed = Number(today.replace(/-/g, '')) * 2654435761;
  seed = (seed ^ (seed >>> 15)) >>> 0;
  return pool[seed % pool.length];
}

export function home({ geo, journey, getCar, show, openShell, fillSign, startEvent, startTrip, navTo, roads }) {
  const g = () => journey();
  const p = () => g().progress;
  const root = h('section.home#home', { hidden: true });
  document.body.append(root);

  // ===== 首屏 =====
  const where = h('div.home-where.roadsign', null, h('div.shield'), h('div.name'));
  const wallet = h('div.home-wallet');
  const counts = {};
  const row = (key, icon, name, fn) => {
    counts[key] = h('span.n.num');
    return h('button.hm-row', { onclick: fn }, h('span', { html: svg(icon) }), h('b', null, name), counts[key]);
  };
  const menu = h(
    'nav.home-menu',
    null,
    h('button.hm-row.go', { onclick: () => show('drive') }, h('span', { html: svg('next') }), h('b', null, '继续')),
    row('events', 'flag', '赛事', () => page('events')),
    row('trips', 'road', '公路之旅', () => page('trips')),
    row('ring', 'ring', '环岛', () => page('ring')),
    row('daily', 'book', '每日', () => page('daily')),
    row('garage', 'car', '车库', () => openShell('garage')),
  );
  const corner = h(
    'div.home-corner',
    null,
    wallet,
    iconButton('pin', '地图', () => show('map')),
    iconButton('trophy', '手记', () => openShell('journal')),
    iconButton('photo', '相册', () => openShell('album')),
    h('button.icon-btn', { 'aria-label': '设置', onclick: () => show('settings'), html: gear }),
  );
  const front = h(
    'div.home-front',
    null,
    h('div.home-brand', null, h('div.wordmark', null, h('b', null, '1'), '冰岛环线')),
    corner,
    menu,
    where,
  );
  root.append(front);

  function refresh() {
    const q = p(),
      { events } = g().content;
    wallet.replaceChildren(levelRing(q.xp, 34), kr(q.money));
    fillSign(where, getCar());
    counts.events.textContent = events.filter((e) => q.finishes[e.id]).length + '/' + events.length;
    counts.trips.textContent = trips.filter((t) => q.trips[t.id]).length + '/' + trips.length;
    counts.ring.textContent = q.certificate ? '' : ringCount(q) + '/' + ringPoints.length;
    if (q.certificate) counts.ring.innerHTML = svg('check');
    const d = dailyBook(q);
    counts.daily.textContent = d.tasks.filter((t) => t.done).length + '/3';
    counts.garage.textContent = q.owned.length + '/14';
  }
  const ringCount = (q) => {
    let m = q.ring?.mask || 0,
      n = 0;
    while (m) {
      n += m & 1;
      m >>= 1;
    }
    return n;
  };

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
    if (!sheet.hidden) return card(null);
    page(null);
  }
  function page(name) {
    current = name;
    sub.hidden = !name;
    front.hidden = !!name;
    card(null);
    if (!name) return refresh();
    title.textContent = { events: '赛事', trips: '公路之旅', ring: '环岛', daily: '每日' }[name];
    ({ events: eventsPage, trips: tripsPage, ring: ringPage, daily: dailyPage })[name]();
    body.scrollTop = 0;
  }
  function card(content) {
    sheet.hidden = !content;
    if (content) sheet.replaceChildren(...content);
  }
  const stat = (v, unit, icon) =>
    h('div', null, h('div.v.num', null, v, unit ? h('small', null, ' ' + unit) : null), h('div.k', { html: svg(icon) }));
  const stats = (list) => h('div.stats', { style: 'grid-template-columns:repeat(' + list.length + ',1fr)' }, list);

  // 赛事：按区域分页，奇景单独一页
  function eventsPage() {
    const q = p(),
      { events } = g().content;
    const keys = [...Object.keys(regionName), 'special'];
    if (!tab || !keys.includes(tab)) tab = nearestRegion();
    const chips = h(
      'div.hp-tabs',
      null,
      keys.map((k) => {
        const list = events.filter((e) => (k === 'special' ? e.special : e.region === k && !e.special));
        const done = list.filter((e) => q.finishes[e.id]).length;
        return h(
          'button.chip' + (k === tab ? '.on' : ''),
          { onclick: () => ((tab = k), eventsPage()) },
          k === 'special' ? h('span', { html: svg('star') }) : null,
          k === 'special' ? '奇景' : regionName[k],
          h('small.num', null, done + '/' + list.length),
        );
      }),
    );
    const list = events.filter((e) => (tab === 'special' ? e.special : e.region === tab && !e.special));
    body.replaceChildren(
      chips,
      h(
        'div.hp-list',
        null,
        list.map((e) => {
          const f = q.finishes[e.id],
            lock = g().eligible(e);
          return h(
            'button.hp-row' + (e.special ? '.special' : ''),
            { onclick: () => eventCard(e) },
            h('span.evico' + (e.special ? '' : '.dim'), { html: svg(e.special ? 'star' : typeIcon[e.type]) }),
            h('span.nm', null, h('b', null, e.name), h('span.sub', null, grade(e.class), medals(f?.medal || 0))),
            h('span.rt.num', null, lock ? h('span.lock', { html: svg('lock') }) : f ? clock(f.seconds) : (e.length / 1000).toFixed(1) + ' km'),
          );
        }),
      ),
    );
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
  function ridge(get) {
    const canvas = h('canvas.ridge.wide');
    requestAnimationFrame(() => canvas.isConnected && drawRidge(canvas, get(), geo));
    return canvas;
  }
  function eventCard(e) {
    const q = p(),
      f = q.finishes[e.id],
      lock = g().eligible(e);
    const buttons = [];
    if (lock && !q.camps.includes(e.region) && !e.intro) {
      const camp = g().content.camps.find((c) => c.id === e.region);
      buttons.push(h('button.btn.nav', { onclick: () => navTo(camp.start) }, h('span', { html: svg('camp') }), '营地'));
    } else buttons.push(h('button.btn.nav', { onclick: () => navTo(e.start) }, h('span', { html: svg('nav') }), '导航'));
    buttons.push(
      h(
        'button.btn.primary',
        { disabled: !!lock || undefined, onclick: () => startEvent(e) },
        lock ? h('span', { html: svg('lock') }) : null,
        lock || '出发',
      ),
    );
    card([
      h(
        'div.hd',
        null,
        h('div.evico', { html: svg(e.special ? 'star' : typeIcon[e.type]) }),
        h('div', null, h('h3', null, e.name), h('div.sub', null, grade(e.class), medals(f?.medal || 0))),
      ),
      ridge(() => buildCourse(roads, e)),
      stats([
        stat((e.length / 1000).toFixed(1), 'km', 'road'),
        stat('Lv.' + e.level, '', 'trophy'),
        stat(f ? clock(f.seconds) : '—', '', 'ring'),
      ]),
      h('div.tiers', null, [...e.medals].reverse().map((t, i) => h('span.num', null, medal(['g', 's', 'b'][i]), clock(t)))),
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
            { onclick: () => tripCard(t) },
            h('span.evico.blue', { html: svg('road') }),
            h(
              'span.nm',
              null,
              h('b', null, t.name),
              h('span.sub', null, h('span.region', null, regionName[t.region]), medals(b?.medal || 0)),
            ),
            h('span.rt.num', null, b ? clock(b.seconds) : ''),
          );
        }),
      ),
    );
  }
  function tripCard(t) {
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
        stat((route.length / 1000).toFixed(1), 'km', 'road'),
        stat(String(names.length), '', 'pin'),
        stat(b ? clock(b.seconds) : '—', '', 'ring'),
      ]),
      h('div.tiers', null, lines.map((s, i) => h('span.num', null, medal(['g', 's', 'b'][i]), clock(s)))),
      h('div.btns.one', null, h('button.btn.primary', { onclick: () => startTrip(t) }, '出发')),
    ]);
  }

  // 环岛：岛的轮廓 + 13 个环线站点
  const outline = decodeLine(manifest.outline)
    .map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y)
    .join('') + 'Z';
  function ringPage() {
    const q = p(),
      r = q.ring,
      mask = q.certificate ? -1 : r?.mask || 0,
      pts = ringPoints.map(([x, y]) => toBox(x, y));
    const c = getCar(),
      [cx, cy] = toBox(c.x, c.y);
    const NS = 'http://www.w3.org/2000/svg';
    const map = document.createElementNS(NS, 'svg');
    map.setAttribute('viewBox', '0 0 688 512');
    map.classList.add('ring-map');
    map.innerHTML =
      '<path class="coast" d="' +
      outline +
      '"/><path class="route" d="' +
      pts.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join('') +
      'Z"/>' +
      pts
        .map(
          ([x, y], i) =>
            '<circle class="stop' + (mask & (1 << i) ? ' on' : '') + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9"/>',
        )
        .join('') +
      '<circle class="me" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="7"/>';
    const cert = q.certificate;
    const list = cert
      ? [stat(Math.round(cert.km) + '', 'km', 'road'), stat(clock(cert.seconds), '', 'ring'), stat(cert.days + '', '', 'sun')]
      : [stat(ringCount(q) + '/' + ringPoints.length, '', 'pin'), stat(Math.round(r?.km || 0) + '', 'km', 'road'), stat(clock(r?.seconds || 0), '', 'ring')];
    const actions = cert
      ? [h('button.btn.primary', { onclick: () => g().actions.certificate() }, h('span', { html: svg('share') }), '证书')]
      : [h('button.btn.nav', { onclick: () => navTo(nextStop(q)) }, h('span', { html: svg('nav') }), '下一站')];
    body.replaceChildren(map, h('div.panel.hp-panel', null, stats(list), h('div.btns.one', null, actions)));
  }
  function nextStop(q) {
    const r = q.ring,
      n = ringPoints.length;
    if (r && r.last !== null && r.dir) return ringPoints[(r.last + r.dir + n) % n];
    const c = getCar();
    let best = ringPoints[0],
      d = Infinity;
    for (const pt of ringPoints) {
      const dd = Math.hypot(pt[0] - c.x, pt[1] - c.y);
      if (dd < d && !(r && r.last !== null && ringPoints[r.last] === pt)) [best, d] = [pt, dd];
    }
    return best;
  }

  // 每日：路书三件事 + 今日赛事
  function dailyPage() {
    const q = p(),
      d = dailyBook(q),
      today = dateKey(),
      e = dailyEvent(g().content.events, today);
    if (q.dailyRace?.date !== today) q.dailyRace = { date: today, id: e.id, best: null };
    const best = q.dailyRace.best;
    body.replaceChildren(
      h(
        'div.panel.lava.hp-panel.book',
        null,
        h('div.hd', null, h('span', { html: svg('book') }), h('b.streak.num', null, h('span', { html: svg('flame') }), String(q.streak))),
        d.tasks.map((t) => {
          const v = Math.min(t.target, q[t.key] - t.start);
          return h(
            'div.task' + (t.done ? '.done' : ''),
            null,
            h('span', null, t.name),
            h('i', null, h('em', { style: 'width:' + ((v / t.target) * 100).toFixed(1) + '%' })),
            h('span.num', null, (t.key === 'km' || t.key === 'offKm' ? v.toFixed(1) : Math.floor(v)) + ' / ' + t.target + ' ' + t.unit),
          );
        }),
      ),
      h(
        'div.panel.lava.hp-panel',
        null,
        h(
          'div.hd',
          null,
          h('div.evico', { html: svg(typeIcon[e.type] || 'flag') }),
          h('div', null, h('h3', null, e.name), h('div.sub', null, grade(e.class), h('span.region', null, regionName[e.region]))),
        ),
        stats([
          stat((e.length / 1000).toFixed(1), 'km', 'road'),
          stat(best ? clock(best) : '—', '', 'trophy'),
        ]),
        h('div.btns.one', null, h('button.btn.primary', { onclick: () => startEvent(e, true) }, '出发')),
      ),
    );
  }

  return {
    root,
    open() {
      root.hidden = false;
      page(null);
    },
    close() {
      root.hidden = true;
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

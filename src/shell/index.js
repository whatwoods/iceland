export { driveMenus } from './drive-menus.js';
export { home } from './home.js';
// 界面外壳：车库、旅人手记、相册三页，以及地图上的地点图标、筛选和卡片
import { snapRoad } from '../world/navigation.js';
import { levelOf } from '../game/progress.js';
import { tell } from '../game/bus.js';
import { garage } from './garage.js';
import { journal } from './journal.js';
import { album } from './album.js';
import { photo } from './photo.js';
import { h, svg, num, clock, grade, medal, levelRing, kr } from './kit.js';
import { theme } from '../ui/theme.js';
import './shell.css';

const typeIcon = {
  road: 'curve',
  circuit: 'ring',
  rally: 'rough',
  cross: 'rough',
  expedition: 'flag',
  duel: 'car',
  showcase: 'star',
  speed: 'speed',
  zone: 'gauge',
  drift: 'curve',
  jump: 'lift',
};
const challengeName = { speed: '测速点', zone: '区间测速', drift: '漂移段', jump: '飞跃点' };
const filterKeys = [
  ['event', 'flag'],
  ['challenge', 'star'],
  ['find', 'pin'],
  ['camp', 'camp'],
];

export function createShell({ journey, getCar, roads, selectNav, travelRoad, show, camera }) {
  const g = () => journey();
  const actions = () => g().actions;
  const progress = () => g().progress;
  const filters = new Set(['event', 'camp', 'find']);
  let current = null,
    backTo = 'pause';

  const back = () => show(backTo);
  const ctx = {
    actions: new Proxy({}, { get: (_, k) => actions()[k] }),
    progress,
    car: getCar,
    back,
  };
  function nearestCamp() {
    const c = getCar(),
      p = progress();
    let best = null,
      d = Infinity;
    for (const camp of g().content.camps) {
      if (!p.camps.includes(camp.id)) continue;
      const dd = Math.hypot(camp.start[0] - c.x, camp.start[1] - c.y);
      if (dd < d) [best, d] = [camp, dd];
    }
    return best;
  }
  const pages = {
    garage: garage({
      ...ctx,
      nearestCamp,
      navigate(camp) {
        pages.garage.close(true);
        selectNav(snapRoad(roads, ...camp.start));
        show('drive');
      },
    }),
    journal: journal({
      ...ctx,
      sites: () => g().sites,
      content: () => g().content,
      percent: () => g().percent,
    }),
    album: album({
      ...ctx,
      sites: () => g().sites,
    }),
    photo: photo({ camera, back, taken: () => tell('photo', { p: progress(), car: getCar().id, x: getCar().x, y: getCar().y }) }),
  };

  function open(name, from = 'pause') {
    backTo = from;
    for (const [k, page] of Object.entries(pages)) if (k !== name) page.close(true);
    current = name;
    show('shell');
    pages[name].open();
    // 车库、手记、相册是实底，盖住世界后主循环跳过世界渲染；拍照要看世界
    document.body.classList.toggle('opaque', name !== 'photo');
  }
  function closeAll() {
    for (const page of Object.values(pages)) page.close(true);
    current = null;
    document.body.classList.remove('opaque');
  }

  // ===== 地图 =====
  function items() {
    const j = g(),
      p = progress(),
      out = [];
    if (filters.has('event'))
      for (const e of j.content.events) {
        if (!e.intro && !p.camps.includes(e.region) && p.intro < 5) continue;
        out.push({ kind: 'event', o: e, x: e.start[0], y: e.start[1] });
      }
    if (filters.has('challenge'))
      for (const c of j.content.challenges)
        if (p.camps.includes(c.region)) out.push({ kind: 'challenge', o: c, x: c.start[0], y: c.start[1] });
    if (filters.has('camp')) for (const c of j.content.camps) out.push({ kind: 'camp', o: c, x: c.start[0], y: c.start[1] });
    if (filters.has('find'))
      for (const [i, s] of j.sites.filter((s) => s.kind === 'relic').entries()) {
        if (p.discoveries.includes(s.id)) continue;
        // 遗车只给模糊圈：圆心偏离真实位置 180 m，与小地图同一算法
        const a = i * 2.1;
        out.push({ kind: 'relic', o: s, x: s.start[0] + Math.sin(a) * 180, y: s.start[1] + Math.cos(a) * 180 });
      }
    if (filters.has('find'))
      for (const s of j.sites) if (s.kind !== 'relic') out.push({ kind: s.kind, o: s, x: s.start[0], y: s.start[1] });
    return out;
  }

  function drawMarkers(c, k) {
    const p = progress();
    for (const it of items()) {
      const { x, o } = it,
        y = -it.y;
      c.beginPath();
      if (it.kind === 'event') {
        const r = (o.special ? 5 : 4) / k;
        c.arc(x, y, r, 0, Math.PI * 2);
        c.lineWidth = 2 / k;
        c.fillStyle = c.strokeStyle = o.special ? theme.y : '#eef3f5';
        if (p.finishes[o.id]) c.stroke();
        else c.fill();
      } else if (it.kind === 'challenge') {
        const s = 3 / k,
          stars = p.best[o.id]?.stars || 0;
        c.rect(x - s, y - s, 2 * s, 2 * s);
        c.lineWidth = 1.5 / k;
        c.fillStyle = c.strokeStyle = stars === 3 ? 'rgba(238,243,245,.5)' : '#c4ccd2';
        if (stars === 3) c.fill();
        else c.stroke();
      } else if (it.kind === 'camp') {
        const s = 6 / k,
          open = p.camps.includes(o.id);
        c.moveTo(x, y - s);
        c.lineTo(x + s, y);
        c.lineTo(x, y + s);
        c.lineTo(x - s, y);
        c.closePath();
        c.fillStyle = c.strokeStyle = theme.y;
        c.lineWidth = 2 / k;
        if (open) c.fill();
        else c.stroke();
      } else if (it.kind === 'relic') {
        c.arc(x, y, Math.max(6 / k, 275), 0, Math.PI * 2);
        c.fillStyle = 'rgba(242,193,78,.2)';
        c.fill();
        c.lineWidth = 1 / k;
        c.strokeStyle = 'rgba(242,193,78,.55)';
        c.stroke();
      } else {
        const done = p.discoveries.includes(o.id),
          r = 3.2 / k;
        c.arc(x, y, r, 0, Math.PI * 2);
        c.lineWidth = 1.6 / k;
        c.fillStyle = c.strokeStyle = it.kind === 'hotspring' ? '#7fd3c8' : '#5d9df0';
        if (done) c.fill();
        else c.stroke();
      }
    }
  }

  function pick(screenToWorld, k, px, py) {
    const [wx, wy] = screenToWorld(px, py);
    let best = null,
      d = 24 / k;
    for (const it of items()) {
      const dd = Math.hypot(it.x - wx, it.y - wy) - (it.kind === 'relic' ? Math.max(0, 275 - 24 / k) : 0);
      if (dd < d) [best, d] = [it, dd];
    }
    return best;
  }

  const sheet = h('div.sheet.panel.lava.map-card', { hidden: true });
  const topbar = h('div.panel.lvl.map-wallet');
  const chips = h('div.filters');
  function mountMap(mapEl) {
    mapEl.append(sheet, chips);
    mapEl.querySelector('.map-top').insertBefore(topbar, mapEl.querySelector('#discovery'));
  }
  function refreshMapChrome(redraw) {
    const p = progress();
    topbar.replaceChildren(levelRing(p.xp, 36), kr(p.money));
    chips.replaceChildren(
      ...filterKeys.map(([key, icon]) =>
        h('button.chip' + (filters.has(key) ? '.on' : ''), {
          'aria-label': key,
          html: svg(icon),
          onclick: () => {
            if (filters.has(key)) filters.delete(key);
            else filters.add(key);
            refreshMapChrome(redraw);
            redraw();
          },
        }),
      ),
    );
  }

  function card(it) {
    sheet.hidden = !it;
    if (!it) return;
    const p = progress(),
      c = getCar(),
      { o, kind } = it,
      dist = Math.hypot(it.x - c.x, it.y - c.y) / 1000,
      hit = snapRoad(roads, it.x, it.y),
      race = g().race;
    const nav = h(
      'button.btn.nav',
      {
        onclick: () => {
          selectNav(hit);
          card(null);
          show('drive');
        },
      },
      h('span', { html: svg('nav') }),
      '导航',
    );
    let warp = null;
    if (kind === 'camp' && p.camps.includes(o.id))
      warp = h(
        'button.btn.primary',
        {
          disabled: !!race || undefined,
          onclick: () => {
            card(null);
            actions().travel(o.id);
          },
        },
        h('span', { html: svg('warp') }),
        h('span.num', null, '0'),
      );
    else if (kind !== 'relic' && kind !== 'camp') {
      const ok = g().availableRoad(hit);
      warp = h(
        'button.btn.primary',
        {
          disabled: !ok || undefined,
          onclick: () => {
            card(null);
            travelRoad(hit);
          },
        },
        h('span', { html: svg('warp') }),
        h('span.num', null, '250'),
      );
    }
    let icon = 'pin',
      title = o.name_zh || o.name,
      sub = [],
      stats = [];
    if (kind === 'event') {
      icon = typeIcon[o.special ? 'showcase' : o.type];
      const f = p.finishes[o.id],
        m = f?.medal || 0;
      sub = [grade(o.class), medal(m >= 3 ? 'g' : 'off'), medal(m >= 2 ? 's' : 'off'), medal(m >= 1 ? 'b' : 'off')];
      if (levelOf(p.xp) < o.level) sub.push(h('span.lock.num', { html: svg('lock') + 'Lv.' + o.level }));
      stats = [
        [(o.length / 1000).toFixed(1), '公里', 'road'],
        [dist.toFixed(1), '公里', 'pin'],
        [f ? clock(f.seconds) : '—', '', 'ring'],
      ];
    } else if (kind === 'challenge') {
      icon = typeIcon[o.type];
      title = challengeName[o.type];
      const b = p.best[o.id],
        stars = b?.stars || 0;
      sub = [0, 1, 2].map((i) => h('span.star' + (i < stars ? '.on' : ''), { html: svg('star') }));
      stats = [
        [o.stars[2] + '', o.type === 'speed' || o.type === 'zone' ? 'km/h' : '', 'star'],
        [dist.toFixed(1), '公里', 'pin'],
        [b ? Math.round(b.value ?? b.score ?? 0) + '' : '—', '', 'trophy'],
      ];
    } else if (kind === 'camp') {
      icon = 'camp';
      stats = [
        [String(g().content.events.filter((e) => e.region === o.id).length), '', 'flag'],
        [dist.toFixed(1), '公里', 'pin'],
        [String(g().content.challenges.filter((e) => e.region === o.id).length), '', 'star'],
      ];
    } else {
      icon = kind === 'relic' ? 'relic' : kind === 'hotspring' ? 'spring' : 'photo';
      if (kind === 'relic') title = '?';
      const done = p.discoveries.includes(o.id);
      sub = done ? [h('span.done', { html: svg('check') })] : [];
      stats = [[dist.toFixed(1), '公里', 'pin']];
    }
    sheet.className = 'sheet panel map-card ' + (kind === 'camp' || kind === 'event' ? 'lava' : 'sign');
    sheet.replaceChildren(
      h(
        'div.hd',
        null,
        h('div.evico' + (kind === 'event' || kind === 'camp' ? '' : '.blue'), { html: svg(icon) }),
        h('div', null, h('h3', null, title), h('div.sub', null, sub)),
      ),
      h(
        'div.stats',
        { style: 'grid-template-columns:repeat(' + stats.length + ',1fr)' },
        stats.map(([v, u, i]) =>
          h('div', null, h('div.v.num', null, v, u ? h('small', null, ' ' + u) : null), h('div.k', { html: svg(i) })),
        ),
      ),
      h('div.btns', null, nav, warp),
    );
  }

  return {
    open,
    closeAll,
    get current() {
      return current;
    },
    map: { mount: mountMap, chrome: refreshMapChrome, draw: drawMarkers, pick, card },
  };
}

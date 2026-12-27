export { driveMenus } from './drive-menus.js';
export { home } from './home.js';
// 界面外壳：车库、旅人手记、相册三页，以及地图上的地点图标、筛选和卡片
import { snapRoad } from '../world/navigation.js';
import { tell } from '../game/bus.js';
import { perks } from '../game/mastery.js';
import { PHYS } from '../game/progress.js';
import { garage } from './garage.js';
import { journal } from './journal.js';
import { album } from './album.js';
import { photo } from './photo.js';
import { h, svg, num, clock, grade, medal, levelRing, kr } from './kit.js';
import { theme } from '../ui/theme.js';
import { screen as device } from '../ui/screen.js';
import { marks, regions, stampCount, stamped } from '../game/career.js';
import { stampArt } from '../ui/stamps.js';
import { isElite, pageOf } from '../game/elite.js';
import { drawElite } from '../game/elite-ui.js';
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
  ['event', 'flag', '赛事'],
  ['challenge', 'star', '挑战'],
  ['find', 'pin', '发现'],
  ['camp', 'camp', '营地'],
];

export function createShell({ journey, getCar, roads, selectNav, startEvent, startFinale, startTrip, travelRoad, show, camera }) {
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
  function navigate(xy, button) {
    if (actions().racing()) return false;
    try {
      selectNav(snapRoad(roads, ...xy));
    } catch {
      if (button) button.textContent = '暂无可用路线';
      return false;
    }
    show('drive');
    return true;
  }
  const pages = {
    garage: garage({
      ...ctx,
      nearestCamp,
      navigate: (camp, button) => navigate(camp.start, button),
    }),
    journal: journal({
      ...ctx,
      getCar,
      sites: () => g().sites,
      content: () => g().content,
      percent: () => g().percent,
      startEvent,
      startFinale,
      startTrip,
      navigate,
    }),
    album: album({
      ...ctx,
      sites: () => g().sites,
      navigate,
    }),
    photo: photo({ camera, back, taken: () => tell('photo', { p: progress(), car: getCar().id, x: getCar().x, y: getCar().y }) }),
  };

  function open(name, from = 'pause', tab) {
    backTo = from;
    for (const [k, page] of Object.entries(pages)) if (k !== name) page.close(true);
    current = name;
    show('shell');
    pages[name].open(tab);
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

  // 区名写在赛事最密的地方。
  let middle = null;
  function centers() {
    if (middle) return middle;
    const all = g().content.events.filter((e) => !isElite(e));
    middle = new Map(regions.map((r) => {
      const list = all.filter((e) => e.region === r.id), camp = g().content.camps.find((v) => v.id === r.id).start;
      const mean = (i) => (list.reduce((s, e) => s + e.start[i], 0) / list.length + camp[i]) / 2;
      return [r.id, [mean(0), mean(1)]];
    }));
    return middle;
  }
  function regionNames(c, k, zoom) {
    if (zoom > 2.6) return;
    const p = progress(), size = (device.pc ? 26 : 17) * device.unit, aim = g().goal().region;
    for (const r of regions) {
      const [x, y] = centers().get(r.id), on = stamped(p, r.id), m = marks(p, r.id), open = p.camps.includes(r.id);
      // 世界坐标里的字会大到画不出来，先换回屏幕尺寸。
      c.save();
      c.translate(x, -y);
      c.scale(1 / k, 1 / k);
      c.textAlign = 'center';
      c.lineWidth = 4;
      c.lineJoin = 'round';
      c.strokeStyle = 'rgba(11,18,23,.85)';
      c.fillStyle = on || r.id === aim ? theme.y : open ? '#fff' : 'rgba(255,255,255,.65)';
      const write = (text, px, dy) => { c.font = '400 ' + px + 'px Gale'; c.strokeText(text, 0, dy); c.fillText(text, 0, dy); };
      write(r.name, size, -size * 0.5);
      if (on || open) write(on ? '已盖章' : m.have + '/' + m.need, size * 0.72, size * 0.35);
      c.restore();
    }
  }
  function drawMarkers(c, k, zoom = 1) {
    const p = progress();
    for (const it of items()) {
      const { x, o } = it,
        y = -it.y;
      c.beginPath();
      if (isElite(o)) drawElite(c, x, y, k, p, o, theme.y);
      else if (it.kind === 'event') {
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
    regionNames(c, k, zoom);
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
  const chips = h('div.filters'), pane = h('aside.map-pane');
  function mountMap(mapEl) {
    mapEl.append(sheet, chips, pane);
    mapEl.querySelector('.map-top').insertBefore(topbar, mapEl.querySelector('#discovery'));
  }
  function refreshMapChrome(redraw, look) {
    const p = progress(), aim = g().goal();
    pane.replaceChildren(
      h('div.pp-count', null, h('strong.num', null, String(stampCount(p))), h('span', null, '/8 枚章')),
      h('ol', null, regions.map((r) => {
        const m = marks(p, r.id), on = stamped(p, r.id);
        return h('li' + (on ? '.on' : '') + (aim.region === r.id ? '.aim' : ''), null, h('button', { onclick: () => look?.(...centers().get(r.id)) },
          h('i', { html: stampArt(r.id, on) }), h('b', null, r.name), h('span.num', null, on ? '' : m.have + '/' + m.need)));
      })),
      aim.start ? h('button.go', { disabled: actions().racing(), onclick: e => {
        if (aim.arrival) return startTrip(aim.arrival);
        if (aim.target && !aim.event && actions().dropIn(aim.target)) return;
        navigate(aim.start, e.currentTarget);
      } }, h('small', null, aim.text), aim.name) : '',
    );
    topbar.replaceChildren(levelRing(p.xp, 36), kr(p.money));
    chips.replaceChildren(
      ...filterKeys.map(([key, icon, name]) =>
        h('button.chip' + (filters.has(key) ? '.on' : ''), {
          'aria-label': name,
          html: svg(icon) + '<span>' + name + '</span>',
          onclick: () => {
            if (filters.has(key)) filters.delete(key);
            else filters.add(key);
            refreshMapChrome(redraw, look);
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
        disabled: !!race || undefined,
        onclick: () => {
          try {
            selectNav(hit, kind === 'relic' || kind === 'hotspring' ? { id:o.id, x:it.x, y:it.y } : null);
          }
          catch { nav.textContent = '暂无可用路线'; return; }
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
      // 开了营地的区，挑战和景点没去过也能直接去；别处还是只能去开过的路。
      const open = kind !== 'event' && p.camps.includes(o.region), fare = open ? actions().fare(o) : null;
      const ok = open ? fare !== null && p.money >= fare : g().availableRoad(hit);
      warp = h(
        'button.btn.primary',
        {
          disabled: !ok || undefined,
          onclick: () => {
            card(null);
            if (open) actions().dropIn(o);
            else travelRoad(hit);
          },
        },
        h('span', { html: svg('warp') }),
        h('span.num', null, open ? String(fare ?? 250) : perks(p, c.id).travel ? '0' : '250'),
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
      const shut = g().eligible(o);
      if (shut) sub.push(h('span.lock', null, shut));
      stats = [
        [(o.length / 1000).toFixed(1), '公里', 'road'],
        [dist.toFixed(1), '公里', 'pin'],
        [f?.phys === PHYS && Number.isFinite(f.seconds) ? clock(f.seconds) : '—', '', 'ring'],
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
        [String(g().content.events.filter((e) => e.region === o.id && !isElite(e)).length), '', 'flag'],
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
      isElite(o) ? h('p.el-line', null, pageOf(o).line) : '',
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
    back: () => current === 'garage' ? pages.garage.leaveInspect() : current === 'album' && pages.album.dismiss(),
    page: dir => current === 'garage' ? pages.garage.page(dir) : current === 'album' && pages.album.page(dir),
    get current() {
      return current;
    },
    map: { mount: mountMap, chrome: refreshMapChrome, draw: drawMarkers, pick, card },
  };
}

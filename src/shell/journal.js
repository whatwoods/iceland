// 环岛护照：八枚章、每个区还差什么、下一步去哪；第二页是旅途记录。
import { levelOf, levelXP, winterCar } from '../game/progress.js';
import { arrivalOf } from '../game/trips.js';
import { byId, finale, focus, marks, regions, second, secondOpen, seasonNeeds, seasonOpen, stampCount, stamped, winterCap } from '../game/career.js';
import { score } from '../game/locals.js';
import { taken } from '../game/elite.js';
import { cars } from '../drivetrain.js';
import { stampArt } from '../ui/stamps.js';
import { roamRow } from '../game/roam-ui.js';
import { h, svg, num, clock, iconButton, kr } from './kit.js';
import { featPage } from './feats.js';
import { ringBlock } from './ring.js';
import './passport.css';

export const prizeName = (r) => (typeof r.prize === 'number' ? num(r.prize) + ' 克朗' : cars[r.prize].name);

export function journal({ actions, progress, sites, content, percent, back, startEvent, navigate, startFinale, startTrip, getCar }) {
  const root = h('section.overlay.shell.passport#journal', { hidden: true });
  const slab = h('aside.pp-slab'), grid = h('div.pp-grid'), log = h('div.pp-log'), wall = h('div.ft-page'), tabs = h('nav.pp-tabs');
  root.append(slab, h('header', null, iconButton('back', '返回', () => close()), tabs), grid, wall, log);
  const honours = featPage({ progress, slab, box: wall, save: () => actions.save(), chime: (...args) => actions.chime(...args) });
  document.body.append(root);
  let picked = null, tab = 'stamps';

  function leaveTo(fn) {
    close(true);
    fn();
  }
  function render() {
    const p = progress();
    if (tab === 'feats') honours.open();
    if (!picked) picked = actions.goal().region || focus(p) || 'finale';
    tabs.replaceChildren(...[['stamps', '护照'], ['feats', '成就'], ['log', '旅途']].map(([k, name]) =>
      h('button' + (tab === k ? '.on' : ''), { onclick: () => ((tab = k), render()) }, name, k === 'feats' && honours.badge() ? h('i.ft-dot') : null)));
    slab.classList.toggle('ft-slab', tab === 'feats');
    grid.hidden = tab !== 'stamps';
    log.hidden = tab !== 'log';
    wall.hidden = tab !== 'feats';
    if (tab === 'stamps') {
      grid.replaceChildren(...regions.map((r, i) => cell(p, r, i)));
      detail(p);
    } else if (tab === 'log') {
      person(p);
      record(p);
    }
  }
  function cell(p, r, i) {
    const on = stamped(p, r.id), m = marks(p, r.id), open = p.camps.includes(r.id);
    return h('button.pp-cell' + (on ? '.on' : '') + (second(p).includes(r.id) ? '.cold' : '') + (picked === r.id ? '.pick' : '') + (open || on ? '' : '.far'),
      { onclick: () => ((picked = r.id), render()), style: '--i:' + i, 'aria-label': r.name },
      h('span', { html: stampArt(r.id, on) }),
      h('b', null, r.name),
      on ? null : h('i', null, h('em', { style: 'width:' + Math.min(100, (m.have / m.need) * 100).toFixed(0) + '%' })));
  }
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
  const line = (name, got, note) => h('li', null, h('span', null, name), h('small', null, note), h('b.num', null, String(got)));
  function detail(p) {
    const count = stampCount(p);
    if (picked === 'finale' || (count === 8 && !byId[picked])) return ending(p);
    const r = byId[picked], m = marks(p, r.id), on = stamped(p, r.id), open = p.camps.includes(r.id);
    const cap = content().events.find((e) => e.id === r.cap), camp = content().camps.find((c) => c.id === r.id), race = actions.racing();
    const lock = actions.eligible(cap), goal = actions.goal(), mine = goal.region === r.id ? goal : null;
    const acts = [];
    if (goal.kind === 'intro' && mine) {
      // 第一场还没跑：别的都还没开，就去跑它。
      acts.push(h('button.go', { disabled: race || undefined, onclick: () => leaveTo(() => startEvent(goal.event)) }, '去跑'));
      acts.push(h('button', { disabled: race || undefined, onclick: e => navigate(goal.start,e.currentTarget) }, '导航'));
    } else if (!open) {
      const way = arrivalOf(r.id);
      if (way && p.camps.length) {
        acts.push(h('button.go', { disabled: race || undefined, onclick: () => leaveTo(() => startTrip(way)) }, '开进去'));
        acts.push(h('button', { disabled: race || undefined, onclick: () => leaveTo(() => actions.hop(r.id)) }, '抄近路'));
      } else acts.push(h('button.go', { disabled: race || undefined, onclick: e => navigate(camp.start,e.currentTarget) }, '导航'));
    } else if (m.ready || on) {
      acts.push(h('button.go', { disabled: race || (lock ? true : undefined), onclick: () => leaveTo(() => startEvent(cap)) }, lock || (on ? '再跑压轴' : '跑压轴')));
      if (!on) acts.push(h('button', { disabled: race || undefined, onclick: e => navigate((lock ? camp : cap).start,e.currentTarget) }, lock ? '去营地' : '开过去'));
      else if (secondOpen(p) && !second(p).includes(r.id)) {
        const cold = winterCap(cap), shut = actions.eligible(cold);
        acts.unshift(h('button.go', { disabled: race || (shut ? true : undefined), onclick: () => leaveTo(() => startEvent(cold)) }, shut || '冬天再跑'));
        acts[1].className = '';
      }
    } else if (mine?.start) {
      if (mine.event) acts.push(h('button.go', { disabled: race || undefined, onclick: () => leaveTo(() => startEvent(mine.event)) }, '去跑'));
      else if (mine.target) acts.push(h('button.go', { disabled: race || undefined, onclick: () => leaveTo(() => actions.dropIn(mine.target)) }, '直接去'));
      acts.push(h('button' + (acts.length ? '' : '.go'), { disabled: race || undefined, onclick: e => navigate(mine.start,e.currentTarget) }, '导航'));
    }
    fill(slab, 
      h('div.pp-count', null, h('strong.num', null, String(count)), h('span', null, '/8 枚章')),
      h('h2', null, r.name),
      h('p.host', null, r.host + '，' + r.job),
      score(p, r.id) ? h('p.duel', null, score(p, r.id)) : null,
      h('p.says', null, on ? r.done : m.ready ? r.open : open ? r.hi : goal.kind === 'intro' ? '先跑第一场，再去开营地' : arrivalOf(r.id) && p.camps.length ? '从十五公里外开进去，或者抄近路到门口' : '开到营地，这一章就开张'),
      on ? null : h('div.pp-bar', null, h('i', null, h('em', { style: 'width:' + Math.min(100, (m.have / m.need) * 100).toFixed(0) + '%' })), h('b.num', null, m.have + '/' + m.need), h('span', null, '印记')),
      h('ul', null,
        line('赛事', m.race, '完赛 1　银 2　金 3'),
        line('挑战', m.star, '三颗星 1　已有 ' + m.stars + ' 星'),
        line('发现', m.seen, '景点温泉 1　遗车 2'),
        line('公路', m.road, '公路之旅 5　进区 2')),
      secondOpen(p) ? h('p.prize', null, h('small', null, '银章 ' + second(p).length + '/' + regions.length), cars[winterCar].name)
        : h('p.prize', null, h('small', null, on ? '已领' : '盖章送'), prizeName(r)),
      mine && !m.ready && (open || goal.kind === 'intro') && mine.start ? h('p.next', null, h('small', null, '下一步'), mine.name) : m.ready && !on ? h('p.next', null, h('small', null, '压轴'), cap.name) : null,
      h('footer', null, acts),
    );
  }
  function ending(p) {
    const done = stamped(p, 'finale'), goal = actions.goal(), next = done && (goal.event || goal.garage) ? goal : null, race = actions.racing();
    fill(slab, 
      h('div.pp-count', null, h('strong.num', null, '8'), h('span', null, '/8 枚章')),
      h('h2', null, finale.name),
      h('p.says', null, done ? '一圈跑完了。' : '八段路，一口气，回到首都。'),
      next ? h('p.next', null, h('small', null, next.text), next.name) : null,
      p.career.finale ? h('p.next', null, h('small', null, '最佳'), clock(p.career.finale)) : null,
      h('p.prize', null, h('small', null, done ? '已领' : '跑完送'), cars[finale.prize].name),
      h('footer', null,
        next ? h('button.go', { disabled: race || undefined, onclick: () => leaveTo(() => next.garage ? actions.travel(next.garage) : startEvent(next.event)) }, next.garage ? '去营地' : '去跑') : null,
        h('button' + (next ? '' : '.go'), { disabled: race || undefined, onclick: () => leaveTo(startFinale) }, done ? '再跑一圈' : '出发')),
    );
  }

  // ===== 旅途：等级、数字，在营地还能改时间和季节 =====
  function person(p) {
    const lv = levelOf(p.xp), a = levelXP(lv), b = levelXP(Math.min(50, lv + 1)), k = lv >= 50 ? 1 : (p.xp - a) / Math.max(1, b - a);
    const camp = actions.camp();
    fill(slab, 
      h('div.pp-count', null, h('strong.num', null, String(lv)), h('span', null, '级')),
      h('div.pp-bar', null, h('i', null, h('em', { style: 'width:' + (k * 100).toFixed(1) + '%' })), h('b.num', null, num(p.xp - a) + '/' + num(b - a)), h('span', null, '经验')),
      h('p.prize', null, h('small', null, '钱包'), kr(p.money)),
      camp ? weather(p, camp) : h('p.says', null, '到营地可以改时间和季节'),
      p.certificate ? h('footer', null, '已绕岛一圈') : null,
    );
  }
  function weather(p, camp) {
    const env = actions.climate(), hour = Math.floor(env.hour), text = (v) => String(v).padStart(2, '0') + ':00';
    const label = h('b.num', null, text(hour)), slider = h('input', { type: 'range', min: 0, max: 23, step: 1, value: hour, 'aria-label': '时间' });
    slider.oninput = () => {
      label.textContent = text(slider.value);
      actions.time(+slider.value);
    };
    return h('div.pp-camp', null,
      h('h3', null, camp.name),
      h('div.hour', null, slider, label),
      h('div.seg', null, [['summer', '夏'], ['autumn', '秋'], ['winter', '冬']].map(([s, name]) => {
        const ok = seasonOpen(p, s);
        return h('button' + (env.season === s ? '.on' : ''), { disabled: !ok || undefined, onclick: () => { try { actions.season(s); } catch {} render(); } }, name, ok ? null : h('small', null, seasonNeeds[s] + ' 枚章'));
      })));
  }
  function record(p) {
    const all = sites(), of = (kind) => all.filter((s) => s.kind === kind), found = (list) => list.filter((s) => p.discoveries.includes(s.id)).length;
    const cells = [
      [num(p.km), '公里'], [String(p.won), '场冠军'],
      ...[content().events.filter((e) => !e.elite), content().events.filter((e) => e.elite)].map((list, i) => [list.filter((e) => i ? taken(p, e) : p.finishes[e.id]).length, i ? '场名路' : '场赛事', list.length]),
      [Object.values(p.best).reduce((s, v) => s + (v.stars || 0), 0), '颗星', content().challenges.length * 3],
      [found(of('sight')), '处景点', of('sight').length], [found(of('hotspring')), '处温泉', of('hotspring').length],
      [found(of('relic')), '处遗车', of('relic').length], [p.roads.length, '条路走完', content().collections.length],
      [percent().toFixed(1) + '%', '全岛的路'], [num(p.topChain), '最高连段'],
    ];
    log.replaceChildren(
      h('div.pp-stats', null, cells.filter(([v]) => parseFloat(v) > 0).map(([v, name, total]) => h('div', null, h('b.num', null, String(v), total ? h('small', null, '/' + total) : null), h('span', null, name)))),
      ringBlock(p, getCar(), actions),
      ...roamRow(p),
    );
    log.scrollTop = 0;
  }

  function open(selected) {
    root.hidden = false;
    picked = null;
    tab = selected === 'log' ? 'log' : 'stamps';
    honours.reset();
    render();
  }
  function close(silent) {
    if (root.hidden) return;
    root.hidden = true;
    if (silent !== true) back();
  }
  return { root, open, close };
}

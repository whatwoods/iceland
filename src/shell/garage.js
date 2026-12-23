// 车库：左边整块强调色，车压在巨字车名前；底边一条十四台；右边一块板，分性能、改装、天赋、涂装。
// 手机改装先选件再选档；电脑六件一次摆开。不在营地只能看。
import { cars, colors, finishes, freeColors } from '../drivetrain.js';
import { gradeAt, nextBand, PARTS, SCORE, SETS, SLIDES } from '../drive/parts.js';
import { activeSet, canTune, figures, priceOf } from '../game/workshop.js';
import { bond, LAST_NEEDS, LINES, nextNode, nodeState, readyNodes, tree } from '../game/mastery.js';
import { regions } from '../game/career.js';
import { liveries, wearing } from '../game/liveries.js';
import { relicModels } from '../game/discovery-models.js';
import { accentOf } from '../ui/theme.js';
import { onScreen, screen } from '../ui/screen.js';
import { swatch as sample } from './wheel.js';
import { coatNeeds } from './feats.js';
import { turntable } from './turntable.js';
import { h, svg, num, grade, iconButton } from './kit.js';
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import './garage.css';

// 巨字和选车条用的短名。
const short = { D: 'Jimny', camper: 'Hiace', C: 'GTI', box: '卫士', open: 'MX-5', pickup: 'Tasman', awd: '22B', B: 'H1', coupe: '240Z', gt: 'Vantage', buggy: '猛禽 R', ev: 'Model 3', classic: 'S1', super: 'Huracán' };
const order = Object.keys(cars).sort((a, b) => SCORE[a] - SCORE[b]);
// 不花钱的来路：遗车看地标表，章和终章见 docs/career.md。
const relicOnly = ['box', 'camper', 'coupe', 'classic'];
const stampOf = Object.fromEntries(regions.map((r) => [r.prize, r.name]));
const place = Object.fromEntries(regions.map((r) => [r.id, r.name]));
const relicAt = (id) => locations.find((s) => relicModels.get(s.id) === id)?.region;
const how = (id) => (id === 'C' ? '第一场赛事拿冠军，它就归你'
  : relicOnly.includes(id) ? '遗车，丢在' + place[relicAt(id)] + '的荒野里，地图上有圈'
  : id === 'super' ? '买下来，或者跑完环岛终章'
  : stampOf[id] ? '买下来，或者盖上' + stampOf[id] + '的章' : '只能买');

const clamp = (v) => Math.max(0.03, Math.min(1, v));
const log = (v, best, worst) => clamp(1 - Math.log(v / best) / Math.log(worst / best));
const fast = (id) => cars[id].grade === 'S' || cars[id].grade === 'A';
/** 键、名字、单位、几位小数、条有多长、是不是越小越好。 */
const METERS = [
  ['acc', (id) => (fast(id) ? '零到两百' : '零到一百'), '秒', 1, (v, id) => (fast(id) ? log(v, 4.2, 26) : log(v, 2.6, 23)), true],
  ['top', () => '极速', '公里', 0, (v) => clamp(v / 385)],
  ['stop', () => '百米刹停', '米', 0, (v) => clamp((52 - v) / 36), true],
  ['grip', () => '过弯', 'g', 2, (v) => clamp((v - 0.7) / 0.95)],
  ['rough', () => '野路', 'g', 2, (v) => clamp((v - 0.42) / 0.62)],
  ['snow', () => '冰雪', 'g', 2, (v) => clamp((v - 0.28) / 0.75)],
  ['wade', () => '涉水', '厘米', 0, (v) => clamp(v / 1.4)],
];
const extraIcons = {
  stop: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v6M12 16.500v.01',
  light: 'M12 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4M8 8h8l3 12H5z',
  gears: 'M5 5v14M12 5v14M19 5v7M5 12h14',
};
const icon = (name) => (extraIcons[name] ? '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + extraIcons[name] + '"/></svg>' : svg(name));
const tabs = [['stats', 'gauge', '性能'], ['tune', 'wrench', '改装'], ['bond', 'star', '天赋'], ['paint', 'paint', '涂装']];

export function garage({ actions, progress, car, nearestCamp, navigate, back }) {
  let id = order[0], tab = 'stats', page = '', pick = null, node = null, look = null, message = '', busy = false, shownScore = 0, shownMoney = 0, pending = 0, clocks = {}, barsWere = {};
  const root = h('section.overlay.shell.garage#garage', { hidden: true });
  const name = h('b.gr-name'), holder = h('div.gr-stage'), badge = h('div.gr-id'), panel = h('div.gr-panel'), strip = h('div.gr-strip'), nav = h('nav.gr-tabs'), stamp = h('div.gr-stamp', { hidden: true });
  const full = h('h2');
  const wallet = h('div.gr-wallet', null, h('b.num'), h('small', null, '克朗'));
  root.append(
    h('div.gr-floor', null, name), holder, badge, stamp,
    h('div.gr-side', null, iconButton('back', '上一台', () => step(-1)), iconButton('next', '下一台', () => step(1))),
    h('header.gr-top', null, iconButton('back', '返回', () => close()), full, nav, wallet),
    panel, strip,
  );
  document.body.append(root);
  const stage = turntable(holder);
  const say = (sound, ...rest) => actions.chime?.(sound, ...rest);

  const setupOf = () => progress().setup[id] || {};
  const owns = (key = id) => progress().owned.includes(key);
  const camp = () => actions.camp();
  const canEdit = () => owns() && !!camp();

  // ===== 数字滚动 =====
  function roll(key, el, from, to) {
    cancelAnimationFrame(clocks[key]);
    if (from === to || !root.isConnected) return void (el.textContent = num(to));
    const t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / 520), e = 1 - (1 - k) ** 3;
      el.textContent = num(from + (to - from) * e);
      if (k < 1) clocks[key] = requestAnimationFrame(tick);
    };
    clocks[key] = requestAnimationFrame(tick);
  }
  /** 盖一下大字：买到车、升了级。 */
  function slam(text, small = '') {
    stamp.replaceChildren(h('b', null, text), small ? h('span', null, small) : '');
    stamp.hidden = true;
    void stamp.offsetWidth;
    stamp.hidden = false;
    clearTimeout(clocks.stamp);
    clocks.stamp = setTimeout(() => (stamp.hidden = true), 1700);
  }
  function refuse(text) {
    message = text;
    render();
    panel.querySelector('.gr-msg')?.classList.add('shake');
  }
  async function attempt(run) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      await run();
      busy = false;
      render();
    } catch (error) {
      busy = false;
      refuse(error.message);
    }
  }

  // ===== 零件 =====
  function meters(now, next = now, only = null) {
    const list = METERS.filter(([k]) => !only || only.includes(k));
    return h('div.gr-meters', null, list.map(([k, label, unit, dp, size, less]) => {
      const a = now[k], b = next[k], pa = size(a, id) * 100, pb = size(b, id) * 100, show = (v) => (k === 'wade' ? v * 100 : v).toFixed(dp);
      const moved = show(a) !== show(b), good = less ? b < a : b > a, was = barsWere[k] ?? 0;
      const solid = h('i', { style: 'width:' + was + '%' }), delta = h('em' + (good ? '.up' : '.down'), { style: 'left:' + Math.min(pa, pb) + '%;width:' + (moved ? Math.max(0.8, Math.abs(pa - pb)) : 0) + '%' });
      barsWere[k] = Math.min(pa, pb);
      requestAnimationFrame(() => requestAnimationFrame(() => (solid.style.width = Math.min(pa, pb) + '%')));
      return h('div.m', null, h('span', null, label(id)), h('div.bar', null, solid, delta), h('b.num', null, show(b)), h('small', null, unit),
        h('u.num' + (moved ? (good ? '.up' : '.down') : ''), null, moved ? (b > a ? '+' : '−') + Math.abs(show(b) - show(a)).toFixed(dp) : ''));
    }));
  }
  const seg = (items, value, choose, key, off) => h('div.gr-seg', null, items.map(([v, label]) => h('button' + (v === value ? '.on' : ''), { 'data-k': key + v, 'aria-pressed': String(v === value), disabled: off || undefined, onclick: () => choose(v) }, label)));
  const btn = (text, run, cls = '.primary', extra = {}) => h('button.btn' + cls, { 'data-k': 'main', onclick: run, ...extra }, text);
  const price = (n) => (n ? [h('b.num', null, num(n)), h('small', null, '克朗')] : '免费');

  // 右下角那一颗：没有的车给来路，不在营地给导航，其余由各页自己给。
  function footer(own) {
    const p = progress(), c = cars[id], line = (text) => h('p.gr-note', null, text);
    const go = () => {
      const near = nearestCamp();
      return btn([h('span', { html: svg('nav') }), near ? '去' + near.name : '营地还没开张'], () => near && navigate(near), near ? '.primary' : '', { disabled: !near || undefined });
    };
    if (!owns()) {
      if (id === 'C' || relicOnly.includes(id)) return [line(how(id))];
      if (!camp()) return [line(how(id)), go()];
      const lack = c.price - p.money;
      return [line(lack > 0 ? '还差 ' + num(lack) + ' 克朗' : how(id)), btn([lack > 0 ? '' : '买下', ...price(c.price)], () => (lack > 0 ? refuse('还差 ' + num(lack) + ' 克朗') : buy()), lack > 0 ? '.poor' : '.primary')];
    }
    if (!camp()) return [line('到营地才能换车、改装'), go()];
    return own();
  }
  function buy() {
    attempt(async () => {
      const cost = cars[id].price;
      await actions.equip(id);
      say('medal', 3);
      slam('归你了', '−' + num(cost));
      stage.parade();
      stage.show(id, setupOf());
    });
  }

  // ===== 性能 =====
  function statsPage() {
    const f = figures(id, setupOf()), own = owns();
    return [
      meters(f),
      h('div.gr-foot', null, footer(() => (car().id === id ? [h('p.gr-note', null, '正开着这台'), btn('去改装', () => turnTo('tune'))]
        : [h('p.gr-note', null, own ? '停在库里' : ''), btn('开这台', () => attempt(async () => {
          await actions.equip(id);
          say('start');
          stage.thump();
        }))]))),
    ];
  }

  // ===== 改装 =====
  const fitted = (key) => setupOf()[key] || 0;
  function choose(key, level) {
    pick = { key, level };
    message = '';
    render();
    stage.show(id, { ...setupOf(), ...look, [key]: level });
  }
  function setsRow() {
    const now = activeSet(setupOf());
    return h('div.gr-sets', null,
      seg(Object.entries(SETS).map(([k, s]) => [k, s.name]), now, (k) => attempt(() => {
        actions.useSet(id, k);
        pick = null;
        say('gate');
        stage.thump();
        stage.show(id, setupOf());
      }), 'set-', !canEdit()),
      h('button.gr-more', { 'data-k': 'slides', onclick: () => turnTo('tune', 'slides') }, h('span', { html: svg('gauge') }), '调校'));
  }
  const levelsOf = (key) => PARTS[key].order || PARTS[key].levels.map((_, i) => i);
  function levels(key) {
    return h('div.gr-levels', null, levelsOf(key).map((i) => {
      const on = fitted(key) === i, cost = priceOf(id, key, i, setupOf()), chosen = pick?.key === key && pick.level === i;
      return h('button' + (on ? '.on' : '') + (chosen ? '.pick' : '') + (cost ? '' : '.have'), { 'data-k': key + i, 'aria-pressed': String(on), onclick: () => choose(key, i) },
        h('b', null, PARTS[key].levels[i].n), h('small.num', null, on ? '装着' : cost ? num(cost) : '有'));
    }));
  }
  function fitButton() {
    const { key, level } = pick, cost = priceOf(id, key, level, setupOf()), lack = cost - progress().money;
    if (fitted(key) === level) return btn('装着呢', null, '', { disabled: true });
    return btn([cost ? '装上' : '换上', ...(cost ? price(cost) : [])], () => (lack > 0 ? refuse('还差 ' + num(lack) + ' 克朗') : attempt(() => {
      const was = figures(id, setupOf()).grade;
      actions.fit(key, level, id);
      const now = figures(id, setupOf()).grade;
      say(cost ? 'unlock' : 'gate');
      stage.thump();
      stage.show(id, setupOf());
      panel.classList.remove('flash');
      void panel.offsetWidth;
      panel.classList.add('flash');
      if ('DCBAS'.indexOf(now) > 'DCBAS'.indexOf(was)) slam(now + ' 级了', '对手也会快一点');
    })), lack > 0 ? '.poor' : '.primary');
  }
  function compare() {
    const now = figures(id, setupOf()), next = pick ? figures(id, { ...setupOf(), [pick.key]: pick.level }) : now;
    if (screen.pc) return meters(now, next);
    // 手机只摆这一件管得着的几条，最多四条。
    const reach = { power: ['acc', 'top'], tyres: ['grip', 'rough', 'snow', 'stop'], lift: ['wade', 'grip', 'rough'], brakes: ['stop'], light: ['acc', 'top', 'stop'], gearbox: ['acc', 'top'] };
    return meters(now, next, reach[pick.key]);
  }
  const partLine = () => (pick ? (PARTS[pick.key].line[pick.level] || '出厂的样子') : '挑一件看看');
  function tunePage() {
    if (page === 'slides') return slidesPage();
    const keys = Object.keys(PARTS);
    if (screen.pc)
      return [
        setsRow(),
        h('div.gr-rows', null, keys.map((key) => h('div.row', null, h('span', { html: icon(PARTS[key].icon) }), h('b', null, PARTS[key].name), levels(key)))),
        compare(),
        h('div.gr-foot', null, footer(() => [h('p.gr-note', null, partLine()), pick ? fitButton() : null])),
      ];
    if (!pick)
      return [
        setsRow(),
        h('div.gr-parts', null, keys.map((key) => h('button', { 'data-k': key, onclick: () => choose(key, fitted(key)) },
          h('span', { html: icon(PARTS[key].icon) }), h('b', null, PARTS[key].name), h('small', null, PARTS[key].levels[fitted(key)].n)))),
        h('div.gr-foot', null, footer(() => [h('p.gr-note', null, '挑一件改改看')])),
      ];
    return [
      h('div.gr-sub', null, iconButton('back', '返回改装', () => { pick = null; message = ''; render(); stage.show(id, setupOf()); }), h('b', null, PARTS[pick.key].name), h('p', null, partLine())),
      levels(pick.key),
      compare(),
      h('div.gr-foot', null, footer(() => [h('p.gr-note', null, ''), fitButton()])),
    ];
  }
  // 滑块：拖着只改标签，停下来一小会儿才装上去，免得一路重建车。
  let waiting = null;
  function flush() {
    clearTimeout(pending);
    pending = 0;
    if (!waiting) return;
    const { car: whose, key, value } = waiting;
    waiting = null;
    try {
      actions.slide(whose, key, value);
    } catch (error) {
      message = error.message;
    }
    const f = panel.querySelector('.gr-live');
    if (f && whose === id) f.replaceChildren(...live());
  }
  function live() {
    const f = figures(id, setupOf()), base = figures(id, { ...setupOf(), tune: {} });
    return [meters(base, f, screen.pc ? null : ['acc', 'top', 'grip', 'rough'])];
  }
  function slidesPage() {
    const setup = setupOf(), edit = canEdit(), pc = screen.pc;
    const bottom = footer(() => [pc ? h('p.gr-note', null, '中间就是原厂') : null, btn(pc ? '一键还原' : '还原', () => attempt(() => {
      waiting = null;
      actions.resetTune(id);
      say('gate');
    }), '', { disabled: !Object.keys(setup.tune || {}).length || undefined })]);
    // 手机高度只够滑块，还原和去营地都并到顶上那排。
    return [
      h('div.gr-sub.gr-foot', null, iconButton('back', '返回改装', () => turnTo('tune')), pc ? h('b', null, '调校') : null,
        !pc && !edit ? null : seg(Object.entries(SETS).map(([k, s]) => [k, s.name]), activeSet(setup), (k) => attempt(() => {
          actions.useSet(id, k);
          say('gate');
          stage.show(id, setupOf());
        }), 'set-', !edit), pc ? null : bottom),
      h('div.gr-slides', null, Object.entries(SLIDES).map(([key, s]) => {
        const open = canTune(setup, key), v = setup.tune?.[key] || 0, out = h('b.num', null, v > 0 ? '+' + v : String(v).replace('-', '−'));
        return h('label' + (open ? '' : '.shut'), null,
          h('span', null, s.name, open ? out : h('small', null, '先装' + PARTS[s.part].name)),
          h('input', { type: 'range', min: -5, max: 5, step: 1, value: v, 'data-k': 'slide-' + key, 'aria-label': s.name, disabled: !open || !edit || undefined, oninput: (e) => {
            const value = Number(e.target.value);
            out.textContent = value > 0 ? '+' + value : String(value).replace('-', '−');
            if (waiting && waiting.key !== key) flush();
            waiting = { car: id, key, value };
            clearTimeout(pending);
            pending = setTimeout(flush, 260);
          } }),
          h('i', null, h('em', null, s.ends[0]), h('em', null, s.ends[1])));
      })),
      pc ? h('div.gr-live', null, live()) : null,
      pc ? h('div.gr-foot', null, bottom) : null,
    ];
  }

  // ===== 天赋 =====
  function bondPage() {
    const p = progress(), b = bond(p, id), list = tree(id), own = owns();
    if (!node || !list.some((n) => n.id === node)) node = (own && (readyNodes(p, id)[0] || nextNode(p, id))?.id) || 'x';
    const it = list.find((n) => n.id === node), state = nodeState(p, id, it), aim = nextNode(p, id);
    const cell = (n) => {
      const s = nodeState(p, id, n);
      return h('button.node.' + s + (n.id === node ? '.pick' : '') + (n.id === 'x' ? '.last' : ''), { 'data-k': 'node-' + n.id, 'aria-label': n.name, onclick: () => { node = n.id; message = ''; render(); } },
        h('span', { html: icon(n.icon) }), h('b', null, n.name));
    };
    return [
      h('div.gr-bond', null, h('span', null, '熟练'), h('b.num', null, num(b.points)), h('div.bar', null, h('i', { style: 'width:' + (aim ? Math.min(1, b.points / aim.cost) * 100 : 100) + '%' })), h('small.num', null, b.got.length + '/' + list.length)),
      h('div.gr-tree', null,
        h('div.lines', null, Object.entries(LINES).map(([line, label]) => h('div.line', null, h('span', null, label), list.filter((n) => n.line === line).map(cell)))),
        h('div.end' + (b.got.length >= LAST_NEEDS ? '.open' : ''), null, cell(list.at(-1)), h('small', null, '只有它有'))),
      h('div.gr-foot', null, h('div.gr-node', null, h('b', null, it.name), h('p', null, it.text)), footer(() => [
        state === 'got' ? btn('亮着', null, '', { disabled: true })
          : btn(['点亮', h('b.num', null, String(it.cost)), h('small', null, '熟练')], () => attempt(() => {
            actions.light(id, it.id);
            say('medal', it.id === 'x' ? 3 : 1);
            stage.thump();
            slam(it.name, it.text);
            node = it.id;
          }), state === 'ready' ? '.primary' : '.poor')]).filter((el) => !el.matches('.gr-note'))),
    ];
  }

  // ===== 涂装 =====
  function paintPage() {
    const p = progress(), setup = { ...setupOf(), ...look }, c = cars[id], edit = canEdit();
    const paint = (key, v) => {
      if (!edit) look = { ...look, [key]: v };
      else {
        actions.fit(key, v, id);
        look = null;
      }
      render();
      tint();
      stage.show(id, { ...setupOf(), ...look });
    };
    // 独有涂装：整套一起喷。看别的车时只是预览。
    const wear = (l) => {
      if (edit) {
        actions.wear(l, id);
        look = null;
      } else look = { ...look, color: l.color, finish: l.finish, stripe: l.stripe };
      render();
      tint();
      stage.show(id, { ...setupOf(), ...look });
    };
    const kept = liveries.filter((l) => p.prizes?.liveries?.includes(l.id)), away = liveries.filter((l) => !kept.includes(l) && coatNeeds(p, l.id)), basic = colors.slice(0, freeColors);
    const mine = basic.indexOf(c.paint);
    // 手机这页已经排满：底下那颗按钮并到漆面那排。
    const go = !edit && !screen.pc ? footer(() => []).find((el) => el.matches('.btn')) : null;
    const swatch = (col, v, on) => h('button.sw' + (on ? '.on' : ''), { 'data-k': 'color' + v, 'aria-label': v === null ? '出厂色' : '颜色 ' + (v + 1), style: '--c:#' + col.toString(16).padStart(6, '0'), onclick: () => paint('color', v) });
    // 成就给的涂装没拿到也列着：点一下先看看，写着怎么拿。
    const peek = (l) => {
      look = { ...look, color: l.color, finish: l.finish, stripe: l.stripe };
      render();
      tint();
      stage.show(id, { ...setupOf(), ...look });
    };
    const box = h('div.gr-colors.kept', null,
      kept.map((l) => h('button.set' + (wearing(setup, l) ? '.on' : ''), { 'data-k': l.id, 'aria-label': l.name, onclick: () => wear(l) }, sample(l), h('span', null, l.name))),
      mine < 0 ? swatch(c.paint, null, setup.color == null) : null,
      basic.map((col, i) => swatch(col, i, setup.color === i || (setup.color == null && mine === i))),
      away.map((l) => { const o = coatNeeds(p, l.id); return h('button.set.ft-away' + (look && wearing(setup, l) ? '.on' : ''), { 'data-k': l.id, onclick: () => peek(l) }, sample(l), h('span', null, l.name, h('small', null, o.how + (o.at ? '　' + o.at : '')))); }));
    // 多了会滚，选中的那块要看得见。
    requestAnimationFrame(() => box.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return [
      box,
      h('div.gr-pair', null, seg(finishes.map((f, i) => [i, f]), setup.finish || 0, (v) => paint('finish', v), 'finish'),
        p.liveries.includes(id) ? seg([[0, '新漆'], [1, '旧款']], setup.vintage || 0, (v) => paint('vintage', v), 'vintage', !edit) : null,
        go),
      seg(Array.from({ length: 7 }, (_, i) => [i, h('span', { html: i ? stripe(i) : svg('close') })]), setup.stripe || 0, (v) => paint('stripe', v), 'stripe'),
      edit || go ? null : h('div.gr-foot', null, footer(() => [])),
    ];
  }
  // 线条的位置和车身上的画法是同一个式子（turntable.js 的 stripeMode）。
  function stripe(i) {
    const mid = i > 3 ? -0.32 : 0, half = 0.15 * (i % 3), at = half ? [mid - half, mid + half] : [mid];
    return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14v18H5z" opacity=".45"/><path d="' + at.map((v) => 'M' + (12 + v * 13).toFixed(1) + ' 4v16').join('') + '"/></svg>';
  }

  // ===== 整页 =====
  function turnTo(next, sub = '') {
    flush();
    if (tab !== next) barsWere = {};
    const had = pick || look;
    [tab, page, pick, look, message] = [next, sub, null, null, ''];
    render();
    if (had) stage.show(id, setupOf());
    tint();
  }
  function render() {
    const p = progress(), c = cars[id], setup = setupOf(), held = root.contains(document.activeElement) && document.activeElement.dataset.k;
    const f = figures(id, pick ? { ...setup, [pick.key]: pick.level } : setup), now = figures(id, setup), band = nextBand(f.score);
    if (p.money !== shownMoney) {
      roll('money', wallet.firstChild, shownMoney, p.money);
      wallet.classList.toggle('spent', p.money < shownMoney);
      shownMoney = p.money;
    } else wallet.firstChild.textContent = num(p.money);
    const score = h('b.num', null, String(shownScore));
    full.textContent = c.name;
    badge.replaceChildren(
      h('div.sc', null, grade(f.grade), score, f.score !== now.score ? h('u.num' + (f.score > now.score ? '.up' : '.down'), null, (f.score > now.score ? '+' : '−') + Math.abs(f.score - now.score)) : null),
      h('small', null, owns() ? (car().id === id ? '正开着' : '在库里') + (band ? '　再 ' + (band - f.score) + ' 分升 ' + gradeAt(band) : '') : '还没有'),
    );
    roll('score', score, shownScore, f.score);
    shownScore = f.score;
    nav.replaceChildren(...tabs.map(([k, ic, label]) => {
      const n = k === 'bond' && owns() ? readyNodes(p, id).length : 0;
      return h('button' + (tab === k ? '.on' : ''), { 'data-k': 'tab-' + k, onclick: () => turnTo(k) }, h('span', { html: svg(ic) }), h('b', null, label), n ? h('i.num', null, String(n)) : null);
    }));
    panel.className = 'gr-panel ' + tab + (page ? ' ' + page : '') + (pick ? ' picking' : '') + (panel.classList.contains('flash') ? ' flash' : '');
    const body = { stats: statsPage, tune: tunePage, bond: bondPage, paint: paintPage }[tab]().filter(Boolean);
    panel.replaceChildren(...body);
    if (message) {
      const foot = panel.querySelector('.gr-foot') || panel.appendChild(h('div.gr-foot'));
      const text = h('p.gr-note.gr-msg', null, message), note = foot.querySelector('.gr-note, .gr-node');
      if (note) note.replaceWith(text);
      else foot.prepend(text);
    }
    strip.replaceChildren(...order.map((k) => {
      const mine = p.owned.includes(k), g = figures(k, p.setup[k]);
      return h('button.car' + (k === id ? '.on' : '') + (mine ? '' : '.no') + (car().id === k ? '.live' : ''), { 'data-k': 'car-' + k, 'aria-label': cars[k].name, onclick: () => select(k) },
        h('i.' + g.grade.toLowerCase(), null, g.grade),
        h('b', null, short[k]),
        h('small.num', null, mine ? String(g.score) : k === 'C' ? h('span', { html: svg('flag') }) : relicOnly.includes(k) ? h('span', { html: svg('relic') }) : screen.pc ? num(cars[k].price) : h('span', { html: svg('lock') })));
    }));
    if (held) root.querySelector('[data-k="' + held + '"]:not(:disabled)')?.focus({ preventScroll: true });
  }
  // 整页的强调色跟着正在看的这台车漆走。
  function tint() {
    const setup = { ...setupOf(), ...look };
    root.style.setProperty('--y', accentOf(colors[setup.color] ?? cars[id].paint));
  }
  function title() {
    name.textContent = short[id];
    name.classList.remove('in');
    void name.offsetWidth;
    name.classList.add('in');
    fitTitle();
  }
  // 巨字撑满左边：按字数缩，最高不过舞台。
  function fitTitle() {
    if (root.hidden) return;
    name.style.fontSize = '100px';
    const wide = holder.clientWidth, tall = holder.clientHeight, box = name.getBoundingClientRect().width || 1;
    name.style.fontSize = Math.min((wide * 0.97 * 100) / box, tall * 0.86).toFixed(1) + 'px';
  }
  function select(next) {
    if (next === id) return;
    flush();
    [id, page, pick, look, node, message] = [next, '', null, null, null, ''];
    barsWere = {};
    render();
    title();
    tint();
    stage.show(id, setupOf()).catch((error) => refuse(error.message));
  }
  const step = (d) => select(order[(order.indexOf(id) + d + order.length) % order.length]);

  function open() {
    id = order.includes(car().id) ? car().id : order[0];
    [tab, page, pick, look, node, message] = ['stats', '', null, null, null, ''];
    barsWere = {};
    shownScore = 0;
    shownMoney = progress().money;
    root.hidden = false;
    document.body.classList.add('opaque');
    stage.start();
    render();
    title();
    tint();
    document.fonts?.ready.then(fitTitle);
    stage.show(id, setupOf()).catch((error) => refuse(error.message));
  }
  function close(silent) {
    if (root.hidden) return;
    flush();
    root.hidden = true;
    stamp.hidden = true;
    document.body.classList.remove('opaque');
    for (const k of ['money', 'score']) cancelAnimationFrame(clocks[k]);
    stage.stop();
    if (silent !== true) back();
  }
  onScreen(() => {
    if (root.hidden) return;
    render();
    stage.fit();
    fitTitle();
  });
  return { root, open, close };
}

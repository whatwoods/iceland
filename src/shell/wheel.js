// 转盘：一条横幅斜着切成三列，各自飞滚，再一列一列咬死拼成奖品。
// 结果在按下去那一刻就由 prizes.js 定好、发掉、存好，这里只管演。
import { cars, colors, finishes } from '../drivetrain.js';
import { artSwatch } from '../coat-art.js';
import { cash, draw, FULL, PITY, pool, prizeName, TRADE, wallet } from '../game/prizes.js';
import { liveries, liveryOf, wearing, wheelLiveries } from '../game/liveries.js';
import { screen as device } from '../ui/screen.js';
import { carShot } from './car-shot.js';
import { h, svg, num, grade, iconButton } from './kit.js';

const hex = (i) => '#' + colors[i].toString(16).padStart(6, '0');
const dark = (i) => { const c = colors[i]; return 0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255) < 140; };
/** 一小块涂装色样：底色、漆面、条纹都看得出来。 */
export function swatch(l) {
  if (artSwatch[l.stripe]) return h('i.swatch.art', { style: 'background:' + artSwatch[l.stripe] });
  const n = l.stripe, w = [0, 12, 30, 0][n > 3 ? n - 3 : n], mid = n > 3 ? 30 : 50;
  return h('i.swatch.f' + l.finish + (n ? '' : '.plain'), { style: '--c:' + hex(l.color) + ';--a:' + (mid - w) + '%;--b:' + (mid + w) + '%' });
}
const STOPS = [900, 1550, 2300]; // 三列各自停下的毫秒
const ROWS = 18;

export function wheel({ progress, getCar, actions, close }) {
  const root = h('section.wl', { hidden: true });
  const stage = h('div.wl-stage', { onclick: () => land?.() });
  let land = null, view = 'odds', timers = [], result = null;

  function banner(o) {
    const l = o.kind === 'livery' ? liveryOf(o.id) : null, name = prizeName(o);
    const wide = [...name].reduce((s, c) => s + (c > '\u2000' ? 1 : 0.52), 0);
    const el = h('div.bn.' + o.kind + (o.id === 'large' ? '.large' : '') + (l && dark(l.color) ? '.dark' : ''), { style: '--n:' + wide.toFixed(2) + (l ? ';--c:' + hex(l.color) : '') },
      l && l.stripe ? h('i.band' + (l.stripe % 3 === 0 ? '.one' : '')) : null,
      h('b' + (o.kind === 'cash' ? '.num' : ''), null, name),
      h('span', null, o.kind === 'cash' ? '克朗' : l ? '涂装 · ' + finishes[l.finish] : [grade(cars[o.id].grade), ' 整车']));
    return el;
  }
  // 飞过去的都是真在奖池里的东西。
  function filler(k) {
    const slot = pool[k % pool.length];
    return slot.kind === 'cash' ? { kind: 'cash', id: slot.id, money: cash(slot.share) } : slot.kind === 'livery' ? { kind: 'livery', id: wheelLiveries[(k * 5) % wheelLiveries.length].id } : { kind: 'car', id: slot.id };
  }
  function lay(o, spinning) {
    stage.className = 'wl-stage' + (spinning ? ' run' : '');
    stage.replaceChildren(...[0, 1, 2].map((n) => {
      const from = Math.floor(Math.random() * 40);
      const strip = h('div.strip', null, spinning ? Array.from({ length: ROWS }, (_, k) => banner(filler(from + k + n * 3))) : null, banner(o));
      return h('div.reel.r' + n, null, strip);
    }));
  }
  function spin() {
    if (land) return land();
    result = draw(progress());
    if (!result) return;
    // 先存，再演。
    actions().save();
    lay(result, true);
    const strips = [...stage.querySelectorAll('.strip')];
    void stage.offsetWidth;
    const lock = (n) => {
      stage.children[n].classList.add('lock');
      stage.classList.remove('hit');
      void stage.offsetWidth;
      stage.classList.add('hit');
      actions().chime(n < 2 ? 'gate' : 'medal', result.kind === 'cash' ? 1 : 3);
    };
    strips.forEach((s, n) => {
      s.style.transition = 'transform ' + STOPS[n] + 'ms cubic-bezier(.16,.62,.22,1)';
      s.style.transform = 'translateY(' + -100 * ROWS + '%)';
      timers.push(setTimeout(() => lock(n), STOPS[n]));
    });
    timers.push(setTimeout(() => land?.(), STOPS[2] + 60));
    land = () => {
      timers.forEach(clearTimeout);
      timers = [];
      land = null;
      if (root.hidden) return;
      const early = !stage.children[2].classList.contains('lock');
      lay(result, false);
      if (early) actions().chime('medal', result.kind === 'cash' ? 1 : 3);
      stage.classList.add('done');
      pose(result);
      foot();
    };
    foot();
  }
  /** 涂装和车：停稳后把车开到横幅前面。 */
  function pose(o) {
    if (o.kind === 'cash') return;
    const l = o.kind === 'livery' ? liveryOf(o.id) : null;
    carShot(l ? getCar().id : o.id, l || {}).then((url) => url && result === o && !land && !root.hidden && (stage.classList.add('with'), stage.append(h('img.shot', { src: url, alt: '' }))));
  }

  const percent = (v) => +(v * 100).toFixed(1) + '%';
  function odds() {
    const one = (name, v, el = null) => h('li', null, el, h('span', null, name), h('b.num', null, percent(v)));
    return h('ul.wl-odds', null, pool.map((s) => one(s.kind === 'cash' ? num(cash(s.share)) + ' 克朗' : s.kind === 'livery' ? '涂装' : cars[s.id].name, s.p)));
  }
  function closet() {
    const z = wallet(progress()), id = getCar().id, now = progress().setup[id];
    return h('ul.wl-closet', null, liveries.filter((l) => z.liveries.includes(l.id)).map((l) =>
      h('li', null, h('button' + (wearing(now, l) ? '.on' : ''), { disabled: !progress().owned.includes(id) || undefined, onclick: () => { actions().wear(l); foot(); } }, swatch(l), h('span', null, l.name)))),
      z.liveries.length ? null : h('li.none', null, '还没有涂装'));
  }
  const top = h('div.wl-top'), low = h('div.wl-low'), say = h('p.wl-say');
  function foot() {
    const q = progress(), z = wallet(q), r = !land && result, busy = !!land, held = low.contains(document.activeElement);
    top.replaceChildren(iconButton('back', '返回', () => shut()), h('h2', null, '转盘'), h('div.have', null, h('b.num', null, String(q.spins)), '张券'));
    say.replaceChildren(...(busy ? ['点一下直接看'] : r ? [r.twice ? (r.kind === 'car' ? '已经有这台了，折 ' : '涂装齐了，折 ') + num(r.money) + ' 克朗' : r.kind === 'car' ? '归你了，在车库里' : r.kind === 'livery' ? '归你了' : '到账'] : [q.spins ? '还有 ' + q.spins + ' 张券' : '升五级、本周礼物、连着七天都给券']));
    const l = r && r.kind === 'livery' && !r.twice ? liveryOf(r.id) : null;
    low.replaceChildren(
      h('div.wl-info', null,
        h('nav', null, [['odds', '概率'], ['closet', '涂装 ' + z.liveries.length + '/' + liveries.length]].map(([k, name]) => h('button' + (view === k ? '.on' : ''), { onclick: () => ((view = k), foot()) }, name)),
          h('span', null, z.dry >= PITY - 1 ? '这次必出涂装或车' : '再抽 ' + (PITY - z.dry) + ' 次必出涂装或车')),
        view === 'odds' ? odds() : closet(),
        view === 'odds' ? h('small', null, '概率不含保底。有了的车折车价 ' + TRADE * 10 + ' 成，涂装齐了折 ' + num(cash(FULL)) + ' 克朗。') : h('small', null, !q.owned.includes(getCar().id) ? '换回自己的车就能喷涂装' : '点一套，喷到' + cars[getCar().id].name + '上。')),
      h('div.wl-go', null,
        l && q.owned.includes(getCar().id) && !wearing(q.setup[getCar().id], l) ? h('button.btn', { onclick: () => { actions().wear(l); foot(); } }, '喷上') : null,
        h('button.btn.primary', { disabled: (!busy && q.spins < 1) || undefined, onclick: spin }, busy ? '停' : r && q.spins ? '再抽一次' : q.spins ? '抽一次' : '没有券了')));
    if (held) low.querySelector('.wl-go .primary').focus({ preventScroll: true });
  }
  function shut() {
    if (root.hidden) return;
    root.hidden = true;
    timers.forEach(clearTimeout);
    timers = [];
    land = null;
    result = null;
    root.remove();
    close();
  }
  root.append(top, stage, say, low);
  return {
    get on() {
      return !root.hidden;
    },
    open(parent) {
      parent.append(root);
      root.hidden = false;
      view = 'odds';
      const last = wallet(progress()).last[0];
      lay(last || filler(3), false);
      foot();
      root.querySelector('.wl-go .primary').focus({ preventScroll: true });
    },
    close: shut,
  };
}

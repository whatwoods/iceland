// 名路十场的画面：赛前页、比赛条上的规则、结算、收尾，以及首页赛事里的那一栏。样式在 elite.css。
import { cars } from '../drivetrain.js';
import { PHYS } from './progress.js';
import { h, num, svg, clock, grade, medal } from '../shell/kit.js';
import { drawRidge } from '../ui/ridge.js';
import { courseMap } from '../shell/course-map.js';
import { buildCourse } from './course.js';
import { classNeeds, lockOf, stampCount } from './career.js';
import { liveryOf } from './liveries.js';
import { alive, count, isElite, LAST, last, pageOf, crewOf, prizes, rows, taken } from './elite.js';
import './elite.css';

const bestTime = (f) => f?.phys === PHYS && Number.isFinite(f.seconds) ? clock(f.seconds) : '—';
const short = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
const km = (m) => (m / 1000).toFixed(1);
const place = ['', '一', '二', '三', '四', '五', '六', '七'];
const sky = { clear: '晴', cloudy: '多云', rain: '雨', wind: '大风', fog: '雾' };
const season = { summer: '夏', autumn: '秋', spring: '春', winter: '冬' };
const when = (hour) => String(Math.floor(hour)).padStart(2, '0') + ':' + String(Math.round((hour % 1) * 60)).padStart(2, '0');
const paint = (canvas, course, geo, marks) => requestAnimationFrame(() => canvas.isConnected && drawRidge(canvas, course(), geo, null, marks));
const letter = (e) => h('i.el-letter' + (e.class === 'S' ? '.s' : ''), null, e.class);
/** 十个小格，拿下的亮。fresh 是刚拿下的那场。 */
const pips = (p, events, fresh) => h('div.el-pips', null, rows(events).map((e) => h('i' + (taken(p, e) ? '.on' : '') + (e.class === 'S' ? '.s' : '') + (e === fresh ? '.fresh' : ''))));
/** 规则一句话。 */
export function ruleOf(e) {
  if (e.rule === 'out') return '过一道线淘汰最后一名，共 ' + (e.rivals.length + 1 - LAST[e.class]) + ' 道，剩 ' + LAST[e.class] + ' 台冲终点';
  if (e.rule === 'catch') return '对手先走，最早的早 ' + Math.round(Math.max(...e.heads)) + ' 秒，终点前全部追上';
  if (!e.rivals.length) return '没有对手，银牌就算拿下';
  return '跑第一就算拿下';
}

// ===== 赛前 =====
/** 先一幅大字，看清是哪条路；三秒后（或点一下）翻到阵容。 */
export function fillGrid(root, r, actions) {
  const e = r.event, page = pageOf(e), p = actions.progress(), order = e.rule === 'catch' ? r.ai.slice() : r.ai.slice().sort((a, b) => b.meters - a.meters), canvas = h('canvas.ridge.wide');
  const lines = r.ai.length
    ? [...order.map((d, i) => ({ d, i, at: e.rule === 'catch' ? '−' + Math.round(e.heads[r.ai.indexOf(d)]) + ' 秒' : '' })), { me: true, i: order.length }]
    : [];
  if (e.rule !== 'catch' && lines.length) {
    // 自己按发车位插进去。
    const me = lines.pop(), at = order.filter((d) => d.meters > r.auto.meters).length;
    lines.splice(at, 0, me);
  }
  root.className = 'modal elite' + (e.class === 'S' ? ' s' : '') + (page.big.length > 4 ? ' long' : '');
  root.replaceChildren(
    h('div.el-open', { onclick: () => turn() },
      h('p', null, letter(e), h('span', null, '名路　' + page.road)),
      h('h2', null, page.big),
      h('h3', null, page.small)),
    h('div.el-slab'),
    h('div.el-card', null,
      h('p.el-tag', null, letter(e), h('span', null, page.road), h('span.num', null, season[e.season] + '　' + sky[e.weather] + '　' + when(e.hour))),
      h('h2', null, page.big, h('small', null, page.small)),
      h('p.el-line', null, page.line),
      h('div.facts', null, [[km(e.length), '公里'], [short(e.medals[2]), '金牌'], ...(r.ai.length ? [[r.fieldSize, '辆车']] : [[short(e.medals[1]), '银牌']])].map(([v, u]) => h('div', null, h('b.num', null, String(v)), h('span', null, u)))),
      canvas,
      h('p.el-rule', null, ruleOf(e))),
    r.ai.length ? h('ol.el-crew', null, lines.map(({ d, i, me, at }, n) => h('li' + (me ? '.me' : ''), { style: '--n:' + n },
      h('i.num', null, String(n + 1)),
      h('b', null, me ? '你' : d.name),
      h('span', null, cars[me ? actions.car().id : d.model].name),
      h('em', null, me ? '' : at || d.line))))
      : h('div.el-alone', null, [2, 1, 0].map((k) => h('p', null, medal('bsg'[k], true), h('b.num', null, short(e.medals[k]))))),
    pips(p, actions.events()),
    h('footer', null, h('button.quit', { onclick: () => actions.leave() }, '不跑了'), h('button.go', { onclick: () => actions.go() }, '出发')),
  );
  // 海拔线的画布露出来才有尺寸。
  function turn() {
    clearTimeout(root.turn);
    root.classList.add('ready');
    paint(canvas, () => r.course, actions.geo, r.cuts || []);
  }
  clearTimeout(root.turn);
  root.turn = setTimeout(turn, 3200);
}

// ===== 比赛条 =====
export const lineMarks = (r) => r.cuts || null;
export function barText(r) {
  const at = r.course.progress, e = r.event;
  if (e.rule === 'out') {
    const next = r.cuts[r.cut];
    if (next === undefined) return '最后 ' + (alive(r).length + 1) + ' 台';
    return (last(r) ? '你在最后　' : '第 ' + (r.cut + 1) + '/' + r.cuts.length + ' 道线　') + Math.max(0, Math.round((next - at) / 10) * 10) + ' 米';
  }
  if (e.rule === 'catch') {
    const ahead = r.ai.filter((d) => !d.finish && d.meters > at).sort((a, b) => a.meters - b.meters)[0];
    return ahead ? '前面' + ahead.name + '　' + Math.round((ahead.meters - at) / 10) * 10 + ' 米' : r.rank === 1 ? '全追上了' : '';
  }
  return '';
}

// ===== 结算 =====
/** 首次拿下、再次拿下、没拿下各说什么。 */
export function verdict(r) {
  const e = r.event, solo = !e.rivals.length, got = r.success && (solo ? r.medal >= 2 : r.rank === 1);
  if (!r.success) return { got, word: r.dropout ? '出局' : '没跑完', note: r.dropout ? '第 ' + r.cut + ' 道线，最后一名' : '' };
  if (got) return { got, word: '拿下', note: '' };
  return { got, word: solo ? (r.medal ? '铜牌' : '到顶了') : '第' + place[r.rank] + '名', note: solo ? '银牌才算拿下' : '第一才算拿下' };
}
export function resultExtra(r, actions) {
  const p = actions.progress(), events = actions.events(), v = verdict(r), n = count(p, events), page = pageOf(r.event);
  const list = [...r.ai.map((d) => ({ d, t: d.out ? null : d.finish || r.elapsed + (r.course.length - d.meters) / Math.max(12, d.speed), m: d.meters })), { me: true, t: r.success ? r.elapsed : null, m: r.course.progress }]
    .sort((a, b) => (a.t === null) - (b.t === null) || (a.t === null ? b.m - a.m : a.t - b.t));
  const from = list.find((o) => o.t !== null)?.t ?? 0;
  return [
    h('div.el-band', null, letter(r.event), h('b', null, page.big), h('span', null, page.small)),
    r.ai.length ? h('ol.el-table', null, list.map((o, i) => h('li' + (o.me ? '.me' : ''), { style: '--n:' + i }, h('i.num', null, String(i + 1)), h('b', null, o.me ? '你' : o.d.name), h('span', null, cars[o.me ? actions.car().id : o.d.model].name), h('em.num', null, o.t === null ? (o.me && !r.dropout ? '没跑完' : '出局') : !r.success ? '' : i ? '+' + (o.t - from).toFixed(1) : clock(o.t))))) : null,
    h('div.el-count', null, h('span', null, '名路'), h('b.num', null, n + '/10'), pips(p, events, v.got ? r.event : null)),
  ];
}
/** 六场、十场都拿下：整页收尾。s 是 elite.js 的 settle 给的。 */
export function fillFinish(root, s, actions, done) {
  const p = actions.progress(), all = s.step === 2, events = rows(actions.events()).filter((e) => all || e.class === 'A'), coat = s.livery && liveryOf(s.livery);
  const left = rows(actions.events()).filter((e) => e.class === 'S' && !taken(p, e)).length;
  const next = '还差 ' + left + ' 场 S 级' + (stampCount(p) < classNeeds.S ? '，盖满八枚章开' : '，去跑吧');
  const close = () => { root.hidden = true; done(!!s.car); };
  root.className = 'modal elite-finish' + (all ? ' all' : '');
  root.replaceChildren(...[
    h('div.splash'),
    h('div.el-head', null,
      h('h2', null, all ? '名路十场' : 'A 级六场'),
      h('p', null, s.car ? cars[s.car].name + ' 归你了' : all ? '全岛最好的十条路，都是你的了' : next)),
    h('ol.el-roll', null, events.map((e, i) => h('li' + (e.class === 'S' ? '.s' : ''), { style: '--n:' + i }, letter(e), h('b', null, pageOf(e).big), h('span.num', null, bestTime(p.finishes[e.id]))))),
    h('div.el-award', null, h('b.num', null, '+' + num(s.money)), h('span', null, '克朗'), coat ? h('em', null, '涂装　' + coat.name) : null),
    h('footer', null,
      coat ? h('button', { onclick: (ev) => { actions.wear(coat, s.car); ev.currentTarget.textContent = '喷上了'; } }, s.car ? '喷到新车上' : '喷到这台车上') : null,
      h('button.go', { onclick: close }, s.car ? '领车' : '接着开')),
  ].filter(Boolean));
  root.hidden = false;
}

// ===== 首页赛事的一栏 =====
/** open(e)：点开一场。 */
export function elitePage(p, events, roads, geo, open) {
  const have = stampCount(p);
  const group = (cls) => {
    const list = rows(events).filter((e) => e.class === cls), need = classNeeds[cls], shut = have < need;
    return h('section.el-group' + (shut ? '.shut' : '') + (cls === 'S' ? '.s' : ''), null,
      h('div.el-gh', null, letter(list[0]), h('b', null, cls + ' 级'), h('span', null, shut ? '还差 ' + (need - have) + ' 枚章，满 ' + need + ' 枚开' : '拿下 ' + count(p, events, cls) + '/' + list.length),
        h('em', null, cls === 'A' ? '六场齐了　+' + num(prizes.A) + ' 克朗' : '十场齐了　' + cars[prizes.car].name + '、涂装和 ' + num(prizes.all) + ' 克朗')),
      h('div.el-posters', null, list.map((e) => {
        const page = pageOf(e), f = p.finishes[e.id], canvas = courseMap(()=>buildCourse(roads,e),roads,geo,true);
        const best = bestTime(f);
        return h('button.el-poster' + (taken(p, e) ? '.on' : ''), { 'data-id': e.id, onclick: () => open(e) },
          h('b', null, page.big), h('span', null, page.small), h('p', null, page.line),
          canvas,
          h('em.num', null, taken(p, e) ? '拿下　' + best : f ? (e.rivals.length ? '第' + place[f.place] + '名　' : '') + best : km(e.length) + ' 公里'),
          shut ? h('i.el-lock', { html: svg('lock') }) : null);
      })));
  };
  return h('div.el-page', null, group('A'), group('S'));
}
/** 点开后的卡片内容，按钮由外面给。 */
export function eliteCard(p, e, roads, geo, buttons) {
  const page = pageOf(e), f = p.finishes[e.id], canvas = courseMap(()=>buildCourse(roads,e),roads,geo), crew = crewOf(e);
  const names = new Map();
  for (const c of crew) names.set(c.model, [...(names.get(c.model) || []), c.name]);
  return [
    h('div.hd.el-hd', null, letter(e), h('div', null, h('h3', null, page.big + page.small), h('div.sub', null, page.road, [3, 2, 1].map((k) => medal((f?.medal || 0) >= k ? ' bsg'[k] : 'off'))))),
    h('p.el-line', null, page.line),
    canvas,
    h('p.el-rule', null, ruleOf(e)),
    crew.length ? h('p.el-names', null, [...names].map(([m, list]) => h('span', null, h('b', null, list.join('、')), cars[m].name))) : null,
    h('div.tiers', null, [...e.medals].reverse().map((t, i) => h('span.num', null, medal('gsb'[i]), clock(t)))),
    h('div.btns', null, buttons),
  ].filter(Boolean);
}
/** 大地图上的菱形，里面写级别；没开的暗着，拿下的填满。 */
export function drawElite(c, x, y, k, p, e, tone) {
  const s = 9 / k, open = !lockOf(p, e), on = taken(p, e);
  c.save();
  c.translate(x, y);
  c.globalAlpha = open ? 1 : 0.5;
  c.beginPath();
  c.moveTo(0, -s); c.lineTo(s, 0); c.lineTo(0, s); c.lineTo(-s, 0);
  c.closePath();
  c.fillStyle = on ? tone : '#15130f';
  c.fill();
  c.lineWidth = 2 / k;
  c.strokeStyle = tone;
  c.stroke();
  // 世界坐标里的字会大到画不出来，先换回屏幕尺寸。
  c.scale(1 / k, 1 / k);
  c.font = '860 10px "Gale Num"';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = on ? '#15130f' : tone;
  c.fillText(e.class, 0, 0.5);
  c.restore();
}
export { isElite };

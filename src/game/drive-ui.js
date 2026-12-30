// 驾驶时盖在画面上的一切：比赛条、连段、倒数、赛前页、结算、领车、倒带。
import { notices } from './notices.js';
import { cars } from '../drivetrain.js';
import { drawRidge } from '../ui/ridge.js';
import { screen as device, onScreen } from '../ui/screen.js';
import { h, num, svg } from '../shell/kit.js';
import { levelOf, levelXP, PHYS } from './progress.js';
import { byId, finale } from './career.js';
import { stampArt } from '../ui/stamps.js';
import { alive, isElite, last as lastOne } from './elite.js';
import { barText, fillFinish, fillGrid, lineMarks, resultExtra, verdict } from './elite-ui.js';
import { glowBar, goldOf } from './aurora-ui.js';
import './locals.css';
// 遮罩淡出时触屏和手柄可能重复确认，交车与开走各执行一次。
function once(done) {
  let used = false;
  return (drive) => {
    if (used) return;
    used = true;
    done(drive);
  };
}
const $ = (id) => document.getElementById(id);
export const clock = (s) =>
  Math.floor(s / 60) +
  ':' +
  String(Math.floor(s % 60)).padStart(2, '0') +
  '.' +
  String(Math.floor(s * 10) % 10);
const short = (time) => {
  const s = Math.round(time);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const entrants = (e) => e.elite ? e.rivals.length + 1 : ({ road: 7, circuit: 6, cross: 4, duel: 2 })[e.type] || (['plane', 'horses'].includes(e.special) ? 2 : 1);
const medalName = ['', '铜牌', '银牌', '金牌'];
const typeName = { road: '公路赛', circuit: '环道赛', rally: '拉力', cross: '越野赛', expedition: '远征', duel: '对决', showcase: '奇景' };
const place = ['', '一', '二', '三', '四', '五', '六', '七'];
/** 赛事名拆两行：地名大，类型小。 */
export function splitName(name) {
  const m = /^(.+?)(砂石拉力|公路赛|环道赛|环赛|越野赛|越野|远征|拉力|对决|航线|日落|之夜|沙尘)$/.exec(name);
  return m ? [m[1], m[2]] : [name, ''];
}
export function gameUI(actions) {
  const hud = $('hud'), layer = h('div#journey');
  hud.append(layer);
  const msg = h('div#activity', { hidden: true }, h('b'), h('span'));
  const trick = h('span'), added = h('small.num', { hidden: true }), factor = h('b.num'), total = h('strong.num'), life = h('em');
  const chain = h('aside#chain', { hidden: true }, trick, added, factor, total, h('i', null, life));
  const entry = h('section#entry', { hidden: true });
  const bar = h('section#racebar', { hidden: true },
    h('div.rank', null, h('strong.num'), h('small.num')),
    h('div.run', null, h('div.track', null, h('em'), h('div.dots')), h('div.times', null, h('b.num'), h('div.gap', { hidden: true }, h('b.medal'), h('strong.num')), h('span')), h('canvas.ridge')));
  const board = h('ol#board', { hidden: true });
  const count = h('b.num#count', { hidden: true }), check = h('div#checkpoint', { hidden: true }), shout = h('div#shout', { hidden: true }, h('b'), h('span'));
  const grid = h('section.modal#grid', { hidden: true }), result = h('section.modal#race-result', { hidden: true }), prize = h('section.modal#prize', { hidden: true });
  const seal = h('section.modal#stamp', { hidden: true }), aim = h('button#goal', { hidden: true, onclick: () => actions.passport() }, h('i', { html: svg('next') }), h('span', null, h('small'), h('b')));
  const tip = h('div#caption', { hidden: true }), skip = h('button#skip', null, '跳过'), tape = h('div#tape', null, h('b', null, '倒带'), h('span.num'), h('i', null, h('em')));
  const freeze = h('figure#freeze', { hidden: true }, h('img'), h('figcaption'));
  const glow = glowBar();
  layer.append(glow.root, chain, msg, entry, bar, board, count, check, shout, aim, grid, result, seal, prize, tip, skip, tape, freeze);
  let shoutTimer, lastEntry, drawn, lockTimer, ridge = {}, rank = 0, closing = false, boardAt = 0, hits = -1, counted = 0, gridLine = null, cuts;
  onScreen(() => { ridge = {}; });

  const queue = notices((title, detail) => {
    msg.firstChild.textContent = title;
    msg.lastChild.textContent = detail;
    msg.hidden = true;
    void msg.offsetWidth;
    msg.hidden = false;
  }, () => (msg.hidden = true));
  /** 屏幕中间拍一下的大字。 */
  function yell(text, detail = '', kind = '') {
    shout.children[0].textContent = text;
    shout.children[1].textContent = detail;
    shout.className = kind;
    shout.hidden = true;
    void shout.offsetWidth;
    shout.hidden = false;
    clearTimeout(shoutTimer);
    shoutTimer = setTimeout(() => (shout.hidden = true), 1500);
  }
  const fact = (value, unit) => h('div', null, h('b.num', null, String(value)), h('span', null, unit));
  function showEntry(e, locked, best) {
    if (e === lastEntry && locked === lockTimer) return;
    lastEntry = e;
    lockTimer = locked;
    entry.hidden = !e;
    if (!e) return;
    const go = h('button.go', { disabled: !!locked || undefined, onclick: () => actions.start(e, false, false, true) }, locked || '进场');
    entry.replaceChildren(
      h('h2', null, e.name),
      h('div.facts', null, fact((e.length / 1000).toFixed(1), '公里'), fact(entrants(e), '辆车'), fact(goldOf(e) || short(e.medals[2]), '金牌'), Number.isFinite(best?.seconds) && best.seconds > 0 ? fact(short(best.seconds), best.phys === PHYS ? '最佳' : '上次') : null),
      go,
    );
  }
  function label(el, value) {
    const text = String(value);
    if (!el.firstChild) el.append(document.createTextNode(text));
    else if (el.firstChild.data !== text) el.firstChild.data = text;
  }
  /** 和目标差几秒：慢是正数。 */
  function gap(el, aim, seconds, meters) {
    el.hidden = !aim || meters < 30;
    if (el.hidden) return;
    const d = seconds - aim.at(meters),
      text = (d < 0 ? '−' : '+') + Math.abs(d).toFixed(1);
    if (el.children[0].dataset.tier !== aim.tier) {
      el.children[0].dataset.tier = aim.tier;
      el.children[0].className = aim.tier === 'pb' ? 'pb' : 'medal ' + aim.tier;
      el.children[0].textContent = aim.tier === 'pb' ? '最佳' : '';
    }
    if (el.children[1].textContent !== text) el.children[1].textContent = text;
    el.classList.toggle('late', d > 0);
  }

  // ===== 赛前 =====
  function showGrid(r) {
    if (isElite(r.event)) return fillGrid(grid, r, actions);
    grid.className = 'modal';
    const e = r.event, [name, kind] = splitName(e.name), canvas = h('canvas.ridge.wide');
    const order = r.grid.slice().sort((a, b) => b.meters - a.meters), local = r.ai.find((d) => d.name)?.name, front = order[order.indexOf(r.auto) - 1]?.name;
    grid.replaceChildren(
      h('div.slash'),
      h('div.card', null,
        h('h2', { style: 'font-size:min(' + (device.pc ? 13 : 7.4) + 'rem,' + ((device.pc ? 46 : 28) / name.length).toFixed(2) + 'rem)' }, name),
        h('h3', null, kind || typeName[e.type]),
        h('div.facts', null, fact((e.length / 1000).toFixed(1), '公里'), fact(r.fieldSize, '辆车'), fact(goldOf(e) || short(e.medals[2]), '金牌')),
        canvas,
        h('div.acts', null, h('button.quit', { onclick: () => actions.leave() }, '不跑了'), h('button.go', { onclick: () => actions.go() }, '出发')),
      ),
      r.recall ? h('p.line.recall', null, byId[e.region].host + '：' + r.recall)
        : h('p.line', null, r.ai.length ? '第' + place[r.rank] + '位发车，' + (front ? front + '在前' : local ? local + '排第' + place[order.findIndex((d) => d.name) + 1] : '追！') : typeName[e.type] + '，和时间赛跑'),
      r.ai.length ? h('ol.rivals', null, order.map((d, i) => h('li' + (d === r.auto ? '.me' : ''), null, h('i.num', null, String(i + 1)), d === r.auto ? '你　' + cars[actions.car().id].short : d.name ? d.name + '　' + cars[d.model].short : cars[d.model].short))) : '',
    );
    gridLine = canvas;
  }

  // ===== 结算 =====
  function showResult(r) {
    const p = actions.progress(), gain = r.reward, lv = levelOf(p.xp), start = levelXP(lv), span = Math.max(1, levelXP(lv + 1) - start);
    const elite = isElite(r.event) ? verdict(r) : null;
    const home = r.next === r.checks.length; // 跑到了终点，只是名次不够
    const word = elite ? elite.word : !r.success && !home ? '没跑完' : r.rank === 1 ? '冠军' : '第' + place[r.rank] + '名';
    const xp = h('i', { style: 'width:' + Math.max(0, ((gain.before - start) / span) * 100) + '%' });
    const marks = r.marks, part = (v) => 'width:' + Math.min(100, (v / marks.need) * 100).toFixed(0) + '%', bar = marks && h('em', { style: part(marks.have - marks.gain) });
    const notes = [r.medal ? medalName[r.medal] : null, gain.pb ? '个人最佳' : r.rewound && r.success ? '用过倒带，不计最佳' : null, r.note, elite?.note, home && !r.success && r.event.intro ? '第一名才领车' : null].filter(Boolean);
    const again = elite && !elite.got;
    const next = r.stamp
      ? h('button.go', { onclick: () => actions.ceremony() }, elite ? '收尾' : '盖章')
      : gain.unlock
      ? h('button.go', { onclick: () => actions.prize() }, '领车　' + gain.unlock)
      : r.stop && r.success
        ? h('button.go', { onclick: () => actions.goNext() }, h('small', null, r.stop.far ? '直接去' : '下一站'), r.stop.name)
        : h('button.go', { onclick: () => (r.success && !again ? actions.leave() : actions.start(r.event, true, true)) }, r.success && !again ? '接着开' : '再来');
    const facts = [['+' + num(gain.money), r.hard ? '克朗　困难 +25%' : '克朗', gain.money], ['+' + num(gain.xp), '经验', gain.xp], r.combo ? [num(r.combo), '最高连段', r.combo] : null].filter(Boolean);
    result.className = 'modal' + (r.success ? '' : ' lost') + (levelOf(gain.before) < lv ? ' level-up' : '') + (elite ? ' elite' + (elite.got ? ' got' : '') + (r.event.class === 'S' ? ' s' : '') : '');
    result.replaceChildren(...[
      ...(elite ? resultExtra(r, actions) : []),
      h('h2.word', null, word),
      h('div.time', null, h('b.num', null, clock(r.elapsed)), notes.length ? h('span', null, notes.join('　')) : null),
      r.say ? h('p.say', null, r.say) : null,
      r.success ? h('div.gains', null, facts.map(([v, unit]) => fact(v, unit)), h('div.lv', null, h('b.num', null, String(lv)), h('div.xp-track', null, xp), h('span', null, '级'))) : null,
      r.feats ? h('p.feat-line', null, h('small', null, '成就'), r.feats.names.slice(0, 2).join('、') + (r.feats.names.length > 2 ? '等 ' + r.feats.names.length + ' 枚' : ''), h('b.num', null, '+' + num(r.feats.money))) : null,
      marks ? h('div.marks', null, h('div', null, marks.name + (marks.step ? (marks.step.step === 2 ? '　压轴开了' : '　印记过半') + '　+' + num(marks.step.money) : '印记'), h('strong.num', null, marks.gain ? '+' + marks.gain : marks.have + '/' + marks.need)), h('i', null, bar)) : null,
      h('footer', null,
        r.stamp || gain.unlock ? null : r.success && (r.stop || again) ? h('button', { onclick: () => actions.leave() }, '接着开') : r.success ? null : h('button', { onclick: () => actions.leave() }, '不跑了'),
        r.success && !r.stamp && !gain.unlock && (r.stop || !again) ? h('button', { onclick: () => actions.start(r.event, true, true) }, '再来') : null,
        next),
    ].filter(Boolean));
    requestAnimationFrame(() => requestAnimationFrame(() => (xp.style.width = Math.min(100, ((p.xp - start) / span) * 100) + '%')));
    if (bar) requestAnimationFrame(() => requestAnimationFrame(() => (bar.style.cssText = part(marks.have))));
    r.shown = true;
  }

  function showBoard(r) {
    const now = performance.now();
    if (now < boardAt) return;
    boardAt = now + 250;
    const list = [...r.ai.map((d) => [d.out ? -1 : d.finish ? Infinity : d.meters, d.name || cars[d.model].short]), [r.course.progress, cars[actions.car().id].short, 1]].sort((a, b) => b[0] - a[0]);
    const mine = r.course.progress, v = Math.max(8, Math.abs(actions.car().speed));
    while (board.children.length < list.length) board.append(h('li', null, h('i.num'), h('span'), h('b.num')));
    while (board.children.length > list.length) board.lastChild.remove();
    list.forEach(([m, name, me], i) => {
      const [n, who, d] = board.children[i].children;
      board.children[i].classList.toggle('me', !!me);
      label(n, i + 1);
      label(who, name);
      label(d, me ? '' : m < 0 ? '出局' : m === Infinity ? '已冲线' : (m > mine ? '−' : '+') + (Math.abs(m - mine) / v).toFixed(1));
    });
  }

  function tick(r, c) {
    const phase = r?.phase, running = phase === 'running';
    bar.hidden = !r || phase === 'result' || phase === 'grid';
    board.hidden = !running || !r.ai.length;
    glow.tick(r);
    document.body.classList.toggle('racing', !!r);
    document.body.classList.toggle('racing-grid', phase === 'grid');
    // 加载时画布还没有尺寸，露出来那一帧再画。
    if (phase === 'grid' && gridLine?.clientWidth) {
      drawRidge(gridLine, r.course, actions.geo);
      gridLine = null;
    }
    if (grid.hidden !== (phase !== 'grid')) {
      grid.hidden = phase !== 'grid';
      if (!grid.hidden) showGrid(r);
    }
    const digit = phase === 'countdown' ? Math.min(3, Math.max(1, Math.ceil(r.count))) : 0;
    if (digit !== counted) {
      if (digit) {
        label(count, digit);
        count.hidden = true;
        void count.offsetWidth;
      } else if (running && counted) {
        if (r.event.leg) yell(r.event.name, byId[r.event.region].host + '在前面　' + r.event.leg + '/8');
        else yell('出发！', r.event.rule === 'out' ? '最后一名过线就出局' : r.event.rule === 'catch' ? '前面 ' + r.ai.length + ' 台，追！' : '');
        rank = r.rank;
        closing = false;
      }
      counted = digit;
    }
    count.hidden = !digit;
    if (r && !bar.hidden) {
      const [pos, run] = bar.children, [track, times, line] = run.children;
      label(pos.children[0], r.rank);
      label(pos.children[1], '/' + (r.cuts ? alive(r).length + 1 : r.fieldSize));
      // 倒带会把线数退回去，只在往前过线时喊。
      if (r.cut !== cuts) {
        if (r.cut === cuts + 1) yell(r.dropped.name + '出局', '还剩 ' + (alive(r).length + 1) + ' 台', 'low');
        cuts = r.cut;
      }
      bar.classList.toggle('el-last', lastOne(r));
      if (rank !== r.rank) {
        pos.classList.remove('up', 'down');
        void pos.offsetWidth;
        if (rank) pos.classList.add(r.rank < rank ? 'up' : 'down');
        rank = r.rank;
      }
      const L = r.course.length;
      track.firstChild.style.width = Math.min(100, (r.course.progress / L) * 100).toFixed(1) + '%';
      const dots = track.lastChild;
      while (dots.children.length < r.ai.length) dots.append(h('i'));
      while (dots.children.length > r.ai.length) dots.lastChild.remove();
      r.ai.forEach((d, i) => {
        dots.children[i].style.left = Math.min(100, (d.meters / L) * 100).toFixed(1) + '%';
        dots.children[i].style.opacity = d.out ? 0.25 : '';
      });
      label(times.children[0], clock(r.elapsed));
      let value = r.event.points || r.event.special ? Math.min(r.next + 1, r.checks.length) + '/' + r.checks.length : '';
      if (r.event.laps > 1) value = '第 ' + Math.min(r.event.laps, Math.floor(r.course.progress / r.course.lapLength) + 1) + '/' + r.event.laps + ' 圈';
      if (r.event.special === 'sunset') value += '　太阳 ' + r.sunAltitude.toFixed(1) + '°';
      if (r.event.special === 'horses') {
        const lead = Math.round(r.rival - r.course.progress);
        value += '　领头马 ' + (lead >= 0 ? '+' : '−') + Math.abs(lead) + ' 米';
      }
      if (isElite(r.event)) value = barText(r) || value;
      label(times.children[2], value);
      if (running) gap(times.children[1], r.target, r.elapsed, r.course.progress);
      else times.children[1].hidden = true;
      // 海拔线只在电脑上显示。布局不变时复用尺寸，避免每次更新计时文字后强制浏览器排版。
      if (device.pc) {
        if (ridge.race !== r || !ridge.clientWidth) {
          const marks = lineMarks(r) || r.checks.slice(0, -1).filter((_, i) => i % Math.ceil(r.checks.length / 16) === 0);
          ridge = { race: r, marks, clientWidth: line.clientWidth, clientHeight: line.clientHeight };
        }
        const step = Math.floor(r.course.progress / 2);
        if (ridge.step !== step) {
          ridge.step = step;
          drawRidge(line, r.course, actions.geo, r.course.progress, ridge.marks, ridge);
        }
      }
      if (running && r.closing !== closing) {
        closing = r.closing;
        if (closing) yell('最后 ' + Math.round((L - r.course.progress) / 100) * 100 + ' 米', '', 'low');
      }
      bar.classList.toggle('closing', r.closing);
      if (running && r.ai.length && document.body.classList.contains('pc')) showBoard(r);
    }
    check.hidden = !r || !r.missed || !running;
    if (!check.hidden) {
      const car = actions.car(),
        dx = r.gate.x - car.x,
        dy = r.gate.y - car.y,
        angle = Math.atan2(dx, dy) - car.heading;
      const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8];
      check.textContent = arrow + '　检查点 ' + Math.ceil(Math.hypot(dx, dy)) + ' 米';
    }
    chain.hidden = !c.points || phase === 'result';
    if (!chain.hidden) {
      const bonus = c.bonus;
      label(trick, bonus?.kind || c.kind);
      added.hidden = !bonus || bonus.points === c.points;
      if (!added.hidden) label(added, '+' + num(bonus.points));
      label(factor, '×' + String(+c.multiplier.toFixed(2)));
      label(total, (bonus?.points === c.points ? '+' : '') + c.points.toLocaleString());
      life.style.transform = 'scaleX(' + c.life.toFixed(3) + ')';
      if (hits !== c.hits) {
        hits = c.hits;
        chain.className = 'm' + Math.min(4, Math.floor(c.multiplier));
        chain.classList.toggle('pop', hits % 2 === 0);
        chain.classList.toggle('pop2', hits % 2 === 1);
      }
    }
    const done = phase === 'result' && r.shown;
    if (!done) {
      result.hidden = true;
      document.body.classList.remove('settled');
      drawn = null;
      return;
    }
    if (r === drawn) return;
    drawn = r;
    showResult(r);
    result.hidden = false;
    document.body.classList.add('settled');
  }
  function fly(text, cls) {
    const el = h('b.' + cls + '.num', null, text);
    layer.append(el);
    el.onanimationend = () => el.remove();
  }
  return {
    gap,
    bank: (points) => fly('+' + Math.ceil(points / 22) + ' 经验', 'banked'),
    broke: (points) => fly('断了　−' + points.toLocaleString(), 'broken'),
    /** met：和当地人换了前后，喊名字。 */
    overtake: (r, met) => yell(!met ? '超！' : met.past ? '超过' + met.name : met.name + '过去了', '第' + place[Math.min(7, r.ai.filter((d) => (d.finish && !d.out) || d.meters > r.course.progress).length + 1)], !met || met.past ? 'side' : 'side back'),
    clearNotice: queue.clear,
    notify: queue.say,
    tip: queue.tip,
    notices: queue,
    tick,
    showEntry,
    caption(text) {
      tip.hidden = !text;
      tip.textContent = text;
    },
    skip: (f) => (skip.onclick = f),
    rewind(back, left) {
      label(tape.children[1], '−' + back.toFixed(1) + ' 秒');
      tape.lastChild.firstChild.style.transform = 'scaleX(' + (left / Math.max(0.1, left + back)).toFixed(3) + ')';
    },
    /** 一直挂着的下一步。 */
    goal(g) {
      aim.hidden = !g.name;
      const [small, big] = aim.lastChild.children;
      if (small.textContent === g.text && big.textContent === g.name) return;
      small.textContent = g.text;
      if (big.textContent === g.name) return;
      big.textContent = g.name;
      aim.classList.remove('fresh');
      void aim.offsetWidth;
      aim.classList.add('fresh');
    },
    /** 盖章：章砸下来，再报名字和奖励。 */
    stamp(s, done) {
      const finish = once(done);
      if (s.elite) return fillFinish(seal, s.elite, actions, finish);
      const r = byId[s.id], last = s.id === 'finale', gift = s.car ? cars[s.car].name + (s.money ? (s.silver ? '　+' : '　折 ') + num(s.money) + ' 克朗' : '') : num(s.money) + ' 克朗';
      const drive = s.car && (s.silver || !s.money);
      seal.className = 'modal' + (s.silver ? ' silver' : '');
      seal.replaceChildren(
        h('div.splash'),
        h('div.seal', { html: stampArt(s.id) }),
        h('div.story', null,
          h('p', null, last ? '八段路，' + clock(s.seconds) : s.silver ? '冬天的章　' + s.count + '/8' : '第 ' + s.count + ' 枚章'),
          h('h2', null, last ? finale.name : r.name),
          h('p', null, last ? '一圈跑完，护照合上。' : s.silver ? r.host + '：冬天也拦不住你。' : r.host + '：' + r.done),
          h('p.award', null, gift)),
        h('footer', null, h('button.go', { onclick: () => { seal.hidden = true; finish(drive); } }, drive ? '领车' : '接着开')),
      );
      seal.hidden = false;
    },
    /** 新车：名字由车后大字给，这里只放档次和「开走」。 */
    prize(car, done) {
      const finish = once(done);
      prize.replaceChildren(
        h('p.got', null, '归你了'),
        h('footer', null, h('span.cls.' + car.grade.toLowerCase(), null, car.grade), h('button.go', { onclick: () => { prize.hidden = true; finish(); } }, '开走')),
      );
      prize.hidden = false;
    },
    freeze(image, name) {
      const preview=freeze.firstChild;
      queue.say(name,'',3,(on)=>{
        freeze.hidden=!on;
        if(!on)return;
        preview.hidden=false;
        preview.onerror=()=>{preview.hidden=true;};
        preview.src=image;
        freeze.lastChild.replaceChildren(h('small',null,'明信片已收录'),h('b',null,name));
      },{rank:3,life:18,key:'postcard'});
    },
  };
}

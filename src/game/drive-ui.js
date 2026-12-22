import { levelOf, levelXP } from './progress.js';
const $ = (id) => document.getElementById(id);
export const clock = (s) =>
  Math.floor(s / 60) +
  ':' +
  String(Math.floor(s % 60)).padStart(2, '0') +
  '.' +
  String(Math.floor(s * 10) % 10);
function btn(txt, action, style = 'ghost') {
  const b = document.createElement('button');
  b.className = 'btn ' + style;
  b.textContent = txt;
  b.onclick = action;
  return b;
}
export function gameUI(actions) {
  const hud = $('hud'),
    layer = document.createElement('div');
  layer.id = 'journey';
  hud.append(layer);
  layer.innerHTML =
    '<aside id="chain" hidden><span></span> <b></b><strong></strong><i><em></em></i></aside><div id="activity" class="panel lava" hidden><b></b><span></span></div><section id="entry" class="panel lava" hidden></section><section id="racebar" hidden><div class="panel lava"><strong></strong><small></small></div><div class="panel"><b></b><span></span><i><em></em></i></div><div class="panel gap" hidden><b class="medal"></b><strong></strong></div></section><b id="count" hidden></b><div id="checkpoint" hidden></div><section id="race-result" hidden></section><figure id="freeze" hidden><img/><figcaption></figcaption></figure>';
  const msg = $('activity'),
    chain = $('chain'),
    entry = $('entry'),
    bar = $('racebar'),
    result = $('race-result');
  let timer, lastEntry, drawn, lockTimer;
  function notify(title, detail = '', seconds = 2) {
    msg.firstChild.textContent = title;
    msg.lastChild.textContent = detail;
    msg.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (msg.hidden = true), seconds * 1000);
  }
  function showEntry(e, locked, best) {
    if (e === lastEntry && locked === lockTimer) return;
    lastEntry = e;
    lockTimer = locked;
    entry.hidden = !e;
    if (!e) return;
    entry.innerHTML =
      '<div class="race-icon"><svg viewBox="0 0 24 24"><path d="M4 21V4m0 1c4-4 8 4 15 0v9c-7 4-11-4-15 0"/></svg></div><h2></h2><div class="tiers"></div>';
    entry.querySelector('h2').textContent = e.name;
    const grade = document.createElement('b');
    grade.className = 'car-grade grade-' + e.class;
    grade.textContent = e.class;
    entry.firstChild.after(grade);
    const stats = document.createElement('div');
    stats.className = 'race-stats';
    const count =
      { road: 7, circuit: 6, cross: 4, duel: 2 }[e.type] ||
      (['plane', 'horses'].includes(e.special) ? 2 : 1);
    for (const [num, unit] of [
      [(e.length / 1000).toFixed(1), 'km'],
      [count, ['plane', 'horses'].includes(e.special) ? '参赛' : '辆'],
      [e.hour === null ? 'Lv. ' + e.level : Math.floor(e.hour) + ':00', e.hour === null ? '等级' : '时刻'],
    ]) {
      const cell = document.createElement('div'),
        b = document.createElement('b'),
        label = document.createElement('small');
      b.textContent = num;
      label.textContent = unit;
      cell.append(b, label);
      stats.append(cell);
    }
    entry.querySelector('h2').after(stats);
    const tiers = entry.querySelector('.tiers');
    for (const [i, t] of e.medals.entries()) {
      const b = document.createElement('b');
      b.className = 'medal tier' + i;
      b.textContent = clock(t);
      tiers.append(b);
    }
    const bestEl = document.createElement('small');
    bestEl.textContent = best ? 'PB ' + clock(best.seconds) : '';
    tiers.append(bestEl);
    const b = btn(locked || '开始', () => actions.start(e), 'primary');
    b.disabled = !!locked;
    entry.append(b);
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
      el.children[0].textContent = aim.tier === 'pb' ? 'PB' : '';
    }
    if (el.children[1].textContent !== text) el.children[1].textContent = text;
    el.classList.toggle('late', d > 0);
  }
  function tick(r, c) {
    bar.hidden = !r || r.phase === 'result';
    $('count').hidden = !r || r.phase !== 'countdown';
    if (r && !bar.hidden) {
      if (bar.dataset.event !== r.event.id) {
        bar.dataset.event = r.event.id;
        const track = bar.children[1].lastChild;
        track.querySelectorAll('u').forEach((el) => el.remove());
        for (const meters of r.checks
          .slice(0, -1)
          .filter((_, i) => i % Math.ceil(r.checks.length / 16) === 0)) {
          const mark = document.createElement('u');
          mark.style.left = (100 * meters) / r.course.length + '%';
          track.append(mark);
        }
      }
      const [pos, time] = bar.children;
      label(pos.children[0], r.rank);
      label(pos.children[1], '/' + r.fieldSize);
      label(time.children[0], clock(r.elapsed));
      let value = Math.min(r.next + 1, r.checks.length) + ' / ' + r.checks.length;
      if (r.event.special === 'aurora') value += '　' + Math.round(r.brightness * 100) + '%';
      if (r.event.special === 'sunset') value += '　☀ ' + r.sunAltitude.toFixed(1) + '°';
      if (r.event.special === 'horses') {
        const gap = Math.round(r.rival - r.course.progress);
        value += '　领头马 ' + (gap >= 0 ? '+' : '−') + Math.abs(gap) + ' m';
      }
      label(time.children[1], value);
      if (r.phase !== 'countdown') gap(bar.children[2], r.target, r.elapsed, r.course.progress);
      else bar.children[2].hidden = true;
      time.lastChild.firstChild.style.width = (100 * r.course.progress) / r.course.length + '%';
      label($('count'), Math.max(1, Math.ceil(r.count)));
    }
    $('checkpoint').hidden = !r || !r.missed;
    if (r?.missed) {
      const car = actions.car(),
        dx = r.gate.x - car.x,
        dy = r.gate.y - car.y,
        angle = Math.atan2(dx, dy) - car.heading;
      const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][
        ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8
      ];
      $('checkpoint').textContent = arrow + '　检查点　' + Math.ceil(Math.hypot(dx, dy)) + ' m';
    }
    chain.hidden = !c.points || (!!r && r.phase === 'result');
    if (!chain.hidden) {
      label(chain.children[0], c.kind);
      label(chain.children[1], '×' + c.multiplier.toFixed(2));
      label(chain.children[2], c.points.toLocaleString());
      chain.lastChild.firstChild.style.width = Math.max(0, (c.timer / 3.5) * 100) + '%';
    }
    result.hidden = !r || r.phase !== 'result';
    document.body.classList.toggle('racing', !!r);
    if (result.hidden) {
      drawn = null;
      return;
    }
    if (r === drawn) return;
    drawn = r;
    const p = actions.progress(),
      gain = r.reward;
    result.innerHTML =
      '<div class="placing"><strong></strong><span></span></div><h2></h2><div class="panel lava winnings"><section>克朗<b></b></section><section>经验<b></b></section><div class="xp-track"><i></i></div><p></p><footer></footer></div>';
    result.querySelector('strong').textContent = r.success ? r.rank : '×';
    result.querySelector('span').textContent = r.success ? ' / ' + r.fieldSize : '未完成';
    result.querySelector('h2').textContent =
      clock(r.elapsed) + '　' + ['', '铜', '银', '金'][r.medal] + (gain.pb ? '　PB' : '');
    const rows = result.querySelectorAll('section b');
    rows[0].textContent = '+' + gain.money.toLocaleString();
    rows[1].textContent = '+' + gain.xp + ' XP';
    const lv = levelOf(p.xp),
      start = levelXP(lv),
      span = levelXP(lv + 1) - start;
    const xpBar = result.querySelector('.xp-track i');
    xpBar.style.width = Math.max(0, ((gain.before - start) / span) * 100) + '%';
    requestAnimationFrame(() =>
      requestAnimationFrame(() => (xpBar.style.width = Math.min(100, ((p.xp - start) / span) * 100) + '%')),
    );
    const medal = document.createElement('i');
    medal.className = 'result-medal earned-' + r.medal;
    if (r.medal) result.querySelector('h2').prepend(medal);
    result.querySelector('p').textContent = gain.unlock ? '♢　' + gain.unlock : 'Lv. ' + lv;
    result.querySelector('p').classList.toggle('new-car', !!gain.unlock);
    result.querySelector('.winnings').classList.toggle('level-up', levelOf(gain.before) < lv);
    result.querySelector('footer').append(
      btn('再来一次', () => actions.start(r.event), 'primary'),
      btn('自由驾驶', () => actions.leave()),
    );
  }
  return {
    gap,
    bank(points) {
      const el = document.createElement('b');
      el.className = 'banked';
      el.textContent = '+' + Math.ceil(points / 22) + ' XP';
      layer.append(el);
      el.onanimationend = () => el.remove();
    },
    clearNotice() {
      clearTimeout(timer);
      msg.hidden = true;
    },
    notify,
    tick,
    showEntry,
    freeze(image, name) {
      const el = $('freeze');
      el.firstChild.src = image;
      el.lastChild.textContent = name;
      el.hidden = false;
      return new Promise((resolve) =>
        setTimeout(() => {
          el.hidden = true;
          resolve();
        }, 800),
      );
    },
  };
}

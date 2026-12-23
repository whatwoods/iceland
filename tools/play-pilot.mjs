// 装进网页的试玩驾驶员：比赛里用真物理开车，记下每条提示的时间。给 play-main、play-event 用。
export const install = ({ skill: s0, t }) => {
  const P = (window.__play = { skill: s0, t, out: [], note: '', still: 0, put: 0, x: 0, y: 0 }), g = __g.game;
  const cp = (way, m) => { m = Math.max(0, Math.min(way.length, m)); let lo = 0, hi = way.parts.length - 1; while (lo < hi) { const k = (lo + hi + 1) >> 1; way.parts[k].start <= m ? (lo = k) : (hi = k - 1); } const q = way.parts[lo], s = q.s, k = (m - q.start) / s.len * q.dir + q.a; return { x: s.x + s.dx * k, y: s.y + s.dy * k, ux: s.dx / s.len * q.dir, uy: s.dy / s.len * q.dir, half: s.half, soft: s.edge.attr[2] }; };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let still = 0, back = 0, side = 0;
  // 比赛里自己开：前瞻一百六十米的弯，倒推现在该多快。
  function racer(V, r, dt) {
    const c = r.course, s = c.progress, v = Math.abs(V.speed), look = clamp(4 + v * .45, 6, 26), q = cp(c, s + look), wild = r.event.points, mu = V.core.spec.tire.mu * 1.2;
    let want = 0; for (const d of r.ai) { const gap = d.meters - s; if (!d.finish && gap > -4 && gap < 28 && d.speed < v + 3) want = (d.lane > 0 ? -1 : 1) * Math.min(2.6, Math.max(0, q.half - 1)); }
    if (r.event.special === 'lava' && r.closures[r.barrier] - s < 90) want = P.lane ?? 2.2;
    side += clamp(want - side, -dt * 3, dt * 3);
    let top = wild ? 27 * P.skill + 3 : 80 * P.skill;
    for (let d = 5; d < 170; d += 8) { const a = cp(c, s + d - 9), b = cp(c, s + d + 9), turn = Math.abs(wrap(Math.atan2(b.ux, b.uy) - Math.atan2(a.ux, a.uy))), k = wild ? .5 : b.soft ? .66 : 1, bend = Math.sqrt(mu * k * 7.85 * P.skill * 18 / Math.max(.02, turn)); top = Math.min(top, Math.sqrt(bend * bend + 2 * Math.max(0, d - 6) * mu * k * 6 * P.skill)); }
    const err = wrap(Math.atan2(q.x + q.uy * side - V.x, q.y - q.ux * side - V.y) - V.heading);
    if (Math.abs(err) > 1) top = Math.min(top, 5);
    still = v < .7 && r.elapsed > 2 && back <= 0 ? still + dt : 0;
    if (still > 1.5) { back = 2.2; still = 0; P.out.push('卡住倒车 ' + r.event.id + '@' + Math.round(s)); }
    if (back > 0) { back -= dt; return { steer: err > 0 ? -1 : 1, gas: 0, brake: 1, hand: 0 }; }
    return { pilot: true, steer: clamp(Math.atan(5.4 * Math.sin(err) / look) / .53, -1, 1), gas: clamp((top - v) / 1.5, 0, 1), brake: clamp((v - top) / 3, 0, 1) };
  }
  let V = null;
  const bind = () => { const c = __g.vehicle(); if (c === V || c.__mine) return; V = c; c.__mine = true; c.__was = 1; const step = c.step.bind(c), reset = c.reset.bind(c); c.step = (dt, cmd) => { const r = g.race; return step(dt, r && r.phase === 'running' && !P.hands ? racer(c, r, dt) : P.stop ? { steer: 0, gas: 0, brake: c.speed > .3 ? 1 : 0, hand: 1 } : P.still > 12 && cmd.brake ? { ...cmd, gas: .6, brake: 0 } : cmd); }; c.reset = (...a) => { const r = g.race; if (r?.phase === 'running') { P.put++; P.out.push('放回 ' + r.event.id + '@' + Math.round(r.course.progress) + (c.stall ? ' 水里熄火' : '')); } return reset(...a); }; };
  bind();
  // 每一步记时间；提示、大字、讲解换了就记一条。
  const seen = {}, watch = [['#activity', '提示'], ['#shout', '大字'], ['#entry', '起点卡'], ['#caption', '讲解'], ['#freeze', '明信片'], ['.rm-chip', '路遇牌'], ['#feat', '成就牌']];
  const step = g.step.bind(g); let n = 0;
  g.step = (dt, a) => {
    P.t += dt; bind();
    if (++n % 10 === 0) {
      for (const [q, name] of watch) { const el = document.querySelector(q), text = el && !el.hidden ? [...el.querySelectorAll('b,span,small,h2')].map((e) => e.textContent).filter(Boolean).join('｜') || el.textContent : ''; if (text !== seen[q]) { seen[q] = text; if (text) P.out.push([P.t, name + ' ' + text.slice(0, 90)]); } }
      const c = __g.vehicle(); if (Math.hypot(c.x - P.x, c.y - P.y) > 12) { P.x = c.x; P.y = c.y; P.still = 0; } else P.still += dt * 10;
    }
    return step(dt, a);
  };
};

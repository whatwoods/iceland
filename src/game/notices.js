// 驾驶时左下角的提示：排队，一次一条，任意一分钟里最多两条（成就、讲解、印记、路遇都算）。
// 重要的先说：rank 3 当场要知道的（营地、到终点、路遇来了和结果），2 得了什么，1 说不说都行。
// 一分钟里的第二条只留给 2 以上的；过了 life 秒还没轮到就不说了。讲解（tip）等一分钟没人说话才说。
export const SPAN = 60, MOST_A_MINUTE = 2;
const TIP_GAP = 75, CALM = 5, PATIENT = 180, MOST = 6;
export function notices(show, hide) {
  const line = [], tips = [];
  let now = null, left = 0, shown = 0, calm = 0, rest = 0, clock = 0, said = [];
  const lately = () => (said = said.filter((t) => clock - t < SPAN)).length;
  const room = (rank) => lately() < (rank > 1 ? MOST_A_MINUTE : 1);
  const open = (n) => {
    now = n;
    left = n.seconds;
    shown = 0;
    // 被页面打断过、接着说的不另算一条。
    if (!n.again) said.push(clock);
    if (!n.again && n.present) [n.title, n.detail] = n.present();
    n.again = true;
    if (n.look) n.look(true);
    else show(n.title, n.detail);
  };
  const close = () => {
    const { look } = now;
    now = null;
    calm = 0;
    if (look) look(false);
    else hide();
  };
  /** 下一条：分量重的先，一样重的先来先说。held 时（路遇正演着）只说 3 和路遇自己的。 */
  const next = (racing, held) => {
    let best = -1;
    line.forEach((o, i) => {
      if ((racing && o.look) || (held && o.rank < 3 && !o.scene) || (!o.again && !room(o.rank))) return;
      if (best < 0 || o.rank > line[best].rank) best = i;
    });
    return best;
  };
  return {
    /** look(开还是关)：自己画的那种（成就）。不让位、不被清掉，比赛时先等着。key 相同的只留最新一条。 */
    say(title, detail = '', seconds = 2, look = null, { rank = 2, life = rank > 1 ? Infinity : 8, key = title, scene = false } = {}) {
      const n = { title, detail, seconds: Math.max(1.6, seconds), look, rank, life, key, scene }, same = line.findIndex((o) => o.key === key);
      if (same >= 0) line[same] = n;
      else line.push(n);
      if (line.length <= MOST) return;
      const least = Math.min(...line.filter((o) => !o.look).map((o) => o.rank));
      line.splice(line.findIndex((o) => !o.look && o.rank === least), 1);
    },
    /** 排队成功返回 true。still 仍成立才会显示，present 在首次显示时取最新文案、记已读。 */
    tip(title, detail, seconds = 6, still = null, { present, priority } = {}) {
      tips.push({ title, detail, seconds, tip: true, wait: 0, still, present, priority });
      return true;
    },
    /** 有页面盖着、在演出、在比赛结算：quiet，都先等着。racing 时只说普通的。 */
    step(dt, quiet, racing, held = false) {
      clock += dt;
      rest = Math.max(0, rest - dt);
      if (quiet) {
        if (now) {
          if (now.tip) tips.unshift(now);
          if (now.look) line.unshift(now);
          close();
        }
        return;
      }
      for (let i = line.length; i--; ) if ((line[i].life -= dt) <= 0) line.splice(i, 1);
      while (tips.length && tips[0].still && !tips[0].still()) tips.shift();
      if (tips.length) tips[0].wait += dt;
      const at = next(racing, held);
      if (now) {
        left -= dt;
        shown += dt;
        // 后面有人等，看清了就让位；讲解不让。
        if (left <= 0 || (at >= 0 && !now.tip && !now.look && shown > 1.8)) close();
        return;
      }
      if (at >= 0) return open(line.splice(at, 1)[0]);
      calm += dt;
      if (tips.length && !racing && !held && calm > CALM && !rest && (tips[0].again || room(tips[0].priority || tips[0].wait > PATIENT ? 2 : 1))) {
        rest = TIP_GAP;
        open(tips.shift());
      }
    },
    clear(load = false) {
      // 读档清空旧档的讲解和成就；比赛进场只清普通通知。
      if (load) {
        if (now) close();
        line.length = tips.length = said.length = 0;
        calm = rest = 0;
        return;
      }
      for (let i = line.length; i--; ) if (!line[i].look) line.splice(i, 1);
      if (now && !now.tip) {
        if (now.look) line.unshift(now);
        close();
      }
    },
    get waiting() { return line.length + tips.length; },
    /** 正说着，或有要紧的等着说：路上先别来新的事。 */
    get busy() { return !!now || line.some((o) => o.rank > 2); },
  };
}

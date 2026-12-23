// 驾驶时左下角的提示：排队，一次一条。普通的先说；讲解（tip）等路上清静了才说，两条之间隔开。
const TIP_GAP = 75, CALM = 5, MOST = 4;
export function notices(show, hide) {
  const line = [], tips = [];
  let now = null, left = 0, shown = 0, calm = 0, rest = 0;
  const open = (n) => {
    now = n;
    left = n.seconds;
    shown = 0;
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
  return {
    /** look(开还是关)：自己画的那种（成就）。不让位、不被清掉，比赛时先等着。 */
    say(title, detail = '', seconds = 2, look = null) {
      const n = { title, detail, seconds: Math.max(1.6, seconds), look }, same = line.findIndex((o) => o.title === title);
      if (now?.title === title && !now.tip && !look) return open(n);
      if (same >= 0) line[same] = n;
      else line.push(n);
      if (line.length > MOST) line.splice(line.findIndex((o) => !o.look), 1);
    },
    tip: (title, detail, seconds = 6) => tips.push({ title, detail, seconds, tip: true }),
    /** 有页面盖着、在演出、在比赛结算：quiet，都先等着。racing 时只说普通的。 */
    step(dt, quiet, racing) {
      rest = Math.max(0, rest - dt);
      if (quiet) {
        if (now) {
          if (now.tip) tips.unshift(now);
          if (now.look) line.unshift(now);
          close();
        }
        return;
      }
      if (now) {
        left -= dt;
        shown += dt;
        // 后面有人等，看清了就让位；讲解不让。
        if (left <= 0 || (line.length && !now.tip && !now.look && shown > 1.8)) close();
        return;
      }
      const next = line.findIndex((o) => !racing || !o.look);
      if (next >= 0) return open(line.splice(next, 1)[0]);
      calm += dt;
      if (tips.length && !racing && calm > CALM && !rest) {
        rest = TIP_GAP;
        open(tips.shift());
      }
    },
    clear() {
      for (let i = line.length; i--; ) if (!line[i].look) line.splice(i, 1);
      if (now && !now.tip) {
        if (now.look) line.unshift(now);
        close();
      }
    },
    get waiting() { return line.length + tips.length; },
  };
}

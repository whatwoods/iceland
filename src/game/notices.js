// 驾驶时左下角的提示：排队，一次一条。普通的先说；讲解（tip）等路上清静了才说，两条之间隔开。
const TIP_GAP = 75, CALM = 5, MOST = 4;
export function notices(show, hide) {
  const line = [], tips = [];
  let now = null, left = 0, shown = 0, calm = 0, rest = 0;
  const open = (n) => {
    now = n;
    left = n.seconds;
    shown = 0;
    show(n.title, n.detail);
  };
  const close = () => {
    now = null;
    calm = 0;
    hide();
  };
  return {
    say(title, detail = '', seconds = 2) {
      const n = { title, detail, seconds: Math.max(1.6, seconds) }, same = line.findIndex((o) => o.title === title);
      if (now?.title === title && !now.tip) return open(n);
      if (same >= 0) line[same] = n;
      else line.push(n);
      if (line.length > MOST) line.shift();
    },
    tip: (title, detail, seconds = 6) => tips.push({ title, detail, seconds, tip: true }),
    /** 有页面盖着、在演出、在比赛结算：quiet，都先等着。racing 时只说普通的。 */
    step(dt, quiet, racing) {
      rest = Math.max(0, rest - dt);
      if (quiet) {
        if (now) {
          if (now.tip) tips.unshift(now);
          close();
        }
        return;
      }
      if (now) {
        left -= dt;
        shown += dt;
        // 后面有人等，看清了就让位；讲解不让。
        if (left <= 0 || (line.length && !now.tip && shown > 1.8)) close();
        return;
      }
      if (line.length) return open(line.shift());
      calm += dt;
      if (tips.length && !racing && calm > CALM && !rest) {
        rest = TIP_GAP;
        open(tips.shift());
      }
    },
    clear() {
      line.length = 0;
      if (now && !now.tip) close();
    },
    get waiting() { return line.length + tips.length; },
  };
}

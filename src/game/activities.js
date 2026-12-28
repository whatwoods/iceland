import { award, reward } from './progress.js';
import { tell } from './bus.js';
import { NONE, weigh } from './mastery.js';
import { advanceRun, challengeRoads, crossed, incoming } from './challenge-road.js';
import { challengeMeter, challengeNames, challengeResult } from './challenge-score.js';
export { challengeNames };
const distance = (car, xy) => Math.hypot(car.x - xy[0], car.y - xy[1]);
export class Challenges {
  constructor(progress, notify, roads = null) {
    this.p = progress;
    this.notify = notify;
    this.roads = roads;
    this.routes = new WeakMap();
    this.active = null;
    this.last = null;
    this.finished = 0;
    this.elapsed = this.paidAt = 0;
    this.cool = 0;
  }
  road(c, reverse) {
    if (!this.routes.has(c)) this.routes.set(c, challengeRoads(this.roads, c));
    return this.routes.get(c)[+reverse];
  }
  cancel() {
    this.active = this.last = null;
    this.cool = 0;
  }
  /** 进行中的分数随车倒带。结算过的成绩留在存档里，不能倒回去再结一次。 */
  capture() {
    return { finished: this.finished, elapsed: this.elapsed, last: this.last, active: this.active && { ...this.active } };
  }
  restore(car, a, b, k) {
    this.bank = car.bank;
    this.car = car.id;
    this.cancel();
    if (a) this.elapsed = a.elapsed + ((b?.elapsed ?? a.elapsed) - a.elapsed) * k;
    if (!a || this.finished !== a.finished) {
      // 计时段终点和测速点可能刚在播放头前方，近距离回放同一触发器不重领熟练度。
      this.last = this.lastFinish;
      return;
    }
    this.last = a.last;
    if (!a.active) return;
    const run = this.active = { ...a.active };
    if (b?.active?.item === run.item && b.active.reverse === run.reverse) {
      for (const key of ['time', 'score', 'air', 'progress', 'peak']) run[key] += (b.active[key] - run[key]) * k;
    }
  }
  step(dt, car, items, approach = null) {
    // 手动复位、涉水救车和换车都换了落脚点。不能把车放到终点，拿复位前的计时结算。
    if (this.bank !== car.bank || this.car !== car.id) this.cancel();
    this.bank = car.bank;
    this.car = car.id;
    this.elapsed += dt;
    if (this.cool > 0) this.cool -= dt;
    const speed = Math.abs(car.speed), active = this.active;
    if (active) {
      const c = active.item;
      active.time += dt;
      if (c.type === 'jump') {
        if (car.air) active.air += speed * dt;
        if ((active.air > 0 && !car.air) || distance(car, c.start) > 100 || active.time > 8) this.finish(c, active.air);
      } else {
        const state = advanceRun(active, car, speed, dt);
        const value = c.type === 'zone' ? ((active.progress - active.begin) / active.time) * 3.6 : active.score;
        // 只向更高一档推进，避免平均时速在门槛附近浮动时来回换目标。
        if (active.time > 1 && active.tier < 2 && value >= c.stars[active.tier]) active.tier++;
        if (state > 0) this.finish(c, value);
        if (state < 0) this.active = null;
      }
      return;
    }
    // 倒到 80 米以外也要先开完这一段时间，避免倒完立刻在同一处反复领熟练。
    if (this.last && this.elapsed >= this.paidAt && distance(car, this.last.start) > 80 && distance(car, this.last.end) > 80) this.last = null;
    if (speed < 4) return;
    for (const c of items) {
      if (this.last === c) continue;
      const d = distance(car, c.start);
      if (c.length) {
        const reverse = d > 10;
        if (reverse && (c.id === approach || distance(car, c.end) > 10)) continue;
        const line = this.road(c, reverse);
        if (!line || (this.roads && (!incoming(car, line) || !crossed(car, line)))) continue;
        const g = line.gate, begin = Math.max(0, (car.x - g.x) * g.ux + (car.y - g.y) * g.uy);
        this.active = { ...line, item: c, reverse, time: 0, score: 0, air: 0, index: 0,
          begin, progress: begin, peak: begin, lost: 0, stopped: 0, tier: 0 };
      } else {
        if (d > 15) continue;
        if (c.type === 'speed') this.finish(c, speed * 3.6);
        else {
          this.active = { item: c, time: 0, score: 0, air: 0, progress: 0, peak: 0 };
          if (Number.isFinite(car.vz) && speed > 14) car.vz = Math.max(car.vz, Math.min(5.5, speed * .115));
        }
      }
      this.last = c;
      break;
    }
  }
  meter(car, items, route) {
    const run = this.active;
    if (run) return challengeMeter(run.item, this.p.best[run.item.id], run, 0, this.mile, this.weekTarget?.(run.item));
    if (this.cool > 0) return this.result;
    if (car.speed < 5) return;
    const ux = Math.sin(car.heading), uy = Math.cos(car.heading), reach = Math.min(280, car.speed * 5);
    for (const c of items) {
      if (c === this.last) continue;
      if (c.id === route?.challenge) {
        // 导航进急弯、发卡弯时车头会暂时背向计分点。助跑读剩余里程，避免提示来回闪动。
        const left = route.challengeAt - route.progress;
        if (left >= 0 && left <= reach) return challengeMeter(c, this.p.best[c.id], null, left, this.mile, this.weekTarget?.(c));
        continue;
      }
      for (let i = 0; i < (c.length ? 2 : 1); i++) {
        const [x, y] = i ? c.end : c.start, dx = x - car.x, dy = y - car.y;
        const forward = dx * ux + dy * uy, side = Math.abs(dx * uy - dy * ux);
        if (forward < 0 || forward > reach || side > Math.max(9, forward * .16)) continue;
        if (c.length) {
          const line = this.road(c, !!i);
          if (!line || !incoming(car, line)) continue;
        }
        return challengeMeter(c, this.p.best[c.id], null, forward, this.mile, this.weekTarget?.(c));
      }
    }
  }
  finish(c, value) {
    this.finished++;
    this.lastFinish = c;
    this.paidAt = this.elapsed;
    this.active = null;
    // 以显示和存档的一位小数判星。老档可能记着达标的分数却少一星，同分也要补记，避免重复发奖。
    const score = Math.round(value * 10) / 10,
      stars = c.stars.filter((v) => score >= v).length,
      old = this.p.best[c.id], previous = old?.score ?? old?.value ?? 0;
    // 两个方向共用同一编号、同一份星和个人纪录，旧档没有方向字段也照常保留。
    if (!old || score > previous || stars > old.stars)
      this.p.best[c.id] = { score: Math.max(score, previous), stars: Math.max(stars, old?.stars || 0) };
    const gained = stars - (old?.stars || 0);
    const money = gained > 0 ? award(this.p, c.type, gained / 3)[0] : 0;
    tell('challenge', { p: this.p, item: c, stars, old: old?.stars || 0, value: score, car: this.car });
    // 天赋加成、跨区及周奖励另有各自的小签。这里只列当次新星实际到账的基础奖金。
    this.result = challengeResult(c, score, stars, old, money, this.mile);
    this.cool = 3.5;
    this.notify(this.result.name, this.result.text, 3, null, { life: 5, key: c.id });
  }
}
// 一次拿多少分，都再乘倍率。
export const tricks = {
  drift: '漂移', jump: '飞跃', rough: '越野', near: '擦身', pass: '超车', draft: '贴尾', bend: '好弯', fast: '全速', wade: '涉水',
  smash: '撞飞', sweep: '横扫', graze: '擦边',
};
const keyOf = Object.fromEntries(Object.entries(tricks).map(([k, name]) => [name, k]));
const TOP = 5, HOLD = 3.5;
/** 滞空几秒：trick 给连段分，count 才记进“飞起来几次”（成就、每天的小事）。 */
export const AIR = { trick: 0.22, count: 0.5 };
/** 贴尾：每 every 秒一次；同一辆车只算头 times 次，离开 away 秒以后重新算。 */
export const DRAFT = { every: 1.4, times: 3, away: 30 };
export class Combo {
  constructor() {
    this.epoch = 0;
    // 当前这台车的天赋（mastery.js 的 perks），换车时换掉。
    this.perks = NONE;
    this.surface = 0;
    this.offTime = 0;
    this.air = 0;
    this.nearId = null;
    this.passed = new Map();
    this.clock = 0;
    this.behind = null;
    this.tails = new Map();
    this.clear();
  }
  reset() {
    this.points = 0;
    this.kinds = {};
    this.multiplier = 0;
    this.timer = 0;
    this.kind = '';
    this.interval = 0;
    this.tail = this.fast = 0;
    this.bend = null;
    this.saved = this.shield = 0;
    this.bonus = null;
  }
  clear() {
    this.reset();
    this.smashes = this.smashTime = this.grazeWait = 0;
    this.passed.clear();
    this.tails.clear();
  }
  /** 倒带回来：已经入账的那串不再给第二次。 */
  restore(was) {
    this.reset();
    if (was.epoch !== this.epoch) {
      this.smashes = this.smashTime = 0;
      return;
    }
    Object.assign(this, was, { kinds: { ...was.kinds } });
    this.passed.clear();
  }
  add(kind, base) {
    this.kind = kind;
    this.kinds[kind] = (this.kinds[kind] || 0) + 1;
    const q = this.perks, key = keyOf[kind];
    this.multiplier = Math.min(TOP + q.top, this.multiplier ? this.multiplier + 0.25 + (key === 'bend' ? q.bendStep : 0) : 1);
    this.points += Math.round(base * this.multiplier * weigh(q, key, this.surface, this.kinds[kind]));
    this.timer = HOLD + q.hold;
    this.hits = (this.hits || 0) + 1;
  }
  get life() {
    return Math.max(0, Math.min(1, this.timer / (HOLD + this.perks.hold)));
  }
  /** near 是刚擦过的车；others 是附近的车（对手或车流）；bend 是前方要减速的弯。 */
  step(dt, car, p, near, others = null, racing = false, bend = null) {
    const v = Math.abs(car.speed);
    if (this.bonus && (this.bonus.left -= dt) <= 0) this.bonus = null;
    this.surface = car.surface || 0;
    this.shield -= dt;
    this.smashTime -= dt;
    this.grazeWait -= dt;
    const tel = car.core?.tel, contacts = tel?.contacts;
    // 代驾可能没有新的物理步。内核复用数组，每一步重新创建接触事件。
    const fresh = contacts?.length && contacts[0] !== this.lastContact;
    if (fresh) this.lastContact = contacts[0];
    const crashed = car.impact > .48;
    if (crashed) {
      this.smashes = this.smashTime = 0;
      this.grazeWait = 1;
    }
    if (crashed && this.points && this.shield <= 0 && this.saved < this.perks.guard) {
      // 同一下撞击要过一会儿才散，这段时间里不再算。
      this.saved++;
      this.shield = 0.9;
      this.kept?.(this.saved);
    }
    if (crashed && !(this.shield > 0)) {
      if (this.points) {
        this.broken?.(this.points);
        this.epoch++;
      }
      this.reset();
      return;
    }
    this.timer -= dt;
    this.interval -= dt;
    if (this.points && this.timer <= 0) {
      reward(p, 0, Math.ceil(this.points / 22));
      p.topChain = Math.max(p.topChain, this.points);
      this.best = Math.max(this.best || 0, this.points);
      this.banked?.(this.points);
      tell('chain', { p, points: this.points, car: car.id, kinds: this.kinds });
      this.epoch++;
      this.reset();
    }
    if (car.air) this.air += dt;
    else if (this.air) {
      if (this.air > AIR.trick) {
        this.add(tricks.jump, this.air * v * 6);
        if (this.air > AIR.count) p.jumps++;
      }
      this.air = 0;
    }
    const kind = car.slip > 0.22 && v > 7 ? tricks.drift : !car.hit && v > 50 / 3.6 ? tricks.rough : '';
    if (kind && this.interval <= 0) {
      this.add(kind, Math.max(12, v * 1.4));
      this.interval = 1.15;
    }
    if (this.perks.wade && car.water > 0.04 && v > 2 && this.interval <= 0) {
      this.add(tricks.wade, 50 + Math.min(1, car.water) * 120);
      this.interval = 1.15;
    }
    if (near && near.id !== this.nearId) {
      this.add(tricks.near, 130);
      p.near++;
    }
    this.nearId = near?.id;
    this.around(dt, car, v, others, racing);
    if (fresh && this.bend) this.bend.clean = false;
    this.corner(car, v, bend);
    // 全速：开到极速的八成以上（超级跑车按 180 km/h 算）撑住 4 秒。
    const quick = Math.min(50, (this.top || 50) * 0.8);
    this.fast = v > quick ? this.fast + dt : 0;
    if (this.fast > (this.perks.fastTime || 4)) {
      this.add(tricks.fast, 90);
      this.fast = 0;
    }
    if (fresh && !crashed) this.impacts(contacts, tel.groundSpeed ?? v);
  }
  impacts(contacts, speed) {
    const before = this.points;
    let graze = false;
    for (const e of contacts) {
      if (e.prop) {
        // 每件倒伏物只释放一次。密集围栏每四米一段，横扫后给整排留出间隔。
        if (!e.first || speed < 4) continue;
        if (this.smashTime <= 0) this.smashes = 0;
        this.smashes++;
        this.smashTime = this.smashes >= 3 ? .65 : 2.5;
        if (this.smashes < 3) this.add(tricks.smash, 100);
        else if (this.smashes === 3) this.add(tricks.sweep, 200);
      } else if (e.material !== 'car') {
        if (this.grazeWait <= 0 && e.first && e.closing >= .35 && Math.abs(e.slip) >= 10 && speed >= 10) graze = true;
        // 护栏接缝会换接触面。离开一段时间才允许下一次擦边。
        this.grazeWait = 1;
      }
    }
    if (graze && this.points === before) this.add(tricks.graze, 75);
    if (this.points > before) {
      const burst = this.bonus?.left > .45 ? this.bonus.points : 0;
      this.bonus = { kind: this.kind, points: burst + this.points - before, left: .9 };
    }
  }
  around(dt, car, v, others, racing) {
    if (!others || v < 12) return void (this.tail = 0);
    const sn = Math.sin(car.heading), cs = Math.cos(car.heading);
    let tail = null, close = 17;
    this.clock += dt;
    others.forEach((o, i) => {
      const dx = o.x - car.x, dy = o.y - car.y;
      if (Math.abs(dx) > 40 || Math.abs(dy) > 40) return;
      const front = dx * sn + dy * cs, side = dx * cs - dy * sn, same = o.ux * sn + o.uy * cs > 0.7;
      if (same && front > 4 && front < close && Math.abs(side) < 1.5) {
        // 比赛里的对手每步可能是新拼的对象，认序号；路上的车认它自己。
        tail = racing ? i : o;
        close = front;
      }
      if (!racing) return;
      // 从身后到身前要走满一个车身，来回蹭不重复给。
      const was = this.passed.get(i);
      if (front > 3) this.passed.set(i, 1);
      else if (front < -3 && was === 1) {
        this.passed.set(i, 0);
        if (Math.abs(side) < 9) {
          this.add(tricks.pass, 160);
          this.overtook?.(i);
        }
      }
    });
    this.tail = tail !== null && tail === this.behind ? this.tail + dt : 0;
    this.behind = tail;
    if (tail === null) return;
    let had = this.tails.get(tail);
    if (!had || this.clock - had.at > DRAFT.away) {
      for (const [k, v] of this.tails) if (this.clock - v.at > DRAFT.away) this.tails.delete(k);
      this.tails.set(tail, (had = { n: 0 }));
    }
    had.at = this.clock;
    if (this.tail > DRAFT.every) {
      if (had.n < DRAFT.times) this.add(tricks.draft, 80);
      had.n++;
      this.tail = 0;
    }
  }
  // 好弯：带着接近建议车速的速度过完一个弯，没出路、没撞、没大滑。
  corner(car, v, bend) {
    const now = this.bend;
    if (!now) {
      if (bend && bend.at < 12 && car.hit) this.bend = { speed: bend.speed, low: Infinity, from: car.km, span: Math.max(0.03, Math.min(0.22, bend.radius * 0.0009)), clean: true };
      return;
    }
    now.low = Math.min(now.low, v);
    if (!car.hit) now.clean = false;
    if (car.km - now.from < now.span) return;
    if (now.clean && now.low > now.speed * 0.86 && now.low > 11) this.add(tricks.bend, 110);
    this.bend = null;
  }
}

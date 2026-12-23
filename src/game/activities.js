import { award, reward } from './progress.js';
import { tell } from './bus.js';
import { NONE, weigh } from './mastery.js';
export const challengeNames = { speed: '测速点', zone: '区间测速', drift: '漂移段', jump: '飞跃点' };
export class Challenges {
  constructor(progress, notify) {
    this.p = progress;
    this.notify = notify;
    this.active = null;
    this.last = null;
  }
  step(dt, car, items) {
    this.car = car.id;
    const speed = Math.abs(car.speed),
      active = this.active;
    if (active) {
      const c = active.item,
        from = Math.hypot(car.x - c.start[0], car.y - c.start[1]);
      active.time += dt;
      if (c.type === 'drift' && speed > 5) active.score += speed * car.slip * dt * 6;
      if (c.type === 'jump') {
        if (car.air) active.air += speed * dt;
        if ((active.air > 0 && !car.air) || from > 100 || active.time > 8) this.finish(c, active.air);
      } else if (Math.hypot(car.x - c.end[0], car.y - c.end[1]) < 15 && from > 25) {
        this.finish(c, c.type === 'zone' ? (c.length / active.time) * 3.6 : active.score);
      } else if (from > c.length * 1.7 || active.time > 90) this.active = null;
      return;
    }
    if (this.last && Math.hypot(car.x - this.last.start[0], car.y - this.last.start[1]) > 80)
      this.last = null;
    if (speed < 4) return;
    for (const c of items) {
      if (this.last === c || Math.hypot(car.x - c.start[0], car.y - c.start[1]) > 15) continue;
      this.last = c;
      if (c.type === 'speed') this.finish(c, speed * 3.6);
      else {
        this.active = { item: c, time: 0, score: 0, air: 0 };
        if (c.type === 'jump' && Number.isFinite(car.vz) && speed > 14) {
          car.vz = Math.max(car.vz, Math.min(5.5, speed * 0.115));
        }
      }
      break;
    }
  }
  finish(c, value) {
    this.active = null;
    const stars = c.stars.filter((v) => value >= v).length,
      old = this.p.best[c.id];
    const score = Math.round(value * 10) / 10;
    if (!old || score > old.score) this.p.best[c.id] = { score, stars };
    if (stars > (old?.stars || 0)) award(this.p, c.type, (stars - (old?.stars || 0)) / 3);
    tell('challenge', { p: this.p, item: c, stars, old: old?.stars || 0, value: score, car: this.car });
    this.notify(
      challengeNames[c.type],
      '★'.repeat(stars) + '☆'.repeat(3 - stars) + '　最佳 ' + this.p.best[c.id].score,
      2,
      null,
      { life: 5 },
    );
  }
}
// 一次拿多少分，都再乘倍率。
export const tricks = { drift: '漂移', jump: '飞跃', rough: '越野', near: '擦身', pass: '超车', draft: '贴尾', bend: '好弯', fast: '全速', wade: '涉水' };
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
    this.reset();
    this.offTime = 0;
    this.air = 0;
    this.nearId = null;
    this.tail = 0;
    this.fast = 0;
    this.bend = null;
    this.passed = new Map();
    this.clock = 0;
    this.behind = null;
    this.tails = new Map();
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
  }
  clear() {
    this.reset();
    this.passed?.clear();
    this.tails?.clear();
  }
  /** 倒带回来：已经入账的那串不再给第二次。 */
  restore(was) {
    this.reset();
    if (was.epoch !== this.epoch) return;
    for (const k of ['points', 'multiplier', 'timer', 'kind', 'interval']) this[k] = was[k];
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
    this.surface = car.surface || 0;
    this.shield -= dt;
    if (car.impact > 0.48 && this.points && this.shield <= 0 && this.saved < this.perks.guard) {
      // 同一下撞击要过一会儿才散，这段时间里不再算。
      this.saved++;
      this.shield = 0.9;
      this.kept?.(this.saved);
    }
    if (car.impact > 0.48 && !(this.shield > 0)) {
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
    this.corner(car, v, bend);
    // 全速：开到极速的八成以上（超级跑车按 180 km/h 算）撑住 4 秒。
    const quick = Math.min(50, (this.top || 50) * 0.8);
    this.fast = v > quick ? this.fast + dt : 0;
    if (this.fast > (this.perks.fastTime || 4)) {
      this.add(tricks.fast, 90);
      this.fast = 0;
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

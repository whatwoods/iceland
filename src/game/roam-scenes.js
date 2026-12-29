// 路遇各自怎么开始、怎么玩、怎么结束。只算数，不碰画面；画面在 roam-world.js。
// make(w, way, rare) 摆不下就返回空。w 是 roam.js 给的：路、地面、玩家、说话。
// 一件路遇：{ kind, way, s（能存能倒带的状态）, actors 车, sheep 羊, step(dt, me), sky(u, mix), chip() }。
// s.engaged 玩家搭理了；s.result 有结果（{ success, line, who, title, score, data, pay }）；s.gone 可以收走。
import { arrived } from './arrive.js';
import { coursePoint } from './course.js';
import { animalPath } from './animal-path.js';
import { clearVehicle } from '../world/animal-contact.js';
import { strideLength } from '../world/animal-pose.js';
import { cut, drive, giveWay, hold, landmarkOn, others, parking, plain, pose, shoulder, sizeOf, vehicle } from './roam-road.js';
import { driveOf } from './locals.js';
import { entrants } from './race.js';

// ===== 手感和快慢都在这里 =====
export const T = {
  radio: { limit: 50, run: 500, accept: 260, hold: 1.5, spare: 2, wait: 150 },
  dash: { from: 640, run: [1500, 2300], cruise: 11, hail: 150, near: 38, pair: 1.2, of: 0.72, most: 52, pull: 5.4 },
  help: { at: [700, 1500], leg: [1600, 2800], stop: 17, pace: 14, spare: 35, wait: 150 },
  // of：对手直路上跑到你这台车极速的几成，most 是封顶（米每秒），pull 是起步的劲。
  // limit 是蛋糕受得了的加速度，bite 是超过以后每秒掉多少。
  cargo: { cake: { limit: 4.0, bite: 0.05, name: '蛋糕' }, eggs: { limit: 4.8, bite: 0.06, name: '鸡蛋' }, soup: { limit: 4.3, bite: 0.045, name: '羊肉汤' } },
  herd: { gate: [950, 1700], back: 170, flock: 5, big: 15, calm: 8.5, time: 210, ring: 6.6 },
  follow: { from: 620, run: [2000, 3200], cruise: 10, pace: 15, fast: 21.5, near: 80, lost: 165 },
  light: { at: [1900, 3100], pace: 15, spare: 35, zone: 170, stay: 5 },
  front: { away: 1900, speed: 13, thick: 1000, tall: 1500, soft: 170, gust: 1.15 },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const paints = [0xb85738, 0x9bb9c7, 0xe4c178, 0x39736e, 0xe6dacf, 0x7c1a1c, 0x23405f, 0x3d4a42];
const pick = (w, list) => list[Math.floor(w.rnd() * list.length)];
const another = (w, list) => pick(w, list.length > 1 ? list.filter((id) => id !== w.last?.model) : list);
const away = (w, x, y) => Math.hypot(w.car().x - x, w.car().y - y);
/** 附近没有别的车再放，免得叠在一起。 */
function clearSpot(w, way, m, reach = 45) {
  const around = others(way, w.list());
  for (let i = 0; i < 12; i++) if (!around.some((o) => Math.abs(o.m - m - i * 25) < reach)) return m + i * 25;
  return null;
}
/** 结束以后各走各的：开远了、看不见了就收。 */
function leaving(w, s, actors, dt, far = 950) {
  s.after = (s.after || 0) + dt;
  if (s.after < 6) return;
  const near = Math.min(...actors.map((a) => away(w, a.x, a.y)));
  // 一直同路就等得久一点，隔着四百多米也收。
  if (near > far || (s.after > 75 && near > 430)) s.gone = true;
}
/** 完事以后走多快：在你前头就开走，不慢吞吞压着你；在你后头就慢下来，让你走。 */
const part = (gap, me) => (gap > 0 ? clamp(me.v + 9, 22, 36) : 13);
const rough = (s) => s.edge.attr[5] || s.edge.street || s.half < 2.7 || s.edge.highland;

// ===== 飙一段 =====
export function dash(w, way, rare) {
  const t = T.dash;
  if (way.length < 3700 || !plain(way, 400, 3700, rough)) return null;
  const m = clearSpot(w, way, t.from + w.rnd() * 160);
  if (m === null) return null;
  const grade = w.car().spec.grade, pool = (rare ? ['super', 'classic', 'gt'] : entrants[grade]).filter((id) => id !== w.car().id);
  const model = w.host && !rare ? driveOf(w.host, 'DC'.includes(grade) ? grade : 'B') : another(w, pool);
  const a = vehicle(model, rare ? pick(w, [0xffb400, 0xf3f1ea, 0x155c4a]) : pick(w, paints), way, m, 1.5, t.cruise);
  a.side = null;
  const s = { phase: 'cruise', t: 0, near: 0, end: 0, place: '', lost: 0, gap: 0 };
  const scene = {
    kind: 'dash', way, s, actors: [a], who: w.who,
    get flags() { return s.phase === 'go' || s.phase === 'after' ? s.end : 0; },
    chip: () => (s.phase === 'go' && !s.result ? { name: s.place, value: s.togo, unit: '米', gap: s.gap, k: 1 - s.togo / (s.end - s.from) } : null),
    step(dt, me) {
      s.t += dt;
      const around = others(way, w.list(), scene.around ||= []), gap = a.meters - me.m;
      if (s.phase === 'cruise' || s.phase === 'hail') {
        a.want = t.cruise;
        a.pull = 2;
        if (s.phase === 'cruise' && gap < t.hail && me.off < 25) {
          const end = landmarkOn(way, a.meters + t.run[0], Math.min(way.length - 250, a.meters + t.run[1]), w.sites, w.roads);
          if (end.m < a.meters + t.run[0] - 100) return void (s.phase = 'ignored');
          s.end = end.m;
          s.place = end.name;
          s.phase = 'hail';
          s.t = 0;
          a.flash = 1.6;
          w.say('dash', rare ? 'rare' : 'hail', { place: s.place }, 5);
        }
        if (s.phase === 'hail') {
          if (s.t > 6 && s.t - dt <= 6) a.flash = 1.2;
          s.near = Math.abs(gap) < t.near && me.v > 7 && me.off < 14 ? s.near + dt : 0;
          if (s.near > t.pair || (gap < -9 && gap > -80 && me.v > 9)) {
            s.phase = 'go';
            s.engaged = true;
            s.from = a.meters;
            s.t = 0;
            a.flash = 0;
            w.say('dash', 'go', {}, 1.8);
            w.chime('start');
            w.guide(cut(way, me.m, s.end));
          } else if (s.t > 50 || gap > 330 || me.off > 45) s.phase = 'ignored';
        }
        if (s.t > 240) s.phase = 'ignored';
      }
      if (s.phase === 'ignored') {
        // 没理它：自己开走，不说话。
        a.want = part(gap, me);
        a.pull = 3;
        leaving(w, s, [a], dt);
      }
      if (s.phase === 'go') {
        const speed = Math.min(t.most, w.top * t.of), ease = gap > 130 ? 0.86 : gap > 45 ? 0.94 : gap < -110 ? 1.09 : gap < -40 ? 1.04 : 1;
        a.want = speed * ease;
        a.pull = t.pull * w.power ** 1.6 * (1.15 - 0.7 * Math.min(1, a.speed / speed));
        s.gap = -gap;
        s.togo = Math.max(0, s.end - me.m);
        const mine = me.m >= s.end - 1 && me.off < 30, its = a.meters >= s.end;
        s.lost = me.off > 60 || me.v < 2.5 ? s.lost + dt : 0;
        if (mine || its) {
          const lead = Math.abs(gap) / Math.max(8, mine ? a.speed : me.v);
          s.result = { success: mine, key: !mine ? 'lose' : lead < 1.2 ? 'close' : 'win', title: mine ? '先到的是你' : '慢了一步', score: mine ? +lead.toFixed(2) : 0, data: { seconds: +s.t.toFixed(1), lead: +(mine ? lead : -lead).toFixed(2), place: s.place }, pay: mine ? 1 : 0.35 };
          s.phase = 'after';
          a.flash = 2.4;
        } else if (s.lost > 9) {
          s.result = { success: false, key: 'left', title: '没跑完', score: 0, data: { place: s.place }, pay: 0 };
          s.phase = 'after';
        }
      }
      if (s.phase === 'after') {
        a.want = part(gap, me);
        a.pull = 3;
        leaving(w, s, [a], dt);
      }
      if (s.phase === 'hail' || s.phase === 'go') giveWay(around, me.m, a.meters + 40);
      drive(a, way, dt, around, me, s.phase === 'go' ? 7.5 + 2.5 * w.power : 5);
      hold(around, a.meters, 1, sizeOf(a.model).length, a.speed, a.lane);
      if (a.meters > way.length - 6) s.gone = true;
    },
  };
  return scene;
}

// ===== 搭把手 =====
export function help(w, way) {
  const t = T.help, model = another(w, ['yaris', 'mini', 'camry', 'civic', 'box', 'camper']);
  const spot = parking(way, ...t.at, 1, sizeOf(model), w.land);
  if (!spot) return null;
  // 同一趟旅程连续搭把手，换件事做。保留带话与易碎货原有的相对权重。
  const goods = ['cake', 'cake', 'eggs', 'soup'].filter((id) => id !== w.last?.cargo);
  const words = w.last?.cargo === 'word' ? 0 : 0.42;
  const cargo = w.rnd() * (words + 0.58 * goods.length / 4) < words ? 'word' : pick(w, goods), back = cargo === 'word' ? -1 : 1;
  const other = pick(w, cargo === 'word' ? ['pickup', 'box', 'cruiser'] : ['camper', 'D', 'yaris', 'civic'].filter((id) => id !== model));
  const goal = parking(way, spot.m + t.leg[0], spot.m + t.leg[1], back, sizeOf(other), w.land);
  if (!goal || !plain(way, spot.m, goal.m)) return null;
  const a = vehicle(model, pick(w, paints), way, spot.m, spot.off), b = vehicle(other, cargo === 'word' ? 0xe4a021 : pick(w, paints), way, goal.m, goal.off);
  a.parked = b.parked = true;
  a.side = spot.off;
  b.side = goal.off;
  a.hazard = 1;
  b.hazard = 1;
  b.back = back;
  pose(a, way);
  pose(b, way);
  const s = { phase: 'wait', t: 0, still: 0, whole: 1, limit: 0, hurt: 0 };
  let vx = 0, vy = 0, gx = 0, gy = 0;
  const box = T.cargo[cargo];
  const scene = {
    kind: 'help', way, s, actors: [a, b], who: w.who, cargo,
    chip: () => (s.phase !== 'go' ? null : box
      ? { name: box.name, value: Math.round(s.whole * 100), unit: '%', side: s.togo, k: s.whole, bad: s.sore > 0 }
      : { name: '带句话', value: s.togo, unit: '米', clock: Math.max(0, s.limit - s.t), k: 1 - s.togo / (goal.m - spot.m) }),
    step(dt, me) {
      const car = w.car(), v = Math.abs(car.speed);
      s.t += dt;
      const near = away(w, a.x, a.y), far = away(w, b.x, b.y);
      if (s.phase === 'wait') {
        if (!s.seen && near < 190) {
          s.seen = true;
          w.note('路边有台车', 'help', 'seen');
        }
        s.still = near < t.stop && v < 1.2 ? s.still + dt : 0;
        if (s.still > 0.6) {
          s.phase = 'go';
          s.engaged = true;
          s.t = 0;
          s.togo = goal.m - spot.m;
          s.limit = (goal.m - spot.m) / t.pace + t.spare;
          w.say('help', cargo, {}, 5);
          w.say('help', 'go', {}, 2.6);
          w.chime('gate');
          w.guide(cut(way, me.m, goal.m));
          vx = car.vx;
          vy = car.vy;
        } else if (me.m > spot.m + 260 || (s.seen && near > 700)) s.phase = 'ignored';
      }
      if (s.phase === 'go') {
        s.togo = Math.max(0, goal.m - me.m);
        if (box) {
          // 刹车、转弯、磕碰都算在后座的东西身上。
          const ax = (car.vx - vx) / dt, ay = (car.vy - vy) / dt, soft = Math.min(1, dt / 0.14);
          // 先平滑方向再取大小：停着时速度来回微颤不算晃。
          gx += (clamp(ax, -25, 25) - gx) * soft;
          gy += (clamp(ay, -25, 25) - gy) * soft;
          const load = v < 0.8 ? 0 : Math.hypot(gx, gy);
          s.sore = Math.max(0, (s.sore || 0) - dt);
          s.hurt = Math.max(0, s.hurt - dt);
          if (load > box.limit) {
            s.whole -= (load - box.limit) * box.bite * dt;
            s.sore = 0.4;
          }
          if (car.impact > 0.3 && !s.hurt) {
            s.whole -= 0.16;
            s.hurt = 1.5;
            s.sore = 0.8;
          }
          s.whole = Math.max(0.2, s.whole);
          vx = car.vx;
          vy = car.vy;
        }
        s.still = far < t.stop + 2 && v < 1.2 ? s.still + dt : 0;
        if (s.still > 0.6) {
          const late = !box && s.t > s.limit, good = s.whole >= 0.8;
          const key = box ? cargo + (good ? 'Ok' : 'Bad') : late ? 'late' : w.tow ? 'tow' : 'came';
          s.result = { success: true, key, who: (!box && w.tow) || w.other, title: box ? box.name + '送到了' : '话带到了', score: box ? +s.whole.toFixed(2) : late ? 0 : +(1 - s.t / s.limit).toFixed(2), data: { cargo, seconds: +s.t.toFixed(1), whole: +s.whole.toFixed(2), late }, pay: box ? 0.45 + 0.6 * s.whole : late ? 0.6 : 1 };
          s.phase = 'after';
          s.after = 0;
        } else if (s.t > s.limit + t.wait || (near > 600 && far > 600 && me.off > 500) || (me.m >= goal.m - 5 && far > 450)) {
          s.result = { success: false, key: 'lost', title: '没送到', score: 0, data: { cargo }, pay: 0 };
          s.phase = 'after';
          s.after = 0;
        }
      }
      const around = others(way, w.list(), scene.around ||= []);
      if (s.phase === 'after') {
        // 听到话的那台开回去救人。
        if (s.result?.success && !box && s.after > 2.2) {
          b.hazard = 0;
          b.parked = false;
          b.side = null;
          b.want = 17;
          b.pull = 2.2;
          drive(b, way, dt, around, { m: me.m, lane: me.lane, v: me.v });
          hold(around, b.meters, -1, sizeOf(b.model).length, b.speed, b.lane);
          if (b.meters < spot.m + 60) b.want = 0;
        } else if (box && s.after > 3) b.hazard = 0;
        leaving(w, s, [a, b], dt, 700);
      }
      if (s.phase === 'ignored') leaving(w, s, [a, b], dt, 700);
    },
  };
  return scene;
}

// ===== 赶羊归圈 =====
export function herd(w, way, rare) {
  const t = T.herd, R = t.ring * (rare ? 1.45 : 1);
  let gate = null;
  for (let m = t.gate[0]; m < Math.min(t.gate[1], way.length - 300) && !gate; m += 25) {
    const s = way.parts[coursePoint(way, m).index].s;
    if (rough({ edge: { ...s.edge, highland: false }, half: Math.max(2.7, s.half) }) || !plain(way, m - 260, m + 40, (q) => q.edge.attr[4] || q.edge.attr[5] || q.edge.street)) continue;
    for (const side of w.rnd() < 0.5 ? [1, -1] : [-1, 1]) {
      const pen = fold(w, way, m, side, R);
      if (pen) { gate = pen; break; }
    }
  }
  if (!gate) return null;
  const n = rare ? t.big : t.flock, start = gate.m - t.back - (rare ? 30 : 0), sheep = [];
  for (let i = 0; i < n; i++) {
    const wild = rare ? 3.2 : 2.2;
    const a = { m: start + (w.rnd() - 0.5) * (rare ? 26 : 18), o: (w.rnd() - 0.5) * 2 * wild, vm: 0, vo: 0, angle: w.rnd() * 6, fear: 0, home: 0, gait: 0, phase: w.rnd() * 9, x: 0, y: 0, tone: rare && i === 0 ? 1 : w.rnd() < 0.16 ? 2 : 0 };
    const seed = a.phase / 9;
    const lamb = a.tone !== 1 && i % 5 === 3;
    Object.assign(a, { horse:false, seed, time:0, cycle:seed, graze:seed<.58 ? 1 : 0, watch:0, look:0,
      size:a.tone === 1 ? 1.12 : lamb ? .74 : .94+seed*.105,
      horns:a.tone === 1 ? 1 : !lamb && seed>.74 ? .79 : 0, call:0, seat:0, jump:0, contact:0, entered:false, previousX:0, previousY:0 });
    // 初次从远处看到时也要保持个体间距；不能为了调站位多消耗一次事件随机数。
    while (sheep.some(b => Math.hypot(a.m-b.m,a.o-b.o)<1.52)) a.m -= 1.62;
    sheep.push(a);
  }
  const actors = [], truck = shoulder(way, gate.m + 24, gate.side, sizeOf('pickup'), w.land) || shoulder(way, gate.m + 24, -gate.side, sizeOf('pickup'), w.land);
  if (truck) {
    const a = vehicle('pickup', 0x9aa39a, way, truck.m, truck.off);
    a.parked = true;
    a.side = truck.off;
    actors.push(a);
  }
  const s = { phase: 'wait', t: 0, calm: 0, home: 0, warn: 0, hit: 0 };
  const settle = (a) => {
    const q = animalPath(way, a.m, a.o, 6, scene.q);
    // 漏斗和栏杆是笔直的，进门的最后一段用同一个局部坐标系。
    const u = gate.ux*gate.side, v = gate.uy*gate.side;
    const along = a.m-gate.m, across = a.o-gate.off;
    const weight = 1-smooth(10,22,Math.abs(along));
    a.x = q.x+(gate.x-v*along+u*across-q.x)*weight;
    a.y = q.y+(gate.y+u*along+v*across-q.y)*weight;
    return q;
  };
  const scene = {
    kind: 'herd', way, s, actors, sheep, pen: gate, who: w.who, q: {},
    chip: () => (s.phase === 'go' ? { name: '进圈', value: s.home, unit: '/' + n, side: Math.max(0, gate.m - s.mid), k: s.home / n, bad: s.warn > 0 } : null),
    step(dt, me) {
      const car = w.car(), v = Math.abs(car.speed), around = others(way, w.list(), scene.around ||= []);
      s.t += dt;
      const live = sheep.filter((a) => !a.home);
      const mid = live.length ? live.reduce((k, a) => k + a.m, 0) / live.length : gate.m, half = coursePoint(way, mid, scene.q).half;
      s.mid = mid;
      if (s.phase === 'wait') {
        if (!s.seen && me.m > mid - 210) {
          s.seen = true;
          w.note(rare ? '一大群羊' : '羊在路上', 'herd', rare ? 'rare' : 'seen');
        }
        s.calm = mid - me.m < 42 && mid - me.m > 0 && v < 9 && me.off < 12 ? s.calm + dt : 0;
        if (s.calm > 1.1) {
          s.phase = 'go';
          s.engaged = true;
          s.t = 0;
          w.say('herd', 'go', {}, 3.2);
        } else if (me.m > mid + 70 || (s.seen && away(w, live[0].x, live[0].y) > 500)) s.phase = 'ignored';
      }
      const reach = 11 + v * 1.15, warn = 8 + v * 3;
      const mouth = gate.side*gate.off - R, width = R*Math.tan(Math.PI/14);
      for (const a of sheep) {
        a.entered = false;
        a.previousX = a.x;
        a.previousY = a.y;
        a.time += dt;
        a.jump = Math.max(0,a.jump-dt);
        a.contact = Math.max(0,(a.contact || 0)-dt);
      }
      for (const a of live) {
        const dm = a.m - me.m, side = a.o - me.lane, d = Math.hypot(dm, side) || 1;
        let gm = 0, go = 0, top = 3.4;
        a.phase += dt * (0.8 + a.gait * 2.6);
        a.fear = Math.max(0, a.fear - dt * 0.22);
        // 没人赶就慢悠悠挪，和大伙儿凑近一点。
        // 答应帮忙以后，车在后头不远它们就自己沿路往前走，跟得近走得快。
        if (s.phase === 'go' && dm > 0 && dm < 34 && me.off < 14) {
          gm += 1.75 + 0.9 * clamp(1 - dm / 22, 0, 1);
          go -= a.o * 0.3;
          // 头羊走在最前面，别的跟着它。
          if (a.tone === 1) gm += clamp((mid + 11 - a.m) * 0.25, -0.5, 1.2);
        }
        gm += 0.25 * Math.sin(a.phase * 0.31 + a.tone) + clamp((mid - a.m) * 0.06, -1.1, 1.1);
        go += 0.3 * Math.sin(a.phase * 0.23 + a.m) - Math.sign(a.o) * Math.max(0, Math.abs(a.o) - half - 1.5) * 0.7;
        if (me.off < 30) {
          if ((v > 11 && d < warn && dm > -3) || (car.horn>0 && d<52)) {
            // 车冲过来：往路边让，离得近的那一侧。
            go += (Math.sign(a.o - me.lane) || 1) * 5.5 * (Math.abs(a.o) < half + 3 ? 1 : 0);
            top = 6.4;
          } else if (d < reach) {
            const k = (1 - d / reach) * (2.4 + v * 0.55);
            gm += (dm / d) * k * 1.55;
            go += (side / d) * k * 0.62;
          }
          if ((car.horn>0 && d<52) || (v > t.calm && d < 15) || (d < 3.3 && v > 2.2)) {
            if (a.fear < 0.3 && s.phase === 'go' && s.warn <= 0) {
              s.warn = 5;
              s.scares = (s.scares || 0) + 1;
              w.say('herd', 'spook', {}, 2);
            }
            a.fear = 1;
          }
        }
        if (a.fear > 0.35) {
          // 吓着了就往两边散，过几秒自己回来。
          go += (Math.sign(side) || 1) * 4.4 * a.fear;
          gm += Math.sign(dm) * 2.2;
          top = 6;
        }
        // 夹在当中的别的车：羊往两边让一让，放它过去，免得堵在玩家前面。
        for (const o of around) {
          const near = o.v > -0.5 ? a.m - o.m : o.m - a.m;
          if (near < -4 || near > 42 || (s.phase !== 'wait' && (o.v < -0.5 || o.m < me.m))) continue;
          const to = (a.o >= 0 ? 1 : -1) * (half + 1.4) - a.o;
          go = clamp(to * 1.4, -4.5, 4.5);
          top = Math.max(top, 4.8);
        }
        const to = gate.m-a.m, edge = gate.side*a.o;
        const enter = s.phase !== 'wait' && a.fear < .4 && to < 15 && to > -90;
        if (enter) {
          const ready = Math.abs(to)<width+.26 || edge > gate.road+.38;
          const door = ready ? mouth+1.4 : gate.road-.46;
          const away = Math.hypot(to,door-edge) || 1;
          const pull = to > -14 ? 2.87 : 2.26;
          gm = gm*.13 + to/away*pull;
          go = go*.13 + gate.side*(door-edge)/away*pull;
          top = Math.max(top,3.3);
        }
        for (const b of sheep) {
          if (a === b) continue;
          const x = a.m - b.m, y = a.o - b.o, r = Math.hypot(x, y);
          if (r < 1.7) {
            const push = ((1.7-r)*2.4 + Math.max(0,1.03-r)*12) / (r || 1);
            gm += x*push;
            go += y*push;
            if (enter && edge>gate.road-1 && y*gate.side<0 && Math.abs(x)<.88) {
              // 前一只刚过门线时给它留出转身的距离。
              const limit = Math.max(0,(-y*gate.side-.93)*4);
              go = gate.side*Math.min(go*gate.side,limit);
            }
          }
        }
        // 翼栏外先贴回路肩，翼栏内顺着开口收窄。只有身体穿过真实门线才结算。
        if (Math.abs(to)<10 && edge>gate.road-.3) {
          const halfDoor = width-.37 + Math.max(0,mouth-edge)*.55*width/(mouth-gate.road-.4);
          if (Math.abs(to)>halfDoor) go = gate.side*Math.min(go*gate.side, (gate.road-edge)*2);
          else if (edge>gate.road+.2) gm += clamp(to,-1,1)*.96;
        }
        const n = Math.hypot(gm, go), k = n > top ? top / n : 1, lag = Math.min(1, dt * 3.4);
        a.vm += (gm * k - a.vm) * lag;
        a.vo += (go * k - a.vo) * lag;
        if (a.jump > 0) a.vo += Math.sign(side || 1)*dt*5;
        a.m += a.vm * dt;
        a.o += a.vo * dt;
        if (Math.abs(a.m-gate.m)<width-.31 && gate.side*a.o >= mouth+.33 && enter) {
          a.home = 1;
          a.entered = true;
          a.seat = s.home++;
          if (s.phase === 'go') w.chime('gate');
        }
      }
      for (const a of sheep) {
        if (a.home && !a.entered) {
          const seat = gate.seats[a.seat], x = seat[0]-a.m, y = seat[1]-a.o;
          const r = Math.hypot(x,y), g = Math.min(2.53,r*1.48);
          a.vm = r>.11 ? x/r*g : 0;
          a.vo = r>.11 ? y/r*g : 0;
          for (const b of sheep) {
            if (a === b) continue;
            const u = a.m-b.m, v = a.o-b.o, d = Math.hypot(u,v);
            if (d<1.54 && d>.001) {
              const avoid = ((1.54-d)*2.8+Math.max(0,1.1-d)*5)/d;
              a.vm += u*avoid;
              a.vo += v*avoid;
            }
          }
          const pace = Math.max(1,Math.hypot(a.vm,a.vo)/3.4);
          a.m += a.vm*dt/pace;
          a.o += a.vo*dt/pace;
        }
        settle(a);
        const dx = a.x-a.previousX, dy = a.y-a.previousY;
        const travelled = Math.hypot(dx,dy), speed = dt > 0 ? travelled/dt : 0;
        a.gait += (speed-a.gait)*Math.min(1,dt*9);
        if (speed>.08) a.cycle += travelled / (a.size*strideLength(false,a.gait/a.size));
        if (speed>.16) {
          const rate = Math.min(6,2.1+speed);
          a.angle += clamp(wrap(Math.atan2(dx,dy)-a.angle),-dt*rate,dt*rate);
        }
        const attention = a.home ? 0 : Math.max(a.fear,1-Math.hypot(a.x-car.x,a.y-car.y)/32);
        a.watch += (attention-a.watch)*Math.min(1,dt*4);
        const look = wrap(a.angle-Math.atan2(car.x-a.x,car.y-a.y));
        a.look += (clamp(look,-.72,.72)*attention-a.look)*Math.min(1,dt*5);
        const feeding = a.gait<.43 && attention<.34 && Math.sin(a.time*.63+a.phase)<.49;
        a.graze += clamp(Number(feeding)-a.graze,-dt*3.6,dt*.97);
        if (!a.home) {
          const x = a.x, y = a.y;
          const hit = clearVehicle(a,car,car.last,w.land.height);
          if (a.x!==x || a.y!==y) {
            const q = scene.q;
            a.o += (a.x-x)*q.uy-(a.y-y)*q.ux;
            a.m += (a.x-x)*q.ux+(a.y-y)*q.uy;
            a.vo = Math.sign(a.o-me.lane || 1)*5.8;
          }
          if (hit && s.phase!=='after' && v>1.5) s.hit++;
        }
      }
      s.warn = Math.max(0, s.warn - dt);
      if (live.length && s.phase !== 'after') {
        if (s.seen) giveWay(around, me.m, mid);
        for (const a of live) for (const dir of [1, -1]) if (Math.abs(a.o) < half + 0.5) hold(around, a.m, dir, 1, 0, a.o);
      }
      if (s.phase === 'go') {
        const all = s.home === n;
        if (s.hit || all || s.t > t.time || me.m > gate.m + 130 || me.off > 110) {
          const key = s.hit ? 'hit' : all ? 'win' : s.home ? 'lose' : 'left';
          s.result = { success: all && !s.hit, key, fill: { n: s.home }, title: s.hit ? '羊散了' : all ? '羊归圈了' : s.home ? '到家 ' + s.home + ' 只' : '羊还在路上', score: all ? +Math.max(0.05, 1 - s.t / t.time).toFixed(2) : 0, data: { home: s.home, of: n, seconds: +s.t.toFixed(1), scares: s.scares || 0 }, pay: s.hit ? 0 : all ? (s.scares ? 1 : 1.15) : 0.5 * (s.home / n) };
          s.phase = 'after';
          s.after = 0;
        }
      } else if (s.hit && s.phase === 'wait') s.phase = 'ignored';
      if (s.phase !== 'wait' && s.phase !== 'go') leaving(w, s, [{ x: gate.x, y: gate.y }], dt, 420);
    },
  };
  const seat = coursePoint(way, gate.m);
  gate.road = seat.half;
  sheep.forEach(settle);
  return scene;
}
/** 圈放在路边的平草地上，门朝路。 */
function fold(w, way, m, side, R) {
  const q = coursePoint(way, m), off = side * (q.half + 3.2 + R), x = q.x + q.uy * off, y = q.y - q.ux * off, land = w.land;
  if (![5, 6, 7].includes(land.type(x, y))) return null;
  const road = land.height(q.x, q.y), own = way.parts[q.index].s.edge;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 2 * Math.PI, px = x + Math.cos(a) * (R + 0.8), py = y + Math.sin(a) * (R + 0.8), h = land.height(px, py);
    if (land.blocked(px, py)) return null;
    const hit = w.roads.nearest(px, py, 14);
    if (hit && (hit.s.edge !== own ? hit.d < hit.s.half + 3 : hit.d < hit.s.half + 1)) return null;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  if (hi - lo > 1.9 || Math.abs((hi + lo) / 2 - road) > 2.2) return null;
  const seats = [];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, r = R * 0.72 * Math.sqrt((i + 0.5) / 16);
    seats.push([m + Math.cos(a) * r, off + Math.sin(a) * r]);
  }
  seats.sort((a,b) => (b[1]-a[1])*side);
  return { m, side, R, x, y, ux: q.uy * side, uy: -q.ux * side, seats, off };
}

// ===== 跟车看热闹 =====
// 路过附近不等于发现。领路车要能停靠，玩家跟在后面约两三辆车的位置也要在实际发现圈里。
function outing(w, way, first, size) {
  const lead = coursePoint(way, first), choices = [];
  const lo = first + 1100, hi = Math.min(way.length - 90, first + 3100);
  for (const site of w.sites) {
    if (site.kind === 'relic' || site.far || !site.rings || !site.name_zh || site.name_zh.length > 11) continue;
    const rings = site.rings.filter(([x, y]) => Math.hypot(x - lead.x, y - lead.y) < 3400);
    if (!rings.length) continue;
    const seen = w.seen?.(site.id) ? 1000 : 0;
    for (let m = lo; m <= hi; m += 12) {
      const q = coursePoint(way, m - 14);
      let d = Infinity;
      for (const [x, y] of rings) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
      if (d < site.reach - 18) choices.push({ site, m, score: seen + d });
    }
  }
  choices.sort((a, b) => a.score - b.score);
  for (const { site, m } of choices) {
    const spot = shoulder(way, m, 1, size, w.land);
    if (spot && plain(way, first, m)) return { site, spot };
  }
}
export function follow(w, way, rare) {
  const t = T.follow, first = clearSpot(w, way, t.from + w.rnd() * 120, rare ? 70 : 45);
  if (first === null || !plain(way, 300, first + t.run[0], rough)) return null;
  const old = ['coupe', 'awd', 'camper', 'open', 'giulia', 'stratos', 'delta', 's14', 'rx7', 'p959', 'testa'];
  const model = w.host ? driveOf(w.host, 'C') : another(w, old), size = sizeOf(model);
  const trip = !rare && outing(w, way, first, size), site = trip?.site || null;
  let spot = trip?.spot || null, spaces = null;
  const actors = [], tints = [0xa8260c, 0x2f6496, 0xe4c178, 0x39736e, 0xe6dacf];
  const paint = pick(w, tints), spacing = 8.6;
  const rest = old.filter((id) => id !== model);
  const crew = [pick(w, rest)];
  crew.push(pick(w, rest.filter((id) => id !== crew[0])));
  if (!site) for (let m = first + t.run[0]; m < Math.min(way.length - 160, first + t.run[1]) && !spot; m += 30) {
    const row = [model, ...crew].map((id, i) => shoulder(way, m + i * spacing, 1, sizeOf(id), w.land));
    if (row.every(Boolean)) { spaces = row; spot = row[0]; }
  }
  if (!spot || !plain(way, first, spot.m)) return null;
  const lead = vehicle(model, paint, way, first, 1.4, t.cruise);
  lead.side = null;
  actors.push(lead);
  if (!site) crew.forEach((id, i) => {
    const b = vehicle(id, tints[(tints.indexOf(lead.tint) + 1 + i) % 5], way, rare ? first + (i + 1) * 24 : spaces[i + 1].m, rare ? 1.4 : spaces[i + 1].off, rare ? t.cruise : 0);
    b.side = rare ? null : spaces[i + 1].off;
    b.parked = !rare;
    actors.push(b);
  });
  actors.forEach((a) => pose(a, way));
  const s = { phase: 'cruise', t: 0, near: 0, far: 0, talk: 0, quiet: 0, fast: 0, slow: 0, past: 0, sum: 0, n: 0 };
  const chat = (key, wait = 7) => {
    if (s.quiet > 0) return false;
    s.quiet = wait;
    w.say('follow', key, {}, 3);
    return true;
  };
  const scene = {
    kind: 'follow', way, s, actors, who: w.who, site, spot,
    chip() {
      if (s.phase !== 'go') return null;
      if (s.stopped) return { name: site?.kind === 'hotspring' ? '野温泉' : site ? '观景点' : '老车聚会',
        value: site && !arrived(site, w.car().x, w.car().y) ? '再靠近些' : site?.kind === 'hotspring' && !w.seen?.(site.id) ? '停稳两秒' : '停过来', k: 1 };
      if (s.remaining < 160) return { name: '前方停车', value: s.remaining, unit: '米', k: clamp(1 - s.remaining / 160, 0, 1) };
      return { name: '跟着' + scene.who, value: Math.max(0, Math.round(s.gap)), unit: '米', k: clamp(1 - s.gap / t.lost, 0, 1), bad: s.gap > t.lost * 0.72 };
    },
    step(dt, me) {
      s.t += dt;
      s.quiet = Math.max(0, s.quiet - dt);
      const around = others(way, w.list(), scene.around ||= []), v = Math.abs(w.car().speed), togo = spot.m - lead.meters;
      // 三台一起走的时候，跟在最后一台后面就行。
      const tail = actors.reduce((a, b) => (!b.parked && b.meters < a.meters ? b : a), lead), gap = tail.meters - me.m;
      s.gap = gap;
      s.remaining = Math.max(0, spot.m - me.m);
      let want = t.cruise;
      if (s.phase === 'cruise' || s.phase === 'hail') {
        if (s.phase === 'cruise' && gap < 135 && me.off < 25) {
          s.phase = 'hail';
          s.t = 0;
          tail.flash = lead.flash = 1.6;
          w.say('follow', rare ? 'rare' : 'hail', {}, 4.5);
        }
        if (s.phase === 'hail') {
          s.near = gap > 3 && gap < t.near && me.off < 14 && v > 6 ? s.near + dt : Math.max(0, s.near - dt);
          if (s.near > 3.5) {
            s.phase = 'go';
            s.engaged = true;
            s.t = 0;
            s.from = lead.meters;
            s.quiet = 0;
            chat('go', 7);
          } else if (gap < -40 || gap > 330 || s.t > 60 || me.off > 45) s.phase = 'ignored';
        }
        // 还没人跟上，快到地方就算了。
        if (togo < 500 && s.phase !== 'go') s.phase = 'ignored';
      }
      if (s.phase === 'go') {
        const k = (lead.meters - s.from) / Math.max(1, spot.m - s.from);
        s.sum += Math.max(0, gap) * dt;
        s.n += dt;
        want = t.pace;
        if (k > 0.3 && k < 0.7 && togo > 430) {
          want = t.fast;
          if (!s.fast) s.fast = +chat('fast');
        } else if (togo < 420) {
          want = 12;
          if (!s.slow) s.slow = +chat('slow', 5);
        } else if ((!s.talk && k > 0.12) || (s.talk === 1 && k > 0.7)) s.talk += +chat('talk');
        s.far = gap > t.lost && !s.stopped ? s.far + dt : 0;
        if (s.far > 0) {
          // 离得越远等得越实在，免得玩家被车流挡住就跟丢。
          want = gap > t.lost + 60 ? 2.5 : 6;
          lead.hazard = 1;
          if (s.far > 2) chat('lost', 22);
        } else lead.hazard = 0;
        if (gap < -28 && !s.past && !s.stopped) s.past = +chat('past');
        if (togo < 1.5 && lead.speed < 0.3) {
          if (!s.stopped) {
            s.stopped = true;
            s.wait = 0;
            lead.parked = true;
          }
          s.wait += dt;
          lead.hazard = s.wait < 14 ? 1 : 0;
          // 新温泉的跟车奖励和发现条件一致，避免玩家领钱开走却没有打卡。
          const soak = site?.kind === 'hotspring' && !w.seen?.(site.id);
          s.still = away(w, lead.x, lead.y) < 48 && v < (soak ? 0.12 : 2) && (!site || arrived(site, w.car().x, w.car().y)) ? (s.still || 0) + dt : 0;
          if (s.still > (soak ? 2.12 : 0.7)) {
            const mean = s.sum / Math.max(1, s.n);
            s.result = { success: true, key: site ? 'site' : 'meet', fill: { name: site?.name_zh }, title: site ? '带到地方了' : rare ? '车队到齐了' : '老车聚会', score: +clamp(1 - mean / 160, 0.05, 1).toFixed(2), data: { site: site?.id || null, gap: Math.round(mean) }, pay: 1 };
          }
        }
        if (!s.result && (s.far > 45 || me.off > 200 || gap < -260 || (s.stopped && (s.wait > 75 || away(w, lead.x, lead.y) > 320)))) s.result = { success: false, key: 'left', title: '没跟到底', score: 0, data: {}, pay: 0 };
        if (s.result) {
          s.phase = 'after';
          s.after = 0;
        }
      }
      if (s.phase === 'after' || s.phase === 'ignored') {
        want = part(gap, me);
        if (s.after > 4) lead.hazard = 0;
        leaving(w, s, actors, dt, 650);
      }
      if (s.phase === 'hail' || s.phase === 'go') giveWay(around, me.m, tail.meters - 6);
      for (const [i, a] of actors.entries()) {
        if (a.parked) continue;
        const seat = spaces?.[i] || spot, left = seat.m - a.meters, on = s.phase !== 'ignored';
        a.pull = 2.6;
        a.want = want;
        if (rare && i) a.want = Math.min(want + 1, want + (actors[0].meters + i * 24 - a.meters) * 0.3);
        if (on && left < 260) a.want = Math.min(a.want, Math.sqrt(Math.max(0, 2 * 1.7 * (left - 0.4))));
        a.side = on && left < 52 ? seat.off : null;
        if (on && left < 0.9) {
          a.want = a.speed = 0;
          a.parked = i > 0;
          a.yaw = 0;
        }
        drive(a, way, dt, around, me, 5.2);
        hold(around, a.meters, 1, sizeOf(a.model).length, a.speed, a.lane);
      }
      if (lead.meters > way.length - 6) s.gone = true;
    },
  };
  return scene;
}

// ===== 追光 =====
export function light(w, way, rare) {
  const t = T.light, night = w.sky.night, sun = w.env.u.sun.value;
  let best = null;
  for (let m = t.at[0]; m < Math.min(t.at[1], way.length - 260); m += 90) {
    const q = coursePoint(way, m), s = way.parts[q.index].s;
    if (s.edge.attr[5] || s.edge.street || w.land.blocked(q.x + q.uy * 9, q.y - q.ux * 9)) continue;
    // 越开阔越好：夜里看的方向上山不能高，白天太阳不能被山挡着。
    const flat = Math.hypot(sun.x, sun.z), high = night ? w.land.horizon(q.x, q.y, q.ux, q.uy) : Math.max(0, w.land.horizon(q.x, q.y, sun.x / flat, -sun.z / flat) - sun.y / flat + 0.03) * 4;
    const score = high + (shoulder(way, m, 1, sizeOf('C'), w.land) ? 0 : 0.06);
    if (!best || score < best.score) best = { m, q: { ...q }, score };
  }
  if (!best || best.score > 0.2) return null;
  const { m, q } = best, from = coursePoint(way, 0), dx = q.x - from.x, dy = q.y - from.y, len = Math.hypot(dx, dy), bend = (w.rnd() - 0.5) * 0.5;
  const ux = (dx * Math.cos(bend) + dy * Math.sin(bend)) / len, uy = (dy * Math.cos(bend) - dx * Math.sin(bend)) / len;
  const s = { phase: 'far', t: 0, glow: 0, bloom: 0, still: 0, stay: 0, limit: m / t.pace + t.spare, clear: 0 };
  const scene = {
    kind: 'light', way, s, actors: [], who: w.who, rare, night, look: rare ? (night ? 'red' : 'bow') : '',
    // 极光挂在目的地再往前四公里多；光柱就落在路边。
    at: night ? { x: q.x + ux * 4300, y: q.y + uy * 4300, ux, uy } : { x: q.x + q.uy * 26, y: q.y - q.ux * 26, ux, uy },
    spot: { x: q.x, y: q.y, m },
    chip: () => (s.result || !s.seen || s.phase === 'gone' ? null : s.inside ? { name: '就是这儿', value: '停下看看', k: s.glow } : { name: night ? '极光' : '天窗', value: Math.max(0, m - s.at), unit: '米', k: s.glow, bad: s.t > s.limit * 0.8 }),
    step(dt, me) {
      const v = Math.abs(w.car().speed), d = away(w, q.x, q.y);
      s.t += dt;
      s.at = me.m;
      if (s.phase === 'far') {
        s.glow = Math.min(1, s.glow + dt / 7) * (s.t > s.limit ? Math.max(0, 1 - (s.t - s.limit) / 14) : 1);
        if (!s.seen && s.t > 5) {
          s.seen = true;
          w.note(night ? '天边亮了' : rare ? '太阳雨' : '云开了一道口子', 'light', night ? (rare ? 'red' : 'aurora') : rare ? 'bow' : 'sun');
        }
        if (d < t.zone && s.glow > 0.12) {
          s.inside = s.engaged = true;
          s.limit = Math.max(s.limit, s.t + 25);
        }
        s.clear += ((night ? 0 : smooth(480, 140, d)) - s.clear) * Math.min(1, dt * 1.6);
        s.still = s.inside && d < t.zone + 60 && v < 1.2 ? s.still + dt : 0;
        if (s.still > 0.7) {
          s.phase = 'watch';
          w.chime('gate');
        } else if (s.inside && d > t.zone + 260) end(false, 'pass', '一晃而过');
        else if (s.glow < 0.05 && s.t > s.limit) {
          // 快到了才说一句，离得还远就悄悄散了。
          if (m - me.m < 900 && me.off < 40) w.note('光散了', 'light', 'lose');
          s.phase = 'gone';
        } else if (me.off > 700 || me.m > m + 700) s.phase = 'gone';
      }
      if (s.phase === 'watch') {
        s.bloom = Math.min(1, s.bloom + dt / 3.5);
        s.stay += dt;
        s.clear += ((night ? 0 : 1) - s.clear) * Math.min(1, dt);
        if (!s.result && s.stay > t.stay) end(true, night ? 'night' : rare ? 'rainbow' : 'day', night ? (rare ? '红极光' : '赶上极光了') : rare ? '看见彩虹了' : '赶上天窗了');
        else if (!s.result && d > t.zone + 200) end(false, 'pass', '一晃而过');
        if (s.stay > 50 || d > t.zone + 330) s.phase = 'gone';
      }
      if (s.phase === 'gone') {
        s.glow = Math.max(0, s.glow - dt / 9);
        s.bloom = Math.max(0, s.bloom - dt / 9);
        s.clear = Math.max(0, s.clear - dt / 9);
        if (!s.glow && !s.bloom && !s.clear) s.gone = true;
      }
      function end(ok, key, title) {
        s.result = { success: ok, key, title, score: ok ? +clamp(1 - s.t / (s.limit * 1.6), 0.05, 1).toFixed(2) : 0, data: { night, look: scene.look, seconds: +s.t.toFixed(1) }, pay: ok ? 1 : 0.2 };
        if (!ok) s.phase = 'gone';
      }
    },
    sky(u, mix) {
      if (night) {
        // 天边那道亮起来时头顶先暗一点，停下看的时候整片天一起亮。
        u.curtain.value = rare ? u.curtain.value * (1 - 0.8 * s.glow) : u.curtain.value * (1 - 0.62 * s.glow * (1 - s.bloom)) + s.bloom * 0.95;
        return;
      }
      if (s.clear > 0.001) mix({ cloud: rare ? 0.56 : 0.52, rain: 0, mist: 0.00005, flakes: 0 }, s.clear);
    },
  };
  return scene;
}

// ===== 风墙 =====
export function front(w, way, rare) {
  const t = T.front, snow = w.sky.season === 'winter', from = coursePoint(way, 0), ahead = coursePoint(way, Math.min(way.length, 1800));
  let dx = from.x - ahead.x, dy = from.y - ahead.y;
  const n = Math.hypot(dx, dy);
  if (n < 900 || way.length < 3400 || !plain(way, 0, 3400, (q) => q.edge.attr[5] || q.edge.street)) return null;
  dx /= n;
  dy /= n;
  const thick = rare ? t.tall : t.thick, wide = 3400;
  const s = { phase: 'come', t: 0, at: -t.away, rise: 0, dense: 0, moved: 0, inside: 0, push: 0 };
  const side = w.rnd() < 0.5 ? -1 : 1;
  const scene = {
    kind: 'front', way, s, actors: [], who: w.who, rare, snow, ox: from.x, oy: from.y, ux: dx, uy: dy, thick, wide,
    chip: () => (s.phase === 'in' ? { name: snow ? '暴雪' : '风沙', value: Math.round(clamp(s.left, 0, thick)), unit: '米', k: clamp(1 - s.left / thick, 0, 1) } : null),
    step(dt) {
      const car = w.car(), x = car.x - from.x, y = car.y - from.y, a = x * dx + y * dy, across = x * dy - y * dx, v = Math.abs(car.speed);
      s.t += dt;
      s.at += t.speed * dt;
      s.rise = Math.min(1, s.rise + dt / 11);
      const deep = Math.min(s.at - a, a - (s.at - thick)), cover = 1 - smooth(wide * 0.36, wide * 0.5, Math.abs(across));
      s.dense = car.hit?.s.edge.attr[5] ? 0 : smooth(-40, t.soft, deep) * cover;
      s.left = a - (s.at - thick);
      if (!s.seen && s.t > 5) {
        s.seen = true;
        w.note(snow ? '暴雪压过来了' : '前面起沙了', 'front', rare ? 'tall' : snow ? 'snow' : 'sand');
      }
      if (s.phase === 'come' && s.dense > 0.5) {
        s.phase = 'in';
        s.engaged = true;
        s.t = 0;
        s.a0 = a;
        w.note(snow ? '进雪墙了' : '进沙墙了', 'front', 'in');
      }
      if (s.dense > 0) {
        // 侧风一阵一阵推车：停着不推，越快越明显。
        const wave = 0.5 + 0.5 * Math.sin(s.t * 0.9) * Math.sin(s.t * 0.37 + 1);
        s.push = side * t.gust * s.dense * wave * Math.min(1, v / 14);
        car.vx += Math.cos(car.heading) * s.push * dt;
        car.vy -= Math.sin(car.heading) * s.push * dt;
      }
      if (s.phase === 'in') {
        s.inside += dt;
        s.moved = Math.max(s.moved, s.a0 - a);
        if (a < s.at - thick) {
          const ran = s.moved > thick * 0.45;
          s.result = { success: ran, key: ran ? 'win' : 'wait', title: ran ? '冲出来了' : '风过去了', score: ran ? +clamp(1 - s.inside / 80, 0.05, 1).toFixed(2) : 0, data: { snow, seconds: +s.inside.toFixed(1) }, pay: ran ? 1 : 0.45 };
          s.phase = 'after';
          s.after = 0;
        } else if (a > s.at + 200 || cover < 0.1) {
          s.phase = 'ignored';
          s.after = 0;
        }
      }
      if (s.phase === 'come' && (a - s.at < -thick - 300 || Math.abs(across) > wide * 0.8 || s.t > 260)) s.phase = 'ignored';
      if (s.phase === 'after' || s.phase === 'ignored') {
        s.after = (s.after || 0) + dt;
        s.fade = clamp(1 - (s.after - (s.phase === 'after' ? 45 : 0)) / 12, 0, 1);
        if (!s.fade) s.gone = true;
      } else s.fade = 1;
    },
    sky(u, mix) {
      const k = s.dense * s.fade;
      if (k < 0.001) return;
      mix(snow ? { cloud: 0.94, mist: rare ? 0.0105 : 0.0085, wind: 1, flakes: 1 } : { cloud: 0.74, mist: rare ? 0.0145 : 0.0115, wind: 1, sand: 1, rain: 0 }, k);
    },
  };
  return scene;
}
// 进区路快到镇上，窄路不方便停靠。听见电台后减速就接下路测，开过去不追问。
export function radio(w, way) {
  const t = T.radio, s = { phase: 'wait', t: 0, slow: 0, over: 0, left: t.run };
  return {
    kind: 'radio', way, s, actors: [],
    chip: () => s.phase === 'go' ? { name: '路测', value: '≤' + t.limit, unit: 'km/h', side: s.left, k: 1 - s.left / t.run, bad: s.over > 0 } : null,
    step(dt, me) {
      s.t += dt;
      const car = w.car(), slow = Math.round(me.v * 3.6) <= t.limit, on = car.hit && me.off < 8;
      if (s.phase === 'wait') {
        if (!s.seen) {
          s.seen = true;
          w.note('营地电台', 'radio', 'sample', 5);
        }
        s.slow = on && slow && me.v > 2 ? s.slow + dt : 0;
        if (s.slow >= t.hold && me.m >= 30) {
          s.phase = 'go';
          s.engaged = true;
          s.t = 0;
          s.farthest = me.m;
          w.chime('gate');
        } else if (me.m > t.accept || me.off > 40 || s.t > 25) s.phase = 'ignored';
      } else if (s.phase === 'go') {
        // 只采刚开过的新路，掉头反复走、冲出路边和超速都不算。
        s.over = slow && on ? 0 : s.over + dt;
        if (!s.over) s.left = Math.max(0, s.left - Math.max(0, me.m - s.farthest));
        s.farthest = Math.max(me.m, s.farthest);
        const failed = s.over >= t.spare || s.t > t.wait || me.off > 40 || s.farthest - me.m > 60 || car.impact > 0.25;
        if (failed || !s.left) {
          s.phase = 'after';
          s.result = { success: !failed, key: failed ? 'miss' : 'done', title: failed ? '路测中断' : '路况已上传',
            data: { meters: Math.round(t.run - s.left), seconds: +s.t.toFixed(1) }, score: failed ? 0 : 1, pay: failed ? 0 : 1 };
        }
      } else s.gone = true;
    },
  };
}

export const scenes = { dash, help, herd, follow, light, front, radio };

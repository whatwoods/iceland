// 路遇：自由驾驶时路上突发的小事。这里管什么时候来、来哪一种、收场和发奖；
// 每种怎么玩在 roam-scenes.js，路和车在 roam-road.js，话在 roam-text.js，画面在 roam-world.js。
// 存档 p.roam：wait 还要开多久才来下一次（秒，只在路上走才减）；n 做过几次；last 上一种；dry 多久没出罕见的；
// kinds[种类]：{ met 碰上, done 做成, best 最好 }；said[哪种话] 说到第几句；first 头一回讲过没有。
import { buildingHit, nearBuildings, rail } from '../world/objects.js';
import { rivalStrength } from '../drive/parts.js';
import { SPECS } from '../drive/specs.js';
import { tell } from './bus.js';
import { byId } from './career.js';
import { classPay, HARD_PAY, reward, share } from './progress.js';
import { coursePoint } from './course.js';
import { follow as track } from '../world/navigation.js';
import { spaced } from './prizes.js';
import { bump, sizeOf, wayAhead } from './roam-road.js';
import { scenes } from './roam-scenes.js';
import { trailGuide } from './trails.js';
import { firstTime } from './guide.js';
import { fill, hosts, kinds, lines, people } from './roam-text.js';

// ===== 数字都在这里 =====
/** 秒：开营后头一回、两次之间最短最长、比赛传送之后先清静多久。 */
export const EVERY = { first: 150, min: 330, max: 570, rest: 60, after: 25 };
/** 进区路十来分钟没有别的事，来得勤：上路多久来第一件、一件收场后隔多久、离营地多近就不来了（米）、奖金打几折（一条路三四件，全额会盖过比赛）。 */
export const TOUR = {
  first: 20, gap: 20, clear: 1500, pay: 0.4,
  // 路测只在快到营地、开了一分多钟没遇上事时来。高速驶过不打扰。
  radioAt: 2400, radioWait: 65, radioSpeed: 80 / 3.6,
};
/** 约二十次一回罕见的；连着三十次没有就一定给。 */
export const RARE = { p: 1 / 20, sure: 30, pay: 2 };
/** 奖励按“份”算（一份是一场 D 级金牌，约三分钟）。车级高的多给，比赛事涨得慢。 */
export const PAY = { dash: 0.5, help: 0.5, herd: 0.55, follow: 0.42, light: 0.42, front: 0.45, radio: 0.15 };
export const payOf = (kind, k, grade, rare) => {
  const units = PAY[kind] * k * classPay[grade] ** 0.5 * (rare ? RARE.pay : 1), [money, xp] = share();
  return [Math.round((money * units) / 100) * 100, Math.round(xp * units)];
};
// 一分钟只有两条提示：来了和结果一定要说，托你带什么次之，路上的闲话有空才说。
const weight = { sample: 3, hail: 3, rare: 3, seen: 3, sun: 3, bow: 3, aurora: 3, red: 3, sand: 3, snow: 3, tall: 3, lose: 3, cake: 2, eggs: 2, soup: 2, word: 2 };
const said = (key) => ({ rank: weight[key] || 1, life: weight[key] === 3 ? 12 : weight[key] ? 6 : 3, key: 'roam', scene: true });
const how = '跟上、停下就算答应，不理就过去了';
const ease = { easy: 0.9, normal: 0.98, hard: 1.05 };

/** 这会儿能来哪几种，返回 [种类, 份量]。c：季节、天气、天亮不亮（0–1）、太阳高度、极光、天气区。 */
export function fitting(c) {
  const dry = ['clear', 'cloudy', 'wind'].includes(c.weather), out = [];
  if (!['fog', 'sandstorm', 'snow'].includes(c.weather)) out.push(['dash', 3]);
  if (!['fog', 'sandstorm'].includes(c.weather)) out.push(['help', 3]);
  // 秋天赶羊归圈是正日子，夏天偶尔有跑出来的。
  if (dry && c.day > 0.6 && (c.season === 'autumn' || c.season === 'summer')) out.push(['herd', c.season === 'autumn' ? 4 : 2]);
  if (dry && c.day > 0.4 && c.season !== 'winter') out.push(['follow', 2.5]);
  if (c.season === 'winter' ? c.curtain > 0.35 : ['cloudy', 'rain'].includes(c.weather) && c.sun > 0.13 && c.sun < 0.78 && c.cloud > 0.7) out.push(['light', 3]);
  // 冬天是暴雪，别的季节是南岸和高地的沙；天黑了看不见它过来，不来。
  if (c.season === 'winter' ? c.weather !== 'fog' && c.day > 0.35 && c.curtain < 0.05 : dry && c.day > 0.5 && ['Suðurland', 'Suðausturland', 'Hálendið'].includes(c.zone)) out.push(['front', 2.5]);
  return out;
}

export function openRoam(p) {
  const r = p.roam || (p.roam = {});
  if (!Number.isFinite(r.wait)) r.wait = EVERY.first;
  r.n = r.n || 0;
  r.dry = r.dry || 0;
  r.kinds = r.kinds || {};
  r.said = r.said || {};
  return r;
}
/** 护照“旅途”里的一行：[名字, 做成几次, 罕见]。一次都没碰上过返回空。 */
export function roamLog(p) {
  const r = p.roam?.kinds;
  if (!r) return null;
  // 开营后不能重跑进区路。路测做成才列为额外记录，错过邀请和老档都不会留下无法补齐的空格。
  const list = Object.entries(kinds).filter(([id]) => id !== 'radio' || r[id]?.done);
  if (!list.some(([id]) => r[id]?.met)) return null;
  return list.map(([id, k]) => ({ id, name: r[id]?.met ? k.name : '？', done: r[id]?.done || 0, verb: k.done, rare: r[id]?.rare || 0 }));
}

/**
 * api：chip（小条）、roads、ground、env、car()、settings()、traffic()、route()、setNav、chime、rock、staged()、save、say(标题, 一句, 秒)、
 * sites、camps、progress()、tour() 是不是正在进区路上、rnd（测试用）。
 */
export function roam(api) {
  const { roads, ground, env } = api, rnd = api.rnd || Math.random, chip = api.chip;
  let scene = null, rest = EVERY.rest, retry = 0, last = null, carId = '', mine = null, tape = [], clock = 0, tapeAt = 0, crowded = false, skip = [], book = null, touring = false, soon = 0, over = false;
  // 只记本次游戏里真正摆出的角色。没找到路肩的尝试不算见过，换档时清空。
  let quiet = 0, heard = false, recent = {};
  const trail = trailGuide(api), touch = { nearest: {} };
  const land = {
    roads,
    height: (x, y) => ground.contact(x, y, Infinity, touch).h,
    type: (x, y) => ground.geo.type(x, y),
    rail: (s, t, side) => rail(ground, s, t, side),
    blocked: (x, y) => !!(api.rock(x, y) || ground.geo.waterDepth(x, y) > 0 || ground.geo.type(x, y) < 2 || buildingHit(x, y, nearBuildings(x, y))),
    /** 往一个方向看，山有多高（斜率）。 */
    horizon(x, y, ux, uy) {
      const h = ground.geo.base(x, y) + 2;
      let up = 0;
      for (const d of [120, 260, 500, 900, 1600, 2600, 4000]) up = Math.max(up, (ground.geo.base(x + ux * d, y + uy * d) - h) / d);
      return up;
    },
  };
  const region = (x, y) => api.camps.reduce((a, c) => (!a || Math.hypot(c.start[0] - x, c.start[1] - y) < Math.hypot(a.start[0] - x, a.start[1] - y) ? c : a), null)?.id;
  const sky = () => {
    const now = env.read(), u = env.u;
    return { season: now.season, weather: now.weather, zone: now.region, day: u.daylight.value, sun: u.sun.value.y, cloud: u.cloud.value, curtain: u.curtain.value, night: now.season === 'winter' && u.curtain.value > 0.35 };
  };
  /** 挑一句：当地人有自己的说法就用，轮着来。返回 [话, 是不是当地人说的]。 */
  function line(w, kind, key, data = {}) {
    const own = w.host && hosts[w.host]?.[kind]?.[key], list = own || lines[kind][key], r = openRoam(api.progress()), id = (own ? w.host : '') + kind + key;
    const i = r.said[id] ?? Math.floor(rnd() * list.length);
    r.said[id] = (i + 1) % list.length;
    return [fill(list[i % list.length], data), !!own];
  }
  function stage(kind) {
    const c = api.car(), area = region(c.x, c.y), p = api.progress(), last = recent[kind];
    const host = hosts[area]?.[kind] && rnd() < 0.42 && last?.host !== area ? area : null;
    const pool = last ? people.filter((name) => name !== last.who) : people;
    const who = pool[Math.floor(rnd() * pool.length)], other = people[(people.indexOf(who) + 1 + Math.floor(rnd() * (people.length - 1))) % people.length];
    const power = rivalStrength(c.id, p.setup[c.id]);
    const w = {
      roads, land, env, rnd, region: area, host, last, sky: sky(), sites: api.sites, seen: (id) => p.discoveries.includes(id),
      who: host && (kind === 'dash' || kind === 'follow') ? byId[area].host : who, other,
      tow: area === 'capital' && kind === 'help' && rnd() < 0.7 ? byId.capital.host : null,
      power,
      top: (SPECS[c.id][1] / 3.6) * (power / rivalStrength(c.id, {})) * (ease[api.settings().difficulty] || ease.normal),
      car: api.car, list: api.traffic, chime: api.chime,
      // 主线的提示在排队时，闲聊就不说了。
      say(k, key, data, seconds = 3) {
        if (crowded && ['talk', 'fast', 'slow'].includes(key)) return;
        const [text] = line(w, k, key, data);
        // 头一回碰上，邀请和怎么答应并成一条说。
        if (weight[key] === 3 && firstTime(api.progress(), 'roam')) api.say(w.who + '：' + text, how, seconds + 2, null, said(key));
        else api.say(w.who, text, seconds, null, said(key));
      },
      note(title, k, key, seconds = 4.5) {
        const [text, own] = line(w, k, key);
        const first = k !== 'radio' && weight[key] === 3 && firstTime(api.progress(), 'roam');
        api.say(first ? title + '：' + text : title, first ? how : own ? byId[area].host + '：' + text : text, seconds + (first ? 2 : 0), null, said(key));
      },
      /** 玩家没在导航才借用路面的引导带。 */
      guide(route) {
        if (api.route()) return;
        mine = route;
        api.setNav(route);
      },
    };
    return w;
  }
  const dropGuide = () => {
    if (mine && api.route() === mine) api.setNav(null);
    mine = null;
  };
  function clear() {
    trail.clear();
    if (scene) dropGuide();
    scene = null;
    over = false;
    tape = [];
    chip(null);
  }
  /** 摆一件出来。kind 空就按时候和地方挑；摆不下返回 false。 */
  function raise(kind = null, rare = null) {
    const c = api.car(), p = api.progress(), r = openRoam(p), hit = c.hit || roads.nearest(c.x, c.y, 30);
    if (!hit || (kind === 'radio' && (!touring || heard || Math.abs(c.speed) > TOUR.radioSpeed))) return false;
    if (!kind) {
      let list = fitting(sky()).filter(([k]) => k !== r.last && !skip.includes(k));
      // 头一回给最好懂的。
      if (!r.n && !r.last) list = list.filter(([k]) => k === 'dash' || k === 'help');
      list = list.map(([k, n]) => [k, n / (1 + 0.35 * Math.min(6, r.kinds[k]?.met || 0))]);
      let at = rnd() * list.reduce((s, [, n]) => s + n, 0);
      kind = list.find(([, n]) => (at -= n) < 0)?.[0];
      if (!kind) {
        skip = [];
        return false;
      }
    }
    if (rare === null) rare = !!r.last && (r.dry >= RARE.sure || rnd() < RARE.p);
    if (kind === 'help' || kind === 'radio') rare = false;
    const s = hit.s, dir = Math.sin(c.heading) * s.dx + Math.cos(c.heading) * s.dy >= 0 ? 1 : -1;
    const way = wayAhead(roads, hit, dir, 6400, api.route(), touring), w = stage(kind), made = way.length > 1500 && scenes[kind](w, way, rare);
    if (!made) {
      skip.push(kind);
      return false;
    }
    // 弯绕回来离得太近，会看见它凭空出现。
    if (made.actors.some((a) => Math.hypot(a.x - c.x, a.y - c.y) < 420) || made.pen && Math.hypot(made.pen.x - c.x, made.pen.y - c.y) < 420) {
      skip.push(kind);
      return false;
    }
    clear();
    skip = [];
    scene = Object.assign(made, { w, rare, id: (r.n || 0) + '-' + kind });
    if (kind === 'dash' || kind === 'follow' || kind === 'help') {
      recent[kind] = { who: w.who, host: w.host, model: made.actors[0].model, cargo: made.cargo };
    }
    r.last = kind;
    quiet = 0;
    if (kind === 'radio') heard = true;
    r.wait = EVERY.min + rnd() * (EVERY.max - EVERY.min);
    const k = r.kinds[kind] || (r.kinds[kind] = { met: 0, done: 0, best: 0 });
    k.met++;
    if (rare) r.dry = 0;
    else r.dry++;
    if (rare) k.rare = (k.rare || 0) + 1;
    for (const a of scene.actors) {
      const z = sizeOf(a.model);
      Object.assign(a, { type: 0, width: z.width * 2, length: z.length * 2, electric: a.model === 'ev', h: land.height(a.x, a.y), pitch: 0, roll: 0 });
    }
    tape = [];
    stand();
    return true;
  }
  function finish() {
    const { s, w, kind, rare } = scene, out = s.result, p = api.progress(), r = openRoam(p), k = r.kinds[kind], c = api.car();
    s.paid = true;
    const best = out.success && out.score > (k.best || 0), hard = kind === 'dash' && api.settings().difficulty === 'hard' ? HARD_PAY : 1;
    const [money, xp] = payOf(kind, out.pay * hard * (touring ? TOUR.pay : 1), c.spec.grade, rare && out.success);
    r.n++;
    if (out.success) k.done++;
    if (best) k.best = out.score;
    if (xp) reward(p, money, xp);
    const [text, own] = line(w, kind, out.key, out.fill), alone = kind === 'light' || kind === 'front' || kind === 'radio';
    const who = out.who || (alone ? (own ? byId[w.host].host : '') : w.who);
    api.say(out.title + (money ? '　+' + spaced(money) + ' 克朗' : ''), (who ? who + '：' : '') + text, 4.5, null, { rank: 3, life: 30, key: 'roam', scene: true });
    if (out.success) api.chime('medal', rare ? 3 : 2);
    dropGuide();
    tape = [];
    tell('roam', { p, kind, id: scene.id, region: w.region, success: out.success, best, car: c.id, data: { ...out.data, rare: !!rare, host: !!w.host || (out.who && out.who === w.tow) || false, money, xp } });
    api.save();
  }
  // 车贴着地：四个轮子各取一次高程。
  function stand() {
    for (const a of scene.actors) {
      const z = sizeOf(a.model), fx = a.ux * z.length * 0.6, fy = a.uy * z.length * 0.6, rx = a.uy * z.width * 0.85, ry = -a.ux * z.width * 0.85;
      const at = (f, r) => ground.contact(a.x + fx * f + rx * r, a.y + fy * f + ry * r, a.h, touch).h;
      const fl = at(1, -1), fr = at(1, 1), bl = at(-1, -1), br = at(-1, 1), h = (fl + fr + bl + br) / 4;
      a.h = Math.abs(h - a.h) > 1.5 ? h : a.h + (h - a.h) * 0.5;
      a.pitch = Math.atan2((fl + fr - bl - br) / 2, z.length * 1.2);
      a.roll = Math.atan2((fl + bl - fr - br) / 2, z.width * 1.7);
      a.target = a.want;
    }
  }
  const snap = (s) => ({ t: clock, s: { ...s.s, result: null }, way: [s.way.progress, s.way.index], actors: s.actors.map((a) => ({ ...a })), sheep: s.sheep?.map((a) => ({ ...a })) });
  function restore(f) {
    for (const k of Object.keys(scene.s)) if (!(k in f.s)) delete scene.s[k];
    Object.assign(scene.s, f.s);
    [scene.way.progress, scene.way.index] = f.way;
    f.actors.forEach((a, i) => Object.assign(scene.actors[i], a));
    f.sheep?.forEach((a, i) => Object.assign(scene.sheep[i], a));
  }
  // 换了一份存档：从头来。
  function init(p) {
    book = p;
    recent = {};
    touring = false;
    clear();
    openRoam(p);
    rest = 20;
    last = null;
    carId = '';
  }
  const me = { m: 0, lane: 0, v: 0, off: 0 };
  function locate(c) {
    const way = scene.way;
    me.off = track(way, c.x, c.y);
    me.m = way.progress;
    const q = coursePoint(way, me.m);
    me.lane = (c.x - q.x) * q.uy - (c.y - q.y) * q.ux;
    me.v = Math.abs(c.speed);
  }
  /** 每一步。away 是正在比赛这类时候，路上不来事；busy 是正忙着别的，先不来新的。 */
  function step(dt, away, busy = false) {
    const c = api.car(), p = api.progress();
    crowded = busy;
    if (p !== book) init(p);
    if (away || api.staged()) {
      if (!api.tour?.()) touring = false;
      if (scene) clear();
      else trail.clear();
      rest = EVERY.rest;
      last = null;
      return;
    }
    // 传送、读档、换车：干净收掉，过一会儿再说。
    if ((last && Math.hypot(c.x - last[0], c.y - last[1]) > 120) || (carId && carId !== c.id)) {
      clear();
      rest = EVERY.rest;
    }
    last = [c.x, c.y];
    carId = c.id;
    // 刚上进区路：不用等传送以后那一分钟。
    const tour = !!api.tour?.();
    if (tour && !touring) {
      rest = 0;
      soon = TOUR.first;
      quiet = 0;
      heard = false;
    }
    touring = tour;
    if (tour || scene) trail.clear();
    else trail.step(dt, busy);
    if (scene?.kind === 'radio' && (!tour || !api.route())) clear();
    if (scene) {
      clock += dt;
      locate(c);
      scene.step(dt, me);
      if (scene.s.result && !scene.s.paid) finish();
      for (const a of scene.actors) {
        a.flash = Math.max(0, a.flash - dt);
        bump(c, a);
      }
      stand();
      if (scene.pen) wall(c, scene.pen);
      if (scene.s.gone) return clear();
      if (!scene.s.paid && clock - tapeAt >= 0.1) {
        tapeAt = clock;
        tape.push(snap(scene));
        if (tape.length > 305) tape.shift();
      }
      const was = over;
      over = !!scene.s.paid || scene.s.phase === 'ignored';
      if (over && !was) soon = TOUR.gap;
      if (!scene.s.after && !(touring && over)) return;
    }
    if (p.intro < 5) return;
    const r = openRoam(p), v = Math.abs(c.speed);
    // 主线刚说完话、刚过完挑战：先让开一会儿。
    rest = busy ? Math.max(rest, tour ? 5 : EVERY.after) : Math.max(0, rest - dt);
    if (v < 3 || trail.active) return;
    if (tour && (!scene || over)) quiet += dt;
    r.wait = Math.max(0, r.wait - dt);
    if (!scene || over) soon = Math.max(0, soon - dt);
    // 进区路上不等上一件的车开没影：看不清了就换下一件；动了天色的要等它自己退干净。
    if (scene && !(tour && over && !scene.sky && scene.actors.every((a) => Math.hypot(a.x - c.x, a.y - c.y) > 430))) return;
    if ((tour ? soon : r.wait) || rest || (retry -= dt) > 0) return;
    retry = 1.6;
    const s = c.hit?.s, nav = api.route();
    if (!s || v < 7 || s.edge.attr[5] || busy || (tour && heard)) return;
    // 快到导航的地方不来；掉头开、不在路线上也不来。
    if (nav && (nav.length - nav.progress < (tour ? TOUR.clear : 3600) || !nav.segments.has(s))) return;
    // 街道和窄弯不摆车。只在进区路临近营地、长时间没遇上事时发一次路测邀请。
    if (tour && nav && quiet >= TOUR.radioWait && nav.length - nav.progress < TOUR.radioAt && v <= TOUR.radioSpeed)
      return void raise('radio', false);
    if (!s.edge.street) raise();
  }
  // 羊圈是木栏杆，车开不进去。
  function wall(c, pen) {
    const dx = c.x - pen.x, dy = c.y - pen.y, d = Math.hypot(dx, dy), reach = pen.R + 1.1;
    if (d > reach || d < 0.1) return;
    const nx = dx / d, ny = dy / d, into = c.vx * nx + c.vy * ny;
    c.x += nx * (reach - d);
    c.y += ny * (reach - d);
    if (into < 0) {
      c.vx -= 1.1 * into * nx;
      c.vy -= 1.1 * into * ny;
      c.impact = Math.max(c.impact, Math.min(1, -into / 9));
    }
  }
  const mix = (to, k) => {
    for (const [key, v] of Object.entries(to)) env.u[key].value += (v - env.u[key].value) * k;
    env.setTime(env.hour());
  };
  return {
    step, raise, clear,
    get scene() { return scene; },
    get engaged() { return !!scene?.s.engaged && !scene.s.result; },
    /** 台上有事、还没结果：别的提示先让一让。 */
    get onstage() { return !!scene && !scene.s.result && scene.s.phase !== 'ignored'; },
    /** 天气每帧算完以后，把路遇的风沙、天光叠上去；不动存着的天气。 */
    sky() { if (scene?.sky) scene.sky(env.u, mix); },
    /** 倒带：back 是倒回了几秒。done 表示从这里接着开。 */
    scrub(back, done = false) {
      if (scene && tape.length && !scene.s.paid) {
        let i = tape.length - 1;
        while (i > 0 && tape[i].t > clock - back) i--;
        restore(tape[i]);
        if (done) {
          clock = tape[i].t;
          tapeAt = clock;
          tape.length = i + 1;
        }
      }
      if (done) { last = null; trail.clear(); }
    },
    draw() {
      // 回首页、放镜头：路上的事当场收掉。
      if ((scene || trail.active) && api.staged()) clear();
      // 主路牌和导航优先，路遇本身的提示顺序不变。
      const hint = trail.chip && !api.route() && !api.sign?.() ? trail.chip : null;
      chip(scene ? scene.chip() : hint);
    },
  };
}

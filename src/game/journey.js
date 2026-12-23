import { relicModels } from './discovery-models.js';
import content from '../generated/events.js';
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import { project } from '../world/projection.js';
import { snapRoad, trip } from '../world/navigation.js';
import { nearBuildings, buildingHit } from '../world/objects.js';
import { cars } from '../drivetrain.js';
import { buildCourse, coursePoint } from './course.js';
import { Race } from './race.js';
import { FARE, dropAt } from './drop.js';
import { Challenges, Combo, challengeNames } from './activities.js';
import { nextBend, target } from '../world/advice.js';
import { SPECS } from '../drive/specs.js';
import { entryGrade, PARTS, rivalStrength } from '../drive/parts.js';
import { fitPart, resetTune, slide, useSet } from './workshop.js';
import { light, listen, readyNodes, perks, raceBonus } from './mastery.js';
import { award, dailyBook, retire, settleRace, dateKey, PHYS } from './progress.js';
import { on, tell } from './bus.js';
import { byId, capitalOf, chart, lockOf, marks, nextGoal, pace, seasonOpen, silver, stamp, stamped, won } from './career.js';
import { spaced } from './prizes.js';
import { arrivalOf } from './trips.js';
import { guide, opened } from './guide.js';
import { aimAt, aimOf, aimRegion, pickAfter, pickMark, ran, suits } from './next.js';
import { arrived, place } from './arrive.js';
import { roamSeason, score, thisWeek, weekOf, weekTick } from './week.js';
import { RoadSurvey } from './road-survey.js';
import { gameUI } from './drive-ui.js';
import { storePostcard } from './album.js';
import { theme } from '../ui/theme.js';
import { ringStep } from './ring.js';
import { certificateCanvas, sendImage } from '../share.js';
import { num } from '../shell/kit.js';
import { bondTag } from '../shell/bond.js';
import { passing, recall, seat } from './locals.js';
import { count as eliteCount, isElite, passed, rows as eliteRows, settle as eliteSettle, taken } from './elite.js';
import { check as checkFeats, featOf, grand, recorder } from './feats.js';
import { featTag } from '../shell/feats.js';
import { habitatCorners } from '../world/woodland.js';

const sites = locations.map((s) => ({
  ...s,
  start: project(s.lat, s.lon),
  view: project(s.camera.lat, s.camera.lon),
}));
const surveyed = content.surveys.length;
const relics = sites.filter((s) => s.kind === 'relic');
const distance = (p, c) => Math.hypot(c.x - p.start[0], c.y - p.start[1]);
/** 米：结算页的下一场比这远，就直接到起跑线。 */
const FAR = 6000;
export function journey(api) {
  const { roads, ground, env } = api;
  for (const s of sites) place(roads, s);
  let raceTime = 0, lastCount = 0;
  let p = api.progress,
    survey,
    challenges,
    combo = new Combo(),
    race = null,
    nearCamp = null,
    busy = false,
    entry = null,
    beacon = null,
    restoreWeather;
  let lastScan = -10,
    seconds = 0,
    photoLock = 0,
    warmId = '',
    warmTime = 0,
    previousKm = 0,
    seenWeek = null,
    roadTimer = 0,
    wet = false,
    looks = 0,
    ahead = null,
    lastRoute = null,
    parked = 0;
  let local = [],
    localChallenges = [],
    cell = '',
    firstNav = false,
    nextAward = 0,
    surfaceCache = new Map();
  const all = [...content.events, ...content.challenges, ...content.camps, ...sites, ...content.surveys];
  // 外壳页面（车库、手记、地图卡片）与驾驶界面共用同一组操作
  const actions = {
    geo: ground.geo,
    events: () => content.events,
    car: api.car,
    progress: () => p,
    camp: () => nearCamp,
    campName: (id) => content.camps.find((c) => c.id === id)?.name,
    start,
    // 回到驾驶画面，场景里的名次大字才会收掉。
    leave() {
      leave();
      api.driveUI();
    },
    go,
    goNext,
    prize: (id) => api.prize(id),
    chime: (...args) => api.chime(...args),
    goal,
    hop,
    passport: () => api.passport(),
    ceremony: () => api.ceremony(race.stamp),
    racing: () => !!race,
    eligible,
    equip,
    fit,
    slide: (id, key, v) => rework(id, () => slide(p, id, key, v)),
    resetTune: (id) => rework(id, () => resetTune(p, id)),
    useSet: (id, name) => rework(id, () => useSet(p, id, name)),
    light(id, node) {
      if (!nearCamp) throw Error('请到营地');
      const lit = light(p, id, node);
      api.save();
      return lit;
    },
    time: env.setTime,
    climate: env.read,
    season(s) {
      if (!seasonOpen(p, s)) throw Error('章数不够');
      env.setSeason(s);
      // 自己选的季节说了算，不再跟本周走。
      Object.assign(thisWeek(p), { own: s, follow: false });
      api.save();
    },
    /** 自由驾驶跟不跟本周的季节。 */
    followWeek(yes) {
      const w = thisWeek(p);
      w.follow = yes;
      w.snow = yes ? w.i : null;
      if (!race) env.setSeason(roamSeason(p) || w.own);
      api.save();
    },
    save: api.save,
    chime: api.chime,
    /** 喷一套独有涂装，不用回营地；不说哪台就是正在开的车。 */
    wear({ color, finish, stripe }, id = api.car().id) {
      const setup = Object.assign(p.setup[id] || (p.setup[id] = {}), { color, finish, stripe, vintage: 0 });
      if (api.car().id === id) api.car().customize(setup);
      api.save();
    },
    /** 把车放到挑战或景点前面一小段路上，车头朝着它。 */
    approach(o) {
      if (race) leave();
      const q = dropAt(roads, o);
      p.ring = null;
      api.setNav(null);
      api.place([q.x, q.y], q.angle);
      api.setNav(q.way);
      api.driveUI();
      api.save();
    },
    /** 能不能直接去，要多少钱：开了营地的区才行，下一步免费，自己另选的收车费。去不了返回 null。 */
    fare(o) {
      if (race || p.intro < 5 || !p.camps.includes(o.region)) return null;
      return goal().target?.id === o.id || perks(p, api.car().id).travel ? 0 : FARE;
    },
    dropIn(o) {
      const cost = actions.fare(o);
      if (cost === null || p.money < cost) return false;
      p.money -= cost;
      if (!stamped(p, o.region)) aimAt(p, o.region, o.id);
      actions.approach(o);
      return true;
    },
    travel(id) {
      const c = content.camps.find((c) => c.id === id);
      if (!c || !p.camps.includes(id) || race) return;
      p.ring = null;
      if (!stamped(p, id)) aimAt(p, id);
      api.place(c.start);
      api.setNav(null);
      api.driveUI();
      api.save();
    },
    certificate() {
      const cert = p.certificate;
      if (!cert) return;
      return sendImage(certificateCanvas(cert).toDataURL('image/jpeg', 0.88));
    },
  };
  const screen = gameUI(actions);
  // 比赛里做成的写在结算页上，不再弹。
  on('week', (e) => race || !opened(p, 'week') || screen.notify('本周 +' + e.points + ' 分', e.name + (e.money ? '　+' + spaced(e.money) + ' 克朗' : ''), 3, null, { rank: 1, life: 90, key: 'week' }));
  // 印记到了半程、攒满，说一声并发小奖。比赛里的留到结算后再说。
  let steps = [];
  const check = (region) => {
    if (!byId[region] || p.intro < 5) return;
    const s = pace(p, region);
    if (s) steps.push(s);
  };
  on('race', (d) => {
    ran(p, d.race.event);
    check(d.race.event.region);
  });
  on('camp', (d) => aimAt(p, d.id));
  on('challenge', (d) => {
    if (aimOf(p)?.id === d.item.id) aimAt(p, d.item.region);
    check(d.item.region);
  });
  on('find', (d) => check(d.item.region));
  on('trip', (d) => check(d.trip.region));
  // 成就：每步记车上的几个数，每秒在自由驾驶时结一次账。
  const woods = new Float32Array(16);
  const feats = recorder({
    car: api.car, season: env.season, hour: env.hour, weather: () => env.read().weather,
    sun: () => env.u.sun.value.y, curtain: () => env.u.curtain.value, rain: () => env.u.rain.value, sand: () => env.u.sand.value, wind: () => env.u.wind.value, flakes: () => env.u.flakes.value,
    view: () => api.settings().camera,
    forest: (x, y) => (habitatCorners(x, y, woods), woods[1] + woods[2] + woods[3] > 0.6),
  });
  const honour = featTag({ progress: () => p, chime: (...args) => api.chime(...args), say: (...args) => screen.notify(...args) });
  const learn = { touring: () => api.touring?.(), talent: () => readyNodes(p, api.car().id).length > 0, score: () => score(thisWeek(p)), next: () => goal().region || 'golden' };
  function saySteps() {
    if (race || api.quiet() || !steps.length) return;
    const s = steps.shift(), r = byId[s.region || s.id];
    screen.notify(s.step === 2 ? '压轴开了　' + eventOf(r.cap).name : r.name + '　印记过半', (s.step === 2 ? r.host + '：' + r.open : '还差 ' + (s.marks.need - s.marks.have) + ' 个') + '　+' + s.money.toLocaleString() + ' 克朗', s.step === 2 ? 5 : 3, null, { rank: s.step === 2 ? 3 : 2 });
  }
  /** 比完当场得的，写进结算页，不留到路上再弹：小成就、印记过半和压轴开了。给称号、涂装的成就照旧隆重说。 */
  function settled(r, area) {
    const s = p.feats, old = new Set(s.wait.map((w) => w.id)), got = checkFeats(p).filter((v) => !old.has(v.f.id) && !grand(v.f, v.tier));
    s.wait = s.wait.filter((w) => !got.some((v) => v.f.id === w.id));
    r.feats = got.length ? { names: got.map((v) => featOf[v.f.id].name), money: got.reduce((n, v) => n + v.money, 0) } : null;
    const at = steps.findIndex((v) => (v.region || v.id) === area);
    if (at >= 0 && r.marks) r.marks.step = steps.splice(at, 1)[0];
  }
  function init(progress) {
    p = progress;
    retire(p, content.events);
    survey = new RoadSurvey(roads, content.collections, p);
    survey.onComplete = (r) => {
      award(p, 'roadBook');
      tell('road', { p, item: r });
      screen.notify('道路收集', r.name, 2, null, { rank: 1 });
    };
    combo.banked = screen.bank;
    combo.broken = screen.broke;
    combo.overtook = (i) => race && !race.ai[i]?.name && screen.overtake(race);
    // 只有一次机会的才说一声，撞什么都不断的车不用每下都报。
    combo.kept = (n) => n >= combo.perks.guard && screen.notify('扛住了', '连段还在', 1.4, null, { rank: 1, life: 3 });
    challenges = new Challenges(p, screen.notify);
    dailyBook(p);
    feats.enter(p);
    previousKm = api.car().km;
    race = null;
    api.raceMix(false);
    nearCamp = null;
    firstNav = false;
    cell = '';
    combo.reset();
    if (restoreWeather) {
      restoreWeather();
      restoreWeather = null;
    }
    if (p.climate) {
      env.setSeason(p.climate.season);
      env.setTime(p.climate.hour);
    }
    seenWeek = null;
    freshSeason();
  }
  // 换周后第一次停下来（开机、回首页）才换季，不在开车时突然变。
  function freshSeason() {
    const s = roamSeason(p), key = thisWeek(p).i + (s || '');
    if (race || key === seenWeek) return;
    seenWeek = key;
    const want = s || (thisWeek(p).follow && p.intro >= 5 ? thisWeek(p).own : null);
    if (want && env.season() !== want) env.setSeason(want);
  }
  function eligible(e) {
    if (!e.intro && !e.elite && !p.camps.includes(e.region)) return '营地尚未开张';
    const shut = lockOf(p, e);
    if (shut) return shut;
    if ('DCBAS'.indexOf(entryGrade(api.car().id, p.setup[api.car().id])) < 'DCBAS'.indexOf(e.class)) return e.class + ' 级以上';
    return '';
  }
  /** show：先放赛前镜头和赛事页，按出发才倒数。plan：本周活动定的天气季节，重来时沿用。 */
  function start(e, direct = false, again = false, show = false, plan = null) {
    if (typeof e === 'string') e = content.events.find((v) => v.id === e);
    if (!e || (!direct && eligible(e))) return false;
    if (again && race?.event === e) plan = race.plan;
    const sky = plan?.sky;
    if (race?.event.leg && !e.leg) api.finaleLeft();
    if (restoreWeather) restoreWeather();
    restoreWeather = env.checkpoint();
    raceTime = lastCount = 0;
    const course = buildCourse(roads, e);
    race = new Race(e, course, api.car().spec.grade, api.settings().difficulty, p.finishes[e.id]?.phys === PHYS ? p.ghosts[e.id] : null, api.car().id);
    if (!e.special) race.strength = rivalStrength(api.car().id, p.setup[api.car().id]);
    if (e.special !== 'aurora' && !e.leg) race.target = target(course, e.medals, p.finishes[e.id], race.ghost);
    if (e.rule === 'catch') race.stage();
    race.plan = plan;
    if (plan?.tag) race.only(weekOf(plan.tag.week).rule.fits);
    seat(race, p, plan);
    race.recall = recall(p, e);
    if (sky) race.calm = sky.pace;
    if (again) race.count = 1.5;
    if (show) race.phase = 'grid';
    api.raceStarted(race);
    api.raceMix(true);
    // 平常的赛事不受本周季节影响，按玩家自己选的来。
    const own = roamSeason(p) ? thisWeek(p).own : env.season(), base = sky ? sky.season : e.season || (own === 'winter' ? 'summer' : own);
    if (e.special === 'aurora') env.setSeason('winter');
    else if (e.winter) env.setSeason('winter');
    else if (env.season() !== base) env.setSeason(base);
    if (e.special === 'sunset') env.setSeason('autumn');
    if (sky?.weather || e.weather) env.setWeather(sky?.weather || e.weather);
    if (sky || e.hour !== null) env.setTime(sky ? sky.hour : e.hour);
    const q = race.auto.pose;
    api.place([q.x, q.y], Math.atan2(q.ux, q.uy));
    api.setNav(course);
    api.clearTraffic();
    screen.clearNotice();
    screen.showEntry(null);
    combo.clear();
    combo.best = 0;
    surfaceCache.clear();
    return true;
  }
  /** 赛前页按下出发。 */
  function go() {
    if (race?.phase !== 'grid') return;
    race.phase = 'countdown';
    race.count = 3.4;
    api.raceGo();
  }
  // 比完去哪：开场这一段先去第一个营地，之后是最近一场没拿金牌、现在就能跑的赛事。
  function nextStop() {
    if (p.intro < 4) return null;
    const c = api.car();
    if (p.intro === 4) return { name: content.camps[0].name, start: content.camps[0].start };
    const g = goal();
    // 比完一场不逼人开几十公里：远的赛事直接到起跑线，近的照旧开过去。
    return g.start && distance(g, c) > 300 ? { ...g, far: !!g.event && distance(g, c) > FAR } : null;
  }
  const eventOf = (id) => content.events.find((e) => e.id === id);
  /** 最近的营地在哪个区，就算在哪个区。 */
  function here() {
    const c = api.car();
    let best = null, d = Infinity;
    for (const k of content.camps) {
      const dd = distance(k, c);
      if (dd < d) [best, d] = [k.id, dd];
    }
    return best;
  }
  // 挑下一步要看的：都有什么、车在哪、哪场能跑。规则在 next.js。
  const around = () => {
    const c = api.car();
    return { events: content.events, challenges: content.challenges, sites, c, can: (e) => !eligible(e), fits: (e) => suits(e, c.id, p.setup[c.id]), taken: (e) => taken(p, e) };
  };
  const pick = (region, m) => pickMark(p, region, m, around());
  /** 玩家自己选了去处（地图、赛事页的导航）：是没做过的事就改成它。停在别的区不走了，也跟过去。 */
  function follow(dt, car) {
    const way = api.route();
    if (way !== lastRoute) {
      lastRoute = way;
      const q = way?.parts.length && coursePoint(way, way.length), at = ([x, y]) => Math.hypot(x - q.x, y - q.y) < 3;
      const open = (o) => p.camps.includes(o.region) && !stamped(p, o.region);
      const to = q && ([...content.events, ...content.challenges].find((o) => !o.elite && open(o) && distance(o, q) < 600 && at(roadOf(o))) || sites.find((s) => s.kind !== 'relic' && open(s) && s.rings.slice(s.kind === 'sight' ? 2 : 1).some(at)));
      if (to) aimAt(p, to.region, to.id);
    }
    parked = way || Math.abs(car.speed) > 0.5 ? 0 : parked + dt;
    if (parked < 4) return;
    parked = 0;
    const id = here();
    if (aimOf(p)?.region && id !== aimOf(p).region && p.camps.includes(id) && !stamped(p, id)) aimAt(p, id);
  }
  const roadOf = (o) => { const r = snapRoad(roads, ...o.start); return [r.x, r.y]; };
  /** 唯一的下一步：name、start 给导航，text 给画面，event 能直接开跑。 */
  function goal() {
    if (p.intro < 4) return { kind: 'intro', region: 'capital', name: content.events[0].name, text: '先跑第一场', start: content.events[0].start, event: content.events[0] };
    if (p.intro === 4) return { kind: 'camp', region: 'capital', name: content.camps[0].name, text: '去开第一个营地', start: content.camps[0].start };
    const g = nextGoal(p, aimRegion(p, here()), pick);
    if (g.kind === 'cap' && aimOf(p)?.region !== g.region) aimAt(p, g.region);
    if (g.kind === 'camp') return { ...g, name: content.camps.find((c) => c.id === g.region).name, text: '下一区', arrival: arrivalOf(g.region), start: content.camps.find((c) => c.id === g.region).start };
    if (g.kind === 'cap') { const e = eventOf(g.event), shut = eligible(e), camp = content.camps.find((c) => c.id === g.region); if (shut) return { ...g, event: null, name: camp.name, text: '压轴要' + shut + '的车', start: camp.start }; return { ...g, event: e, name: e.name, text: '压轴开了', start: e.start }; }
    if (g.kind === 'marks') {
      const t = g.target, left = g.marks.need - g.marks.have;
      return { ...g, event: t?.medals ? t : null, name: t ? t.name_zh || t.name || challengeNames[t.type] : byId[g.region].name, start: t?.stop || t?.start,
        text: t?.kind === 'hotspring' && arrived(t, api.car().x, api.car().y) ? '停下来，坐一会儿' : left > 0 ? byId[g.region].name + '还差 ' + left + ' 个印记' : '还差一场赛事' };
    }
    if (g.kind === 'finale') return { ...g, text: '八枚章齐了' };
    // 终章之后：先是没跑过的赛事，再是没拿下的名路，都得是这台车能跑的。
    const e = pickAfter(p, around());
    if (e && !e.elite) return { kind: 'more', event: e, name: e.name, text: '还没跑过', start: e.start };
    if (e) return { kind: 'elite', event: e, name: e.name, text: '名路 ' + eliteCount(p, content.events) + '/10', start: e.start };
    return { kind: 'free', name: '', text: '' };
  }
  /** 赶时间去没到过的下一区：放到离营地三公里的路上。想看风景走进区路。 */
  function hop(id, away = 3000) {
    const camp = content.camps.find((c) => c.id === id);
    if (!camp || race || p.intro < (id === 'capital' ? 4 : 5)) return false;
    if (p.camps.includes(id)) return actions.travel(id);
    const c = api.car(), way = trip(roads, [snapRoad(roads, c.x, c.y), snapRoad(roads, ...camp.start)]);
    // 路会绕回来，光按路程退可能还在营地门口：再往回退到直线也够远。
    let back = Math.max(0, way.length - away), q = coursePoint(way, back);
    while (back > 0 && Math.hypot(q.x - camp.start[0], q.y - camp.start[1]) < away * 0.75) q = coursePoint(way, (back = Math.max(0, back - 200)));
    p.ring = null;
    api.setNav(null);
    api.place([q.x, q.y], Math.atan2(q.ux, q.uy));
    api.navigate(snapRoad(roads, ...camp.start));
    api.driveUI();
    api.save();
    return true;
  }
  function goNext() {
    if (race?.follow) {
      const { event, plan } = race.follow;
      leave();
      return start(event, true, false, true, plan);
    }
    const stop = nextStop();
    leave();
    if (stop?.arrival) return api.startTrip(stop.arrival);
    if (stop?.event && stop.far) return start(stop.event, true, false, true);
    if (stop) api.navigate(snapRoad(roads, ...stop.start));
    api.driveUI();
  }
  function leave() {
    if (!race) return;
    if (race.event.leg) api.finaleLeft();
    if (!race) return;
    const r = race,
      finish = r.phase === 'result' && r.success;
    race = null;
    // 半路不跑了也算一趟，下一步换别的。
    if (r.phase === 'running' && !r.event.leg) ran(p, r.event);
    api.raceMix(false);
    surfaceCache.clear();
    if (restoreWeather) {
      restoreWeather();
      restoreWeather = null;
    }
    api.setNav(null);
    if (!finish) api.place(r.event.start);
    if (r.event.intro && p.intro === 4) api.navigate(snapRoad(roads, ...content.camps[0].start));
    api.save();
    entry = null;
    cell = '';
  }
  async function equip(id) {
    if (busy || !nearCamp || !cars[id]) throw Error('请到营地换车');
    const price = p.owned.includes(id) ? 0 : cars[id].price;
    if (price && ['box', 'camper', 'coupe', 'classic', 'C'].includes(id))
      throw Error(id === 'C' ? '首赛夺冠后解锁' : '荒原遗车');
    if (p.money < price) throw Error('还差 ' + num(price - p.money) + ' 克朗');
    busy = true;
    try {
      await api.switchCar(id);
      p.money -= price;
      if (!p.owned.includes(id)) p.owned.push(id);
      api.car().customize(p.setup[id]);
      api.save();
    } finally {
      busy = false;
    }
  }
  // 改完存下；改的是正开着的这台就马上装上去。
  function rework(id, change) {
    if (!nearCamp) throw Error('请到营地');
    const out = change();
    if (api.car().id === id) api.car().customize(p.setup[id]);
    api.save();
    return out;
  }
  function fit(key, value, id = api.car().id) {
    if (PARTS[key]) return rework(id, () => fitPart(p, id, key, value));
    if (!nearCamp || !p.owned.includes(id)) return;
    const setup = p.setup[id] || (p.setup[id] = {}),
      current = api.car().id === id;
    if (key === 'vintage') {
      if (!p.liveries.includes(id)) return;
      const i = relics.findIndex(s => relicModels.get(s.id) === id);
      Object.assign(
        setup,
        value
          ? { finish: 2, stripe: 1 + (i % 6), color: 4 + (i % 6) }
          : { finish: 0, stripe: 0, color: null },
      );
      setup.vintage = value;
      if (current) api.car().customize(setup);
      api.save();
      return;
    }
    if (['color', 'finish', 'stripe'].includes(key)) setup.vintage = 0;
    setup[key] = value;
    if (current) api.car().customize(setup);
    api.save();
  }
  function findLocal(car) {
    const k = (car.x >> 8) + ',' + (car.y >> 8);
    if (k !== cell) {
      local = all.filter((o) => Math.abs(o.start[0] - car.x) < 1800 && Math.abs(o.start[1] - car.y) < 1800 || o.rings?.some(([x, y]) => Math.abs(x - car.x) < 1800 && Math.abs(y - car.y) < 1800));
      localChallenges = local.filter((o) => o.stars);
      cell = k;
    }
  }
  function collect(s) {
    if (p.discoveries.includes(s.id)) return;
    p.discoveries.push(s.id);
    if (s.kind === 'relic') {
      const i = relics.indexOf(s),
        id = relicModels.get(s.id);
      if (!p.owned.includes(id)) p.owned.push(id);
      if (i >= 4) {
        p.liveries.push(id);
        p.setup[id] = { ...p.setup[id], finish: 2, stripe: 1 + (i % 6), color: 4 + (i % 6), vintage: 1 };
      }
      screen.notify('遗车发现', cars[id].name + (i >= 4 ? ' · 旧款涂装' : ''), 2, null, { rank: 3 });
    } else if (s.kind === 'hotspring') screen.notify('野温泉', s.name_zh);
    // 路书：环岛路上一百来处，收一处记一处；只写路名。
    else if (s.kind !== 'sight') screen.notify('路书 ' + p.discoveries.filter((id) => id.startsWith('survey-')).length + '/' + surveyed, s.name.split(' · ')[0], 2, null, { rank: 1, key: 'survey' });
    award(p, s.kind || 'roadBook');
    tell('find', { p, item: s, kind: s.kind || 'survey' });
    api.save();
  }
  async function discover(s) {
    busy = true;
    photoLock = seconds + 3;
    try {
      if (s.kind === 'sight') {
        const img = await api.postcard(s.id);
        await storePostcard(s.id, img);
        collect(s);
        await screen.freeze(img, s.name_zh);
      } else {
        await api.look(s);
        collect(s);
      }
    } catch {
      screen.notify('发现未记录', '请重新靠近');
      photoLock = seconds + 20;
    } finally {
      busy = false;
    }
  }
  function scan(car, dt) {
    let nearest = null,
      best = 180;
    nearCamp = null;
    for (const o of local) {
      const d = distance(o, car);
      if (o.medals) {
        if (d < best && (!nearest || !eligible(o) || eligible(nearest)) && (p.intro >= 5 || o.intro)) {
          nearest = o;
          best = d;
        }
      } else if (content.camps.includes(o) && d < 100) {
        if (!p.camps.includes(o.id) && (p.intro >= 5 || (p.intro === 4 && o.id === 'capital'))) {
          p.camps.push(o.id);
          if (p.intro === 4) p.intro = 5;
          award(p, 'camp');
          tell('camp', { p, id: o.id });
          screen.notify(byId[o.id].name + '营地', byId[o.id].host + '，' + byId[o.id].job + '：' + byId[o.id].hi, 5, null, { rank: 3 });
          api.save();
        }
        if (p.camps.includes(o.id)) nearCamp = o;
      } else if (!busy && seconds > photoLock && !p.discoveries.includes(o.id)) {
        if (o.kind === 'sight') {
          if (arrived(o, car.x, car.y)) discover(o);
        } else if (o.kind === 'hotspring' && arrived(o, car.x, car.y) && Math.abs(car.speed) < 0.12) {
          warmTime = (warmId === o.id ? warmTime : 0) + dt;
          warmId = o.id;
          if (warmTime >= 2) discover(o);
        } else if ((o.kind === 'relic' && d < 30) || (o.id.startsWith('survey-') && d < 26)) collect(o);
      }
    }
    if (warmId) {
      const s = local.find((o) => o.id === warmId);
      if (!s || !arrived(s, car.x, car.y) || Math.abs(car.speed) >= 0.12) {
        warmId = '';
        warmTime = 0;
      }
    }
    beacon = nearest;
    entry = best < 28 && Math.abs(car.speed) < 30 / 3.6 ? nearest : null;
    screen.showEntry(entry, entry && eligible(entry), entry && p.finishes[entry.id]);
  }
  function terrain(x, y, q) {
    const key = Math.floor(x / 6) + ',' + Math.floor(y / 6);
    if (surfaceCache.has(key)) return surfaceCache.get(key);
    const hit = ground.roads.nearest(x, y, 8),
      road = hit && hit.d < hit.s.half;
    const ok =
      road ||
      (!api.rock(x, y) &&
        ground.geo.waterDepth(x, y) < api.car().spec.wade &&
        Math.abs(ground.height(x + q.ux * 6, y + q.uy * 6) - ground.height(x, y)) < 4.7 &&
        !buildingHit(x, y, nearBuildings(x, y)));
    if (surfaceCache.size > 1800) surfaceCache.clear();
    surfaceCache.set(key, ok);
    return ok;
  }
  function step(dt, auto) {
    const car = api.car();
    seconds += dt;
    screen.notices.step(dt, api.quiet() || (race && race.phase !== 'running') || document.body.classList.contains('film'), !!race, api.onRoad());
    const km = Math.max(0, car.km - previousKm);
    previousKm = car.km;
    p.km += km;
    if (env.u.curtain.value > 0.2) p.auroraKm += km;
    if (!car.hit) p.offKm += km;
    if (car.water > 0.04 && !wet) p.water++;
    wet = car.water > 0.04;
    feats.step(dt, p, race);
    const speed = Math.abs(car.speed);
    roadTimer += dt;
    if (roadTimer >= 0.16) {
      survey.visit(car.hit, speed, roadTimer);
      roadTimer = 0;
    }
    if (km > 0) ringStep(p, car, km, dt, Date.now());
    if (!race) findLocal(car);
    let near = null;
    if (!race && speed > 16) near = api.near(car);
    if (!race || race.phase === 'running') {
      const route = api.route();
      combo.top = SPECS[car.id][1] / 3.6;
      combo.perks = perks(p, car.id);
      if (++looks % 6 === 0) ahead = route && speed > 11 ? nextBend(route, route.progress || 0, 75) : null;
      combo.step(dt, car, p, near, api.others(), !!race, ahead);
    }
    api.roam(dt, !!race || api.quiet(), busy || !!challenges.active || (!!beacon && p.intro >= 5) || screen.notices.busy);
    if (race) {
      const r = race;
      raceTime += dt;
      if (raceTime + 1e-8 < 1 / 30) return;
      const next = r.next, phase = r.phase, progress = r.course.progress;
      const count = Math.ceil(r.count);
      if (phase === 'countdown' && lastCount !== count) {
        api.chime('count');
        lastCount = count;
      }
      const before = r.auto.meters;
      r.step(raceTime, car, { autopilot: auto, field: terrain, combo: combo.multiplier });
      raceTime = 0;
      if (phase === 'countdown' && r.phase === 'running') api.chime('start');
      if (r.phase === 'running') {
        // 当地人：终章路上提一句以前的胜负，互相超过时喊名字。
        if (r.event.leg && r.recall) {
          screen.notify(byId[r.event.region].host, r.recall, 4, null, { rank: 1 });
          r.recall = '';
        }
        const met = isElite(r.event) ? passed(r) : passing(r);
        if (met) screen.overtake(r, met);
        const last = r.course.length - r.course.lapLength;
        if (r.event.laps > 1 && progress < last && r.course.progress >= last) api.chime('lastLap');
        else if (r.next > next) api.chime('gate');
      }
      if (auto && r.phase === 'running') {
        car.km += Math.max(0, r.auto.meters - before) / 1000;
        car.h = ground.contact(car.x, car.y).h;
        const hit = roads.nearest(car.x, car.y, 5);
        car.hit = hit && hit.d <= hit.s.half + 0.65 ? hit : null;
      }
      if (r.phase === 'result' && !r.reward && r.event.leg) {
        // 终章的一段：不单独结算，时间记到一起。
        r.reward = {};
        r.shown = false;
        api.legDone(r);
        return;
      }
      if (r.phase === 'result' && !r.reward) {
        api.raceMix(false);
        if (r.success) {
          api.chime('finish');
          if (r.medal) api.chime('medal', r.medal, .54);
        }
        if (combo.points) {
          combo.best = Math.max(combo.best || 0, combo.points);
          combo.timer = 0;
          combo.step(0, { id: car.id, speed: 0, slip: 0, impact: 0, hit: true, km: car.km }, p);
        }
        r.combo = combo.best || 0;
        const first = !p.finishes[r.event.id], area = r.event.region, was = marks(p, area).have;
        r.reward = settleRace(p, r.event, r.elapsed, r.rank, r.medal, r.success, r.rewound, r.hard);
        raceBonus(p, r, r.reward, perks(p, car.id));
        const cap = capitalOf(r.event);
        if (cap && won(r)) r.stamp = stamp(p, cap.id);
        else if (r.event.winter && won(r)) r.stamp = silver(p, area);
        if (r.event.elite) {
          const done = eliteSettle(p, content.events);
          if (done) r.stamp = { elite: done };
        }
        r.marks = r.event.elite || stamped(p, area) || !r.success || !p.camps.includes(area) ? null : { gain: marks(p, area).have - was, ...marks(p, area), name: byId[area].name };
        tell('race', { p, race: r, reward: r.reward, car: car.id, first });
        settled(r, area);
        r.stop = r.follow || nextStop();
        // 没拿下的名路，下一站还是它自己：给“再来”。
        if (r.stop?.event === r.event) r.stop = null;
        api.raceDone(r);
        if (r.event.type === 'rally' && r.reward.pb) p.ghosts[r.event.id] = r.trace;
        // 今日赛事：只记当天成绩
        const d = p.dailyRace;
        if (r.success && !r.rewound && d && d.id === r.event.id && d.date === dateKey() && (d.best == null || r.elapsed < d.best)) d.best = r.elapsed;
        api.save();
      }
      return;
    }
    if (api.quiet()) return;
    if (!busy && !firstNav && !api.route() && p.intro < 5) {
      const target = p.intro === 4 ? content.camps[0] : content.events[0];
      if (distance(target, car) < 65000) {
        api.navigate(snapRoad(roads, ...target.start));
        firstNav = true;
      }
    }
    if (p.intro >= 5) follow(dt, car);
    challenges.step(dt, car, localChallenges);
    if (seconds - lastScan >= 0.12) {
      scan(car, seconds - lastScan < 1 ? seconds - lastScan : 0);
      lastScan = seconds;
    }
    if (seconds >= nextAward) {
      nextAward = seconds + 1;
      dailyBook(p);
      weekTick(p, car);
      checkFeats(p);
      honour.tell();
      saySteps();
      if (!race && !api.quiet() && !screen.notices.waiting) guide(p, learn, screen.tip);
      screen.goal(goal());
    }
  }
  chart(content.events, content.challenges, sites);
  init(p);
  const tag = bondTag();
  listen({ car: () => api.car().id, onGain: tag.gain, onBonus: tag.pay });
  return {
    goal,
    step,
    start,
    go,
    goNext,
    nextStop,
    leave,
    freshSeason,
    screen,
    actions,
    init,
    content,
    sites,
    eligible,
    get race() {
      return race;
    },
    get combo() {
      return combo;
    },
    get busy() {
      return busy;
    },
    get entry() {
      return entry;
    },
    get beacon() {
      return beacon;
    },
    get progress() {
      return p;
    },
    get percent() {
      return (survey.covered / survey.total) * 100;
    },
    prepareSave() {
      p.coverage = survey.serialize();
      if (!race) p.climate = env.read();
      return p;
    },
    availableRoad(hit) {
      return (
        !race &&
        p.intro >= 5 &&
        survey.driven(hit.s.edge, hit.s.along + hit.t * hit.s.len) &&
        (p.money >= 250 || !!perks(p, api.car().id).travel)
      );
    },
    travelRoad(hit) {
      if (!this.availableRoad(hit)) return false;
      if (!perks(p, api.car().id).travel) p.money -= 250;
      p.ring = null;
      return true;
    },
    markers(ctx, k, x, y, r) {
      for (const o of r < 2000 ? local : all) {
        const [ax, ay] = o.start;
        if (Math.abs(ax - x) > r || Math.abs(ay - y) > r) continue;
        if (o.elite ? !lockOf(p, o) : o.medals && (o.intro || p.camps.includes(o.region))) {
          ctx.beginPath();
          ctx.arc(ax, -ay, 3.3 / k, 0, 2 * Math.PI);
          ctx.fillStyle = ctx.strokeStyle = o.elite ? theme.y : '#eef3f5';
          if (p.finishes[o.id]) ctx.stroke();
          else ctx.fill();
        } else if (content.camps.includes(o)) {
          const s = 5 / k;
          ctx.fillStyle = theme.y;
          ctx.beginPath();
          ctx.moveTo(ax, -ay - s);
          ctx.lineTo(ax + s, -ay);
          ctx.lineTo(ax, -ay + s);
          ctx.lineTo(ax - s, -ay);
          ctx.fill();
        } else if (o.kind === 'relic' && !p.discoveries.includes(o.id)) {
          const i = relics.indexOf(o),
            a = i * 2.1;
          ctx.fillStyle = 'rgba(242,193,78,.23)';
          ctx.beginPath();
          ctx.arc(ax + Math.sin(a) * 180, -ay + Math.cos(a) * 180, Math.max(3 / k, 275), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    roadProgress(id) {
      const road = content.collections.find((r) => r.id === id);
      return road ? Math.min(100, ((survey.meters.get(id) || 0) * 100) / road.length) : 0;
    },
    surveyed(hit) {
      return survey.driven(hit.s.edge, hit.s.along + hit.t * hit.s.len);
    },
    paintRoad(ctx, e) {
      survey.paint(ctx, e);
    },
    draw() {
      screen.tick(race, combo);
    },
    resetPosition() {
      survey.previous = null;
      previousKm = api.car().km;
      cell = '';
      warmId = '';
      warmTime = 0;
      challenges.active = null;
    },
  };
}

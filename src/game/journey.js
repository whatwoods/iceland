import { claimRelic, landmarkPosition, vintagePaint } from './discovery-models.js';
import content from '../generated/events.js';
import locations from '../../docs/data/landmarks.json' with { type: 'json' };
import { project } from '../world/projection.js';
import { snapRoad } from '../world/navigation.js';
import { nearBuildings, buildingHit } from '../world/objects.js';
import { cars } from '../drivetrain.js';
import { buildCourse, coursePoint } from './course.js';
import { Race } from './race.js';
import { FARE, campApproach, dropAt } from './drop.js';
import { Challenges, Combo, challengeNames } from './activities.js';
import { nextBend, target } from '../world/advice.js';
import { SPECS } from '../drive/specs.js';
import { entryGrade, PARTS, rivalStrength } from '../drive/parts.js';
import { fitPart, resetTune, slide, useSet } from './workshop.js';
import { light, listen, readyNodes, perks, raceBonus } from './mastery.js';
import { addCar, award, dailyBook, equipPrice, retire, settleRace, dateKey, PHYS } from './progress.js';
import { on, tell } from './bus.js';
import { byId, capitalOf, chart, lockOf, marks, nextGoal, pace, seasonOpen, silver, stamp, stamped, won } from './career.js';
import { spaced } from './prizes.js';
import { arrivalOf } from './trips.js';
import { entryRadius, entrySpeed, firstRaceHint, guide, opened } from './guide.js';
import { afterRace, aimAt, aimFromMap, aimOf, aimRegion, markGarage, pickAfter, pickMark, postGarage, ran, suits, winterGoal } from './next.js';
import { arrived, place } from './arrive.js';
import { has as weekHas, roamSeason, score, thisWeek, weekOf, weekTick } from './week.js';
import { RoadSurvey } from './road-survey.js';
import { gameUI } from './drive-ui.js';
import { postcardURL } from './album.js';
import { theme } from '../ui/theme.js';
import { ringStep } from './ring.js';
import { planRing, sectionLabel, renewRing, amount, station } from './ring-road.js';
import { certificateCanvas, sendImage } from '../share.js';
import { num } from '../shell/kit.js';
import { bondTag } from '../shell/bond.js';
import { passing, recall, seat } from './locals.js';
import { COUNT, count as eliteCount, isElite, passed, rows as eliteRows, settle as eliteSettle, taken } from './elite.js';
import { check as checkFeats, featOf, grand, recorder } from './feats.js';
import { featTag } from '../shell/feats.js';
import { habitatCorners } from '../world/woodland.js';

const sites = locations.map((s) => ({
  ...s,
  start: landmarkPosition(s),
  view: project(s.camera.lat, s.camera.lon),
}));
const surveyed = content.surveys.length;
// 和地图共用 180 米偏移。小地图裁剪也只看搜索圈，不能在接近真实车位时突然出现。
const searches = sites.filter((s) => s.kind === 'relic').map((s, i) => ({
  id: s.id, x: s.start[0] + 180 * Math.sin(i * 2.1), y: s.start[1] + 180 * Math.cos(i * 2.1),
}));
const distance = (p, c) => Math.hypot(c.x - p.start[0], c.y - p.start[1]);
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
    claiming = false,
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
    nextMeter = 0,
    timing = false,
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
    // 手柄和触屏可能连发两次确认；前一次已开始的下一场或交车不能被打断。
    goNext: () => { if (race?.phase === 'result' && race.success) return goNext(); },
    async prize(id = 'C') {
      // 遮罩过渡期间按钮仍可能收到第二次确认。车已在结算时入库，只播一次交车。
      if (claiming || !p.owned.includes(id)) return;
      claiming = true;
      try {
        await api.prize(id);
      } finally {
        claiming = false;
      }
    },
    chime: (...args) => api.chime(...args),
    audition: (stand) => api.audition?.(stand),
    goal,
    hop,
    passport: () => api.passport(!!actions.ringActive()),
    ceremony() {
      if (race?.phase === 'result' && race.stamp) api.ceremony(race.stamp);
    },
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
      if (!p.owned.includes(id)) return false;
      const setup = Object.assign(p.setup[id] || (p.setup[id] = {}), { color, finish, stripe, vintage: 0 });
      if (api.car().id === id) api.car().customize(setup);
      api.save();
      return true;
    },
    /** 把车放到挑战或景点前面一小段路上，车头朝着它。 */
    approach(o) {
      if (o.kind === 'relic') return false;
      if (race) leave();
      const q = dropAt(roads, o);
      // 有的漂移段，助跑先从终点经过。沿「直接去」的导航只开正向入口。
      if (o.stars) {
        q.way.challenge = o.id;
        q.way.challengeAt = q.run;
      }
      p.ring = null;
      api.setNav(null);
      api.place([q.x, q.y], q.angle);
      api.setNav(q.way);
      api.driveUI();
      api.save();
    },
    /** 能不能直接去，要多少钱：开了营地的区才行，下一步免费，自己另选的收车费。去不了返回 null。 */
    fare(o) {
      if (race || p.intro < 5 || !p.camps.includes(o.region) || o.kind === 'relic') return null;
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
    ringActive: () => api.route()?.ringTarget != null ? api.route() : null,
    ringOpen: () => !race && !busy && !p.certificate && !!api.freeRoad?.(),
    ringRoute(direction) {
      if (!actions.ringOpen()) return;
      let leg = null;
      if (direction) {
        try {
          leg = planRing(roads, p.ring, api.car(), direction);
        } catch {
          return '请先驶回一号公路';
        }
      }
      api.setNav(leg);
      api.driveUI();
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
  on('camp', (d) => {
    aimAt(p, d.id);
    check(d.id); // 有人先去探索，开首营前已经攒过半程或攒满。
  });
  on('challenge', (d) => {
    if (aimOf(p)?.id === d.item.id) aimAt(p, d.item.region);
    check(d.item.region);
  });
  on('find', (d) => check(d.item.region));
  on('trip', (d) => check(d.trip.region));
  // 成就：每步记车上的几个数，每秒在自由驾驶时结一次账。
  const woods = new Float32Array(16);
  const feats = recorder({
    sites, car: api.car, season: env.season, hour: env.hour, weather: () => env.read().weather,
    sun: () => env.u.sun.value.y, curtain: () => env.u.curtain.value, rain: () => env.u.rain.value, sand: () => env.u.sand.value, wind: () => env.u.wind.value, flakes: () => env.u.flakes.value,
    view: () => api.settings().camera,
    forest: (x, y) => (habitatCorners(x, y, woods), woods[1] + woods[2] + woods[3] > 0.6),
  });
  const honour = featTag({ progress: () => p, chime: (...args) => api.chime(...args), say: (...args) => screen.notify(...args) });
  const learn = {
    save: api.save, touring: () => api.touring?.(), talent: () => readyNodes(p, api.car().id).length > 0,
    score: () => score(thisWeek(p)), next: () => goal().region || 'golden',
    extraTicket: () => p.prizes?.liveries?.includes(weekOf(thisWeek(p).i).livery.id),
    triedElite: (grade) => content.events.some((e) => e.elite && e.class === grade && p.finishes[e.id]),
  };
  function saySteps() {
    if (race || api.quiet() || !steps.length) return;
    const s = steps.shift(), r = byId[s.region || s.id];
    const ready = s.step === 2, open = ready && p.camps.includes(r.id);
    const title = open ? '压轴开了　' + eventOf(r.cap).name : r.name + (s.marks.full ? '　印记够了' : '　印记过半');
    const note = open ? r.host + '：' + r.open : ready ? '开营地后就能跑压轴' : s.marks.full ? '本区还需完赛一次' : '还差 ' + (s.marks.need - s.marks.have) + ' 个';
    screen.notify(title, note + '　+' + s.money.toLocaleString() + ' 克朗', ready ? 5 : 3, null, { rank: ready ? 3 : 2 });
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
    // 读档可以直接从赛前、冲线和成绩页进入，不能让上一局的镜头或提示留在新档。
    if (race) {
      const old = race;
      race = null;
      api.raceLeft?.(old);
    }
    steps.length = 0;
    entry = beacon = ahead = lastRoute = null;
    raceTime = lastCount = roadTimer = looks = parked = 0;
    seconds = photoLock = warmTime = nextAward = nextMeter = 0;
    timing = false;
    lastScan = -10;
    warmId = '';
    wet = false;
    surfaceCache.clear();
    screen.clearNotice(true);
    screen.showEntry(null);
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
    challenges = new Challenges(p, (...args) => {
      // 不占用两处位置。环岛、路遇和关闭「下一步」时，结果跟其他提示一起排队。
      if (!showMeter()) {
        challenges.cool = 0;
        screen.notify(...args);
      }
    }, roads);
    challenges.weekTarget = (c) => {
      if (!opened(p, 'week') || p.week?.i == null) return 0;
      const spots = weekOf(p.week.i).spots;
      const i = spots.findIndex((s) => s.item.id === c.id);
      return i >= 0 && !weekHas(p.week, 'spot', i) ? spots[i].need : 0;
    };
    combo.challenges = challenges;
    dailyBook(p);
    feats.enter(p);
    previousKm = api.car().km;
    api.raceMix(false);
    nearCamp = null;
    firstNav = false;
    cell = '';
    combo.clear();
    combo.best = 0;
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
    challenges.cancel();
    const course = buildCourse(roads, e), best = p.finishes[e.id];
    // 老物理与倒带成绩保留奖牌，不作为现版本的目标用时或幽灵。
    const timed = best?.phys === PHYS && Number.isFinite(best.seconds) && best.seconds > 0;
    race = new Race(e, course, api.car().spec.grade, api.settings().difficulty, timed ? p.ghosts[e.id] : null, api.car().id);
    if (!e.special) race.strength = rivalStrength(api.car().id, p.setup[api.car().id]);
    if (e.special !== 'aurora' && !e.leg) race.target = target(course, e.medals, timed ? best : { medal: best?.medal }, race.ghost);
    if (e.rule === 'catch') race.stage();
    race.plan = plan;
    if (plan?.tag) race.only(weekOf(plan.tag.week).rule.fits);
    seat(race, p, plan);
    race.recall = recall(p, e);
    if (sky) race.calm = sky.pace;
    if (again && !show) {
      race.count = 1.5;
      // 重试跳过一段倒数，先摆好已经出发的追逐对手，避免第一帧横跨几条车道。
      if (e.rule === 'catch') race.head(-race.count);
    }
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
    race.count = COUNT;
    api.raceGo();
  }
  // 开场这一段先去第一个营地，之后跟护照的下一步走。
  function nextStop() {
    if (p.intro < 4) return null;
    const c = api.car();
    if (p.intro === 4) return { name: content.camps[0].name, start: content.camps[0].start };
    return afterRace(goal(), c);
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
    if (way?.ringTarget != null) { parked = 0; return; }
    if (way !== lastRoute) {
      lastRoute = way;
      const q = way?.parts.length && coursePoint(way, way.length), at = ([x, y]) => Math.hypot(x - q.x, y - q.y) < 3;
      const open = (o) => p.camps.includes(o.region) && !stamped(p, o.region);
      const to = q && ([...content.events, ...content.challenges].find((o) => !o.elite && open(o) && distance(o, q) < 600 && at(roadOf(o))) || sites.find((s) => s.kind !== 'relic' && open(s) && s.rings.slice(s.kind === 'sight' ? 2 : 1).some(at)));
      if (to) aimFromMap(p, to);
    }
    parked = way || Math.abs(car.speed) > 0.5 ? 0 : parked + dt;
    if (parked < 4) return;
    parked = 0;
    const id = here(), current = aimOf(p)?.region;
    if (!current || id === current || !p.camps.includes(id) || stamped(p, id)) return;
    // 活动按地理分区，最近的营地却可能在隔壁区。停下来准备起跑、看风景或刚过终点时保留原区。
    // 真正到达另一处营地仍然换区。隐车不参与判定，不能从目标变化猜出它的位置。
    if (!nearCamp && local.some((o) => {
      if (o.region !== current || o.kind === 'relic') return false;
      if (o.medals) return distance(o, car) < 180;
      if (o.stars) return distance(o, car) < 80 || Math.hypot(car.x - o.end[0], car.y - o.end[1]) < 80;
      return o.rings && arrived(o, car.x, car.y);
    })) return;
    aimAt(p, id);
  }
  const roadOf = (o) => { const r = snapRoad(roads, ...o.start); return [r.x, r.y]; };
  /** 唯一的下一步：name、start 给导航，text 给画面，event 能直接开跑。 */
  function goal() {
    if (p.intro < 4) {
      const event = content.events[0], c = api.car();
      const text = firstRaceHint(distance(event, c), c.speed, firstNav && !api.route(), api.settings().unit);
      return { kind: 'intro', region: 'capital', name: event.name, text, start: event.start, event };
    }
    if (p.intro === 4) return { kind: 'camp', region: 'capital', name: content.camps[0].name, text: '去开第一个营地', start: content.camps[0].start };
    const g = nextGoal(p, aimRegion(p, here()), pick);
    if (g.kind === 'cap' && aimOf(p)?.region !== g.region) aimAt(p, g.region);
    if (g.kind === 'camp') return { ...g, name: content.camps.find((c) => c.id === g.region).name, text: '下一区', arrival: arrivalOf(g.region), start: content.camps.find((c) => c.id === g.region).start };
    if (g.kind === 'cap') { const e = eventOf(g.event), shut = eligible(e), camp = content.camps.find((c) => c.id === g.region); if (shut) return { ...g, event: null, name: camp.name, text: '压轴要' + shut + '的车', start: camp.start }; return { ...g, event: e, name: e.name, text: '压轴开了', start: e.start }; }
    if (g.kind === 'marks') {
      const garage = markGarage(p, g, api.car().id, content.camps);
      if (garage) return garage;
      const t = g.target, left = g.marks.need - g.marks.have;
      // 护照“直接去”始终免费。地图上自选的收费点只在这里给导航，点地图卡片能看价再出发。
      const routeOnly = !t?.medals && aimOf(p)?.suggested !== undefined && !perks(p, api.car().id).travel;
      return { ...g, target: routeOnly ? null : t, event: t?.medals ? t : null, name: t ? t.name_zh || t.name || challengeNames[t.type] : byId[g.region].name, start: t?.stop || t?.start,
        text: t?.kind === 'hotspring' && arrived(t, api.car().x, api.car().y) ? '停下来，坐一会儿' : left > 0 ? byId[g.region].name + '还差 ' + left + ' 个印记' : '还差一场赛事' };
    }
    if (g.kind === 'finale') return { ...g, text: '八枚章齐了' };
    // 终章之后：先是没跑过的赛事，再是没拿下的名路，都得是这台车能跑的。
    const w = around(), e = pickAfter(p, w);
    if (e && !e.elite) return { kind: 'more', event: e, name: e.name, text: '还没跑过', start: e.start };
    if (e) return { kind: 'elite', event: e, name: e.name, text: '名路 ' + eliteCount(p, content.events) + '/10', start: e.start };
    return winterGoal(p, w, content.camps) || postGarage(p, w, content.camps) || { kind: 'free', name: '', text: '' };
  }
  /** 赶时间去没到过的下一区：放到离营地三公里的路上。想看风景走进区路。 */
  function hop(id, away = 3000) {
    const camp = content.camps.find((c) => c.id === id);
    if (!camp || race || p.intro < (id === 'capital' ? 4 : 5)) return false;
    if (p.camps.includes(id)) return actions.travel(id);
    const q = campApproach(roads, api.car(), camp, away);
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
    if (stop?.target && stop.far && actions.fare(stop.target) === 0) return actions.dropIn(stop.target);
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
    // 回到路上时一起撤掉未播完的发车、冲线镜头，让倒带和路遇恢复。
    api.raceLeft?.(r);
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
    const owner = p, price = equipPrice(p, id);
    if (p.money < price) throw Error('还差 ' + num(price - p.money) + ' 克朗');
    busy = true;
    try {
      await api.switchCar(id);
      // 读档、跳转都可能在车型加载期间取消本次换车。
      if (owner !== p || api.car().id !== id) throw Error('换车已取消');
      if (addCar(p, id)) p.money -= price;
      api.car().customize(p.setup[id]);
      api.save();
    } finally {
      busy = false;
    }
  }
  // 改完存下；改的是正开着的这台就马上装上去。
  function rework(id, change) {
    if (busy) throw Error('请等换车完成');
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
      const paint = vintagePaint(id);
      if (!p.liveries.includes(id) || !paint) return;
      Object.assign(setup, value ? paint : { finish: 0, stripe: 0, color: null });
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
      const { car, livery } = claimRelic(p, s.id);
      const title = car ? '找到 ' + cars[car].name : '旧款涂装';
      const detail = livery ? cars[livery].name + (car ? ' · 旧款涂装' : '') : '已送入车库';
      screen.notify(title, detail, 2, null, { rank: 3 });
    } else if (s.kind === 'hotspring') screen.notify('野温泉', s.name_zh);
    // 路书：环岛路上一百来处，收一处记一处；只写路名。
    else if (s.kind !== 'sight') screen.notify('路书 ' + p.discoveries.filter((id) => id.startsWith('survey-')).length + '/' + surveyed, s.name.split(' · ')[0], 2, null, { rank: 1, key: 'survey' });
    award(p, s.kind || 'roadBook');
    tell('find', { p, item: s, kind: s.kind || 'survey' });
    api.save();
  }
  async function discover(s) {
    photoLock = seconds + 3;
    // 经过景点时不借用驾驶相机、不传送。照片与提示分离，存储不可用也能收集。
    if (s.kind === 'sight') {
      collect(s);
      screen.freeze(postcardURL(s.id,true), s.name_zh);
      return;
    }
    busy = true;
    try {
      await api.look(s);
      collect(s);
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
    entry = best < entryRadius && Math.abs(car.speed) < entrySpeed ? nearest : null;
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
  function showMeter() {
    return p.intro >= 5 && !busy && !entry && !actions.ringActive() && !api.touring?.() && !api.onRoad() &&
      api.settings().showGoal !== false && !document.body.classList.contains('touring');
  }
  function step(dt, auto) {
    const car = api.car();
    seconds += dt;
    // 手机上进场卡与讲解共用一角。停在起点时先等着，避免在卡片背后把提示算作已读。
    const entryOpen = !race && entry && document.body.classList.contains('phone');
    screen.notices.step(dt, api.quiet() || entryOpen || (race && race.phase !== 'running') || document.body.classList.contains('film'), !!race, api.onRoad());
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
    if (km > 0 && !p.certificate) {
      const before = p.ring?.mask || 0;
      ringStep(p, car, km, dt, Date.now());
      const way = api.route();
      const active = way?.ringTarget != null && !race;
      if (p.certificate) {
        if (active) api.setNav(null);
        screen.notify('绕岛一圈', '已获证书　去护照的旅途页保存', 5, null, { rank: 3 });
        api.save();
      } else if (active) {
        if (p.ring && p.ring.mask !== before) {
          screen.notify('经过' + station(p.ring.last), '一号公路　' + amount(p.ring) + '/13 站', 3, null, { rank: 2 });
          api.save();
        }
        if (renewRing(p.ring, car, way)) {
          try {
            api.setNav(planRing(roads, p.ring, car, way.ringDirection));
          } catch {
            api.setNav(null);
            screen.notify('绕岛导航已暂停', '回到一号公路后可继续', 3);
          }
        }
      }
    }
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
      // 赛前倒数从 3.4 秒起步，和画面同步只报 3、2、1。
      const count = Math.min(3, Math.ceil(r.count));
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
          if (done) r.stamp = { elite: done, car: done.car };
        }
        r.marks = r.event.elite || stamped(p, area) || !r.success || !p.camps.includes(area) ? null : { gain: marks(p, area).have - was, ...marks(p, area), name: byId[area].name };
        tell('race', { p, race: r, reward: r.reward, car: car.id, first });
        settled(r, area);
        r.stop = r.follow || nextStop();
        // 同一场只给“再来”。冬季赛临时生成，按编号认。
        if (r.stop?.event?.id === r.event.id) r.stop = null;
        api.raceDone(r);
        if (r.event.type === 'rally' && r.reward.pb) p.ghosts[r.event.id] = r.trace;
        // 今日赛事：只记当天成绩
        const d = p.dailyRace;
        if (r.success && !r.rewound && d && d.id === r.event.id && d.date === dateKey() && (d.best == null || r.elapsed < d.best)) d.best = r.elapsed;
        api.save();
        api.flushSave?.();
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
    const route = api.route();
    challenges.mile = api.settings().unit === 'mile';
    challenges.step(dt, car, localChallenges, route?.challenge);
    if (seconds - lastScan >= 0.12) {
      scan(car, seconds - lastScan < 1 ? seconds - lastScan : 0);
      lastScan = seconds;
    }
    const due = seconds >= nextAward;
    if (due) {
      nextAward = seconds + 1;
      dailyBook(p);
      weekTick(p, car);
      checkFeats(p);
      honour.tell();
      saySteps();
      if (!race && !api.quiet() && !screen.notices.waiting) guide(p, learn, screen.tip);
    }
    // 进度读数每秒五次，主线照旧每秒一次。挑战退场立即恢复上一个目的地。
    if (due || seconds >= nextMeter) {
      nextMeter = seconds + .2;
      const board = showMeter() && challenges.meter(car, localChallenges, route);
      const was = timing;
      timing = !!board;
      if (board) return screen.goal(board);
      if (!was && !due) return;
      const way = actions.ringActive();
      if (way) {
        const mile = api.settings().unit === 'mile';
        const left = Math.max(0, way.length - way.progress) / (mile ? 1609.344 : 1000);
        screen.goal({ text: '绕岛 ' + amount(p.ring) + '/13　' + left.toFixed(1) + (mile ? ' 英里' : ' 公里'), name: sectionLabel(way) });
      } else screen.goal(goal());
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
          if (o.elite ? taken(p, o) : p.finishes[o.id]) ctx.stroke();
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
        }
      }
      const radius = Math.max(3 / k, 275), reach = r * Math.SQRT1_2 + radius;
      for (const s of searches) {
        if (Math.abs(s.x - x) > reach || Math.abs(s.y - y) > reach || p.discoveries.includes(s.id)) continue;
        ctx.fillStyle = 'rgba(242,193,78,.23)';
        ctx.beginPath();
        ctx.arc(s.x, -s.y, radius, 0, Math.PI * 2);
        ctx.fill();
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
      feats.resetPosition();
      survey.previous = null;
      previousKm = api.car().km;
      cell = '';
      warmId = '';
      warmTime = 0;
      challenges.cancel();
      nextMeter = 0;
    },
  };
}

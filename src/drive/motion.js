import { createVehicle } from '../core/vehicle.js';
import { createDriver, applyLevel } from '../core/driver.js';
import { applyFeel, FEELS } from '../core/feel.js';
import { roadJoinNormal } from '../world/road-section.js';
import { snapRoad } from '../world/navigation.js';
import { fordDistance, nearBuildings, rail } from '../world/objects.js';
import { landSurface, tune } from '../drivetrain.js';
import { makeSpec } from './specs.js';
import { writeSurfaces } from './surfaces.js';
import { buildSolids } from './solids.js';
import { solidRocks } from '../world/rocks.js';
import { createTerrain, OX, OY } from './terrain.js';

export const STEP = 1 / 60;
const none = [], clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const view = ['x', 'y', 'h', 'pitch', 'roll', 'steer', 'speed'];

// 驾驶内核和游戏之间的一层。x 东、y 北、h 高、heading 罗盘角；别处直接改这些字段，下一步开头推回刚体。
export class Motion {
  // climate：{ winter, wet }，roadAt：路况读取函数。台架里都可以不给。
  setupMotion({ ground, id, hubs, climate = null, roadAt = null }) {
    Object.assign(this, { ground, id, hubs, climate, km: 0 });
    this.settings ||= { assist: 'easy', brakeAssist: true };
    this.terrain = createTerrain(ground, landSurface, climate, roadAt);
    this.surfaces = [];
    this.centerContact = { nearest: {} };
    this.shown = {};
    this.last = {};
    this.travel = [0, 0, 0, 0];
    this.own = true;
    this.build();
  }
  build(setup = {}) {
    this.setup = setup;
    this.spec = tune(this.id, setup);
    const spec = applyFeel(makeSpec(this.id, this.hubs, setup), 'sim'), self = this;
    this.lift = this.spec.clearance - tune(this.id).clearance;
    this.wetGrip = -1;
    this.core = createVehicle(spec, this.terrain, { surfaces: this.surfaces, obstacles: { collide(car, dt) { self.set?.collide(car, dt); } } });
    this.driver = createDriver(this.core);
    this.level = null;
    this.weather();
    if (this.bank) {
      const { x, y, heading, speed } = this;
      this.settle(x, y, heading, speed);
    }
  }
  weather() {
    const wet = Math.round((this.climate?.wet() || 0) * 20) / 20, level = this.settings.assist || 'easy';
    if (wet !== this.wetGrip) writeSurfaces(this.surfaces, this.core.spec, this.setup, { wet: this.wetGrip = wet });
    if (level !== this.level) applyLevel(this.core, this.driver, this.level = level, FEELS.sim);
  }
  settle(x, y, heading, speed = 0) {
    this.terrain.forget();
    this.terrain.begin(Infinity, STEP, heading);
    this.core.reset({ x: x - OX, z: OY - y, heading: Math.PI - heading, speed, alongGround: true });
    this.terrain.forget();
    this.driver.reset();
    this.pullOut();
    this.stamp(this.last);
  }
  reset(x, y, heading) {
    this.set = null;
    this.water = this.terrain.water = 0;
    this.settle(x, y, heading);
    this.bank = [x, y, heading];
    this.stall = this.flipTime = this.impact = this.collisions = this.righted = this.depthMax = this.splashes = this.recoveries = 0;
    this.hit = null;
    this.minimumClearance = Infinity;
    if (this.finish) this.finish.brakeLamp.value = 0;
  }
  pullOut() {
    const b = this.core.body, { qx, qy, qz, qw } = b, cg = this.core.spec.cgHeight, f = this.core.geometry.a - this.core.spec.frontHub;
    const Xy = 2 * (qx * qy + qw * qz), Yx = 2 * (qx * qy - qw * qz), Yy = 1 - 2 * (qx * qx + qz * qz), Yz = 2 * (qy * qz + qw * qx);
    const Zx = 2 * (qx * qz + qw * qy), Zy = 2 * (qy * qz - qw * qx), Zz = 1 - 2 * (qx * qx + qy * qy);
    this.x = b.x - Yx * cg + Zx * f + OX;
    this.h = b.y - Yy * cg + Zy * f;
    this.y = OY - (b.z - Yz * cg + Zz * f);
    this.heading = Math.atan2(Zx, -Zz);
    this.pitch = Math.asin(clamp(Zy, -1, 1));
    this.roll = Math.atan2(Xy, Yy);
    this.vx = b.vx; this.vy = -b.vz; this.vz = b.vy;
    const { tel, controls, wheels } = this.core;
    this.speed = tel.speed;
    this.steer = -controls.steer;
    this.slip = Math.min(1, Math.abs(tel.vLat) / Math.max(3, Math.abs(this.speed)) + (controls.handbrake > .3 ? .3 : 0));
    // 掺着冰雪的路按占得多的那种算，扬尘和声音跟着它走。
    this.surface = wheels[0].surface;
    this.air = tel.grounded === 0;
    const s = (this.seen ||= []);
    s[0] = this.x; s[1] = this.y; s[2] = this.h; s[3] = this.heading; s[4] = this.vx; s[5] = this.vy; s[6] = this.vz;
  }
  // 车流相撞、赛事接触、跳台、明信片会直接改字段：差额推回刚体，挪得太远就在新位置重新放好。
  pushIn() {
    const s = this.seen, b = this.core.body;
    const x = this.x - s[0], y = this.y - s[1], h = this.h - s[2], a = wrap(this.heading - s[3]);
    const vx = this.vx - s[4], vy = this.vy - s[5], vz = this.vz - s[6];
    if (!x && !y && !h && !a && !vx && !vy && !vz) return;
    if (Math.hypot(x, y, h) > 4) return this.settle(this.x, this.y, this.heading, this.speed);
    if (a) {
      const sn = Math.sin(-a / 2), cs = Math.cos(a / 2), { qx, qy, qz, qw } = b;
      b.qx = cs * qx + sn * qz; b.qy = cs * qy + sn * qw; b.qz = cs * qz - sn * qx; b.qw = cs * qw - sn * qy;
    }
    b.x += x; b.z -= y; b.y += h; b.vx += vx; b.vz -= vy; b.vy += vz;
    this.core.sync();
  }
  // 脱困助力：松软地面上低速给油时沿车头推一把，到 7 m/s 退完。旧车没有坡道阻力，不补这一项两驱车会困在 15% 的草坡上
  crawl() {
    const c = this.core, b = c.body, k = 3.6, v = Math.abs(c.tel.speed);
    let loose = 0; for (const w of c.wheels) if (w.contact && w.surface !== 0) loose++;
    const gas = c.controls.throttle, dir = c.controls.reverse ? -1 : 1;
    if (!loose || gas < .15 || v > 7 || c.tel.grounded < 2) return;
    const Zx = 2 * (b.qx * b.qz + b.qw * b.qy), Zy = 2 * (b.qy * b.qz - b.qw * b.qx), Zz = 1 - 2 * (b.qx * b.qx + b.qy * b.qy);
    if (Math.abs(Zy) > .5) return;
    const f = c.spec.mass * k * gas * (loose / 4) * (1 - v / 7) * dir;
    c.push(b.x, b.y, b.z, Zx * f, Zy * f, Zz * f);
  }
  // 防翻：两侧轮载悬殊、车身侧倾超过 0.3 rad 时给一个回正力矩（一对竖直力），路口错台、岩坡上不至于滚成一团
  upright() {
    const c = this.core, b = c.body, r = this.roll, lean = Math.abs(r) - .3;
    if (lean < 0 || Math.abs(r) > 1.5) return;
    const { qx, qy, qz, qw } = b, Xx = 1 - 2 * (qy * qy + qz * qz), Xz = 2 * (qx * qz - qw * qy);
    const Zx = 2 * (qx * qz + qw * qy), Zy = 2 * (qy * qz - qw * qx), Zz = 1 - 2 * (qx * qx + qy * qy);
    const rate = b.wx * Zx + b.wy * Zy + b.wz * Zz, F = c.spec.mass * Math.max(-9, Math.min(9, -(Math.sign(r) * lean * 14 + rate * 2.4))) * .5;
    c.push(b.x + Xx, b.y, b.z + Xz, 0, F, 0); c.push(b.x - Xx, b.y, b.z - Xz, 0, -F, 0);
  }
  solids() {
    const { set, ground } = this;
    if (!ground.roads || (set && Math.hypot(this.x - set.cx, this.y - set.cy) < 32 && set.version === ground.geo.version)) return;
    this.set = buildSolids(ground, { nearBuildings, rail, rocks: solidRocks }, roadJoinNormal, this.x, this.y);
  }
  // 渡口按到中心的距离给水深，野外按水面网格。冬天的湖冻住了，车走在冰上。
  wade(dt) {
    const { ground } = this, center = ground.contact(this.x, this.y, this.h, this.centerContact);
    const road = center.hit, before = this.water > .025;
    this.hit = road || this.terrain.hit();
    this.water = 0;
    const ford = fordDistance(this.x, this.y);
    if (ford < 15 && !(road && road.s.edge.attr[4])) this.water = .14 * Math.max(0, 1 - (ford / 15) ** 2);
    else if (!road && !this.terrain.frozen(this.x, this.y)) this.water = ground.geo.waterDepth(this.x, this.y);
    this.terrain.water = this.water;
    if (this.water > .025 && !before) this.splashes++;
    this.depthMax = Math.max(this.depthMax, this.water);
    if (this.water < .015 && !this.air) { this.bank[0] = this.x; this.bank[1] = this.y; this.bank[2] = this.heading; }
    this.stall = this.water > this.spec.wade ? this.stall + dt : 0;
    if (this.stall <= 1.25) return false;
    const { recoveries, depthMax, splashes, bank } = this;
    // 从水中存档恢复时可能没有上一处干地，取最近可通行的道路重新起步。
    if (ground.geo.waterDepth(bank[0], bank[1]) > this.spec.wade) {
      const dry = snapRoad(ground.roads, bank[0], bank[1]);
      // 路段的方向和行驶方向无关，掉头的话放回去就是逆行。
      const way = Math.sin(bank[2]) * dry.s.dx + Math.cos(bank[2]) * dry.s.dy < 0 ? -1 : 1;
      this.reset(dry.x, dry.y, Math.atan2(way * dry.s.dx, way * dry.s.dy));
    } else this.reset(...bank);
    Object.assign(this, { recoveries: recoveries + 1, depthMax, splashes });
    return true;
  }
  // 弯前替玩家先踩一脚。
  brakeHelp() {
    const center = this.hit, v = this.speed;
    if (!this.settings.brakeAssist || !center || v < 12) return 0;
    const sn = Math.sin(this.heading), cs = Math.cos(this.heading), s = center.s;
    const [, , ux, uy] = this.ground.roads.ahead(center, sn * s.dx + cs * s.dy > 0 ? 1 : -1, v * 1.3);
    const bend = Math.acos(clamp(ux * sn + uy * cs, -1, 1));
    return clamp((v - Math.sqrt((6.4 * v) / Math.max(.03, bend))) / 8, 0, .85);
  }
  step(dt, input) {
    this.pushIn();
    this.weather();
    this.solids();
    if (this.wade(dt)) return;
    const { terrain, core, driver } = this;
    terrain.decks = this.set?.decks || none;
    terrain.over = this.set?.over || none;
    terrain.begin(this.h, dt, this.heading);
    const gas = this.stall ? 0 : input.gas, brake = input.pilot ? input.brake : Math.max(input.brake, this.brakeHelp());
    driver.options.autoReverse = !input.pilot;
    // applyLevel 会把它改回自动，所以每步都写。
    driver.options.gears = input.pilot ? 'auto' : this.settings.gears || 'auto';
    driver.update(dt, input.pilot
      ? { steerAngle: -input.steer * .53, throttle: gas, brake, handbrake: 0, reverse: false }
      : { steer: input.steer, throttle: gas, brake, handbrake: Number(input.hand) || 0, analogSteer: !!input.analog, analogPedals: !!input.analogPedals, shift: input.shift || 0 });
    this.crawl();
    this.upright();
    core.step(dt);
    const { tel, controls } = core;
    if (!Number.isFinite(core.body.x + core.body.y + core.body.qw)) return this.reset(...this.bank);
    this.flipTime = Math.abs(tel.speed) < 6 && Math.abs(this.roll) > 1.2 ? this.flipTime + dt : 0;
    if (this.flipTime > 2) {
      this.flipTime = 0;
      this.righted++;
      return this.settle(this.x, this.y, this.heading);
    }
    this.impact = Math.max(this.impact * Math.exp(-dt * 5), Math.min(1, tel.worldHit / 6));
    if (tel.worldHit > .5 && tel.contacts.some((c) => c.first)) this.collisions++;
    this.km += Math.hypot(core.body.vx, core.body.vz) * dt / 1000;
    this.pullOut();
    this.minimumClearance = Math.min(this.minimumClearance, this.h + this.spec.clearance - terrain.floor());
    if (this.finish) this.finish.brakeLamp.value = controls.reverse ? 0 : Math.min(1, (controls.brake || 0) * 8);
  }
  // 每个物理步开头记一次，自动驾驶直接改位置时也要记。
  mark() { this.stamp(this.last); }
  stamp(out) {
    for (const k of view) out[k] = this[k];
    out.heading = this.heading;
    out.wheels ||= [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) out.wheels[i] = this.core.wheels[i].shown - this.core.wheels[i].droop;
  }
  // 画面在两步之间插值。画完必须 endView，物理读的始终是最后一步。
  beginView(alpha) {
    const a = this.last, b = this.shown;
    this.stamp(b);
    this.own = this.seen[0] === this.x && this.seen[1] === this.y;
    const near = Math.hypot(b.x - a.x, b.y - a.y) < 4;
    this.travel = b.wheels.map((v, i) => near ? a.wheels[i] + (v - a.wheels[i]) * alpha : v);
    if (!near) return;
    for (const k of view) this[k] = a[k] + (b[k] - a[k]) * alpha;
    this.heading = a.heading + wrap(b.heading - a.heading) * alpha;
  }
  endView() {
    for (const k of view) this[k] = this.shown[k];
    this.heading = this.shown.heading;
  }
}

// 胎印、近轮抛料和接地阴影共用。车身已经按显示帧插值，不能再加一次物理步的位移。
const widths = new WeakMap();
function tyreWidth(w) {
  const geo = w.spin?.children[0]?.geometry;
  if (!geo) return Math.max(.16, Math.min(.48, w.R * .69));
  let width = widths.get(geo);
  if (!width) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    width = geo.boundingBox.max.x - geo.boundingBox.min.x;
    widths.set(geo, width);
  }
  return Math.min(.58, Math.max(.12, width * Math.abs(w.scale[0])));
}

/** 取承重轮胎下缘中点，坐标同车身的 Three 场景，fx、fz 沿胎面朝前。倒车仍用有符号的 vLong。 */
export function tyreContact(car, i, ox, oy, out) {
  const w = car.wheels?.[i], t = car.core?.wheels[i];
  if (!w || !t?.contact || !(t.load > 0) || car.air || car.own === false) return false;
  // 对应 vehicle.draw 的 YXZ。轮毂坐标已包含悬挂行程并抵消车身升高。
  const hub = w.pivot?.position, lift = car.lift || 0;
  const x = hub?.x ?? w.x, z = hub?.z ?? w.z, y = hub ? hub.y - w.R : (car.travel?.[i] || 0) - lift;
  const ch = Math.cos(car.heading), sh = Math.sin(car.heading);
  const cr = Math.cos(car.roll), sr = Math.sin(car.roll), cp = Math.cos(car.pitch), sp = Math.sin(car.pitch);
  const left = x * cr - y * sr, up = y * cr + x * sr, forward = z * cp - up * sp;
  out.x = car.x - ox - ch * left + sh * forward;
  out.y = car.h + lift + z * sp + up * cp;
  out.z = oy - car.y - sh * left - ch * forward;
  // 胎面正向也随车身旋转后再投到 XZ，兼顾横坡和大转角。
  const yaw = w.pivot?.rotation.y ?? (w.front ? -car.steer : 0);
  const ls = Math.sin(yaw), lateral = ls * cr, longitudinal = Math.cos(yaw) * cp - ls * sr * sp;
  const len = Math.hypot(lateral, longitudinal) || 1;
  out.fx = (-ch * lateral + sh * longitudinal) / len;
  out.fz = (-sh * lateral - ch * longitudinal) / len;
  out.width = tyreWidth(w); out.radius = w.R;
  out.load = Math.min(1.5, t.load / (car.core.spec.mass * 9.81 * .25));
  out.vLong = t.vLong; out.vLat = t.vLat;
  out.spin = t.omega * (t.rollingRadius || w.R) - t.vLong;
  out.surface = t.surface; out.other = t.other; out.mix = t.mix || 0;
  out.depth = Math.max(t.wade || 0, car.water || 0);
  out.nx = t.nx; out.ny = t.ny; out.nz = t.nz;
  return true;
}

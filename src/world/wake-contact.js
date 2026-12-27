// 水纹和飞沫共用同一对迎水轮。车辆局部的 +z 为车头，大地坐标的 +y 为北。
// 只读驾驶层给出的水深，不改浅滩的可行驶范围。
export function wakeContact(car, out) {
  const v = Math.abs(car.speed);
  if (car.air || !(car.water > 0 && v > 0)) return 0;
  const dir = car.speed < 0 ? -1 : 1;
  const leading = car.wheels[dir < 0 ? 2 : 0], trailing = car.wheels[dir < 0 ? 0 : 2];
  out.ux = Math.sin(car.heading) * dir;
  out.uy = Math.cos(car.heading) * dir;
  out.half = Math.abs(leading.x);
  out.lead = Math.abs(leading.z);
  out.rear = Math.abs(trailing.z);
  out.speed = v;
  // 低速浅水留下两道细痕，进入约半轮深的水时逐渐饱和。
  const depth = Math.min(1, car.water / .17), speed = Math.min(1, v / 13);
  return Math.sqrt(depth) * speed * (2 - speed);
}

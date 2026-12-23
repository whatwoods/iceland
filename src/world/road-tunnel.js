// 隧道里的光：顶灯每 12 米一盏，路面和洞壁在材质里按里程直接算；
// 这里把车旁的四盏灯写进近处灯表，并压低洞里的天光和日光，让车身也落在淡暖白的灯下。
export const TUNNEL_SPACING = 12;

export function tunnelLighting(climate, light, ambient) {
  const u = climate.u;
  // 天气每帧重写灯的强度；暂停时不重写，记下原值免得连乘。
  const kept = [light, ambient].map((of) => ({ of, base: of.intensity, wrote: NaN }));
  return (car, ox, oy) => {
    const hit = car.hit, s = hit?.s;
    let depth = 0;
    if (s?.edge.attr[5]) {
      const station = s.along + s.len * hit.t;
      depth = Math.min(1, Math.min(station, s.edge.length - station) / 38);
    }
    for (const [i, k] of kept.entries()) {
      if (k.of.intensity !== k.wrote) k.base = k.of.intensity;
      k.of.intensity = k.wrote = k.base * (1 - (i ? .66 : .95) * depth);
    }
    const lamp = car.finish.tunnel?.value;
    lamp?.set(depth, 0);
    if (depth <= .05) return;
    const station = s.along + s.len * hit.t, ux = s.dx / s.len, uy = s.dy / s.len;
    // 车顶正对着灯时最亮。
    lamp?.set(depth, .5 + .5 * Math.cos(station / TUNNEL_SPACING * 2 * Math.PI));
    const first = Math.floor(station / TUNNEL_SPACING) - 1;
    const x = s.x + s.dx * hit.t, y = s.y + s.dy * hit.t;
    for (let i = 0; i < 4; i++) {
      const d = (first + i) * TUNNEL_SPACING - station;
      u.lampP.value[i].set(x + ux * d - ox, car.h + 4.6, oy - y - uy * d, 1 / 196);
      u.lampC.value[i].set(14.5 * depth, 12.6 * depth, 9.6 * depth, 0);
    }
    u.lampN.value = 4;
  };
}

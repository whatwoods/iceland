// 只查询已提交的街景。道路装饰、地标和牧场分别换批，不能按车位重新推算哪道栏杆还在。
export function streetSolids(ground, x, y, R, wall, post, box, light) {
  function fixtures(items) {
    for (const p of items) {
      if (p.bx !== undefined) {
        const r = p.r ?? .047, range = R + r;
        if (x < Math.min(p.x, p.bx) - range || x > Math.max(p.x, p.bx) + range ||
            y < Math.min(p.y, p.by) - range || y > Math.max(p.y, p.by) + range) continue;
        wall(p.x, p.y, p.bx, p.by, p.bottom, p.top, p.material ?? 'post', r);
      } else if (p.w) {
        if (Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) > R + p.w + p.d) continue;
        box(p.x, p.y, p.w / 2, p.d / 2, Math.cos(p.a), Math.sin(p.a), p.bottom, p.top, 'concrete', .02);
      } else if (Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= R + p.r) {
        if (p.mass) light(p);
        else post(p.x, p.y, p.r, p.bottom, p.top, p.material);
      }
    }
  }
  if (ground.raceProps) fixtures(ground.raceProps);
  if (ground.roamProps) fixtures(ground.roamProps);
  if (ground.street) fixtures(ground.street);
  if (ground.geo.siteFixtures) for (const items of ground.geo.siteFixtures.values()) fixtures(items);
  if (ground.pens) for (const row of ground.pens) {
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i];
      if (Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) > R + 6) continue;
      wall(a.x, a.y, b.x, b.y, Math.min(a.h, b.h), Math.max(a.h, b.h) + 1.22, 'post', .065);
    }
  }
}

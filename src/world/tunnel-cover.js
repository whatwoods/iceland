import { roadJoinNormal } from './road-junction.js';
import { addArcRows, arcFrame, roadArcs } from './road-arc.js';
import { smoothFraction } from './road-section.js';

// 路床是单值高程场，隧道内要低于车轮，山坡却需要保留开挖前的高程。
// 只对覆土段生成第二层朝上的地表，跟外圈路床同时换入。背面剔除，洞内仍看原拱顶。
export function* tunnelCover(ground, segments, bx = 0, by = 0, span = Infinity) {
  const position = [], uv = [], index = [];
  const { roads } = ground;
  function triangle(a, b, c) {
    const x = position[3 * a], y = position[3 * a + 1];
    // 急弯内侧，最外一列延长后的截线偶尔会相交。不让翻向洞底的三角形挡住视线。
    if ((position[3 * b] - x) * (position[3 * c + 1] - y) > (position[3 * c] - x) * (position[3 * b + 1] - y))
      index.push(a, b, c);
  }
  for (const s of segments) {
    const e = s.edge, left = [-s.dy / s.len, s.dx / s.len];
    if (e.cut) continue;
    const portalA = !roads.links[e.a].some(([other]) => other !== e && other.attr[5]);
    const portalB = !roads.links[e.b].some(([other]) => other !== e && other.attr[5]);
    const side = s.half + (e.street || e.access ? 0 : .85), wall = side * .96, toe = side + 9;
    const offsets = [-150, -56, -24, -toe, -wall, 0, wall, toe, 24, 56, 150];
    const nearPortal = (portalA && s.along < 35) || (portalB && e.length - s.along - s.len < 35);
    const n = Math.ceil(s.len / (nearPortal ? 6 : 16));
    let prev, last = -1;
    function row({ x, y, z, normal, blend }) {
      const first = position.length / 3;
      for (const offset of offsets) {
        const d = Math.abs(offset);
        // 负步长区分于常规地形环。uv 存拱顶最低净空和自洞口到原山坡的过渡。
        position.push(x + normal[0] * offset, y + normal[1] * offset, -1 - d);
        uv.push(z + (d <= wall ? 5.47 : -1.2 - (d - toe) * 1.2), blend);
      }
      return first;
    }
    const arcs = roadArcs(roads, s), rows = [], frame = {};
    for (let j = 0; j <= n; j++) rows.push(j / n);
    addArcRows(rows, s, arcs, .055);
    for (let j = 0; j < rows.length; j++) {
      const t = rows[j], at = s.along + t * s.len;
      const norm = t === 0 || t === 1 ? roadJoinNormal(roads, s, t === 1, left) : left;
      const { x, y, nx, ny } = arcFrame(s, t, arcs, frame, norm);
      // 路网索引可能返回几公里的长直段，截到路床外两三格即止。
      if (x < bx - 48 || x > bx + span + 48 || y < by - 48 || y > by + span + 48) continue;
      const z = ground.roadHeight(s, t), type = ground.geo.type(x, y);
      const depth = Math.min(portalA ? at : 25, portalB ? e.length - at : 25);
      const normal = [nx, ny];
      const cur = { x, y, z, normal, blend: smoothFraction(depth / 25), buried: type > 0 && ground.natural(x, y, type) > z + 4 };
      // 水下隧道、城区下穿和本来就露出混凝土的引道不加山体。
      if (prev && (prev.buried || cur.buried)) {
        const a = last >= 0 ? last : row(prev), b = row(cur);
        for (let i = 0; i < offsets.length - 1; i++) {
          triangle(a + i, b + i, a + i + 1);
          triangle(b + i, b + i + 1, a + i + 1);
        }
        last = b;
      } else last = -1;
      prev = cur;
      if ((j & 15) === 15) yield;
    }
    yield;
  }
  if (index.length) return {
    position: new Float32Array(position),
    uv: new Float32Array(uv),
    index: position.length / 3 < 65536 ? new Uint16Array(index) : new Uint32Array(index),
  };
}

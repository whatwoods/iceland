import { Vector3 } from 'three';

// 临时布景每帧重画，只有当前展示的集合变化时才让驾驶重建碰撞。
export function eventFixtures(ground, key, clock) {
  const props = new Map(), items = [], axis = new Vector3();
  let owner, count = 0;
  function add(part) { items[count++] = part; }
  return {
    begin(event) {
      if (event !== owner) {
        owner = event;
        props.clear();
      }
      count = 0;
    },
    add,
    light(node, ox, oy, r, height, mass, material) {
      const x = node.position.x + ox, y = oy - node.position.z, bottom = node.position.y;
      const id = Math.round(x * 16) * 2 ** 24 + Math.round(y * 16);
      let p = props.get(id);
      if (!p || (!p.body?.released && p.bottom !== bottom)) {
        p = { x, y, bottom, top: bottom + height, r, mass, material };
        props.set(id, p);
      }
      if (p.body?.released) {
        const t = Math.min(1, Math.max(0, (clock.value - (p.hit ??= clock.value)) / .25));
        axis.set(p.body.vz, 0, -p.body.vx).normalize();
        node.rotateOnWorldAxis(axis, Math.PI * .5 * t * (2 - t));
        node.position.y += .04 * t;
        node.updateMatrix();
      }
      add(p);
    },
    commit() {
      items.length = count;
      const last = ground[key];
      if (!count) ground[key] = null;
      else if (last?.length !== count || items.some((p, i) => p !== last[i])) ground[key] = items.slice();
    },
  };
}

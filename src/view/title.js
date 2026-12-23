// 压在车后面的大字：一块跟着镜头走的牌子，立在车身后几米，车和前景自然挡住它。
import * as T from 'three';
import { screen } from '../ui/screen.js';
const PX = 340;
export function bigTitle(scene) {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = T.LinearFilter;
  const material = new T.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.03, fog: false, toneMapped: false, opacity: 0 });
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  // 先画并写深度：远处的半透明物不盖过来，车窗在它前面照常透。
  mesh.renderOrder = -1;
  mesh.visible = false;
  // 只给主镜头看，水面和车身倒影里不出现。
  mesh.layers.set(5);
  scene.add(mesh);
  const at = new T.Vector3(), dir = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3();
  let key = '', aspect = 1, age = 0, want = false, place = {}, drawing = 0;
  async function draw(text, color, digits) {
    const ticket = ++drawing, font = digits ? '860 ' + PX + 'px "Gale Num"' : '400 ' + PX + 'px Gale';
    await document.fonts?.load(font, text).catch(() => {});
    if (ticket !== drawing) return;
    g.font = font;
    const w = Math.ceil(g.measureText(text).width + PX * 0.4);
    canvas.width = Math.min(4096, w);
    canvas.height = Math.round(PX * 1.16);
    g.setTransform(canvas.width / w, 0, digits ? -0.16 : 0, 1, digits ? PX * 0.16 : 0, 0);
    g.font = font;
    g.textBaseline = 'alphabetic';
    g.fillStyle = color;
    g.fillText(text, PX * 0.18, PX * 0.95);
    aspect = w / canvas.height;
    map.dispose();
    map.needsUpdate = true;
    age = 0;
  }
  return {
    /** place：x、y 是屏幕上的中心（−1..1），w、h 是最多占屏幕宽高的几成。 */
    show(text, { color = '#ffffff', digits = false, x = 0, y = 0.4, w = 0.9, h = 0.5, glow = 1.7 } = {}) {
      place = { x, y, w, h };
      material.color.setScalar(glow);
      want = true;
      const next = text + color + digits;
      if (key !== next) draw(text, color, digits);
      key = next;
      mesh.visible = true;
    },
    hide() { want = false; },
    update(camera, car, ox, oy, dt) {
      if (!mesh.visible) return;
      camera.layers.enable(5);
      age += dt;
      material.opacity = Math.max(0, Math.min(1, material.opacity + (want ? dt * 3.2 : -dt * 6)));
      if (!want && !material.opacity) return void (mesh.visible = false);
      camera.updateMatrixWorld();
      camera.getWorldDirection(dir);
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      at.set(car.x - ox, car.h + 0.8, oy - car.y).sub(camera.position);
      const depth = Math.max(4, at.dot(dir) + 3), tall = Math.tan((camera.fov * Math.PI) / 360) * depth, wide = tall * camera.aspect;
      let h = place.h * 2 * tall, w = h * aspect;
      if (w > place.w * 2 * wide) { w = place.w * 2 * wide; h = w / aspect; }
      // 出现时从右边滑进来。
      const slide = want ? (1 - Math.min(1, age * 2.4)) ** 3 * 0.35 : 0;
      mesh.position.copy(camera.position).addScaledVector(dir, depth).addScaledVector(right, (place.x + slide) * wide).addScaledVector(up, place.y * tall);
      mesh.quaternion.copy(camera.quaternion);
      mesh.scale.set(w, h, 1);
    },
    get on() { return mesh.visible; },
  };
}
/** 首页地名的摆法：手机居中铺满，电脑靠右给左边菜单让位。 */
export const homeTitle = () => (screen.pc ? { x: 0.2, y: 0.4, w: 0.72, h: 0.44 } : { x: 0, y: 0.32, w: 0.86, h: 0.6 });

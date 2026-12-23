// 给涂装和奖品车拍一张透明底的定妆照。渲染器用完就放掉，照片留几张。
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { showCar } from '../car-looks.js';
import { carGeometry, loadCar } from '../fleet.js';
import { cars, colors } from '../drivetrain.js';

const W = 1100, H = 560, kept = new Map();
let queue = Promise.resolve();
/** look 是 { color, finish, stripe }，不给就用原厂色。失败时给空。 */
export function carShot(id, look = {}) {
  const key = [id, look.color, look.finish, look.stripe].join();
  if (!kept.has(key)) {
    if (kept.size > 5) kept.delete(kept.keys().next().value);
    const job = queue.then(() => shoot(id, look)).catch((e) => (console.warn(e), kept.delete(key), null));
    queue = job;
    kept.set(key, job);
  }
  return kept.get(key);
}
// 和 vehicle.js 车身着色里的条纹同一套算法。
function stripes(material, kind) {
  if (!kind) return;
  material.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 panel;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n panel=position;');
    s.fragmentShader = 'varying vec3 panel;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n if(panel.y>.55)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72),1.-smoothstep(.045,.065,abs(abs(panel.x+' + (kind > 3 ? '.32' : '0.') + ')-' + ((kind % 3) * 0.15).toFixed(2) + ')));');
  };
}
async function shoot(id, look) {
  const it = carGeometry(await loadCar(id));
  let s, n = 0;
  do {
    s = it.next();
    if (++n % 40 === 0) await new Promise(requestAnimationFrame);
  } while (!s.done);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  try {
    renderer.setSize(W, H, false);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    const scene = new T.Scene(), camera = new T.PerspectiveCamera(20, W / H, 0.1, 80), pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new T.DirectionalLight(0xfff3e0, 2);
    key.position.set(-3, 7, 6);
    const car = showCar(id, s.value, { color: colors[look.color] ?? cars[id].paint, finish: look.finish || 0 });
    car.traverse((o) => o.material?.isMeshPhysicalMaterial && stripes(o.material, look.stripe));
    car.rotation.y = -0.72;
    scene.add(key, new T.HemisphereLight(0xdfe8f0, 0x2a2622, 0.7), car);
    // 按车身八个角把画面撑满。
    const box = new T.Box3().setFromObject(car), mid = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
    const far = Math.max(size.x / (W / H), size.y) / 2 / Math.tan((10 * Math.PI) / 180) * 1.06 + size.z / 2;
    camera.position.set(mid.x, mid.y + far * 0.17, mid.z + far);
    camera.lookAt(mid);
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    out.getContext('2d').drawImage(renderer.domElement, 0, 0);
    car.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    scene.environment.dispose();
    return out.toDataURL('image/png');
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

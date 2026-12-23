// 车库的转台：独立的小渲染器，只在车库开着时存在。画布透明，车名是画布后面的字，车自然挡住它。
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { showCar } from '../car-looks.js';
import { carGeometry, loadCar } from '../fleet.js';
import { cars, colors } from '../drivetrain.js';
import { liftBy } from '../drive/parts.js';

export function turntable(holder) {
  let renderer = null, scene, camera, room, canvas, group = null, raf = 0, ticket = 0;
  let spin = -0.62, turn = 0, idle = 0, drag = null, drop = 0, speed = 0, ride = 0, last = 0;
  const cache = new Map(), stripe = { value: 0 };

  holder.onpointerdown = (e) => {
    holder.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, spin };
  };
  holder.onpointermove = (e) => {
    if (!drag) return;
    spin = drag.spin + (e.clientX - drag.x) * 0.012;
    idle = performance.now();
  };
  holder.onpointerup = holder.onpointercancel = () => (drag = null);

  function start() {
    if (renderer) return;
    // 每次打开换一块新画布：上次关闭时已主动丢弃上下文。
    canvas = document.createElement('canvas');
    holder.replaceChildren(canvas);
    renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    scene = new T.Scene();
    const pmrem = new T.PMREMGenerator(renderer), box = new RoomEnvironment();
    room = pmrem.fromScene(box, 0.04);
    scene.environment = room.texture;
    pmrem.dispose();
    box.dispose?.();
    camera = new T.PerspectiveCamera(26, 1, 0.1, 80);
    const key = new T.DirectionalLight(0xfff3e0, 1.7);
    key.position.set(-4, 7, 5);
    scene.add(key, new T.HemisphereLight(0xdfe8f0, 0x2a2622, 0.6), shade());
    idle = 0;
    last = performance.now();
    addEventListener('resize', fit);
    raf = requestAnimationFrame(frame);
  }
  // 车下的柔影，压在强调色地面上。
  function shade() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,.8)');
    grad.addColorStop(0.55, 'rgba(0,0,0,.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.004;
    mesh.name = 'shade';
    return mesh;
  }
  async function model(id) {
    if (cache.has(id)) return cache.get(id);
    const steps = carGeometry(await loadCar(id));
    let s, n = 0;
    do {
      s = steps.next();
      if (++n % 40 === 0) await new Promise(requestAnimationFrame);
    } while (!s.done);
    // 关掉以后才读完的不留。
    if (renderer) cache.set(id, s.value);
    return s.value;
  }
  // 线条贴纸和路上的画法一致（vehicle.js）。
  function striped(material) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.stripeMode = stripe;
      shader.vertexShader = 'varying vec3 panel;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n panel=position;');
      shader.fragmentShader = 'varying vec3 panel;uniform float stripeMode;\n' + shader.fragmentShader.replace('#include <alphamap_fragment>', `
        if(stripeMode>.5 && panel.y>.55){
          float d=abs(abs(panel.x+(stripeMode>3.?.32:0.))-.15*mod(stripeMode,3.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72),1.-smoothstep(.045,.065,d));
        }
        #include <alphamap_fragment>`);
    };
    material.customProgramCacheKey = () => 'garage-paint';
  }
  function clear() {
    if (!group) return;
    scene.remove(group);
    group.traverse((o) => o.material?.dispose());
    group = null;
  }
  async function show(id, look = {}) {
    const mine = ++ticket, fresh = group?.userData.id !== id, m = await model(id);
    if (mine !== ticket || !renderer) return;
    clear();
    group = showCar(id, m, { color: colors[look.color] ?? cars[id].paint, finish: look.finish });
    group.traverse((o) => o.material?.isMeshPhysicalMaterial && striped(o.material));
    stripe.value = look.stripe || 0;
    group.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(group), size = box.getSize(new T.Vector3());
    Object.assign(group.userData, { id, floor: -box.min.y, radius: Math.hypot(size.x, size.z) / 2, height: size.y, lift: m.lift });
    scene.getObjectByName('shade').scale.set(size.x * 1.75, size.z * 1.35, 1);
    ride = liftBy(look.lift);
    if (fresh) {
      drop = 0.16;
      speed = 0;
    }
    scene.add(group);
    fit();
  }
  function fit() {
    if (!renderer) return;
    const w = holder.clientWidth, h = holder.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 车转到任何角度都完整留在画面里：横着看最长，竖着看车高加俯角。
    const u = group?.userData || { radius: 2.4, height: 1.5 }, tan = Math.tan((camera.fov * Math.PI) / 360);
    const d = u.radius + Math.max(u.radius / (tan * camera.aspect), (u.height * 0.5 + u.radius * 0.24) / tan) * 1.03;
    const y = u.height * 0.44;
    camera.position.set(0, y + d * 0.2, d * 0.98);
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!drag && now - idle > 2500) spin += dt * 0.21;
    if (group) {
      // 换件时车身沉一下再弹回来。
      speed += (-drop * 190 - speed * 13) * dt;
      drop += speed * dt;
      turn *= Math.exp(-dt * 4);
      group.rotation.y = spin + turn;
      group.position.y = group.userData.floor;
      group.children[0].position.y = group.userData.lift + ride + Math.max(-0.07, drop);
    }
    renderer.render(scene, camera);
  }
  return {
    start,
    show,
    fit,
    /** 装上件：车身沉一下。 */
    thump() { speed = -1.5; },
    /** 买到车：转一整圈亮相。 */
    parade() { turn = -Math.PI * 2; speed = -1.2; idle = performance.now() + 1500; },
    stop() {
      ticket++;
      cancelAnimationFrame(raf);
      removeEventListener('resize', fit);
      if (!renderer) return;
      clear();
      // 关闭时释放几何和上下文，回到驾驶不占显存。
      for (const m of cache.values()) for (const g of [...Object.values(m.geo), ...Object.values(m.wheelGeo)]) g.dispose();
      cache.clear();
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
      });
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
      holder.replaceChildren();
    },
    get running() { return !!renderer; },
  };
}

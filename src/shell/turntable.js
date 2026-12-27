// 车库的转台：独立的小渲染器，只在车库开着时存在。画布透明，车名是画布后面的字，车自然挡住它。
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { loadCockpit } from '../cockpit.js';
import { numberPlate, mileage } from '../number-plate.js';
import { studio } from './studio.js';
import { showCar, seatView } from '../car-looks.js';
import { carGeometry, loadCar } from '../fleet.js';
import { cars, colors } from '../drivetrain.js';
import { coatGLSL } from '../coat-art.js';
import { liftBy } from '../drive/parts.js';

export function turntable(holder, km = () => 0) {
  let renderer = null, scene, camera, room, canvas, group = null, raf = 0, ticket = 0;
  let spin = -.91, turn = 0, idle = 0, drag = null, drop = 0, speed = 0, ride = 0, last = 0;
  const cache = new Map(), stripe = { value: 0 };

  let hall, stand, seat, subject, loadSeat, readout, onFailure, inside = false;
  let pitch = .14, zoom = 1, yaw = 0, tilt = -.13;
  let dirty=true, dark=false, primary, fill;
  let lastGauge=0,lastDraw=-Infinity,rest=false;
  function lights(night=dark) {
    dark=!!night && !!stand;
    if(!renderer)return;
    primary.intensity=dark?.44:1.7;
    fill.intensity=dark?.21:.6;
    if (group) {
      const lamps=group.userData.lamps;
      lamps.night.value=dark?1:.12;
      lamps.brake.value=dark?.17:.05;
    }
    hall?.contrast(dark);
    hall?.light(!!stand, !!subject?.inside, getComputedStyle(holder).getPropertyValue('--y').trim());
    if (subject?.inside) hall.settle(seat,subject.eye[1]+group.userData.lift+ride+group.userData.floor);
    dirty=true;
  }
  const pads = new Map();
  const clamp = T.MathUtils.clamp;
  function anchor() {
    const [a,b] = [...pads.values()];
    drag = !a ? null : { ...a, spin, pitch, yaw, tilt, zoom, gap:b ? Math.max(5,Math.hypot(a.x-b.x,a.y-b.y)) : 0 };
  }
  function closeness(v) {
    zoom = clamp(v, .66, 1.18);
    idle = performance.now();
    aim();
  }
  holder.onpointerdown = (e) => {
    if (e.button !== 0) return;
    holder.setPointerCapture(e.pointerId);
    pads.set(e.pointerId, {x:e.clientX, y:e.clientY});
    anchor();
  };
  holder.onpointermove = (e) => {
    if (!drag || !pads.has(e.pointerId)) return;
    pads.set(e.pointerId, {x:e.clientX, y:e.clientY});
    const [a,b] = [...pads.values()];
    if (stand && b) {
      closeness(drag.zoom * drag.gap / Math.max(5, Math.hypot(a.x-b.x, a.y-b.y)));
      return;
    }
    const dx = a.x - drag.x, dy = a.y - drag.y;
    if (subject?.inside) {
      yaw = clamp(drag.yaw + dx * .004, -1.15, 1.15);
      tilt = clamp(drag.tilt + dy * .0038, -.69, .18);
    } else {
      spin = drag.spin + dx * (stand ? .008 : .012);
      if (stand) pitch = clamp(drag.pitch + dy * .003, -.022, .7);
    }
    idle = performance.now(); dirty = true;
    if (stand) aim();
  };
  holder.onpointerup = holder.onpointercancel = holder.onlostpointercapture = e => {
    if (pads.delete(e.pointerId)) anchor();
  };
  holder.onwheel = e => {
    if (!stand) return;
    e.preventDefault();
    closeness(zoom * Math.exp(clamp(e.deltaY, -200, 200) * .0014));
  };
  function reset() {
    pitch = .14; zoom = 1; yaw = 0; tilt = -.13;
    spin = -.9; idle = performance.now(); turn = drop = speed = 0;
    pads.clear(); drag = null;
    aim();
  }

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
    const key = primary = new T.DirectionalLight(0xfff3e0, 1.7);
    key.position.set(-4, 7, 5);
    fill = new T.HemisphereLight(0xdfe8f0, 0x2a2622, 0.6);
    scene.add(key,fill,shade());
    const contacts = new T.Group();
    contacts.name = 'footprints';
    const patch = shade();
    patch.name = 'tyre-patch';
    patch.material.opacity = .94;
    contacts.add(patch, patch.clone(), patch.clone(), patch.clone());
    scene.add(contacts);
    idle = 0;
    last = performance.now();
    addEventListener('resize', fit);
    dirty=true; rest=false; dark=false; lastDraw=-Infinity;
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
  const release = m => {
    for (const g of [...Object.values(m.geo), ...Object.values(m.wheelGeo)]) g.dispose();
  };
  async function model(id, mine) {
    if (cache.has(id)) {
      const m = cache.get(id);
      cache.delete(id);
      cache.set(id, m);
      return m;
    }
    const file = await loadCar(id);
    if (mine !== ticket || !renderer) return;
    const steps = carGeometry(file);
    let s, n = 0;
    do {
      s = steps.next();
      if (!s.done && ++n % 40 === 0) {
        await new Promise(requestAnimationFrame);
        if (mine !== ticket || !renderer) return;
      }
    } while (!s.done);
    // 转台只留最近四台的网格。车库关掉时再统一释放。
    cache.set(id, s.value);
    if (cache.size > 4) {
      const oldest = cache.keys().next().value;
      release(cache.get(oldest));
      cache.delete(oldest);
    }
    return s.value;
  }
  // 线条贴纸和路上的画法一致（vehicle.js）。
  function striped(material) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.stripeMode = stripe;
      shader.vertexShader = 'varying vec3 panel;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n panel=position;');
      shader.fragmentShader = 'varying vec3 panel;uniform float stripeMode;\n' + coatGLSL + shader.fragmentShader.replace('#include <alphamap_fragment>', `
        diffuseColor.rgb=coatArt(diffuseColor.rgb,panel,stripeMode);
        #include <alphamap_fragment>`);
    };
    material.customProgramCacheKey = () => 'garage-paint';
  }
  function clear() {
    if (!group) return;
    releaseSeat();
    subject.lining?.geometry.dispose();
    subject.plate.geometry.dispose();
    subject.plateTex.dispose();
    subject = null;
    dirty=true;
    scene.remove(group);
    group.traverse((o) => o.material?.dispose());
    group = null;
  }
  async function show(id, look = {}) {
    const mine = ++ticket, fresh = group?.userData.id !== id;
    let m;
    if (fresh) holder.setAttribute('aria-busy', 'true');
    try {
      m = await model(id, mine);
    } catch (err) {
      if (mine === ticket) {
        clear();
        delete holder.dataset.car;
        throw err;
      }
    } finally {
      if (mine === ticket) holder.removeAttribute('aria-busy');
    }
    if (mine !== ticket || !renderer) return;
    clear();
    group = showCar(id, m, { color: colors[look.color] ?? cars[id].paint, finish: look.finish });
    const body = group.children[0], panels = {};
    Object.keys(m.geo).forEach((part,i) => { panels[part] = body.children[i]; });
    subject = { id, body, panels, eye:m.eye, eyeLift:0, finish:{inside:{value:0}} };
    body.add(numberPlate(subject, m));
    mileage(subject, km());
    group.traverse((o) => o.material?.isMeshPhysicalMaterial && striped(o.material));
    stripe.value = look.stripe || 0;
    group.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(group), size = box.getSize(new T.Vector3());
    Object.assign(group.userData, { id, floor: -box.min.y, radius: Math.hypot(size.x, size.z) / 2, height: size.y, lift: m.lift });
    const shadow = scene.getObjectByName('shade');
    shadow.scale.set(size.x * 1.65, size.z * 1.35, 1);
    const contacts = scene.getObjectByName('footprints');
    contacts.children.forEach((mesh,i) => {
      const w = m.wheels[i];
      mesh.scale.set(w.R*1.7,w.R*2.3,1);
      mesh.position.set(w.x,.007,w.z);
    });
    ride = liftBy(look.lift);
    if (fresh) {
      // 露脸时先留一个三分之四侧面，用户改装或换色则不打断观察角度。
      spin = -.91;
      turn = 0;
      idle = performance.now();
      drop = stand ? 0 : 0.12;
      speed = 0;
    }
    scene.add(group);
    holder.dataset.car = id;
    if (stand) {
      lights();
      prepareSeat();
    }
    fit();
  }
  function fit() {
    if (!renderer) return;
    const w = holder.clientWidth, h = holder.clientHeight;
    if (!w || !h) return;
    if (canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio())) renderer.setSize(w, h, false);
    camera.aspect = w / h;
    aim();
  }
  function enterSeat() {
    if (!stand || !inside || !subject || !seat) return;
    seatView(subject, seat);
    holder.dataset.cabin = subject.id;
    hall.light(true, true);
    hall.settle(seat, subject.eye[1] + group.userData.lift + ride + group.userData.floor);
    fit();
  }
  async function prepareSeat() {
    if (!inside || !stand || !subject || loadSeat || holder.hasAttribute('aria-busy')) return;
    if (seat) return enterSeat();
    const car = subject;
    loadSeat = car;
    holder.dataset.waiting = 'seat';
    const jobs = { async add(it) {
      let s, n = 0;
      do {
        s = it.next();
        if (!s.done && ++n % 60 === 0) await new Promise(requestAnimationFrame);
      } while (!s.done);
      return s.value;
    } };
    try {
      const cab = await loadCockpit(car.id, jobs, hall.climate);
      if (loadSeat !== car || !stand || !renderer) return cab.dispose();
      seat = cab;
      enterSeat();
    } catch (error) {
      if (loadSeat === car && inside) { inspect(stand, false, readout, onFailure); onFailure?.(error); }
    } finally {
      if (loadSeat === car) { loadSeat = null; delete holder.dataset.waiting; }
    }
  }
  function exitSeat() {
    if (subject?.inside) seatView(subject, null);
    delete holder.dataset.cabin;
  }
  function releaseSeat() {
    exitSeat();
    if (seat) {
      seat.group.removeFromParent();
      seat.dispose(); seat = null;
      delete subject.cockpit;
    }
    loadSeat = null;
    delete holder.dataset.waiting;
  }
  function inspect(next, seated, draw, fail) {
    const change = next !== stand;
    stand = next; inside = !!seated; readout = draw; onFailure = fail;
    if (!renderer) return;
    if (stand && !hall) hall = studio(renderer, scene);
    if (!stand) releaseSeat();
    else if (!inside) exitSeat();
    rest=false;
    lights();
    if (change || inside) reset();
    if (inside) prepareSeat();
    fit();
  }
  function aim() {
    if (!renderer) return;
    dirty=true;
    const u = group?.userData || { radius:2.4, height:1.5 };
    const seated = !!subject?.inside;
    camera.near = seated ? .015 : .1;
    camera.fov = seated ? 55*zoom : stand ? 29 : 26;
    if (seated) {
      const [x,y,z] = subject.eye, head = y + u.lift + ride + u.floor;
      camera.position.set(x, head, z);
      camera.lookAt(x + Math.sin(yaw), head + Math.tan(tilt), z + Math.cos(yaw));
    } else {
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      // 车转到任何角度都完整留在画面里。赏车时给底边控制和前轮留空间。
      const y = u.height * (stand ? .46 : .44), angle = stand ? pitch : .201;
      const d = stand ? Math.min(13.8, u.radius*.8 + Math.max(u.radius / (tan * camera.aspect) * 1.24,
        (u.height*.61 + u.radius*Math.sin(Math.max(.1,angle))) / tan) * zoom)
        : u.radius + Math.max(u.radius / (tan * camera.aspect), (u.height * .5 + u.radius * .24) / tan) * 1.03;
      camera.position.set(0, y+d*Math.sin(angle), d*Math.cos(angle));
      camera.lookAt(0,y,0);
    }
    camera.updateProjectionMatrix();
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || rest) { last=now; return; }
    const dt = Math.max(0,Math.min(0.1, (now - last) / 1000));
    last = now;
    if (stand) {
      stand.update(dt);
      readout(stand);
      if (subject?.inside && (dirty || Math.abs(stand.tel.rpm-lastGauge)>.1)) {
        lastGauge=stand.tel.rpm;
        seat.turn(0, stand, 0); dirty=true;
      }
    }
    const rotate=!drag&&!inside&&now-idle>(stand?5800:2500);
    if(rotate)spin-=dt*(stand?.095:.17);
    // 静态赏车不反复画反射。试音仍每帧推进，转速表和车身有变化时再绘制。
    if (!dirty && (!group || (Math.abs(drop)+Math.abs(speed)+Math.abs(turn)<.0001 &&
        (!rotate || now-lastDraw<1000/30-1))))return;
    if (group) {
      // 换件时车身沉一下再弹回来。
      speed += (-drop * 190 - speed * 13) * dt;
      drop += speed * dt;
      turn *= Math.exp(-dt * 4);
      group.rotation.y = subject.inside ? 0 : spin + turn;
      scene.getObjectByName('shade').rotation.z = group.rotation.y;
      scene.getObjectByName('footprints').rotation.y = group.rotation.y;
      group.position.y = group.userData.floor;
      group.children[0].position.y = group.userData.lift + ride + Math.max(-0.07, drop);
    }
    renderer.render(scene, camera);
    dirty=false; lastDraw=now;
  }
  return {
    lights,
    covered(on) { rest=on; dirty=true; },
    start,
    show,
    fit,
    inspect,
    reset,
    zoom(k) { closeness(zoom * k); },
    capture(id) {
      if (!renderer || !stand || subject?.id !== id || holder.hasAttribute('aria-busy') || (inside && !subject?.inside)) return;
      const oldRatio = renderer.getPixelRatio(), w = holder.clientWidth;
      // 只在快门时临时提高分辨率，下一帧恢复。离屏复制必须在同一帧，不必全程保存画布。
      const width = Math.round(clamp(w*oldRatio, 1440, 2304));
      const height = Math.round(width/camera.aspect);
      const shot = document.createElement('canvas');
      try {
        renderer.setDrawingBufferSize(width,height,1);
        renderer.render(scene,camera);
        shot.width=width; shot.height=height;
        shot.getContext('2d').drawImage(canvas,0,0);
      } finally {
        renderer.setDrawingBufferSize(w,holder.clientHeight,oldRatio);
      }
      dirty=true;
      return shot;
    },
    /** 装上件：车身沉一下。 */
    thump() { speed = -1.5; dirty=true; },
    /** 买到车：转一整圈亮相。 */
    parade() { turn = -Math.PI * 2; speed = -1.2; idle = performance.now() + 1500; },
    stop() {
      ticket++;
      drag = null; pads.clear();
      stand = null; inside = false; readout = onFailure = null;
      holder.removeAttribute('aria-busy');
      delete holder.dataset.car;
      cancelAnimationFrame(raf);
      removeEventListener('resize', fit);
      if (!renderer) return;
      clear();
      hall?.dispose(); hall = null;
      // 关闭时释放几何和上下文，回到驾驶不占显存。
      for (const m of cache.values()) release(m);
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

import * as T from 'three';
import { SiteMesh } from '../world/site-mesh.js';
import { fadeScenery } from '../world/camera-fade.js';
import { sunlitMaterial } from '../world/sunlit-material.js';
import { farGeometry, loadCar } from '../fleet.js';
import { finishBatch, dropBatch } from '../render/instance-batch.js';
import { eventFixtures } from './event-fixtures.js';
import { raceGates } from './race-gates.js';
import { coursePoint } from './course.js';
import { rivalMaterial, signalGeometry, signals } from './rival-material.js';
import { aircraft, pony, horseLeg, lavaFlow, magmaMaterial } from './showcase-mesh.js';

const paints = [0xb85738, 0x9bb9c7, 0xe4c178, 0x39736e, 0xe6dacf, 0x835665];

export function raceWorld(scene, ground, jobs, env) {
  const mat = sunlitMaterial(fadeScenery(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })), env);
  const all = [];
  function batch(geo, max, material = mat) {
    const mesh = new T.InstancedMesh(geo, material, max);
    mesh.setColorAt(0, new T.Color(0xffffff));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.layers.enable(6); // 后视镜
    scene.add(mesh);
    all.push(mesh);
    return mesh;
  }
  const gateMaterial = sunlitMaterial(fadeScenery(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })), env, true, '1.3');
  const fixtures = eventFixtures(ground, 'raceProps', env.u.seconds);
  const gates = raceGates(ground, batch, stamp, gateMaterial);
  const fleet = new Map(),
    paint = sunlitMaterial(rivalMaterial(env), env);
  function vehicle(id) {
    if (!fleet.has(id)) {
      const mesh = batch(new T.BufferGeometry(), 7, paint);
      mesh.castShadow = true;
      fleet.set(id, mesh);
      // 赛车涂装只盖车漆（bodyPaint），保留灯色、玻璃和轮胎。
      loadCar(id, '-far').then((file) => jobs.add(farGeometry(file), 2, 'raceFleet').then(({ geometry }) => {
        mesh.geometry.dispose();
        mesh.geometry = signalGeometry(geometry, file, mesh.instanceMatrix.count);
      })).catch((error) => { fleet.delete(id); dropBatch(mesh, all); console.error(error); });
    }
    return fleet.get(id);
  }
  // 共用材质在首帧预编译，车型几何只在首次参赛时解码。
  vehicle('C');
  const plane = batch(aircraft(), 1),
    blades = new SiteMesh();
  blades.ellipsoid(0, 0, 0, 0.14, 1.8, 0.08, 0x4a4840);
  blades.ellipsoid(0, 0, 0, 0.28, 0.28, 0.3, 0xdcd2aa);
  const prop = batch(blades.geometry(), 1);
  const horses = batch(pony(), 7),
    legs = batch(horseLeg(), 28);
  const magma = magmaMaterial(),
    lava = batch(lavaFlow(), 1, magma);
  const lavaHeights = lava.geometry.attributes.position.array.slice();
  let lavaSite = null,
    lavaGate = -1,
    lavaVersion = -1;
  const smoke = batch(
    new T.PlaneGeometry(1, 1),
    28,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 st;varying float fade;void main(){st=uv;
      vec4 eye=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      eye.xy+=position.xy*length(instanceMatrix[0].xyz);fade=instanceColor.r;gl_Position=projectionMatrix*eye;}`,
      fragmentShader: `varying vec2 st;varying float fade;void main(){vec2 q=st*2.-1.;
      float curl=.11*sin(q.x*9.+q.y*7.)+.07*cos(q.y*16.-q.x*5.);
      gl_FragColor=vec4(.18,.16,.18,fade*(1.-smoothstep(.18,1.,length(q)+curl))*.45);}`,
    }),
  );
  const post = new SiteMesh();
  post.box(0, 0, 0, 0.18, 4.5, 0.18, 0xece1b6);
  post.grid(6, 1, (u, v) => [u * 2.35, 3.3 + 0.94 * v + u * 0.25, 0.2 * Math.sin(u * 8)], 0x9c3b28);
  const boundary = batch(post.geometry(), 20);
  const startFlag = new SiteMesh();
  startFlag.box(0, -.13, 0, .065, 2.55, .065, 0xb3b4a9);
  startFlag.box(0, .65, 0, .072, .24, .072, 0xe79148);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) {
    startFlag.grid(2, 1, (u, v) => {
      const a = (x+u)/5, b = (y+v)/3;
      return [.035+a*.82, 1.88+b*.49-.055*a, .11*Math.sin(5.9*a+.39*b)*a];
    }, (x+y)%2 ? 0x27312f : 0xf3f1dc);
  }
  const flags = batch(startFlag.geometry(), 2);
  let markedEvent, startRoad;
  const marker = new SiteMesh();
  for (const side of [-1, 1])
    marker.grid(1, 1, (u, v) => [side * u * 0.94, 0.17, 1.1 - u * 1.34 - v * 0.62], 0xff923b);
  const arrowMat = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -8,
  });
  const trail = Array.from({ length: 5 }, () => batch(marker.geometry(), 1, arrowMat.clone()));
  const root = new T.Object3D(),
    part = new T.Object3D(),
    matrix = new T.Matrix4(),
    tint = new T.Color();
  function stamp(mesh, transform, color = 0xffffff) {
    mesh.setMatrixAt(mesh.count, transform);
    mesh.setColorAt(mesh.count++, tint.setHex(color));
  }
  function child(mesh, x, y, z, rx, rz, color) {
    part.position.set(x, y, z);
    part.rotation.set(rx, 0, rz);
    part.updateMatrix();
    stamp(mesh, matrix.multiplyMatrices(root.matrix, part.matrix), color);
  }
  return (race, car, ox, oy, beacon, camera) => {
    fixtures.begin(race || beacon);
    for (const mesh of all) mesh.count = 0;
    function pose(q, side = 0, lift = 0, scale = 1) {
      const x = q.x + side * q.uy,
        y = q.y - side * q.ux;
      root.position.set(x - ox, ground.contact(x, y).h + lift, oy - y);
      root.rotation.set(0, Math.PI - Math.atan2(q.ux, q.uy), 0);
      root.scale.setScalar(scale);
      root.updateMatrix();
    }
    if (!race) {
      if (beacon) {
        if (markedEvent !== beacon) {
          markedEvent = beacon;
          startRoad = ground.roads.nearest(beacon.start[0], beacon.start[1], 18);
        }
        const segment = startRoad?.s;
        const q = segment
          ? { x: startRoad.x, y: startRoad.y,
              ux: segment.dx/segment.len, uy: segment.dy/segment.len }
          : { x: beacon.start[0], y: beacon.start[1], ux: 0, uy: 1 };
        for (const side of [-1,1]) {
          pose(q, side*((segment?.half ?? 3)+1.45));
          fixtures.light(root, ox, oy, .038, 2.42, 3, 'plastic');
          stamp(flags, root.matrix);
        }
      }
    } else {
      const { course, event, elapsed: t } = race,
        progress = course.progress;
      gateMaterial.color.setScalar(1 + 1.8 * (1 - env.u.daylight.value) ** 3);
      gates(race, car, ox, oy, fixtures);
      if (event.points)
        for (let i = 0; i < 5; i++) {
          const at = (Math.ceil(progress / 21) + i) * 21;
          if (at >= course.length) break;
          const q = coursePoint(course, at),
            dist = Math.hypot(q.x - car.x, q.y - car.y);
          if (dist <= 15) continue;
          const viewDist = Math.hypot(q.x - ox - camera.position.x, oy - q.y - camera.position.z);
          pose(q, 0, 0, Math.min(1.4, 0.42 + viewDist * 0.009));
          trail[i].material.opacity = T.MathUtils.smoothstep(dist, 15, 29) * 0.88;
          stamp(trail[i], root.matrix);
        }
      for (const d of race.ai) {
        const id = d.model;
        const mesh = vehicle(id);
        if (!mesh.geometry.attributes.position) continue;
        const showing = race.rivalView(d, ground.roads);
        if (!showing) continue;
        const { x, y, ux, uy } = showing;
        // 套圈、发卡弯和交叉口，里程隔得远的对手也可能正从身边经过。
        const distance = Math.hypot(x - car.x, y - car.y);
        if (distance >= 1200) continue;
        pose(showing);
        const nose = ground.contact(x + ux * 1.7, y + uy * 1.7).h;
        const tail = ground.contact(x - ux * 1.7, y - uy * 1.7).h;
        root.rotateX(-Math.atan2(nose - tail, 3.4));
        root.updateMatrix();
        signals(mesh, d.brake, showing.fade * Math.min(1, (1200 - distance) / 200));
        stamp(mesh, root.matrix, paints[d.index]);
      }
      const shadow = race.ghostPoint();
      if (shadow && vehicle('C').geometry.attributes.position) {
        pose(shadow, 0, 0.06);
        signals(vehicle('C'));
        stamp(vehicle('C'), root.matrix, 0x83aece);
      }
      if (event.special === 'plane') {
        const q = coursePoint(course, race.rival);
        pose(q, 3 + 6 * Math.sin(t * 0.085), 30 + 4 * (1 + Math.sin(t * 0.11)));
        root.rotateZ(0.17 * Math.sin(t * 0.085));
        root.updateMatrix();
        stamp(plane, root.matrix);
        child(prop, 0, 0, 4.55, 0, t * 63);
      }
      if (event.special === 'horses')
        for (let i = 0; i < 7; i++) {
          const q = coursePoint(course, Math.max(0, race.rival - [0, 5, 8, 12, 4, 9, 14][i]));
          const phase = t * 10.8 + i * 1.71;
          pose(q, 21 + (i % 3) * 2.3 + 0.65 * Math.sin(t * 0.42 + i), 0.12 + 0.09 * Math.sin(phase));
          root.rotateX(0.06 * Math.cos(phase));
          root.updateMatrix();
          const coat = [0xf2ddaf, 0x98684c, 0xbe8d67, 0x777270, 0xf7e5cd, 0xad856d, 0xa89b86][i];
          stamp(horses, root.matrix, coat);
          for (const fore of [-1, 1])
            for (const side of [-1, 1]) {
              const beat = phase + (fore > 0 ? 2.8 : 0) + side * 0.67;
              child(legs, side * 0.24, 0.99, fore * 0.58, 0.66 * Math.sin(beat), 0, coat);
            }
        }
      if (event.special === 'lava' && race.barrier < race.closures.length) {
        const front = race.closures[race.barrier],
          q = coursePoint(course, front);
        if (front - progress < 700) {
          const fill = race.lavaFill || 0;
          pose(q);
          if (lavaSite !== race || lavaGate !== front || lavaVersion !== ground.geo.version) {
            lavaSite = race;
            lavaGate = front;
            lavaVersion = ground.geo.version;
            const pos = lava.geometry.attributes.position;
            for (let k = 0; k < pos.count; k++) {
              const x = pos.getX(k),
                z = pos.getZ(k);
              const height = ground.height(q.x - x * q.uy + z * q.ux, q.y + x * q.ux + z * q.uy);
              pos.setY(k, lavaHeights[k * 3 + 1] + height - root.position.y);
            }
            pos.needsUpdate = true;
          }
          magma.uniforms.front.value = race.lavaFront;
          stamp(lava, root.matrix);
          magma.uniforms.heat.value = fill;
          magma.uniforms.clock.value = t;
          for (let i = 0; i < 28; i++) {
            const age = (t * 0.27 + i * 0.381) % 1,
              dx = (i % 7) * 3.5;
            pose(q, -race.lavaFront - dx - age * 3, 0.8 + age * (4 + (i % 4)) + dx * 0.14, 2.6 + age * 7);
            root.position.z += 3 * Math.sin(i * 8.1);
            root.updateMatrix();
            const gray = Math.round(255 * Math.sin(age * Math.PI));
            stamp(smoke, root.matrix, gray * 0x010101);
          }
        }
      }
      if (event.special === 'storm')
        for (let i = 0; i < 10; i++) {
          const at = (Math.ceil(progress / 24) + i) * 24;
          if (at > course.length) break;
          const q = coursePoint(course, at);
          for (const side of [-1, 1]) {
            pose(q, side * race.stormWidth);
            fixtures.light(root, ox, oy, .09, 4.5, 9, 'wood');
            stamp(boundary, root.matrix);
          }
        }
    }
    fixtures.commit();
    for (const mesh of all) finishBatch(mesh, mesh.material === paint);
  };
}

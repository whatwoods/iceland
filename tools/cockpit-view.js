import { chaseView } from '../src/view/chase.js';
import * as T from 'three';
import { showCar } from '../src/car-looks.js';
import { carGeometry, loadCar } from '../src/fleet.js';
import { loadCockpit } from '../src/cockpit.js';
import { cars } from '../src/drivetrain.js';
import { makeSpec } from '../src/drive/specs.js';
import { Vehicle } from '../src/vehicle.js';
import { rearMirror } from '../src/world/rear-mirror.js';
import { cameraRange } from '../src/world/camera-fade.js';
import { lampUniforms } from '../src/world/lamps.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const jobs = { add(it) { let r; do r = it.next(); while (!r.done); return r.value; } };
const sun = new T.DataTexture(new Uint8Array([255,255,255,255]), 1, 1);
sun.needsUpdate = true;
const climate = { u: { ...lampUniforms(), daylight: { value: 1 }, sunVisibilityMap: { value: sun }, sunVisibilityGrid: { value: new T.Vector4() } } };
const scene = new T.Scene(), W = 832, H = 414;
const gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setSize(W, H); gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.24;
const pmrem = new T.PMREMGenerator(gl), room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room, .04).texture;
pmrem.dispose(); room.dispose();
const key = new T.DirectionalLight(0xfff7d7), edge = new T.DirectionalLight(0xbddcff), sky = new T.HemisphereLight(0xffffff, 0xd0d4ff);
key.position.set(-4, 7, 5); edge.position.set(4, 3, -3);
scene.add(key, edge, sky);

// 在真实车后放左右色不同的探针。后视镜需要与驾驶员的左右一致，且不在镜内递归绘制。
const stage = new T.Group(), lane = new T.BoxGeometry(2.53, 5.4, 1);
for (const side of [1, -1]) {
  const m = new T.Mesh(lane, new T.MeshBasicMaterial({ color: side === 1 ? 0xed3e1c : 0x145cfe }));
  m.position.set(1.36 * side, .8, -7);
  m.layers.set(6);
  stage.add(m);
  const adjacent = m.clone();
  adjacent.position.x = 3.64 * side;
  adjacent.position.y = 1.32;
  adjacent.scale.set(2.08,1.5,1);
  stage.add(adjacent);
}
scene.add(stage);
const terrain = { mesh: { geometry: lane }, uniforms: { ringHalf: { value: 32 } } };
const rear = rearMirror(gl, scene, terrain, null);
const road = document.createElement('canvas');
road.width = road.height = 144;
const ctx = road.getContext('2d');
ctx.fillStyle = '#1c2427'; ctx.fillRect(0,0,144,144);
ctx.lineWidth = 8; ctx.strokeStyle = '#ffbf38';
ctx.beginPath(); ctx.moveTo(34,150); ctx.lineTo(72,72); ctx.lineTo(121,40); ctx.lineTo(121,-2); ctx.stroke();
ctx.fillStyle = '#fff';ctx.beginPath();ctx.arc(72,72,10,0,2*Math.PI);ctx.fill();
window.inspect = async id => {
  const [model, cab] = await Promise.all([loadCar(id).then(f => jobs.add(carGeometry(f))), loadCockpit(id, jobs, climate)]);
  const car = showCar(id, model, { color: cars[id].paint, finish: 0 });
  const camera = new T.PerspectiveCamera(54, W / H, .015, 35);
  const body = car.children[0], panels = {};
  for (const [part, g] of Object.entries(model.geo)) panels[part] = body.children.find(c => c.geometry === g);
  const controller = { body, panels, eyeLift: 0, finish: { inside: { value: 0 } } };
  const core = { spec: makeSpec(id, model.wheels.map(w => [w.x, w.y, w.z])), tel: { rpm: 875, gear: 1 } };
  Object.assign(controller, { id, core, eye: model.eye, x: 0, y: 0, h: 0, lift: model.lift, speed: 0 });
  const view = chaseView();
  const dial = cab.group.getObjectByName('instruments');
  const photos = [], glError = [], wing = [];
  let reflection;
  scene.add(car);
  for (let i = 0; i < 4; i++) {
    const day = i !== 2, outside = i === 0 || i === 3;
    climate.u.daylight.value = day ? 1 : 0;
    key.intensity = day ? 2.2 : 0; edge.intensity = day ? 1.4 : 0;
    sky.intensity = day ? .8 : .08; scene.environmentIntensity = day ? 1 : .045;
    scene.background = new T.Color(outside ? 0xbcbdc2 : day ? 0xbad0db : 0x151a2c);
    Vehicle.prototype.setInside.call(controller, outside ? null : cab);
    camera.near = outside ? .015 : .22;
    if (outside) {
      const d = Math.max(4.75, cars[id].length || 0, model.wheels[0].z * 2 + 1.9);
      camera.position.set(d * (i ? -.6 : .68), .52 * d, d * (i ? -.78 : .78));
      camera.lookAt(0, model.eye[1] * .74, 0);
      camera.fov = 42;
    } else {
      if (i === 2) { core.tel = { rpm: .95 * core.spec.engine.redline, gear: 4, throttle: .88 }; }
      cab.turn(day ? 0 : -.06, core, day ? 0 : 35);
      if (cab.navigate) {
        const map = cab.group.getObjectByName('navigator').material.map, before = map.version;
        const dash = {speed:day ? 0 : 35, heading:1.7};
        cab.navigate(road,dash,300*i,true,false);
        cab.navigate(road,dash,300*i+10,true,false);
        if (map.version !== before+1) throw Error('中控地图刷新次数不对 '+id);
      }
      camera.fov = view.update(camera, controller, 0, 0, 0, { mode: 'cockpit', snap: true });
    }
    camera.updateProjectionMatrix();
    if (cab.mirrors.length && !outside) {
      const now = i * 100;
      const mirror = t => rear(controller, camera, true, t, false);
      cameraRange.value = 1.75;
      const updated = mirror(now);
      const skipped = !mirror(now + 10);
      const intact = cameraRange.value === 1.75 && terrain.mesh.geometry === lane && terrain.uniforms.ringHalf.value === 32 && gl.getRenderTarget() === null;
      if (!intact || !skipped) throw Error('后视镜没有还原主视图 ' + id);
      if (i === 1 && cab.mirror) reflection = { updated };
    }
    gl.render(scene, camera);
    const err = gl.getContext().getError();
    if (err) glError.push(err);
    photos.push(gl.domElement.toDataURL('image/webp', .92));
    if (i === 2 && id === 'D') {
      // 夜路经过一盏暖色灯，光应扫过方向盘，车顶正上方的灯不应透过顶棚。
      const u = climate.u, context = gl.getContext();
      const read = () => {
        const pixels = new Uint8Array(300*126*4);
        context.readPixels(W/2-150,0,300,126,context.RGBA,context.UNSIGNED_BYTE,pixels);
        return pixels;
      };
      const dark = read();
      function lit(z) {
        u.lampP.value[0].set(0,5,z,1/196);
        u.lampC.value[0].set(14.5,12.6,9.6,0);
        u.lampN.value = 1;
        gl.render(scene,camera);
        u.lampN.value = 0;
        const pixels = read();
        let count = 0;
        for (let k=0; k<pixels.length; k+=4) if (pixels[k]>dark[k]+2) count++;
        return count;
      }
      const passing = lit(4), overhead = lit(.3);
      if (passing < 500 || overhead > passing*.1) throw Error('座舱透光异常 '+JSON.stringify({passing,overhead}));
    }
    if (i === 1 && reflection?.updated) {
      const samples = [];
      for (const side of [1, -1]) {
        const p = cab.mirror.localToWorld(new T.Vector3(.033 * side, 0, 0)).project(camera);
        const x = Math.round((p.x + 1) * W / 2), y = Math.round((p.y + 1) * H / 2);
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const c = new Uint8Array(4), context = gl.getContext();
        context.readPixels(x, y, 1, 1, context.RGBA, context.UNSIGNED_BYTE, c);
        samples.push([...c.slice(0, 3)]);
      }
      reflection.samples = samples;
      const pane=cab.mirror, context=gl.getContext();
      const {position:pos}=pane.geometry.attributes;
      pane.geometry.computeBoundingBox();
      const {max} = pane.geometry.boundingBox;
      // 切向量用镜面真实斜率，斜置内镜在车外侧的深度不同。
      const tangent=new T.Vector3().fromBufferAttribute(pos,2);
      const perp=new T.Vector3().fromBufferAttribute(pos,7);
      const norm=tangent.cross(perp);
      const rgba = new Uint8Array(W*H*4);
      context.readPixels(0,0,W,H,context.RGBA,context.UNSIGNED_BYTE,rgba);
      let good=0, left=0, right=0;
      const rows=[];
      for(const y of [.74,.37,0,-.37,-.74]){
        let n=0;
        for(const side of [1,-1])for(const f of [.17,.30,.44,.58,.72,.86]){
          const px=max.x*side*f,py=max.y*y;
          const p=pane.localToWorld(new T.Vector3(px,py,-(px*norm.x+py*norm.y)/norm.z)).project(camera);
          const i=Math.floor((p.x+1)*W/2),j=Math.floor((p.y+1)*H/2);
          if(i<0||i>=W||j<0||j>=H)continue;
          const k=(i+j*W)*4;
          if(side*(rgba[k]-rgba[k+2])>64){
            good++;n++;if(side===1)left++;else right++;
          }
        }
        rows.push(n);
      }
      reflection.coverage={good,left,right,rows};

      const off = rear(controller, camera, false, i * 100 + 60, false);
      if (off || cab.mirror.visible) throw Error('关闭反射后镜面仍在绘制 ' + id);
    }
    if (i === 1) {
      for (const pane of cab.mirrors) {
        if (pane === cab.mirror) continue;
        const sign = pane.name === 'leftMirror' ? 1 : -1;
        const point = pane.getWorldPosition(new T.Vector3());
        camera.lookAt(point);
        camera.fov = Math.min(58, Math.max(16, 28/camera.position.distanceTo(point)));
        camera.updateProjectionMatrix();
        if (!rear(controller, camera, true, 270, true) || !pane.visible) throw Error('转头后外镜未更新 '+id);
        gl.render(scene, camera);
        const context = gl.getContext(), c = new Uint8Array(4);
        let pixels = 0;
        // 防滚架可能从镜面中间穿过，取覆盖整扇镜面的九点，不能只查中心。
        for (const dx of [-.54,0,.54]) for (const dy of [-.54,0,.54]) {
          if (!pane.geometry.boundingBox) pane.geometry.computeBoundingBox();
          const {max} = pane.geometry.boundingBox;
          const p = pane.localToWorld(new T.Vector3(max.x*dx, max.y*dy, 0)).project(camera);
          context.readPixels(Math.round((p.x+1)*W/2),Math.round((p.y+1)*H/2),1,1,context.RGBA,context.UNSIGNED_BYTE,c);
          if ((c[0]-c[2])*sign > 60) pixels++;
        }
        wing.push({side:sign, pixels, color:[...c], photo:gl.domElement.toDataURL('image/webp', .92)});
      }
      if (rear(controller,camera,false,280,false) || cab.mirrors.some(m=>m.visible)) throw Error('关闭反射后镜面仍在绘制 '+id);
    }
  }
  const gauge = dial && { finite: dial.geometry.attributes.position.array.every(Number.isFinite),
    quads: dial.geometry.index.count / 6, updates: dial.geometry.attributes.position.version,
    digits: dial.geometry.attributes.uv.version, uploads: dial.material.map.version };
  scene.remove(car);
  cab.dispose();
  car.traverse(c => { c.geometry?.dispose(); c.material?.dispose(); });
  return { photos, gauge, glError, reflection, wing };
};

import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { showCar } from '../car-looks.js';
import { carGeometry, loadCar } from '../fleet.js';
import { cars } from '../drivetrain.js';

export async function lineup() {
  const screen = document.createElement('section');
  screen.className = 'lineup overlay';
  const close = document.createElement('button');
  close.className = 'icon-btn';
  close.textContent = '×';
  close.onclick = () => screen.remove();
  screen.append(close);
  document.body.append(screen);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(320, 174, false);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(30, 320 / 174, 0.1, 60);
  const sun = new T.DirectionalLight(0xfff6df, 2.6);
  sun.position.set(-3, 7, -5);
  scene.add(sun, new T.HemisphereLight(0xf2f5ff, 0x999681, .8));
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  try {
    for (const c of Object.values(cars)) {
      const it = carGeometry(await loadCar(c.id));
      let step;
      do {
        step = it.next();
      } while (!step.done);
      const group = showCar(c.id, step.value, { color: c.paint });
      group.rotation.y = -0.7;
      scene.add(group);
      cam.position.set(3.8, 2.2, 6.0).multiplyScalar(['camper', 'buggy', 'pickup', 'B'].includes(c.id) ? 1.22 : 1);
      cam.lookAt(0, 0.86, 0);
      renderer.render(scene, cam);
      const fig = document.createElement('figure'),
        canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 174;
      canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
      const label = document.createElement('figcaption');
      label.textContent = c.grade + '　' + c.name;
      fig.append(canvas, label);
      screen.append(fig);
      scene.remove(group);
      group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      await new Promise(requestAnimationFrame);
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

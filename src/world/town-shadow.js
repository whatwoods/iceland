import * as T from 'three';

const axisX = new T.Vector3(), axisY = new T.Vector3(), step = new T.Vector3();
// 两种正交阴影图均在光源平面上整格平移，避免固定物体的影子随车位游走。
export function alignShadow(target, at, dir, camera, size) {
  axisX.set(dir.z, 0, -dir.x).normalize();
  axisY.crossVectors(dir, axisX);
  step.subVectors(at, target);
  const texel = (camera.right - camera.left) / size;
  const dx = step.dot(axisX) / texel, dy = step.dot(axisY) / texel;
  target.copy(at)
    .addScaledVector(axisX, (Math.round(dx) - dx) * texel)
    .addScaledVector(axisY, (Math.round(dy) - dy) * texel);
}

// 村镇远影与车旁的精细阴影分开更新，房屋换批或太阳移动后才重画。
export function townShadow(renderer, scene, scenery, u) {
  const size = 1024, tile = 128;
  // 小图分给车辆。第一次需要远影时才扩展图集，均衡档和郊外只占一格。
  const target = new T.WebGLRenderTarget(tile, tile, { depthTexture: new T.DepthTexture(tile, tile) });
  target.scissorTest = true;
  const carEye = new T.OrthographicCamera(-4, 4, 4, -4, .5, 96.5);
  carEye.layers.set(8);
  const light = new T.Vector3(), attitude = new T.Quaternion();
  let body, steer, inside;
  const parts = [], travel = new Float32Array(4);
  function drawCar(car) {
    const dir = u.keyDir.value, at = car.body.position;
    u.carShadowOn.value = +(car.body.visible && u.nearShadow.value > 0);
    const change = body !== car.body;
    if (change) {
      body = car.body;
      parts.length = 0;
      body.traverse(mesh => {
        if (!mesh.castShadow && !mesh.layers.test(carEye.layers)) return;
        mesh.castShadow = false;
        mesh.layers.enable(8);
        parts.push([mesh, mesh.material]);
      });
    }
    if (!u.carShadowOn.value) {
      light.setScalar(Infinity);
      return;
    }
    // 平移时只更新投影。车体姿态或光向移过约四分之一纹素时才重画。
    let redraw = change || inside !== car.inside || light.distanceToSquared(dir) > .000025 ||
      1 - Math.abs(attitude.dot(body.quaternion)) > .000003 || Math.abs(steer - car.steer) > .075;
    for (let i = 0; i < 4; i++) if (Math.abs(car.travel[i] - car.lift - travel[i]) > .035) redraw = true;
    if (redraw) {
      for (let i = 0; i < 4; i++) travel[i] = car.travel[i] - car.lift;
      light.copy(dir);
      attitude.copy(body.quaternion);
      steer = car.steer;
      inside = car.inside;
      carEye.position.copy(light);
      carEye.lookAt(0,0,0);
    }
    carEye.position.copy(at).addScaledVector(light, 48);
    carEye.updateMatrixWorld();
    u.carProjection.value.multiplyMatrices(carEye.projectionMatrix, carEye.matrixWorldInverse);
    if (!redraw) return;
    const previous = renderer.getRenderTarget(), shadow = renderer.shadowMap.needsUpdate;
    const glass = car.panels.glass, visible = glass?.visible;
    renderer.shadowMap.needsUpdate = false;
    try {
      if (inside && glass) glass.visible = true;
      for (const [mesh] of parts) {
        mesh.material = solid;
        mesh.onBeforeShadow();
      }
      target.viewport.set(target.width - tile, 0, tile, tile);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target);
      renderer.render(body, carEye);
    } finally {
      if (glass) glass.visible = visible;
      for (const [mesh, material] of parts) {
        mesh.material = material;
        mesh.onAfterShadow();
      }
      renderer.setRenderTarget(previous);
      renderer.shadowMap.needsUpdate = shadow;
    }
    u.townShadow.value = target.depthTexture;
  }
  const eye = new T.OrthographicCamera(-820, 820, 820, -820, 1, 3400);
  eye.layers.set(2);
  // 城镇投影只读取深度，树冠仍需使用带叶片镂空和风摆的专用材质。
  const solid = new T.MeshDepthMaterial({ side: T.DoubleSide, colorWrite: false });
  const casters = scenery.root.children.filter(mesh => mesh.layers.test(eye.layers))
    .map(mesh => [mesh, mesh.material, mesh.customDepthMaterial || solid]);
  const last = new T.Vector3(Infinity,0,0), focus = new T.Vector3(), lastSun = new T.Vector3();
  let revision = -1, originX, originY;
  return (car, ox, oy, on) => {
    const at = car.body.position;
    u.townShadowReady.value = +(on && (scenery.hasBuildings || scenery.hasWoodland) && u.sun.value.y > .04);
    if (u.townShadowReady.value && target.width === tile) {
      target.setSize(size + tile, size);
      light.setScalar(Infinity);
    }
    drawCar(car);
    if (!u.townShadowReady.value) return;
    if (revision === scenery.revision && ox === originX && oy === originY &&
        last.distanceToSquared(at) < 10000 && lastSun.distanceToSquared(u.sun.value) < .00004) return;
    last.copy(at);
    lastSun.copy(u.sun.value);
    if (originX !== undefined) {
      focus.x += originX - ox;
      focus.z += oy - originY;
    }
    alignShadow(focus, at, lastSun, eye, size);
    originX = ox;
    originY = oy;
    revision = scenery.revision;
    eye.position.copy(focus).addScaledVector(lastSun, 1700);
    eye.lookAt(focus);
    eye.updateMatrixWorld();
    u.townProjection.value.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse);
    const previous = renderer.getRenderTarget(), shadow = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    try {
      for (const [mesh, , depth] of casters) mesh.material = depth;
      target.viewport.set(0, 0, size, size);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target);
      renderer.render(scene,eye);
    } finally {
      for (const [mesh, material] of casters) mesh.material = material;
      renderer.setRenderTarget(previous);
      renderer.shadowMap.needsUpdate = shadow;
    }
    u.townShadow.value = target.depthTexture;
  };
}

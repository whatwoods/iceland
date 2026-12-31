import * as T from 'three';
import { sceneColorType } from '../render/scene-color.js';
import { cameraRange } from './camera-fade.js';
import { onFjordCoast } from './shore-ground.js';
import { inHarbour } from './harbours.js';
import { tideFlat } from './stokksnes.js';

export function waterMirror(renderer, scene, land, geo) {
  const target = new T.WebGLRenderTarget(1, 1, { type: sceneColorType(renderer),
    generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const eye = new T.PerspectiveCamera(), dir = new T.Vector3();
  const plane = new T.Plane(), clip = new T.Vector4(), corner = new T.Vector4();
  const u = land.uniforms;
  const clearColor = new T.Color(), lastOrigin = new T.Vector2(Infinity, Infinity);
  let cellX, cellY, version, level;
  const water = [];
  return (camera, x, y, on, refresh) => {
    if (!on) {
      u.mirrorValid.value = 0;
      return;
    }
    const a = Math.floor(x / 96), b = Math.floor(y / 96);
    const moved = a !== cellX || b !== cellY || version !== geo.version;
    if (moved) {
      cellX = a;
      cellY = b;
      version = geo.version;
      water.length = 0;
      for (const r of [0, 96, 240, 480, 850, 1450]) {
        const steps = r ? 16 : 1;
        for (let i = 0; i < steps; i++) {
          const angle = i * Math.PI / 8;
          const px = x + r * Math.cos(angle), py = y + r * Math.sin(angle);
          const type = geo.type(px, py);
          if (type === 1) water.push([px, py, geo.base(px, py)]);
          else if (tideFlat(px, py) && geo.base(px, py) < 3.5) water.push([px, py, geo.base(px, py)]);
          else if (type === 0 && (onFjordCoast(px,py) || inHarbour(px,py))) water.push([px, py, 0]);
        }
      }
    }
    camera.getWorldDirection(dir);
    const cx = u.origin.value.x + camera.position.x, cy = u.origin.value.y - camera.position.z;
    let nearest = Infinity, height;
    for (const [px, py, h] of water) {
      const dx = px - cx, dy = py - cy, along = dx * dir.x - dy * dir.z;
      const range = Math.hypot(dx, dy);
      if (camera.position.y < h + .05 || along < -.08 * range - 100) continue;
      const score = range + .8 * (range - along);
      if (score < nearest) { nearest = score; height = h; }
    }
    const valid = u.mirrorValid.value;
    u.mirrorValid.value = Number(height !== undefined);
    if (!u.mirrorValid.value) return;
    if (valid && !refresh && !moved && lastOrigin.equals(u.origin.value) && Math.abs(height-level)<1) return;
    lastOrigin.copy(u.origin.value);
    level = height;
    const longest = Math.min(480, Math.max(renderer.domElement.width, renderer.domElement.height));
    target.setSize(Math.max(1,Math.round(longest*Math.min(1,camera.aspect))),
      Math.max(1,Math.round(longest*Math.min(1,1/camera.aspect))));
    eye.copy(camera, false);
    eye.layers.set(1);
    eye.layers.enable(3);
    eye.position.y = 2*level - camera.position.y;
    dir.y = -dir.y;
    eye.up.set(0,1,0).applyQuaternion(camera.quaternion);
    eye.up.y *= -1;
    eye.lookAt(dir.add(eye.position));
    eye.updateMatrixWorld();
    u.mirrorMatrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);

    // 近裁面沿湖面倾斜，岸上的树、房屋和冰块才会从各自的水线开始倒映。
    plane.normal.set(0,1,0);
    plane.constant = -level-.05;
    plane.applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant);
    const p = eye.projectionMatrix.elements;
    corner.set((Math.sign(clip.x)+p[8])/p[0], (Math.sign(clip.y)+p[9])/p[5], -1, (1+p[10])/p[14]);
    clip.multiplyScalar(2/clip.dot(corner));
    p[2]=clip.x; p[6]=clip.y; p[10]=clip.z+1; p[14]=clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    const previous=renderer.getRenderTarget(), face=renderer.getActiveCubeFace();
    const shadow=renderer.shadowMap.needsUpdate, fade=cameraRange.value;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clearColor);
    u.reflecting.value = true;
    u.mirrorHeight.value = level;
    u.lakeMirror.value = null;
    cameraRange.value = 0;
    renderer.shadowMap.needsUpdate = false;
    try {
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
    } finally {
      renderer.setRenderTarget(previous,face);
      renderer.setClearColor(clearColor,alpha);
      renderer.shadowMap.needsUpdate = shadow;
      cameraRange.value = fade;
      u.lakeMirror.value = target.texture;
      u.reflecting.value = false;
    }
  };
}

import { PerspectiveCamera, Plane, Vector2, Vector3, Vector4, WebGLRenderTarget, Color, LinearMipmapLinearFilter } from 'three';
import { sceneColorType } from '../render/scene-color.js';
import { cameraRange } from './camera-fade.js';

// 湿路倒影：镜像平面放在车下的路面上，随高程和纵坡走。天空留给解析式，目标的 alpha 只标出有物体的地方。
export function wetMirror(renderer, scene, u, landUniforms, hide) {
  const target = new WebGLRenderTarget(4, 4, { type: sceneColorType(renderer), generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const eye = new PerspectiveCamera(), n = new Vector3(0, 1, 0), at = new Vector3(), dir = new Vector3(), up = new Vector3();
  const plane = new Plane(), clip = new Vector4(), corner = new Vector4(), clear = new Color(), from = new Vector2(NaN, NaN);
  let level = 0;
  return (camera, { h, tx, tz, slope }, x, z, on, longest, refresh) => {
    if (!on) { u.roadMirrorOn.value = 0; return; }
    const old = u.roadMirrorOn.value, origin = landUniforms.origin.value;
    u.roadMirrorOn.value = 1;
    if (old && !refresh && from.equals(origin) && Math.abs(level - h) < .6) return;
    from.copy(origin); level = h;
    // 坡面法线：(-g·tx, 1, -g·tz)，(tx,tz) 是渲染坐标里的行进方向。
    n.set(-slope * tx, 1, -slope * tz).normalize();
    at.set(x, h + .03, z);
    u.roadPlane.value.set(n.x, n.y, n.z, -n.dot(at));
    const w = renderer.domElement.width, k = Math.min(1, longest / Math.max(w, renderer.domElement.height));
    target.setSize(Math.max(4, Math.round(w * k)), Math.max(4, Math.round(renderer.domElement.height * k)));
    camera.updateMatrixWorld();
    eye.copy(camera, false);
    eye.layers.set(1); eye.layers.enable(3); eye.layers.enable(4);
    camera.getWorldDirection(dir);
    eye.position.copy(camera.position).addScaledVector(n, -2 * (n.dot(camera.position) - n.dot(at)));
    dir.addScaledVector(n, -2 * n.dot(dir));
    up.set(0, 1, 0).applyQuaternion(camera.quaternion); up.addScaledVector(n, -2 * n.dot(up));
    eye.up.copy(up); eye.lookAt(dir.add(eye.position)); eye.updateMatrixWorld();
    u.roadMatrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    plane.normal.copy(n); plane.constant = -n.dot(at) - .02; plane.applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = eye.projectionMatrix.elements;
    corner.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    const l = landUniforms, keep = { rt: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), shadow: renderer.shadowMap.needsUpdate, range: cameraRange.value, lake: l.lakeMirror.value, height: l.mirrorHeight.value, shown: hide.visible };
    renderer.getClearColor(clear);
    l.reflecting.value = true; l.lakeMirror.value = null; l.mirrorHeight.value = -1e4; cameraRange.value = 0;
    u.roadMirror.value = null; hide.visible = false; renderer.shadowMap.needsUpdate = false;
    try {
      renderer.setClearColor(0, 0); renderer.setRenderTarget(target); renderer.render(scene, eye);
    } finally {
      renderer.setRenderTarget(keep.rt); renderer.setClearColor(clear, keep.alpha);
      renderer.shadowMap.needsUpdate = keep.shadow; cameraRange.value = keep.range; hide.visible = keep.shown;
      l.reflecting.value = false; l.lakeMirror.value = keep.lake; l.mirrorHeight.value = keep.height;
      u.roadMirror.value = target.texture;
    }
  };
}

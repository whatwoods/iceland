import * as T from 'three';
import { cameraRange } from './camera-fade.js';

export function carReflection(renderer, scene, objects) {
  const target = new T.WebGLCubeRenderTarget(96, {
    minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, type: T.HalfFloatType,
  });
  const eye = new T.CubeCamera(.32, 14000, target);
  eye.coordinateSystem = renderer.coordinateSystem;
  eye.updateCoordinateSystem();
  eye.layers.set(1);
  for (const root of objects) root.traverse(obj => obj.layers.enable(1));
  const uniforms = { carReflection: { value: null }, localReflection: { value: 0 }, reflectionCenter: { value: eye.position } };
  let face = 0, tick = 0;
  return {
    uniforms,
    prepare(materials, camera) {
      const previous = renderer.getRenderTarget(), previousFace = renderer.getActiveCubeFace();
      try {
        renderer.setRenderTarget(target, 0);
        renderer.compile(materials, camera, scene);
      } finally {
        renderer.setRenderTarget(previous, previousFace);
      }
    },
    update(body, enabled, jumped) {
      if (!enabled) {
        uniforms.localReflection.value = 0;
        return;
      }
      const refresh = jumped || !uniforms.localReflection.value;
      if (!refresh && ++tick % 4) return;
      eye.position.copy(body.position);
      eye.position.y += 1.18;
      eye.updateMatrixWorld();
      const previous = renderer.getRenderTarget(), previousFace = renderer.getActiveCubeFace();
      const shadow = renderer.shadowMap.needsUpdate, fade = cameraRange.value, alpha = renderer.getClearAlpha();
      // 透明处在车漆上直接计算天空。车体本身和追车镜头的遮挡渐隐不进入反射。
      cameraRange.value = 0;
      // 街窗与车漆共用探针。绘制探针时解除对同一立方体的采样绑定。
      uniforms.carReflection.value = null;
      uniforms.localReflection.value = 0;
      renderer.shadowMap.needsUpdate = false;
      renderer.setClearAlpha(0);
      try {
        for (let i = 0; i < (refresh ? 6 : 1); i++) {
          renderer.setRenderTarget(target, face);
          renderer.render(scene, eye.children[face]);
          face = (face + 1) % 6;
        }
      } finally {
        renderer.setRenderTarget(previous, previousFace);
        renderer.setClearAlpha(alpha);
        renderer.shadowMap.needsUpdate = shadow;
        cameraRange.value = fade;
        uniforms.carReflection.value = target.texture;
        uniforms.localReflection.value = 1;
      }
    },
  };
}

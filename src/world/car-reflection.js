import * as T from 'three';
import { sceneColorType } from '../render/scene-color.js';
import { cameraRange } from './camera-fade.js';

export function carReflection(renderer, scene, objects) {
  const target = new T.WebGLCubeRenderTarget(96, {
    minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, type: sceneColorType(renderer),
  });
  const eye = new T.CubeCamera(.32, 240, target);
  eye.coordinateSystem = renderer.coordinateSystem;
  eye.updateCoordinateSystem();
  eye.layers.set(1);
  // 远山由 carHorizon 给轮廓。探针只收近处道路、街景和灯，跳过两套地形。
  for (const root of objects.slice(2)) root.traverse(obj => obj.layers.enable(1));
  const uniforms = { carReflection: { value: null }, localReflection: { value: 0 }, reflectionCenter: { value: eye.position } };
  // 每面仍每 24 帧刷新一次。第 3、9、15、21 帧留给水面。
  const faces = [0, -1, 1, 2, -1, -1, 4, -1, 5, 3, -1, -1];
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
    update(body, enabled, jumped, phase) {
      if (!enabled) {
        uniforms.localReflection.value = 0;
        return;
      }
      const refresh = jumped || !uniforms.localReflection.value;
      const next = phase % 2 === 1 ? faces[phase >> 1] : -1;
      if (!refresh && next < 0) return;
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
          const face = refresh ? i : next;
          renderer.setRenderTarget(target, face);
          renderer.render(scene, eye.children[face]);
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

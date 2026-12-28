import { Vector2, Vector3 } from 'three';
import { showCar } from './car-looks.js';
import { rivalCoverGLSL } from './game/rival-material.js';
import { cameraRange } from './world/camera-fade.js';
import { skyPhotoGLSL } from './world/climate.js';
import { sunlitMaterial } from './world/sunlit-material.js';

// 和远模使用同一抖动阈值，车窗、轮胎和灯罩按整车中心给本车让位。
function finish(material, env, mask, center) {
  const compile = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  const glossy = material.isMeshPhysicalMaterial || !material.vertexColors;
  material.customProgramCacheKey = () => key + '|convoy' + glossy;
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader,renderer);
    Object.assign(shader.uniforms, { cameraRange, convoyMask:mask, convoyCenter:center });
    shader.vertexShader = rivalCoverGLSL +
      'uniform vec3 convoyCenter;uniform float cameraRange;varying float clearance;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        clearance=rivalCover((viewMatrix*vec4(convoyCenter,1.)).xyz,cameraRange);`);
    shader.fragmentShader = 'varying float clearance;uniform vec2 convoyMask;\n' +
      shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float cell=fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403)));
        if(cell<=convoyMask.x || cell>min(clearance,convoyMask.y)) discard;`);
    if (glossy) {
      for (const k of ['cloudPhoto','sun','skyK','cloud','daylight','wetness']) shader.uniforms[k] = env.u[k];
      shader.fragmentShader = 'uniform sampler2D cloudPhoto;uniform float daylight,cloud,wetness;uniform vec3 sun;\n' +
        skyPhotoGLSL + shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 eye=normalize(vViewPosition);
          vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          float edge=pow(1.-clamp(dot(eye,normal),0.,1.),3.);
          vec3 sky=skyPhoto(ray,0.);
          float gloss=(.093+.60*edge)*(1.+.16*wetness)*smoothstep(-.15,.12,ray.y)*daylight;
          outgoingLight=mix(outgoingLight,sky*sky,gloss);
          #include <opaque_fragment>`);
    }
  };
  if (!material.isMeshBasicMaterial) sunlitMaterial(material,env);
}

export function convoyDetail(id, model, env) {
  const group = showCar(id,model,{ color:0xffffff });
  const [body,...hubs] = group.children;
  const paint = body.children.find(o=>o.geometry===model.geo.paint).material;
  const { night, brake } = group.userData.lamps;
  const mask = { value:new Vector2() }, center = { value:new Vector3() };
  const materials = new Set(), geometries = new Set();
  group.traverse(o => {
    if (!o.isMesh) return;
    materials.add(o.material);
    geometries.add(o.geometry);
    o.receiveShadow = true;
  });
  for (const material of materials) finish(material, env, mask, center);
  return {
    group,
    draw(p, transform, dt) {
      group.position.copy(transform.position);
      group.quaternion.copy(transform.quaternion);
      center.value.set(0,1,0).applyMatrix4(transform.matrix);
      paint.color.setHex(p.paint);
      night.value = 1 - .96 * env.u.daylight.value;
      brake.value = p.brake;
      mask.value.set((1-p.detail)*p.fade, p.fade);
      for (let i=0;i<hubs.length;i++) {
        const w = model.wheels[i];
        hubs[i].rotation.y = w.front ? p.turn : 0;
        for (const part of hubs[i].children) if (part.geometry !== w.cal) part.rotation.x += p.speed * dt / w.R;
      }
    },
    dispose() {
      group.removeFromParent();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    }
  };
}

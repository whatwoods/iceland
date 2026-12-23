import * as T from 'three';
import { species, treeModel, treeGeometry } from './tree-shapes.js';
import { treeAtlas } from './tree-atlas.js';
import { ditherPhase } from './camera-fade.js';

function treeMaterials(map, climate) {
  const leaves = new T.MeshLambertMaterial({
    map,
    vertexColors: true,
    alphaTest: 0.5,
    alphaToCoverage: true,
    side: T.DoubleSide,
  });
  const depth = new T.MeshDepthMaterial({
    map,
    alphaTest: leaves.alphaTest,
    side: T.DoubleSide,
    depthPacking: T.RGBADepthPacking,
  });
  const varying = 'varying vec3 treePart;\n';
  // 叶片在低层级会变稀，按层级把覆盖率补回来。
  const coverage = `
          vec2 leafTexel=vMapUv*1024.;
          float leafLod=max(0.,.5*log2(max(dot(dFdx(leafTexel),dFdx(leafTexel)),dot(dFdy(leafTexel),dFdy(leafTexel)))));
          // 门槛按像素错开，树冠边缘散成碎叶，不是一整块硬边。
          float grit=fract(52.9829189*fract(dot(gl_FragCoord.xy+ditherPhase*37.,vec2(.06711056,.00583715))));
          if(treePart.x>.5)diffuseColor.a=clamp(diffuseColor.a*(1.+.10*min(leafLod,4.))+(grit-.5)*.42*min(1.,leafLod),0.,1.);
          else diffuseColor.a=1.;`;
  for (const material of [leaves, depth]) {
    material.onBeforeCompile = (shader) => {
      for (const k of ['seconds', 'wind', 'winter', 'autumn', 'daylight', 'sun'])
        shader.uniforms[k] = climate.u[k];
      shader.vertexShader =
        varying +
        'attribute float treeSurface; uniform float winter,wind,seconds;\n' +
        shader.vertexShader
          .replace(
            '#include <uv_vertex>',
            `
          #include <uv_vertex>
          if(treeSurface==1.||treeSurface==3.) vMapUv.y-=winter*.25;
        `,
          )
          .replace(
            '#include <begin_vertex>',
            `
          #include <begin_vertex>
          vec2 origin=mod(instanceMatrix[3].xz,vec2(192.));
          float phase=dot(origin,vec2(.083,.126)), height=clamp(position.y+.5,0.,1.);
          float habit=fract(phase*.377+length(instanceMatrix[1].xyz)*.311);
          float twist=(habit-.5)*height*.43;
          transformed.xz+=vec2(-position.z,position.x)*twist;
          transformed.x+=height*height*(habit-.5)*.115;
          float gust=.56*sin(phase+seconds*1.38)+.32*sin(phase*.63+seconds*2.12+height*.61);
          float twig=(treeSurface>.5&&treeSurface<2.5)?sin(seconds*3.7+dot(position,vec3(13.,5.,17.))+phase):0.;
          float flex=smoothstep(.025,.94,fract(uv.y*4.));
          float bend=(.033*gust*height*height+.0049*twig*height*flex)*wind;
          vec2 breeze=vec2(.91,.41);
          transformed.x+=bend*dot(normalize(instanceMatrix[0].xz),breeze);
          transformed.z+=bend*dot(normalize(instanceMatrix[2].xz),breeze);
          treePart=vec3(treeSurface,height,habit);
        `,
          );
      if (material === depth) {
        shader.uniforms.ditherPhase = ditherPhase;
        shader.fragmentShader = varying + 'uniform float ditherPhase;\n' + shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>' + coverage);
        return;
      }
      shader.fragmentShader =
        varying +
        'uniform float autumn,winter,daylight; uniform vec3 sun;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          ${coverage}
          float decid=float(abs(treePart.x-1.)<.2||abs(treePart.x-3.)<.2);
          float needle=float(abs(treePart.x-2.)<.2||abs(treePart.x-4.)<.2);
          float green=decid*(1.-winter)+needle;
          float crown=clamp(.27+.67*treePart.y+.12*treePart.z,0.,1.);
          diffuseColor.rgb*=mix(vec3(1.),treePart.z<.3?vec3(1.95,.62,.28):mix(vec3(1.62,.80,.30),vec3(2.02,1.06,.34),treePart.z),decid*autumn);
          diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.90,.96,.86),vec3(1.16,1.13,1.04),treePart.z),needle);
          float frost=winter*smoothstep(.30,.95,crown)*mix(.30,.58,needle);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.72,.76),frost);
        `,
          )
          .replace(
            '#include <normal_fragment_begin>',
            `
          #include <normal_fragment_begin>
          if(treePart.x>2.5){
            // 远景剪影按一团圆冠受光，不留平板的明暗。
            vec2 at=fract(vMapUv*4.);
            normal=normalize(vec3((at.x*2.-1.)*sign(dFdx(vMapUv.x)+1e-9),0.,.75)+mat3(viewMatrix)*vec3(0.,(at.y-.45)*1.5,0.));
          }else if(treePart.x>.5)normal*=faceDirection;
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          vec3 towardSun=inverseTransformDirection(-normalize(vViewPosition),viewMatrix);
          float transmit=pow(max(0.,dot(towardSun,sun)),2.4);
          float lightWrap=.5+.5*dot(normal,normalize(mat3(viewMatrix)*sun));
          vec3 leafLight=vec3(.23,.27,.18)*(.53*daylight);
          #if NUM_DIR_LIGHTS > 0
            vec3 scatter=vec3(.23,.27,.18)*(.87*lightWrap)+vec3(.52,.64,.33)*transmit*(1.-.35*needle);
            leafLight+=scatter*directionalLights[0].color*(.435*vLocalSunlight);
          #endif
          outgoingLight+=diffuseColor.rgb*green*(.48+.52*crown)*leafLight;
          if(treePart.x<.5)outgoingLight+=diffuseColor.rgb*daylight*vec3(.077,.091,.082);
          #include <opaque_fragment>
        `,
          );
    };
  }
  return { leaves, depth };
}

export function treeModels(climate) {
  const models = species.map(treeModel);
  const { leaves, depth } = treeMaterials(treeAtlas(models), climate);
  const batches = [];
  for (const m of models) {
    const key = species[m.tree];
    batches.push(
      [key, treeGeometry(m, false), leaves, 256],
      [key + 'Far', treeGeometry(m, true), leaves, 1100],
    );
  }
  return { leaves, depth, batches };
}

const nearRange = [31, 64, 90];
const lodStep = [14, 22, 32];
export function treePlacements(batches) {
  // 单独保存树的原始变换，驾驶中切换近远轮廓无需重新采样地面或重建整个城镇。
  const groups = Object.create(null);
  function buffer(capacity) {
    return { count: 0, matrix: new Float32Array(capacity * 16), color: new Float32Array(capacity * 3) };
  }
  for (const key of species) {
    const near = batches[key],
      far = batches[key + 'Far'],
      capacity = near.instanceMatrix.count + far.instanceMatrix.count;
    groups[key] = {
      near,
      far,
      active: buffer(capacity),
      stage: buffer(capacity),
      mask: new Uint8Array(capacity),
    };
  }
  let ox = 0,
    oy = 0,
    tier = 0,
    eyeX = 0,
    eyeY = 0,
    cellX,
    cellY,
    woodland = false;
  function refresh(force) {
    const step = lodStep[tier],
      cx = Math.round(eyeX / step) * step,
      cy = Math.round(eyeY / step) * step;
    if (!force && cx === cellX && cy === cellY) return false;
    cellX = cx;
    cellY = cy;
    let changed = false;
    for (const key of species) {
      const { near, far, active, mask } = groups[key];
      let nearCount = 0,
        different = force;
      for (let i = 0; i < active.count; i++) {
        const k = i * 16 + 12,
          dx = active.matrix[k] - (cx - ox),
          dy = active.matrix[k + 2] + (cy - oy);
        const radius = nearRange[tier] + (mask[i] ? 5 : -2);
        const close = Number(dx * dx + dy * dy < radius * radius && nearCount < near.instanceMatrix.count);
        different ||= mask[i] !== close;
        mask[i] = close;
        nearCount += close;
      }
      if (!different) continue;
      near.count = far.count = 0;
      changed = true;
      for (let i = 0; i < active.count; i++) {
        const mesh = mask[i] ? near : far,
          slot = mesh.count;
        if (slot >= mesh.instanceMatrix.count) continue;
        mesh.count++;
        const matrix = mesh.instanceMatrix.array,
          color = mesh.instanceColor.array;
        for (let j = 0; j < 16; j++) matrix[slot * 16 + j] = active.matrix[i * 16 + j];
        for (let j = 0; j < 3; j++) color[slot * 3 + j] = active.color[i * 3 + j];
      }
      for (const mesh of [near, far]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
    }
    if (changed) {
      let close = 0,
        count = 0;
      for (const k of species) {
        close += groups[k].near.count;
        count += groups[k].near.count + groups[k].far.count;
      }
      woodland = count >= 12 && (close >= 2 || count >= 32);
    }
    return changed;
  }
  return {
    groups,
    get woodland() {
      return woodland;
    },
    begin() {
      for (const k of species) groups[k].stage.count = 0;
    },
    put(group, matrix, color) {
      const slot = group.stage.count;
      if (slot >= group.mask.length) return;
      matrix.toArray(group.stage.matrix, slot * 16);
      color.toArray(group.stage.color, slot * 3);
      group.stage.count++;
    },
    commit(x, y, mode) {
      ox = x;
      oy = y;
      tier = mode;
      for (const k of species) {
        const group = groups[k];
        [group.active, group.stage] = [group.stage, group.active];
        group.mask.fill(0, 0, group.active.count);
      }
      refresh(true);
    },
    update(x, y) {
      eyeX = x;
      eyeY = y;
      return refresh(false);
    },
  };
}

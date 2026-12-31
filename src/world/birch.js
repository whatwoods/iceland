import * as T from 'three';
import { atlasRows, species, treeModel, treeGeometry } from './tree-shapes.js';
import { treeAtlas } from './tree-atlas.js';
import { plantingMargin, uploadInstances } from './planting-window.js';
import { atDetail } from '../quality.js';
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
  const eye = { value: new T.Vector2() };
  leaves.userData.treeEye = eye;
  leaves.userData.treeTime = climate.u.seconds;
  leaves.userData.treeLevel = { value: 2 };
  leaves.userData.sceneryLevel = climate.u.sceneryLevel;
  const varying = 'varying vec4 treePart; varying vec2 treePresence;\n';
  // 叶片在低层级会变稀，按层级把覆盖率补回来。
  const coverage = `
          vec2 leafTexel=vMapUv*vec2(1024.,${atlasRows * 256}.);
          float leafLod=max(0.,.5*log2(max(dot(dFdx(leafTexel),dFdx(leafTexel)),dot(dFdy(leafTexel),dFdy(leafTexel)))));
          // 门槛按像素错开，树冠边缘散成碎叶，不是一整块硬边。
          float grit=fract(52.9829189*fract(dot(gl_FragCoord.xy+ditherPhase*37.,vec2(.06711056,.00583715))));
          if(treePart.x>.5){
            float decid=mod(floor(treePart.x+.5),2.);
            // 近处细梢缩小容易消失，远处烘好的轮廓却会叠得过厚。
            float scale=treePart.x<2.5?mix(1.,1.32,winter*decid)
              :treePart.x>4.5?mix(1.,.79,winter):mix(.68,.61,winter*decid);
            scale*=treePart.w*(1.+.10*min(leafLod,4.));
            diffuseColor.a=clamp(diffuseColor.a*scale+(grit-.5)*.42*min(1.,leafLod),0.,1.);
          }
          else diffuseColor.a=1.;
          if(diffuseColor.a<=alphaTest)discard;
          // 大小和地面锚点保持不动。树梢、树干和投影在同一段视距内逐渐退去。
          if(treePresence.x<1.){
            // 每四个像素各用一个阈值，随机旋转次序，避免树梢渐隐时出现成排的斜线。
            // 叠在一起的树冠使用不同相位，四帧抗锯齿循环仍各覆盖一次四档阈值。
            vec2 pix=floor(gl_FragCoord.xy), tile=floor(pix*.5);
            vec3 h=fract(tile.xyx*.1031);
            h+=dot(h,h.yzx+33.33);
            float roll=fract((h.x+h.y)*h.z);
            vec2 stride=roll>.5?vec2(.5,.75):vec2(.75,.5);
            float mask=fract(dot(pix-2.*tile,stride)+2.*roll+treePresence.y+ditherPhase);
            if(treePresence.x<=mask)discard;
          }`;
  for (const material of [leaves, depth]) {
    material.onBeforeCompile = (shader) => {
      for (const k of ['seconds', 'wind', 'winter', 'autumn', 'daylight', 'sun'])
        shader.uniforms[k] = climate.u[k];
      shader.uniforms.treeEye = eye;
      shader.uniforms.treeLevel = leaves.userData.treeLevel;
      shader.vertexShader =
        varying +
        'attribute float treeSurface; attribute vec3 treeReach; uniform float winter,wind,seconds,treeLevel; uniform vec2 treeEye;\n' +
        'float canopy(float d,float r){return r>0.?1.-smoothstep(.76*r,r,d):float(r==0.);}\n' +
        shader.vertexShader
          .replace(
            '#include <uv_vertex>',
            `
          #include <uv_vertex>
          if(treeSurface==1.||treeSurface==3.)vMapUv.y-=winter/${atlasRows}.;
          if(treeSurface==5.)vMapUv.x+=winter*.25;
        `,
          )
          .replace(
            '#include <begin_vertex>',
            `
          #include <begin_vertex>
          float dist=length(instanceMatrix[3].xz-treeEye);
          // 庭院树的两档视距有时相差数倍，直接插值距离时几帧就会消失。
          // 只在切档期间多算一次覆盖率。
          float middle=min(560.,treeReach.x), blend=fract(treeLevel);
          float baseReach=treeLevel<1.?treeReach.z:treeLevel<2.?middle:treeReach.x;
          treePresence.x=canopy(dist,baseReach);
          if(blend>0.)treePresence.x=mix(treePresence.x,canopy(dist,treeLevel<1.?middle:treeReach.x),blend);
          if(treeReach.y>seconds)treePresence.x*=1.-smoothstep(0.,.24,treeReach.y-seconds);
          if(treePresence.x<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
          vec2 origin=mod(instanceMatrix[3].xz,vec2(192.));
          float phase=dot(origin,vec2(.083,.126)), height=clamp(position.y+.5,0.,1.);
          float habit=fract(phase*.377+length(instanceMatrix[1].xyz)*.311);
          treePresence.y=habit;
          // 低矮桦丛有卧倒的和迎风收窄的树冠，各层次沿用同一个分枝偏向。
          float shrub=1.-smoothstep(2.6,5.5,length(instanceMatrix[1].xyz));
          transformed.xz*=1.+shrub*height*(vec2(.52,-.31)*(habit-.5)+vec2(.21)*(fract(phase*.851)-.5));
          float twist=(habit-.5)*height*.43;
          transformed.xz+=vec2(-position.z,position.x)*twist;
          transformed.x+=height*height*(habit-.5)*.115;
          float gust=.56*sin(phase+seconds*1.38)+.32*sin(phase*.63+seconds*2.12+height*.61);
          float twig=(treeSurface>.5&&treeSurface<2.5)?sin(seconds*3.7+dot(position,vec3(13.,5.,17.))+phase):0.;
          float flex=smoothstep(.025,.94,fract(uv.y*${atlasRows}.));
          float bend=(.033*gust*height*height+.0049*twig*height*flex)*wind;
          vec2 breeze=vec2(.91,.41);
          transformed.x+=bend*dot(normalize(instanceMatrix[0].xz),breeze);
          transformed.z+=bend*dot(normalize(instanceMatrix[2].xz),breeze);
          // 掠视的交叉面逐渐退出，否则侧看时片缘会缩成竖直的黑线。
          float facing=1.;
          if(treeSurface>2.5){
            mat4 mv=modelViewMatrix*instanceMatrix;
            vec3 axis=normalize(mat3(mv)*normal);
            facing=smoothstep(.10,.68,abs(isOrthographic?axis.z:dot(axis,normalize(mv[3].xyz))));
            // 最亮叶片的覆盖率上限也只有 1.4 * facing + .21。
            if(facing<=.20){gl_Position=vec4(2.,2.,2.,1.);return;}
          }
          float shell=smoothstep(.08,.48,length(position.xz));
          treePart=vec4(treeSurface,height,habit,facing);
          if(treeSurface>.5&&treeSurface<2.5)treePart.y=height*.61+.39*shell;
        `,
          );
      if (material === depth) {
        shader.uniforms.ditherPhase = ditherPhase;
        shader.fragmentShader = varying + 'uniform float ditherPhase,winter;\n' + shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>' + coverage);
        return;
      }
      // 每个叶片的秋色和常绿树色固定，避免在重叠的树冠像素反复计算。
      shader.vertexShader = 'uniform float autumn;\n' + shader.vertexShader.replace('#include <project_vertex>', `
          float decid=float(treeSurface==1.||treeSurface==3.||treeSurface==5.);
          float needle=float(treeSurface==2.||treeSurface==4.);
          vColor.rgb*=mix(vec3(1.),treePart.z<.3?vec3(1.95,.62,.28):mix(vec3(1.62,.80,.30),vec3(2.02,1.06,.34),treePart.z),decid*autumn);
          vColor.rgb*=mix(vec3(1.),mix(vec3(.90,.96,.86),vec3(1.16,1.13,1.04),treePart.z),needle);
          vColor.rgb*=mix(vec3(1.),mix(vec3(.84,.94,1.08),vec3(1.16,1.09,.87),treePart.z),decid*(1.-winter)*(1.-autumn));
          #include <project_vertex>
      `);
      shader.fragmentShader =
        varying +
        'uniform float winter,daylight; uniform vec3 sun;\n' +
        shader.fragmentShader
          .replace('#include <alphatest_fragment>', `
          // 树梢像素的覆盖率已经错开，按斑点间的导数再软化一遍会把冬枝截断。
          diffuseColor.a=smoothstep(alphaTest,alphaTest+.08,diffuseColor.a);
          `)
          .replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          ${coverage}
          float decid=float(abs(treePart.x-1.)<.2||abs(treePart.x-3.)<.2||treePart.x>4.5);
          float needle=float(abs(treePart.x-2.)<.2||abs(treePart.x-4.)<.2);
          float green=decid*(1.-winter)+needle;
          float crown=clamp(.27+.67*treePart.y+.12*treePart.z,0.,1.);
          float leafGrey=dot(diffuseColor.rgb,vec3(.27,.59,.14));
          vec3 foliage=mix(diffuseColor.rgb,leafGrey*vec3(.84,1.,1.02),.42);
          diffuseColor.rgb=mix(diffuseColor.rgb,foliage*(.38+.61*crown)*vec3(.84,.90,1.12),green);
          float frost=winter*smoothstep(.30,.95,crown)*mix(.28,.54,needle);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.72,.76),frost);
        `,
          )
          .replace(
            '#include <normal_fragment_begin>',
            `
          #include <normal_fragment_begin>
          if(treePart.x>2.5){
            // 远景剪影按一团圆冠受光，不留平板的明暗。
            vec2 at=fract(vMapUv*vec2(4.,${atlasRows}.));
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
            leafLight+=scatter*directionalLights[0].color*(.29*vLocalSunlight);
          #endif
          outgoingLight+=diffuseColor.rgb*green*(.48+.52*crown)*leafLight;
          if(treePart.x<.5){
            outgoingLight+=diffuseColor.rgb*daylight*vec3(.047,.051,.052);
            outgoingLight*=.37+.63*smoothstep(.0,.17,treePart.y);
          }
          #include <opaque_fragment>
        `,
          );
    };
  }
  return { leaves, depth };
}

// 斯卡夫塔山密林的母树和幼株同时进入分档。留出交接余量，避免达到上限时视距突变。
export const farTreeCapacity = (key) => key === 'birch' ? 2048 : 1356;

export function treeModels(climate, jobs) {
  const models = species.map(treeModel);
  const { leaves, depth } = treeMaterials(treeAtlas(models, jobs), climate);
  const batches = [];
  for (const m of models) {
    const key = species[m.tree];
    batches.push(
      [key, treeGeometry(m, false), leaves, 256],
      [key + 'Far', treeGeometry(m, true), leaves, farTreeCapacity(key)],
    );
    if (m.crowns.length) batches.push([key + 'Grove', treeGeometry(m, 'grove'), leaves, 512]);
  }
  return { leaves, depth, batches };
}

const lodStep = [3, 5, 6];
const outside = 255;
function treeSolids(groups, ox, oy, x, y, range, post) {
  // 车移动 32 米就会重建碰撞。近处只读当前发布的变换，视距换档无需重新采样。
  const r2 = Math.min(range, 48) ** 2;
  for (const key of species) {
    const { active, mask, near } = groups[key], m = active.matrix;
    for (let i = 0; i < active.count; i++) {
      if (mask[i] === outside) continue;
      const p = i * 16, tx = ox + m[p + 12], ty = oy - m[p + 14];
      if ((tx - x) ** 2 + (ty - y) ** 2 > r2) continue;
      const height = m[p + 5], z = m[p + 13] - height * .5;
      const width = Math.max(Math.hypot(m[p], m[p + 2]), Math.hypot(m[p + 8], m[p + 10]));
      let radius = 0, top = 0;
      for (const trunk of near.geometry.userData.trunks) {
        const t = Math.min(1, .5 / (height * trunk.rise));
        radius = Math.max(radius, trunk.base + (trunk.bend - trunk.base) * t);
        top = Math.max(top, trunk.top);
      }
      post(tx, ty, radius * width, z, z + top * height, 'post');
    }
  }
}

// 东西向按四米分列，远端庭院树归入边列。
// 只在交接地块时排序，不挪动分档和碰撞读取的原始变换。
function treeOrder(active, columns) {
  const { count, matrix, order } = active;
  const column = i => Math.max(0, Math.min(columns.length - 1, Math.floor(matrix[i * 16 + 12] / 4) + columns.length / 2));
  columns.fill(0);
  for (let i = 0; i < count; i++) columns[column(i)]++;
  for (let i = 1; i < columns.length; i++) columns[i] += columns[i - 1];
  for (let i = count - 1; i >= 0; i--) order[--columns[column(i)]] = i;
}

// 主画面、后视镜和远影各用当前相机，近影由 Three 另传光源相机。
// 按属性偏移只画连续可见区间。每个起点的视图固定，便于 Three 缓存顶点绑定。
function treeRange(mesh) {
  const attributes = mesh.geometry.attributes;
  const radii = new Float32Array(mesh.instanceMatrix.count);
  mesh.geometry.setAttribute('treeReach', new T.InstancedBufferAttribute(new Float32Array(radii.length * 3), 3));
  const views = [[mesh.instanceMatrix, mesh.instanceColor, attributes.treeReach]];
  const sphere = new T.Sphere(), matrix = new T.Matrix4(), frustum = new T.Frustum();
  // 远树只有 12 个三角，按八棵对齐以减少偏移视图的数量。
  const step = mesh.geometry.index.count === 36 ? 8 : 1;
  let count;
  function select(first, end) {
    const start = first - first % step;
    const view = views[start] ??= views[0].map(a => new T.InterleavedBufferAttribute(a, a.itemSize, start * a.itemSize));
    mesh.instanceMatrix = view[0];
    mesh.instanceColor = view[1];
    attributes.treeReach = view[2];
    mesh.count = end - start;
  }
  function hit(i) {
    sphere.center.fromArray(views[0][0].array, i * 16 + 12);
    sphere.radius = radii[i];
    return frustum.intersectsSphere(sphere);
  }
  function trim(camera) {
    count = mesh.count;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    let end = count, first = 0;
    while (end && !hit(end - 1)) end--;
    while (first < end - 1 && !hit(first)) first++;
    select(first, end);
  }
  mesh.onBeforeRender = (_, scene, camera) => trim(camera);
  mesh.onBeforeShadow = (_, object, camera, light) => trim(light);
  mesh.onAfterRender = mesh.onAfterShadow = () => select(0, count);
  return radii;
}

export function treePlacements(batches) {
  // 单独保存树的原始变换，驾驶中切换近远轮廓无需重新采样地面或重建整个城镇。
  const groups = Object.create(null);
  const { treeEye: eye, treeTime, treeLevel, sceneryLevel } = batches[species[0]].material?.userData ?? {};
  const bins = new Uint16Array(192), columns = new Uint32Array(512);
  function buffer(capacity) {
    return {
      count: 0, order: new Uint32Array(capacity), matrix: new Float32Array(capacity * 16), color: new Float32Array(capacity * 3),
      reach: new Float32Array(capacity), low: new Float32Array(capacity), distance2: new Float32Array(capacity),
    };
  }
  for (const key of species) {
    const near = batches[key], grove = batches[key + 'Grove'],
      far = batches[key + 'Far'],
      // 两个地块重叠处会预登记更多候选，只向显卡提交当前视距内的树。
      capacity = far.instanceMatrix.count;
    const meshes = grove ? [far, grove, near] : [far, near];
    groups[key] = {
      near,
      grove,
      far,
      meshes,
      radii: meshes.map(treeRange),
      active: buffer(capacity),
      stage: buffer(capacity),
      mask: new Uint8Array(capacity),
      arriving: new Map(),
      limit: Infinity,
    };
  }
  let ox = 0,
    oy = 0,
    tier = 0,
    eyeX = 0,
    eyeY = 0,
    cellX,
    cellY,
    jumped = false,
    woodland = false;
  let shown = 0, lastTime = 0, nearRange = 31;
  const levels = new Map();
  const location = (m, i, x, y) => Math.round((x + m[i * 16 + 12]) * 64) * 6e7 + Math.round((y - m[i * 16 + 14]) * 64);
  function refresh(force) {
    eye?.value.set(eyeX - ox, oy - eyeY);
    // 升档所需的新地块可能晚到。先保持原来的距离，收到后再逐渐追上全局档位。
    const now = treeTime?.value ?? 0, target = Math.min(tier, sceneryLevel?.value ?? tier);
    shown = !sceneryLevel || !treeTime || jumped ? target
      : Math.min(target, shown + Math.min(.10, Math.max(0, now-lastTime)*1.4));
    lastTime = now;
    if (treeLevel) treeLevel.value = shown;
    const near = atDetail(shown,31,64,90);
    const adjust = Math.abs(near-nearRange) > 2 || (shown === tier && nearRange !== near);
    if (adjust || force) nearRange = near;
    const step = lodStep[tier],
      cx = Math.round(eyeX / step) * step,
      cy = Math.round(eyeY / step) * step;
    if (!force && !adjust && cx === cellX && cy === cellY) return false;
    cellX = cx;
    cellY = cy;
    let changed = false;
    for (const key of species) {
      const group = groups[key];
      const { near, grove, meshes, active, mask } = group;
      let nearCount = 0, groveCount = 0,
        different = force;
      // 先按实际车位选出最近的林木。按 4 米分带，避免密林中因地块的遍历次序挤掉近树。
      const capacity = group.far.instanceMatrix.count;
      let limit = Infinity;
      if (active.count > capacity) bins.fill(0);
      for (let i = 0; i < active.count; i++) {
        const k = i * 16 + 12,
          dx = active.matrix[k] - (cx - ox),
          dy = active.matrix[k + 2] + (cy - oy);
        const d2 = dx * dx + dy * dy;
        if (active.reach[i] && d2 > (active.reach[i] + step) ** 2) {
          active.distance2[i] = -1;
          continue;
        }
        active.distance2[i] = d2;
        if (active.count > capacity) bins[Math.min(bins.length - 1, Math.floor(Math.sqrt(d2) / 4))]++;
      }
      if (active.count > capacity) {
        let left = capacity;
        for (let j = 0; j < bins.length; j++) {
          left -= bins[j];
          if (left < 0) { limit = j * 4; break; }
        }
      }
      different ||= group.limit !== limit;
      group.limit = limit;
      for (let i = 0; i < active.count; i++) {
        const d2 = active.distance2[i];
        if (d2 < 0 || d2 >= limit * limit) {
          different ||= mask[i] !== outside;
          mask[i] = outside;
          continue;
        }
        const k = i * 16 + 12;
        // 按视角大小分档。矮桦林中幼树比母树先退到分冠，树群不会整排跳变。
        const height = active.matrix[k - 7];
        const scale = Math.min(1.25, Math.max(.58, height * .22));
        const range = nearRange * scale;
        const radius = range * (grove ? .36 : 1) + (mask[i] === meshes.length - 1 ? step : -1);
        const spread = range + (mask[i] && mask[i] !== outside ? step : -2);
        let level = 0;
        if (d2 < radius * radius && nearCount < near.instanceMatrix.count) {
          level = meshes.length - 1;
          nearCount++;
        } else if (grove && d2 < spread * spread && groveCount < grove.instanceMatrix.count) {
          level = 1;
          groveCount++;
        }
        different ||= mask[i] !== level;
        mask[i] = level;
      }
      if (!different) continue;
      for (const mesh of meshes) mesh.count = 0;
      changed = true;
      for (let row = 0; row < active.count; row++) {
        const i = active.order[row];
        if (mask[i] === outside) continue;
        const mesh = meshes[mask[i]],
          slot = mesh.count;
        if (slot >= mesh.instanceMatrix.count) continue;
        mesh.count++;
        // 矮桦扩冠、扭转和风摆后的水平半径小于一倍冠幅，竖向含云杉枝梢。
        const m = active.matrix, p = i * 16;
        const width2 = Math.max(m[p] ** 2 + m[p + 2] ** 2, m[p + 8] ** 2 + m[p + 10] ** 2);
        group.radii[mask[i]][slot] = Math.sqrt(width2 + (.54 * m[p + 5]) ** 2) + .01;
        const reach = Math.min(active.reach[i] || Infinity, limit - step);
        const arrival = group.arriving.size ? group.arriving.get(location(active.matrix, i, ox, oy)) : 0;
        mesh.geometry.attributes.treeReach.setXYZ(slot, Number.isFinite(reach) ? reach : 0, arrival || 0, Math.min(active.low[i],reach));
        const matrix = mesh.instanceMatrix.array,
          color = mesh.instanceColor.array;
        for (let j = 0; j < 16; j++) matrix[slot * 16 + j] = active.matrix[i * 16 + j];
        for (let j = 0; j < 3; j++) color[slot * 3 + j] = active.color[i * 3 + j];
      }
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0;
        uploadInstances(mesh.instanceMatrix, mesh.count);
        uploadInstances(mesh.instanceColor, mesh.count);
        uploadInstances(mesh.geometry.attributes.treeReach, mesh.count);
      }
    }
    if (changed) {
      let close = 0,
        count = 0;
      for (const k of species) {
        const nearby = groups[k].near.count + (groups[k].grove?.count || 0);
        close += nearby;
        count += nearby + groups[k].far.count;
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
    put(group, matrix, color, reach = 0, low = Math.min(410, reach)) {
      const slot = group.stage.count;
      if (slot >= group.stage.reach.length) {
        const next = buffer(slot * 2);
        next.matrix.set(group.stage.matrix);
        next.color.set(group.stage.color);
        next.reach.set(group.stage.reach);
        next.low.set(group.stage.low);
        next.count = slot;
        group.stage = next;
      }
      group.stage.reach[slot] = reach;
      group.stage.low[slot] = low;
      matrix.toArray(group.stage.matrix, slot * 16);
      // 相邻地块相差整米，先在双精度下对齐至毫米。避免 Float32 截断让同一棵树跨越换档位置键。
      group.stage.matrix[slot * 16 + 12] = Math.round(matrix.elements[12] * 1024) / 1024;
      group.stage.matrix[slot * 16 + 14] = Math.round(matrix.elements[14] * 1024) / 1024;
      color.toArray(group.stage.color, slot * 3);
      group.stage.count++;
    },
    commit(x, y, mode) {
      // 城市预留 12 米，林地预留 24 米。从较早的门槛起检查迟到的树。
      // 仅这些迟到的树需要按时间过渡，旧树的可见度、分档和投影继续沿用。
      const now = treeTime?.value ?? 0;
      // 生成拥塞时可能跳过不止一格。按实际车位是否连续区分迟到和传送。
      const nearby = !jumped && Math.max(Math.abs(x - ox), Math.abs(y - oy)) <= 768;
      if (!nearby) shown = mode;
      jumped = false;
      const keep = nearby && (tier === mode || sceneryLevel);
      const late = treeTime && keep && Math.max(Math.abs(eyeX - ox), Math.abs(eyeY - oy)) > plantingMargin;
      for (const k of species) {
        const group = groups[k];
        const arriving = group.arriving;
        if (!keep) arriving.clear();
        else if (arriving.size) for (const [id, end] of arriving) if (end <= now) arriving.delete(id);
        // 192 米地块切换时，同一棵树延续迟滞区里的层级。
        levels.clear();
        if (keep) for (let i = 0; i < group.active.count; i++)
          if ((late || group.mask[i]) && group.mask[i] !== outside) levels.set(location(group.active.matrix, i, ox, oy), group.mask[i]);
        [group.active, group.stage] = [group.stage, group.active];
        treeOrder(group.active, columns);
        if (group.mask.length < group.active.count) group.mask = new Uint8Array(group.active.reach.length);
        for (let i = 0; i < group.active.count; i++) {
          const id = location(group.active.matrix, i, x, y), level = levels.get(id);
          group.mask[i] = level || 0;
          if (late && level === undefined && group.active.reach[i] > 0) {
            const m = group.active.matrix, p = i * 16;
            const dx = x + m[p+12] - eyeX, dy = y - m[p+14] - eyeY;
            const d2 = dx*dx + dy*dy;
            if (d2 < group.active.reach[i] ** 2 && !arriving.has(id)) {
              // 严重迟到时，近车树干首帧最多显现约三成，既能看见碰撞物，也不整株跳出。
              arriving.set(id, now + .15 + .09 * T.MathUtils.smoothstep(Math.sqrt(d2), 5, 13));
            }
          }
        }
      }
      ox = x;
      oy = y;
      tier = mode;
      refresh(true);
      this.solids = treeSolids.bind(null, groups, x, y);
    },
    update(x, y) {
      if (Math.max(Math.abs(x - eyeX), Math.abs(y - eyeY)) > 64) jumped = true;
      eyeX = x;
      eyeY = y;
      return refresh(false);
    },
  };
}

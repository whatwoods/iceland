import { foreground } from './world/jobs.js';
import * as T from 'three';
import { instruments } from './instruments.js';
import { decodeVertex, decodeIndex } from './car-mesh.js';
import { inflateSteps, loadCar } from './fleet.js';
import { sunlitMaterial } from './world/sunlit-material.js';

// 舱内视角的座舱，格式同车模库的 driver 档：顶点带图集坐标，AO 和顶光已烘进图集，粗糙度和金属度各三位。
function* decode(file) {
  const raw = yield* inflateSteps(file.stream, file.size, 6144), groups = [];
  let at = 0;
  const take = (n) => raw.subarray(at, at += n);
  for (const [part, group, , flags, nv, ni, ns, lp, ln, lc, li] of file.g) {
    const pb = new Uint8Array(nv * 8), nb = new Uint8Array(nv * ns), cb = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
    decodeVertex(pb, nv, 8, take(lp)); yield;
    decodeVertex(nb, nv, ns, take(ln)); yield;
    if (flags & 1) decodeVertex(cb, nv, 4, take(lc)); else take(lc);
    yield;
    decodeIndex(idx, ni, take(li)); yield;
    const p = new Int16Array(pb.buffer), n = ns === 4 ? new Int8Array(nb.buffer) : new Int16Array(nb.buffer);
    for (const sx of flags & 2 ? [1, -1] : [1]) {
      const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), finish = new Uint8Array(nv * 2), color = new Uint8Array(nv * 3);
      for (let i = 0; i < nv; i++) {
        position[i * 3] = sx * p[i * 4] * file.grid; position[i * 3 + 1] = p[i * 4 + 1] * file.grid; position[i * 3 + 2] = p[i * 4 + 2] * file.grid;
        const bits = p[i * 4 + 3];
        finish[i * 2] = (bits >> 3) * 255 / 7; finish[i * 2 + 1] = (bits & 7) * 255 / 7;
        let x = n[i * 4] / n[i * 4 + 2], y = n[i * 4 + 1] / n[i * 4 + 2];
        const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
        x -= x >= 0 ? t : -t; y -= y >= 0 ? t : -t;
        const l = 1 / Math.hypot(x, y, z);
        normal[i * 3] = sx * x * l; normal[i * 3 + 1] = y * l; normal[i * 3 + 2] = z * l;
        if (flags & 4) { uv[i * 2] = (cb[i * 4] | cb[i * 4 + 1] << 8) / 65535; uv[i * 2 + 1] = (cb[i * 4 + 2] | cb[i * 4 + 3] << 8) / 65535; }
        else for (let k = 0; k < 3; k++) color[i * 3 + k] = 255 * (cb[i * 4 + k] / 63) ** 2.2 * bits / 63;
        if (i % 4096 === 4095) yield;
      }
      const index = new (nv > 65535 ? Uint32Array : Uint16Array)(idx);
      if (sx < 0) for (let i = 0; i < ni; i += 3) { index[i + 1] = idx[i + 2]; index[i + 2] = idx[i + 1]; }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(position, 3));
      g.setAttribute('normal', new T.BufferAttribute(normal, 3));
      if (flags & 4) { g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setAttribute('finish', new T.BufferAttribute(finish, 2, true)); }
      else g.setAttribute('color', new T.BufferAttribute(color, 3, true));
      g.setIndex(new T.BufferAttribute(index, 1));
      groups.push({ part, group, geometry: g });
      yield;
    }
  }
  let screen = null;
  if (file.display) {
    const [w, h, colors] = file.display, px = take(w * h + colors * 2), out = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const o = px[colors * 2 + i] * 2, v = px[o] | px[o + 1] << 8;
      out[i * 4] = (v >> 11) * 255 / 31; out[i * 4 + 1] = (v >> 5 & 63) * 255 / 63; out[i * 4 + 2] = (v & 31) * 255 / 31; out[i * 4 + 3] = 255;
    }
    screen = new T.DataTexture(out, w, h);
    screen.colorSpace = T.SRGBColorSpace;
    screen.magFilter = screen.minFilter = T.LinearFilter;
    screen.needsUpdate = true;
  }
  return { groups, screen };
}

export async function loadCockpit(id, jobs, climate) {
  const source = loadCar(id, '-cabin');
  const [file, { groups, screen }, atlas] = await Promise.all([
    source, source.then(file => jobs.add(decode(file), foreground, 'cockpit')),
    new T.TextureLoader().loadAsync('./cars/' + id + '-cabin.jpg'),
  ]);
  atlas.colorSpace = T.SRGBColorSpace;
  atlas.anisotropy = 4;
  const group = new T.Group(), wheel = new T.Group(), mats = {};
  const material = (name) => {
    if (mats[name]) return mats[name];
    if (name === 'display') return mats[name] = new T.MeshBasicMaterial({ map: screen, side: T.DoubleSide });
    const look = file.mats[name], skin = !!file.atlasGroups[name];
    const m = new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: !skin, roughness: look.rough, metalness: look.metal || 0 });
    if (skin) {
      m.map = atlas;
      if (climate.u.lampN) m.defines.CABIN_LAMPS = 1;
      m.onBeforeCompile = (shader) => {
        if (climate.u.lampN) {
          for (const k of ['lampP', 'lampC', 'lampN']) shader.uniforms[k] = climate.u[k];
        }
        shader.uniforms.leatherGrain = { value: file.grainRects[0] };
        shader.uniforms.clothGrain = { value: file.grainRects[1] };
        // 仪表漫反射落在方向盘和附近的饰板上。光源挂在座舱，打方向和转头都不会挪。
        shader.uniforms.daylight = climate.u.daylight;
        shader.uniforms.cabinWorld = { value: group.matrixWorld };
        shader.uniforms.dialCenter = { value: dialCenter };
        const glow = `varying vec4 vDial;
          #ifdef CABIN_LAMPS
            varying vec3 vCabinLight;
          #endif
        `;
        shader.vertexShader = glow + 'uniform vec3 dialCenter;uniform mat4 cabinWorld;attribute vec2 finish;varying vec2 vFinish,vGrain;\n' + shader.vertexShader
          .replace('#include <common>', `#include <common>
            #ifdef CABIN_LAMPS
              uniform vec4 lampP[4],lampC[4];
              uniform float lampN;
            #endif`)
          .replace('#include <project_vertex>', `#include <project_vertex>
            vDial.xyz=(viewMatrix*(cabinWorld*vec4(dialCenter,1.))).xyz-mvPosition.xyz;
            vDial.w=dot(vDial.xyz,mat3(viewMatrix)*cabinWorld[1].xyz);
            #ifdef CABIN_LAMPS
              // 灯在车顶正上方时被遮住，从前挡或侧窗斜照进来时才扫过饰板。
              vCabinLight=vec3(0.);
              if(lampN>.5){
                vec3 N=normalize(mat3(modelMatrix)*objectNormal);
                vec3 R=reflect(normalize(vLampWorld-cameraPosition),N);
                for(int i=0;i<4;i++){
                  if(float(i)>=lampN)break;
                  vec3 L=lampP[i].xyz-vLampWorld;
                  float d2=dot(L,L),edge=max(0.,1.-lampP[i].w*d2);
                  L*=inversesqrt(d2+.001);
                  float window=1.-smoothstep(.46,.94,dot(L,cabinWorld[1].xyz));
                  float incidence=max(0.,dot(N,L));
                  float gloss=max(0.,dot(R,L));
                  gloss*=gloss;gloss*=gloss;
                  float light=.10+incidence*(.90+4.*(1.-finish.x)*gloss*gloss);
                  vCabinLight+=lampC[i].rgb*(edge*edge*window*light/(d2+2.));
                }
                vCabinLight*=smoothstep(-.39,-.17,vDial.w);
              }
            #endif`)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish=finish;vGrain=46.*vec2(position.x+.72*position.z,position.y-.65*position.z);');
        shader.fragmentShader = glow + 'uniform float daylight;uniform mat4 cabinWorld;varying vec2 vFinish,vGrain;uniform vec4 leatherGrain,clothGrain;\n' + shader.fragmentShader
          .replace('#include <map_fragment>', `#include <map_fragment>
            float grain=1.;
            if(vFinish.x>.5&&vFinish.y<.1){
              vec4 tile=vFinish.x>.8?clothGrain:leatherGrain;
              grain=1.+(texture2D(map,tile.xy+abs(fract(vGrain*.5)*2.-1.)*tile.zw).r-.5)*.27*(1.-smoothstep(.025,.095,length(fwidth(vGrain))));
              diffuseColor.rgb*=grain;
            }`)
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor*=mix(.4,1.,metalnessFactor);')
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=max(.2,vFinish.x);')
          .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vFinish.y*.6;')
          .replace('#include <opaque_fragment>', `
            float rim=1.-abs(dot(normal,geometryViewDir));
            outgoingLight+=reflectedLight.indirectDiffuse*vec3(.24,.31,.39)*smoothstep(-.2,.85,dot(normal,mat3(viewMatrix)*cabinWorld[1].xyz));
            #ifdef CABIN_LAMPS
              float sheen=grain*(1.-roughnessFactor)*(.014+.074*rim*rim);
              outgoingLight+=vCabinLight*(diffuseColor.rgb*.48+sheen);
            #endif
            if(daylight<.999){
              float d2=dot(vDial.xyz,vDial.xyz);
              vec3 L=vDial.xyz*inversesqrt(.003+d2);
              float facing=max(0.,dot(normal,L));
              float up=max(0.,dot(normal,mat3(viewMatrix)*cabinWorld[1].xyz));
              float glint=max(0.,dot(reflect(-geometryViewDir,normal),L));
              // 仪表罩截住朝顶棚的光。
              float spill=smoothstep(-.34,-.08,vDial.w)*.12/(.12+d2);
              float reflected=.027+.090*rim*rim+.09*up*up+.52*(1.-roughnessFactor)*facing*glint*glint;
              vec3 bounce=diffuseColor.rgb*(.67+.92*facing+.42*up)+reflected*grain;
              outgoingLight+=vec3(.115,.156,.185)*bounce*((1.-daylight)*spill);
            }
            #include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => 'cockpit';
    }
    return mats[name] = sunlitMaterial(m, climate, false);
  };
  const { pos, quat } = file.steer, pivot = new T.Group();
  pivot.position.fromArray(pos);
  pivot.quaternion.fromArray(quat);
  pivot.add(wheel);
  group.add(pivot);
  for (const g of groups) {
    const mesh = new T.Mesh(g.geometry, material(g.group));
    mesh.receiveShadow = true;
    (g.part === 'steer' ? wheel : group).add(mesh);
  }
  const gauges = instruments(id, pos, group, climate.u.daylight, file.meters);
  // 中置仪表与方向盘相距可超过三十厘米，反光的位置以表盘实际范围为准。
  const dials = group.getObjectByName('instruments').geometry;
  dials.computeBoundingBox();
  const dialCenter = dials.boundingBox.getCenter(new T.Vector3());
  return {
    group, mirror: gauges?.mirror, mirrors: gauges?.mirrors || [], navigate: gauges?.navigate,
    /** 前轮转角 → 方向盘转角。 */
    turn(angle, core, speed) {
      wheel.rotation.z = angle * 7;
      if (core) gauges?.update(core, speed);
    },
    dispose() { for (const g of groups) g.geometry.dispose(); for (const m of Object.values(mats)) m.dispose(); atlas.dispose(); screen?.dispose(); gauges?.dispose(); },
  };
}

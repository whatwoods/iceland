import * as T from 'three';
import { fordShapeGLSL } from './ford.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

// 路肩、沟沿和砾石路的松石。直接在已发布的路面三角形里散布，跟随实际横坡和弯道裁剪。
export function roadChips(road, uniforms, block) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([
    -.84,-.28,-.42, .15,-.25,-.92, 1,-.3,-.12, .42,-.22,.81, -.7,-.25,.65,
    -.55,.44,-.15, .48,.68,-.20, .17,.39,.48,
  ], 3));
  geometry.setIndex([0,5,1, 1,5,6, 1,6,2, 2,6,3, 3,6,7, 3,7,4, 4,7,5, 4,5,0, 5,7,6]);
  // 保留一次更新的行驶距离，避免小石子还在渐隐时被剔除。
  const limit = 12288, step = 10, range = 26, reach = range + step;
  const placement = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  const shape = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('placement', placement);
  geometry.setAttribute('shape', shape);
  const material = new T.ShaderMaterial({
    uniforms,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
    vertexShader: `attribute vec4 placement,shape;
      uniform vec4 roadWx;uniform vec3 car;
      uniform vec2 fordCenter,fordAxis;
      uniform sampler2D field;
      ${fordShapeGLSL}
      varying vec3 local,roundN;
      varying vec2 tone;
      void main(){
        vec3 base=(modelMatrix*vec4(placement.xyz,1.)).xyz;
        float size=placement.w,seed=shape.z;
        float end=min(${range}.,10.+size*235.);
        float fade=(1.-smoothstep(.44*end,end,distance(cameraPosition,base)))*(1.-smoothstep(.04,.49,roadWx.y));
        fade*=1.-smoothstep(.74*end,end,distance(car.xz,base.xz));
        // 浅滩水面和河底画在同一张网格上。入水后交给河底的卵石层。
        vec2 rel=base.xz-fordCenter;
        if(dot(rel,rel)<2704.){
          vec2 shore=fordShape(dot(rel,fordAxis),dot(rel,vec2(-fordAxis.y,fordAxis.x)));
          fade*=smoothstep(.36,1.18,shore.x-shore.y);
        }
        float spin=seed*81.;
        vec3 p=position;
        p.z*=.60+.52*fract(seed*19.);
        p.y*=.53+.76*fract(seed*47.);
        p.x+=p.y*(seed-.5);
        p.xz=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*p.xz;
        roundN=vec3(p.x,.93+p.y,p.z);
        p.y+=dot(p.xz,shape.xy);
        local=base+p*size*fade;
        tone=vec2(.53+.71*shape.w,clamp(.48+position.y*1.02,0.,1.));
        gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);
      }`,
    fragmentShader: airGLSL + shadowGLSL + localSunlightGLSL + `
      varying vec3 local,roundN;
      varying vec2 tone;
      void main(){
        vec3 N=normalize(cross(dFdx(local),dFdy(local)));
        vec4 grain=texture2D(field,local.xz*1.75);
        N=normalize(.58*N+.42*roundN+.24*(grain.rgb-.5));
        float light=castVisibility(local+vec3(0.,.04,0.))*localSunlight(local);
        vec3 c=vec3(.327,.32,.31)*tone.x*tone.y*(.78+.44*grain.b-.39*wetness);
        vec3 lit=illuminate(c,max(.04,dot(N,sun)),light);
        gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(local,N,.08)),1.);
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'roadChips';
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  mesh.visible = false;
  road.add(mesh);
  let previous, cx, cz, seed;
  function random() {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  }
  return (x, z) => {
    const g = road.geometry;
    mesh.visible = !!g.index && uniforms.detailLevel.value > .5 && (uniforms.roadWx?.value.y ?? 0) < .49;
    if (!mesh.visible) return;
    if (previous === g && (x-cx)**2 + (z-cz)**2 < step*step) return;
    previous = g; cx = x; cz = z;
    const { position: p, section: s, crossSection: layout } = g.attributes;
    const ids = g.index.array, boxes = g.userData.boxes;
    let count = 0;
    for (let k = 0; k < boxes.length && count < limit; k++) {
      const { min, max } = boxes[k];
      if (max.x < x-reach || min.x > x+reach || max.z < z-reach || min.z > z+reach) continue;
      const end = Math.min(ids.length, (k+1)*block);
      for (let i = k*block; i < end && count < limit; i += 3) {
        const a = ids[i], b = ids[i+1], c = ids[i+2];
        const kind = s.getZ(a), bank = kind > 4.5 && kind < 5;
        if (!bank && kind > -2) continue;
        const ax = p.getX(a), az = p.getZ(a);
        if (Math.abs(ax-x)>reach+20 || Math.abs(az-z)>reach+20) continue;
        const l = s.getX(a), m = s.getX(b), n = s.getX(c);
        const gravel = kind < -2.8;
        if (bank ? Math.min(l,m,n) > .045 : !gravel && Math.max(Math.abs(l),Math.abs(m),Math.abs(n)) <= 1) continue;
        const ux = p.getX(b)-ax, uz = p.getZ(b)-az, vx = p.getX(c)-ax, vz = p.getZ(c)-az;
        const area = ux*vz-uz*vx;
        if (Math.abs(area)<.001) continue;
        const h = p.getY(a), uy = p.getY(b)-h, vy = p.getY(c)-h;
        const dx = (uy*vz-uz*vy)/area, dz = (ux*vy-uy*vx)/area;
        // 里程和横断面不受浮动原点、生成顺序或导航引导带影响。
        seed = Math.imul(Math.round(s.getY(a)*100), 92837111) ^ Math.imul(Math.round((l*3+m)*100), 689287499);
        const trials = Math.floor(random()+Math.abs(area)*(bank ? 6 : gravel ? 6 : 22));
        const half = (layout.getX(a) >> 8)*.05, lanes = Math.max(1,layout.getX(a)&7);
        for (let j = 0; j < trials && count < limit; j++) {
          let u = random(), v = random();
          if (u+v>1) { u=1-u; v=1-v; }
          const lateral = Math.abs(l+u*(m-l)+v*(n-l));
          const laneOffset = ((lateral+1)*lanes*.5 % 1-.5)*2*half/lanes;
          const rut = Math.abs(Math.abs(laneOffset)-.76);
          if (bank && lateral>.045 || gravel && lateral<.9 && rut<.38 || !bank && !gravel && lateral<1) continue;
          const size = .017+.065*random()**2, turn = random(), shade = random();
          const px = ax+u*ux+v*vx, pz = az+u*uz+v*vz;
          const radius = Math.min(range, 10+235*size) + step;
          if ((px-x)**2+(pz-z)**2>radius*radius) continue;
          placement.setXYZW(count,px,h+u*uy+v*vy,pz,size);
          shape.setXYZW(count++,dx,dz,turn,shade);
        }
      }
    }
    geometry.instanceCount = count;
    for (const a of [placement, shape]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0,count*4);
      a.needsUpdate = true;
    }
  };
}

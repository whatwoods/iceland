import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { snowLightGLSL } from './frozen-ground.js';
import { localSunlightGLSL } from './sunlight.js';

// 铲到外侧的松雪随路肩横坡铺开。以贯通里程取样，换原点、重建网格都不重撒。
export function roadSnow(road, uniforms, block) {
  const limit = 2048, reach = 48;
  const stream = () => new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4).setUsage(T.DynamicDrawUsage);
  const base = stream(), slope = stream();
  const vertex = `attribute vec4 base,slope;
    uniform vec2 fordCenter;
    uniform vec3 car;
    uniform float wind,seconds;
    varying vec3 local,roundN,flake;
    varying vec2 uvSnow;
    void main(){
      vec3 foot=(modelMatrix*vec4(base.xyz,1.)).xyz;
      float k=base.w;
      float fade=(1.-smoothstep(16.,37.,distance(foot,cameraPosition)))*
        (1.-smoothstep(29.,39.,distance(foot.xz,car.xz)))*smoothstep(40.,54.,distance(foot.xz,fordCenter));
      local=foot;flake=position;roundN=vec3(0.,1.,0.);`;
  function layer(name, points, indices, shape, surface, transparent) {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    g.setAttribute('base', base);
    g.setAttribute('slope', slope);
    g.setIndex(indices);
    const material = new T.ShaderMaterial({
      uniforms, side: T.DoubleSide, transparent, depthWrite: !transparent, forceSinglePass: true,
      vertexShader: vertex + shape + 'gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);}',
      fragmentShader: airGLSL + shadowGLSL + localSunlightGLSL + snowLightGLSL + `
        varying vec3 local,roundN,flake;
        varying vec2 uvSnow;
        void main(){
          ${surface}
          float vis=castVisibility(local+vec3(0.,.04,0.))*localSunlight(local);
          vec3 lit=snowLight(c,illuminate(c,max(.04,dot(N,sun)),vis),N,vis,1.);
          gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(local,N,.16)),alpha);
        }`,
    });
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    mesh.renderOrder = 7;
    mesh.frustumCulled = mesh.visible = false;
    road.add(mesh);
    return mesh;
  }
  // 内壁略向车道悬挑，外沿顺风逐渐落回地面。
  const shelf = layer('snowLip', [
    -.57,-.34,-.78, -.89,.59,-.46, -.26,1.,-.53, .95,-.31,-.83,
    -.68,-.33,.59, -.96,.70,.36, .04,.83,.61, 1.18,-.35,.47,
    -.09,-.23,-1.12, .13,-.26,1.02,
  ], [0,1,4,1,5,4, 1,2,6,1,6,5, 2,3,6,3,7,6, 8,1,0,8,2,1,8,3,2, 9,4,5,9,5,6,9,6,7], `
    vec2 dir=slope.xy,tangent=vec2(-dir.y,dir.x);
    vec2 p=position.xz;
    p.x+=p.y*(fract(k*67.)-.5)*.63;
    p.y*=.72+.49*fract(k*29.);
    vec2 offset=dir*(p.x*(.079+.158*k))+tangent*(p.y*(.13+.235*k));
    roundN.xz=dir*(p.x+.19)+.63*tangent*p.y;
    roundN.y=.58+.58*position.y;
    local.xz+=offset*fade;
    local.y+=fade*(dot(offset,slope.zw)+position.y*(.033+.105*k));
    uvSnow=vec2(position.y,k);
  `, `
    vec2 st=local.xz+vec2(.69,-.84)*local.y;
    vec4 ice=texture2D(field,st*.75);
    vec4 grains=texture2D(field,st*1.31);
    vec3 N=normalize(cross(dFdx(local),dFdy(local)));
    // 切掉直棱，碎雪从薄边缺落，迎光面保留较完整的雪壳。
    float frost=.64*ice.a+.36*grains.a;
    float rim=dot(flake.xz,flake.xz)+.19*flake.y*flake.y;
    if(rim>.46+.66*frost+.21*(grains.b-.5))discard;
    N=normalize(.13*N+.87*roundN+1.10*(ice.rba-.5)+.73*(grains.abr-.5));
    float alpha=1.;
    vec3 c=vec3(.765,.798,.839)*(.78+.17*uvSnow.x+.07*uvSnow.y+.42*(frost-.5)+.27*(grains.b-.5)-.054*rim);
  `, false);
  const spray = layer('snowSpray', [0,0,0, 0,1,0, 1,0,0, 1,1,0], [0,1,2,2,1,3], `
    float life=fract(seconds*(1.+k)+37.*k);
    float puff=life*(1.-life)*4.*fade*smoothstep(.43,.91,wind)*step(.49,k);
    local.xz+=vec2(1.,.45)*(life*2.7+position.x*1.7)*wind+vec2(-.45,1.)*k*position.x;
    local.y+=puff*(.08+.39*position.y);
    uvSnow=position.xy;
  `, `
    vec2 d=2.*uvSnow-1.;
    float alpha=.27*max(0.,1.-dot(d,d))*smoothstep(.30,.77,texture2D(field,uvSnow*vec2(.057,.19)+local.xz*.023).a);
    vec3 N=vec3(0.,1.,0.),c=vec3(.88,.91,.95);
  `, true);
  let previous, cx, cz;
  return (x, z) => {
    const g = road.geometry;
    shelf.visible = !!g.index && uniforms.winter?.value > .5 && uniforms.detailLevel.value > .5 && uniforms.roadWx.value.y > .35;
    spray.visible = shelf.visible && uniforms.wind.value > .43;
    if (!shelf.visible || (previous === g && (x-cx)**2+(z-cz)**2 < 64)) return;
    previous = g; cx = x; cz = z;
    const { position: p, section: s } = g.attributes, ids = g.index.array, boxes = g.userData.boxes;
    let count = 0;
    for (let k = 0; k < boxes.length && count < limit; k++) {
      const { min, max } = boxes[k];
      if (max.x < x-reach || min.x > x+reach || max.z < z-reach || min.z > z+reach) continue;
      const end = Math.min(ids.length, (k+1)*block);
      for (let i = k*block; i < end; i+=3) {
        const a = ids[i], b = ids[i+1], c = ids[i+2];
        if (s.getZ(a)>-2 || s.getZ(a)<-2.04 || Math.abs(s.getX(a))!==1 || Math.abs(s.getX(b))<=1 || s.getX(c)!==s.getX(a)) continue;
        // 路肩四边形分成 abc、bdc 两片。弯道外侧角点 d 与平行四边形的推算位置不同。
        const d = ids[i+4], start = s.getY(a), stop = s.getY(c);
        const across = Math.hypot(p.getX(b)-p.getX(a), p.getZ(b)-p.getZ(a));
        if (across < .25) continue;
        for (let j = Math.ceil(8*Math.min(start,stop)); j < 8*Math.max(start,stop) && count < limit; j++) {
          let seed = Math.imul(j, 1597334677) ^ Math.imul(s.getX(a), 3812015801);
          seed = Math.imul(seed ^ (seed>>>16), 2246822519) >>> 0;
          const t = (j/8-start)/(stop-start), u = .28+.53*(seed & 255)/255;
          const inner = t+u<=1, o = inner?a:d, r = inner?b:c, f = inner?c:b;
          const ux = p.getX(r)-p.getX(o), uz = p.getZ(r)-p.getZ(o), uy = p.getY(r)-p.getY(o);
          const vx = p.getX(f)-p.getX(o), vz = p.getZ(f)-p.getZ(o), vy = p.getY(f)-p.getY(o);
          const area = ux*vz-uz*vx;
          if (Math.abs(area)<.001) continue;
          const l = inner?u:1-u, m = inner?t:1-t;
          const px = p.getX(o)+l*ux+m*vx, pz = p.getZ(o)+l*uz+m*vz;
          if ((px-x)**2+(pz-z)**2 > reach*reach) continue;
          const bulge = .64+.21*Math.sin(j*.057)+.15*Math.sin(j*.19);
          base.setXYZW(count,px,p.getY(o)+l*uy+m*vy,pz,bulge*(seed>>>8)/16777216);
          const width = (inner?1:-1)*Math.hypot(ux,uz);
          slope.setXYZW(count++,ux/width,uz/width,(uy*vz-uz*vy)/area,(ux*vy-uy*vx)/area);
        }
      }
    }
    shelf.geometry.instanceCount = spray.geometry.instanceCount = count;
    for (const attr of [base,slope]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count*4);
      attr.needsUpdate = true;
    }
  };
}

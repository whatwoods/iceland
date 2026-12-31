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
    varying vec3 local,roundN;
    varying vec2 uvSnow;
    void main(){
      vec3 foot=(modelMatrix*vec4(base.xyz,1.)).xyz;
      float k=base.w;
      float fade=(1.-smoothstep(16.,37.,distance(foot,cameraPosition)))*
        (1.-smoothstep(29.,39.,distance(foot.xz,car.xz)))*smoothstep(40.,54.,distance(foot.xz,fordCenter));
      local=foot;roundN=vec3(0.,1.,0.);`;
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
        varying vec3 local,roundN;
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
  const points = [-.19,1.,.08], indices = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = Math.cos(a), z = Math.sin(a);
    const j = 1 + 2*i, n = 1 + 2*((i+1)%8);
    points.push(.62*x-.28, .61-.15*x+.08*Math.sin(3*a), .67*z, x+.12, -.2, z);
    indices.push(0,n,j, j,n,n+1, j,n+1,j+1);
  }
  // 同一批实例带一块滚落的碎雪，局部 x 偏移三格以区分雪脊与碎块。
  const chip = points.length / 3;
  points.push(3,1.,.1);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    points.push(3 + Math.cos(a), -.17, Math.sin(a));
    indices.push(chip, chip+1+(i+1)%6, chip+1+i);
  }
  const shelf = layer('snowLip', points, indices, `
    vec2 dir=slope.xy,tangent=vec2(-dir.y,dir.x);
    bool chip=position.x>1.5;
    vec2 p=position.xz-vec2(chip?3.:0.,0.);
    uvSnow=vec2(position.y,length(p));
    p*=.84+.29*fract(k*37.+dot(p,vec2(.37,.61)));
    p.x+=p.y*(fract(k*67.)-.5)*.76;
    p.y*=.72+.49*fract(k*29.);
    float size=chip?.035+.053*fract(17.*k):.038+.178*k;
    vec2 offset=size*(dir*p.x+tangent*p.y*1.38);
    if(chip)offset-=dir*(.10+.32*fract(73.*k));
    roundN.xz=dir*(p.x+.19)+.63*tangent*p.y;
    roundN.y=.58+.58*position.y;
    local.xz+=offset*fade;
    local.y+=fade*(dot(offset,slope.zw)+position.y*size*.55);

  `, `
    vec2 st=local.xz+vec2(.69,-.84)*local.y;
    vec4 ice=texture2D(field,st*.75);
    vec4 grains=texture2D(field,st*3.7);
    // 把细碎的断口留在下缘，坡脚随雪泥压暗。用连续法线保留雪壳的散射。
    float frost=.68*(ice.a-.5)+.32*(grains.a-.5);
    float height=uvSnow.x+.44*frost;
    if(height<-.035||uvSnow.y>.86+.66*frost+.22*(grains.b-.5))discard;
    float foot=1.-smoothstep(.0,.42,height);
    vec3 N=normalize(roundN+.59*(ice.rba-.5)+.45*(grains.abr-.5));
    float lee=1.-smoothstep(-.18,.38,dot(N,sun));
    float alpha=1.;
    vec3 c=mix(vec3(.79,.815,.84),vec3(.65,.73,.845),lee);
    c*=.94+.08*height-.13*foot+.50*frost+.32*(grains.b-.5);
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
          // 犁碎的小块散在靠车道一侧，大块留在雪脊。
          const size = (seed>>>8)/16777216;
          const t = (j/8-start)/(stop-start), u = (size < .34 ? .025 : .24)+.53*(seed & 255)/255;
          const inner = t+u<=1, o = inner?a:d, r = inner?b:c, f = inner?c:b;
          const ux = p.getX(r)-p.getX(o), uz = p.getZ(r)-p.getZ(o), uy = p.getY(r)-p.getY(o);
          const vx = p.getX(f)-p.getX(o), vz = p.getZ(f)-p.getZ(o), vy = p.getY(f)-p.getY(o);
          const area = ux*vz-uz*vx;
          if (Math.abs(area)<.001) continue;
          const l = inner?u:1-u, m = inner?t:1-t;
          const px = p.getX(o)+l*ux+m*vx, pz = p.getZ(o)+l*uz+m*vz;
          if ((px-x)**2+(pz-z)**2 > reach*reach) continue;
          const bulge = .64+.21*Math.sin(j*.057)+.15*Math.sin(j*.19);
          base.setXYZW(count,px,p.getY(o)+l*uy+m*vy,pz,bulge*size);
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

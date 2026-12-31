import { snowLightGLSL } from './frozen-ground.js';
import * as T from 'three';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { noise } from './site-mesh.js';
import { landformJobs } from './landform-jobs.js';

// 米湖南岸 Skútustaðagígar 假火山口：一圈圈隆起的环形丘，丘顶和外坡露黑红火山渣，口内外是矮草。
const centre = [590974, 565134];

const fragment = airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `
uniform highp sampler2DArray photoGround;
varying vec3 pos,norm,body;varying float ring,around,pathOffset;
void main(){
 vec3 N=normalize(norm);
 vec2 at=body.xz;
 // 用宽尺度噪声扭转细层，近岸山坡没有重复棋格。
 mat2 turn=mat2(.732,.681,-.681,.732);
 vec4 wide=texture(field,at*.0097);
 vec2 bed=turn*at+1.8*(wide.ar-.5);
 vec4 mid=texture(field,bed*.038);
 vec2 tuft=turn*bed+.52*(mid.ra-.5);
 vec4 fine=texture(field,tuft*.193);
 float dist=length(cameraPosition-pos);
 vec3 grass=mix(vec3(.29,.369,.159),vec3(.459,.423,.234),smoothstep(.1,.9,wide.r*.6+mid.r*.4));
 // 口底返青，两道垄之间最绿；上坡是枯褐的草。
 float green=(1.-smoothstep(.45,.72,ring+(wide.a-.5)*.25))*smoothstep(.30,.62,mid.r*.6+wide.g*.5);
 grass=mix(grass,vec3(.272,.402,.193),max(green,(1.-smoothstep(.0,.028,abs(ring-.30)))*.8)*.9);
 grass=mix(grass,vec3(.315,.282,.129),(1.-smoothstep(.02,.06,abs(ring-.17)))*.7);
 // 一丛丛草丘：丘顶受光，丘间发暗。
 float hummock=texture(field,tuft*.109+mid.ra*.11).a*.65+fine.r*.35,speck=texture(field,tuft*.527).a;
 grass*=mix(.84,1.19,smoothstep(.32,.68,hummock))*(.86+.32*speck);
 vec2 slopeUV=at+vec2(.23,-.45)*body.y;
 float turf=texture(photoGround,vec3(slopeUV*.087+mid.ar*.037,3.)).g;
 grass*=.56+.77*turf+.21*fine.a;
 grass*=mix(vec3(1.),vec3(1.30,.90,.55),autumn*.7);
 // 火山渣：深灰褐，带顺坡往下的冲沟条纹。
 float gully=texture(field,vec2(around*5.+mid.r*.04,ring*.35)).a*.6+texture(field,vec2(around*13.,ring*.8)).a*.4;
 vec3 cinder=mix(vec3(.225,.190,.150),vec3(.320,.260,.190),smoothstep(.3,.7,gully))*(.6+.85*fine.a);
 // 沟中裸露的渣层越过鞍部，背风坡留草。
 float exposure=.38*mid.a+.39*wide.r+.23*gully+.13*fine.a;
 float flank=smoothstep(.41,.68,exposure+1.8*(.94-N.y));
 float bare=flank*smoothstep(.45,.85,ring+.2*mid.r)*(1.-smoothstep(1.04,1.48,ring+.32*(gully-.5)));
 cinder*=.71+texture(photoGround,vec3(slopeUV*.164,2.)).r;
 // 渣面上碎石粒粒分明。
 float pebble=texture(field,at*1.7).b,stone=texture(field,at*.71+.37).b;
 cinder*=.63+.71*pebble+.32*smoothstep(.66,.87,stone)-.23*(1.-smoothstep(.10,.31,stone));
 vec3 c=mix(grass,cinder,bare);
 // 口沿一圈踩出来的浅色土路，紧里侧是草檐。
 float walked=1.-step(560.,abs(pathOffset));
 float crest=(1.-smoothstep(.016,.036,abs(ring-.974+.031*(wide.a-.5)+.016*(mid.r-.5))))*walked;
 // 西南侧步道贴在最大的环形丘上，和坡面一起起伏，延伸到坡脚。
 float path=(1.-smoothstep(1.04,1.75,abs(pathOffset+.28*(mid.a-.5))))*smoothstep(.94,.98,ring)*(1.-smoothstep(1.32,1.49,ring));
 c=mix(c,vec3(.624,.539,.397)*(.76+.48*fine.r),max(crest,path)*(.85+.14*mid.a));
 c*=1.-.22*(1.-smoothstep(.02,.07,abs(ring-.90)));
 c*=1.-.22*wetness;
 vec3 flatN=N;
 // 西北迎风坡和火山渣间留着黑褐色斑块，凹进去的内圈积雪更深。
 float gust=smoothstep(.04,.62,dot(N.xz,vec2(-.60,-.80)));
 float drift=.55*mid.r+.30*wide.a+.15*fine.a;
 float scour=bare*(.25+.72*gust)*(1.-smoothstep(.36,.68,drift))+.18*path;
 float snowed=winter*rockSnow(N.y,drift)*(1.-.78*scour);
 c=mix(c,vec3(.80,.84,.88),snowed);
 float relief=fine.a*.10+mid.a*.08+gully*.25*bare;
 vec3 q=dFdx(pos),s=dFdy(pos),bump=cross(s,N)*dFdx(relief)+cross(N,q)*dFdy(relief);
 float area=dot(q,cross(s,N));
 N=normalize(N-clamp(bump*sign(area)/max(abs(area),1e-5),vec3(-.4),vec3(.4))*(1.-smoothstep(170.,530.,dist)));
 float visibility=castVisibility(pos)*localSunlight(pos);
 vec3 lit=illuminate(c,.27+.73*max(0.,dot(N,sun)),visibility);
 vec3 V=normalize(cameraPosition-pos);
 float hollow=(1.-smoothstep(.36,.85,ring))*.13;
 vec3 mantle=vec3(.91,.93,.95)*(.89+.18*drift);
 lit=mix(lit,snowLight(mantle,lit,normalize(mix(flatN,N,.16)),visibility,1.-hollow),snowed);
 lit=haze(lit,-V,dist,pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.08)*airTransmit),1.);
}`;

// 只在最大的观景口撒火山渣。取三角面的重心坐标，石子、积雪和步道不会悬在坡外。
function* cinders(g, turns, rings, material) {
  const count = 1200, mesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), material, count);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3();
  const slope = g.attributes.position, stride = turns + 1;
  for (let i = 0; i < count; i++) {
    if (i && i % 112 === 0) yield;
    const around = (noise(i, 11) < .6 ? .25 + (noise(i, 12) - .5) * .27 : noise(i, 12)) * turns;
    const across = (.955 + noise(i, 13) ** 1.6 * .24) * rings / 1.7;
    const a = 1 + (Math.floor(across) - 1) * stride + Math.floor(around);
    const b = a + stride + 1, u = across % 1, v = around % 1;
    p.fromBufferAttribute(slope, a).multiplyScalar(1 - Math.max(u, v));
    p.addScaledVector(s.fromBufferAttribute(slope, b), Math.min(u, v));
    p.addScaledVector(s.fromBufferAttribute(slope, a + (u > v ? stride : 1)), Math.abs(u - v));
    const size = .092 + .29 * noise(i, 14) ** 3;
    p.y += size * .10;
    e.set(noise(i, 15) * 6, noise(i, 16) * 6, noise(i, 17) * 6);
    mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(e), s.set(size, size * .54, size * .86)));
  }
  mesh.computeBoundingSphere();
  return mesh;
}

function* crater(ground, x, y, radius, seed, outline) {
  const high = radius * (.34 + .063 * Math.sin(seed * 13)) + 1.6, main = radius > 50;
  // 每次分帧最多取 128 个点。7 圈十分接近真实口沿的峰值，先让主要轮廓入镜。
  const turns = outline ? 16 : main ? 144 : radius > 18 ? 88 : 40;
  const rings = outline ? 7 : main ? 64 : radius > 18 ? 40 : 24;
  const stride = turns + 1, count = rings * stride + 1;
  const position = new Float32Array(count * 3), info = new Float32Array(count * 3);
  const index = new Uint16Array((2 * rings - 1) * turns * 3);
  const base = ground.height(x, y);
  // 口底只用一个中心点。角度造成的高差从内坡开始，避免中心出现一束竖直三角面。
  position[1] = high * .30 + .05;
  info[2] = 800;
  const ridge = (u, at, width) => Math.exp(-(((u - at) / width) ** 2));
  const { smoothstep, clamp } = T.MathUtils;
  let t = 0;
  for (let i = 1; i <= rings; i++) {
    const u = i / rings * 1.7, offset = 1 + (i - 1) * stride;
    const rim = u < .93 ? .30 + .70 * smoothstep(u, .48, .93) : u < 1.02 ? 1
      : 1 - clamp((u - 1.02) / .46, 0, 1) ** .9;
    const ramp = smoothstep(u, .08, .72);
    const tuftHeight = smoothstep(u, .05, .18) * (1 - smoothstep(u, .78, .92) + smoothstep(u, 1.04, 1.22)) * (1 - smoothstep(u, 1.28, 1.46));
    const approach = (2.9 - u) / 1.93;
    const pathAngle = Math.PI * .72 + .55 * Math.sin(approach * 5.2) * (1 - approach);
    for (let j = 0; j <= turns; j++) {
      if ((offset + j) % 128 === 0) yield;
      // 纹理在一周的首尾分别取 0 和 1，位置重合，法线在下方合并。
      const a = j === turns ? 0 : j / turns * Math.PI * 2;
      const wobble = 1 + .135 * Math.cos(2 * a - seed) + .075 * Math.sin(a * 3 + seed)
        + .041 * Math.sin(a * 7 + seed * 2.3) + .012 * Math.cos(a * 13 - seed);
      const px = radius * u * Math.cos(a) * wobble, pz = radius * u * Math.sin(a) * wobble;
      // 口沿受风雨切开，朝西南的鞍部更低，内外圈的渣层沿断面连通。
      const gully = (.5 + .5 * Math.cos(a - (main ? 2.43 : seed + 2.10))) ** 9;
      const crest = 1 + ramp * (.184 * Math.sin(a * 2 + seed * 3) + .095 * Math.sin(a * 5 - seed)
        + .043 * Math.sin(a * 11 + seed) - (main ? .57 : .54 + .16 * Math.sin(seed)) * gully);
      const folds = u < .85 ? high * (.075 * ridge(u + .015 * Math.sin(a * 5 + seed), .17, .075) + .06 * ridge(u + .02 * Math.sin(a * 3), .43, .055)) : 0;
      const tuft = tuftHeight > 0 ? tuftHeight * .42 * Math.max(0, Math.sin(px * 1.9 + Math.sin(pz * .8)) * Math.sin(pz * 2.1 + Math.sin(px * .7))) * (.5 + .5 * Math.sin(px * .31 - pz * .23)) : 0;
      const h = high * rim * Math.max(.20, crest) - .45 * smoothstep(u + .04 * Math.sin(3 * a + seed), 1.38, 1.63) + folds + tuft;
      const k = offset + j, p = k * 3;
      position[p] = px;
      position[p + 1] = ground.height(x + px, y - pz) + h - base + .05;
      position[p + 2] = pz;
      info[p] = u;
      info[p + 1] = j / turns;
      info[p + 2] = main ? (j / turns * Math.PI * 2 - pathAngle) * u * radius : 800;
      if (j === turns) continue;
      index[t++] = i === 1 ? 0 : k - stride;
      index[t++] = k + 1;
      index[t++] = k;
      if (i > 1) {
        index[t++] = k - stride;
        index[t++] = k - stride + 1;
        index[t++] = k + 1;
      }
    }
  }
  if (!outline) yield;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  g.setAttribute('profile', new T.BufferAttribute(info, 3));
  g.setIndex(new T.BufferAttribute(index, 1));
  g.computeVertexNormals();
  if (!outline) yield;
  const normals = g.attributes.normal, a = new T.Vector3(), b = new T.Vector3();
  for (let first = 1; first < count; first += stride) {
    a.fromBufferAttribute(normals, first).add(b.fromBufferAttribute(normals, first + turns)).normalize();
    normals.setXYZ(first, a.x, a.y, a.z);
    normals.setXYZ(first + turns, a.x, a.y, a.z);
  }
  g.computeBoundingSphere();
  return { g, base, turns, rings };
}

export function craters(scene, ground, climate) {
  const root = new T.Group();
  scene.add(root);
  const material = new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `attribute vec3 profile;varying vec3 pos,norm,body;varying float ring,around,pathOffset;
void main(){ring=profile.x;around=profile.y;pathOffset=profile.z;norm=normal;body=position;
vec4 w=modelMatrix*vec4(position,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: fragment, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const gravel = new T.ShaderMaterial({
    uniforms: climate.u,
    vertexShader: `varying vec3 pos,stone;
void main(){
 vec3 foot=instanceMatrix[3].xyz;
 float fade=1.-smoothstep(200.,340.,distance((modelMatrix*vec4(foot,1.)).xyz,cameraPosition));
 stone=foot+mat3(instanceMatrix)*position*fade;
 vec4 w=modelMatrix*vec4(stone,1.);pos=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;
}`,
    fragmentShader: airGLSL + snowLightGLSL + shadowGLSL + localSunlightGLSL + `varying vec3 pos,stone;void main(){
 vec3 N=normalize(cross(dFdx(pos),dFdy(pos)));
 if(dot(N,cameraPosition-pos)<0.)N=-N;
 float n=texture2D(field,stone.xz*.31+stone.y*.7).a,k=texture2D(field,stone.xz*.83).b;
 vec3 c=mix(vec3(.060,.048,.040),vec3(.235,.170,.130),n)*(.7+.6*k);
 c=mix(c,vec3(.80,.84,.88),winter*smoothstep(.4,.8,N.y));
 vec3 lit=illuminate(c,max(0.,dot(N,sun))*.75+.25,castVisibility(pos)*localSunlight(pos));
 vec3 V=normalize(cameraPosition-pos);
 lit=haze(lit,-V,length(cameraPosition-pos),pos.y);
 gl_FragColor=vec4(finishColor(lit,toScene(c)*headLight(pos,N,.05)*airTransmit),1.);}`,
  });
  // 按米湖南岸的干地和坡脚间距布置。坐标为相对景区中心的东、北偏移和口沿半径。
  // 西岸观景点在 (-198,-17)，向东留出两组伪火山口之间通往湖面的低地。
  const spots = [
    [-186, 79, 22], [-111, -93, 28], [-68, -167, 27], [-266, -44, 31],
    [-82, 78, 52], [-75, 195, 27], [-18, 154, 18], [-235, 44, 10],
    [-168, -113, 11], [-42, -46, 10], [-144, 120, 9], [-71, -59, 8],
    [-131, 177, 11], [-243, -118, 12], [-136, -167, 9], [-196, 28, 8],
  ];
  // 湖面格没有丘体。在米湖这片没有高精度崖壁补丁，地类与车位无关。
  const candidates = spots.map(([u, v, radius], i) => ({
    px: centre[0] + u, py: centre[1] + v, radius, seed: i * 1.9,
  })).sort((a, b) => b.radius - a.radius);
  let banks;
  function* plan() {
    // 慢设备的前三帧也能看到湖岸和两侧口沿。重建期间旧网格保留到新网格就绪。
    for (const outline of [true, false]) for (const spot of banks) {
      if (outline ? spot.mesh || spot.radius <= 18 : spot.ready === spot.data) continue;
      const { px, py, radius, seed } = spot;
      const { g, base, turns, rings } = yield* crater(ground, px, py, radius, seed, outline);
      const mesh = new T.Mesh(g, material);
      mesh.layers.enable(3);
      if (!outline && radius > 50) mesh.add(yield* cinders(g, turns, rings, gravel));
      if (spot.mesh) {
        root.remove(spot.mesh);
        spot.mesh.geometry.dispose();
        for (const stones of spot.mesh.children) {
          stones.geometry.dispose();
          stones.dispose();
        }
      }
      root.add(mesh);
      spot.mesh = mesh;
      spot.base = base;
      if (!outline) spot.ready = spot.data;
      yield;
    }
  }
  let version = -1;
  const tasks = landformJobs(ground, 'craters');
  return (x, y, ox, oy, on) => {
    root.visible = on && Math.hypot(x - centre[0], y - centre[1]) < 2400;
    if (!root.visible) return tasks.update(false);
    banks ??= candidates.filter(({ px, py }) => ground.geo.type(px, py) >= 2);
    if (version !== ground.geo.version) {
      version = ground.geo.version;
      // 每处核对口底和两侧坡脚。邻区的瓦片变化无须重造全部火山口。
      let changed = false;
      for (const s of banks) {
        const { px, py, radius } = s;
        const sample = (u, v) => Math.round(ground.height(px + radius * u, py + radius * v) * 40);
        const data = sample(0, 0) + ',' + sample(-1, .5) + ',' + sample(1, -.5);
        if (s.data !== data) changed = true;
        s.data = data;
      }
      if (changed) tasks.start(plan());
    }
    tasks.update(true);
    for (const s of banks) {
      if (!s.mesh) continue;
      s.mesh.position.set(s.px - ox, s.base, oy - s.py);
      if (s.mesh.children.length) s.mesh.children[0].visible = Math.hypot(x - s.px, y - s.py) < 450;
    }
  };
}

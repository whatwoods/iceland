import { gorgeRim } from './plaza-contact.js';
import { fbm } from './falls.js';

// Fjaðrárgljúfur 十米高程图。沿峡谷每二十米量一次最低点上方 0.8 米内的河床中心。
// 局部 z 从上游 -240 到下游 240。过弯时东西两岸跟随同一条河道。
const axis = [45, 42, 39, 30, 21, 18, 9, 2, 0, -2, -11, -18, -21, -35, -45, -45, -44, -48, -57, -63, -75, -78, -83, -90, -92];
function smooth(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

export function gorge(m, site, groundAt, fine) {
  // 崖顶参与轮下接触，换档只简化立面。
  const n = 184, rows = fine ? 12 : 6, crown = 9;
  const edges = [];
  for (const side of [-1, 1]) {
    const seed = side > 0 ? 43 : 67;
    const stations = [];
    function station(u) {
      const i = Math.round(u * n);
      if (stations[i]) return stations[i];
      const z = (u - .5) * 460, k = (z + 240) / 20, a = Math.floor(k);
      const mid = axis[a] + (k - a) * (axis[a + 1] - axis[a]);
      const tie = smooth((230 - Math.abs(z)) / 38);
      const out = 13 + 2.5 * fbm(z * .067, seed) + 6 * fbm(z * .024, seed + 19);
      const x = mid + side * out;
      // 峡口东侧有停车道。向山里收窄苔沿，在原地面下收口。
      const span = side > 0 ? 1 - .55 * smooth((z - 153) / 40) : 1;
      const bank = x + side * span * (28 + 5 * fbm(z * .031, seed + 73));
      const bed = groundAt(x, z), hill = groundAt(bank, z);
      const rise = Math.max(0, hill - bed);
      // 岩嘴与沟槽交错，伸进河谷的上缘仍留在各自一侧。
      const spur = fbm(z * .026, seed + 11);
      const lip = x + side * (3.8 + 7.6 * spur + 1.35 * fbm(z * .098, seed + 88));
      // 观景台所在的东岸顺实测坡面收口，避免苔顶盖到人眼以上。
      const limit = side > 0 ? groundAt(lip, z) - bed + 3 + 2 * fbm(z * .063, seed) : 36;
      const height = Math.min(limit, rise * .88 + 2.8 - 3.5 * spur + 3.2 * fbm(z * .046, seed + 65));
      const top = bed - 4 + (4 + height) * tie;
      return stations[i] = { x, z, lip, top, bank, tie, foot: bed - 4 };
    }
    const wall = (u, v) => {
      const { x, z, lip, top, foot, tie } = station(u);
      if (v === 1) return [lip, top, z];
      const y = foot + (top - foot) * v;
      const seams = fbm(y * .19 + z * .014, seed) + fbm(z * .19, y * .12);
      const rib = fbm(z * .12 + v * .26, seed + 5);
      const shift = (lip - x) * v + side * tie * ((1.8 * seams + 3 * rib) * Math.sin(v * Math.PI) - 1.45 * smooth((v - .74) / .18) * (1 - v) * 8);
      return [x + shift, y, z];
    };
    const cap = (u, v) => {
      const { lip, top, z, bank, tie } = station(u);
      if (!v) return [lip, top, z];
      // 崖唇处加密，草皮翻过断面。外半坡逐渐退入原始高程。
      v *= .46 + .54 * v;
      const x = lip + (bank - lip) * v;
      const edge = groundAt(x, z) - 4;
      const swell = 2.3 + 2.2 * fbm(z * .061, seed + v * 3);
      const roll = 1.55 * (1 - Math.exp(-v * 20)) * (1 - v);
      const y = top + (edge - top) * smooth(v) + (roll + Math.sin(v * Math.PI) * swell) * tie;
      const outer = smooth((v - .48) / .52);
      const height = Math.max(y, edge + 4.18 * tie * (1 - outer));
      const margin = tie * smooth(v / (side > 0 ? .46 : .89));
      return [x, height + (edge + 4.08 * (1 - outer) - height) * margin, z];
    };
    m.grid(n, rows, wall, (u, v) => [.84, .28 + .36 * v, (1 - v) ** 3], 80);
    m.grid(n, crown, cap, () => [1, .78, 0], gorgeRim);
    edges.push([n, u => wall(u, 0)], [n, u => cap(u, 1)]);
    for (const u of [0, 1]) edges.push([rows, v => wall(u, v)], [crown, v => cap(u, v)]);
  }
  // 远处粗网格会削掉窄山脊，流畅档相差可达十二米。沿原边向下封口，不改变崖线。
  for (const [count, edge] of edges) {
    m.grid(count, 1, (u, v) => {
      const [x, y, z] = edge(u);
      return [x, y - (1 - v) * 20, z];
    }, 0x4c493f, 1);
  }
}

// 雷尼斯海蚀柱。沿竖向裂隙退蚀，两枚副峰削低，独柱留下窄而偏斜的尖端。
export function stackProfile(seed, angle, v, ridge, ledge) {
  const cut = smooth((v - .12) / .58);
  const flutes = Math.sin(angle * 9 + seed + v * 2) + .6 * Math.cos(angle * 17 - v * 3);
  const fracture = .105 * flutes + .50 * ridge + .31 * ledge;
  const taper = seed === 31 ? .61 : seed === 23 || seed === 8 ? .52 : .32;
  const foot = 1 + .19 * (1 - smooth(v / .28));
  return foot * (1 + fracture * (.5 + .5 * cut)) * (1 - taper * smooth((v - .52) / .52)) * (1 - smooth((v - .97) / .03));
}

export const stackSurface = `
vec3 stackStone(vec3 p, inout vec3 N, vec3 paint){
  vec3 stone=basaltFace(p,N,siteOrigin);
  vec2 q=vec2(dot(p.xz,vec2(.83,.56)),p.y);
  vec4 fault=texture(field,q*vec2(.105,.014));
  float joint=1.-smoothstep(.02,.13,abs(fault.r-.52));
  vec3 face=normalize(cross(dFdx(p),dFdy(p)));
  N=normalize(mix(N,face,.48));
  float wet=1.-smoothstep(1.,7.,p.y+4.*(fault.a-.5));
  vec3 grey=vec3(dot(stone,vec3(.27,.61,.12)))*vec3(.93,.94,.99);
  return mix(stone,grey,.62)*(.59+1.55*paint)*(1.-.37*joint)*(1.-.42*wet);
}
void main(){
  vec3 ray=p-cameraPosition;
  float dist=length(ray),sunshine=localSunlight(p);
  vec3 N=faceforward(normalize(n),ray,n);
  vec3 lit;
  if(st.z<7.5){
    vec2 q=local.xz*vec2(.083,.054);
    float wash=sampleCell(waterAtlas,vec2(1,0),q+vec2(.28*texture(field,q*.35).r,-seconds*.11)).g;
    lit=illuminate(mix(vec3(.50,.60,.58),vec3(.94,.96,.93),wash),max(0.,dot(N,sun)),sunshine);
  }else{
    vec3 stone=stackStone(p,N,c);
    float diffuse=.55+.55*max(0.,dot(N,sun));
    lit=illuminate(stone,diffuse,mix(1.,sunshine,.6));
    if(winter>0.){
      float frost=rockSnow(N.y,texture(field,local.xz*.11).r)*smoothstep(1.6,5.5,p.y);
      vec3 ice=vec3(.80,.84,.87);
      lit=mix(lit,snowLight(ice,illuminate(ice,diffuse,sunshine),N,sunshine,1.),winter*frost);
    }
  }
  gl_FragColor=vec4(emitColor(haze(lit,ray/dist,dist,p.y)),1.);
}`;

import { gorgeRim } from './plaza-contact.js';
import { fbm } from './falls.js';

// Fjaðrárgljúfur 十米高程图。沿峡谷每二十米量一次最低点上方 0.8 米内的河床中心。
// 局部 z 从上游 -240 到下游 240。过弯时东西两岸跟随同一条河道。
const axis = [45, 42, 39, 30, 21, 18, 9, 2, 0, -2, -11, -18, -21, -35, -45, -45, -44, -48, -57, -63, -75, -78, -83, -90, -92];
function smooth(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

function channel(z) {
  const k = (z + 240) / 20, a = Math.floor(k);
  return axis[a] + (k - a) * (axis[a + 1] - axis[a]);
}

export function gorgeBed(m, groundAt) {
  m.grid(18, 184, (u, v) => {
    const z = (v - .5) * 460, x = channel(z) + 34 * (u - .5);
    const edge = smooth(Math.min(v, 1 - v) * 32) * smooth(Math.min(u, 1 - u) * 8);
    return [x, groundAt(x, z) + .39 * edge - .19, z];
  }, 0xffffff, 80.25);
}

export function gorge(m, site, groundAt, fine) {
  // 崖顶参与轮下接触，换档只简化立面。
  const n = 368, rows = fine ? 24 : 12, crown = 16;
  const edges = [];
  for (const side of [-1, 1]) {
    const seed = side > 0 ? 43 : 67;
    const stations = [];
    function station(u) {
      const i = Math.round(u * n);
      if (stations[i]) return stations[i];
      const z = (u - .5) * 460, mid = channel(z);
      // 东岸最下游有两条路，提前把崖唇和草沿一起埋回高程面。
      const tie = smooth((230 - Math.abs(z)) / 45) * (side > 0 ? 1 - smooth((z - 139) / 43) : 1);
      const rib = fbm(z * .061, seed + 5), spur = fbm(z * .017, seed + 11);
      const x = mid + side * (17 + 3 * rib + 8 * spur);
      // 岩嘴有宽底和窄脊，窄沟从顶缘一直切到中层。下游东岸向停车道内侧收口。
      const lip = x + side * (9 + 9 * rib + 24 * spur + 1.7 * fbm(z * .14, seed));
      const reach = side > 0 ? 1 - .86 * smooth((z - 86) / 86) : 1;
      const bank = lip + side * (24 + reach * (132 + 19 * fbm(z * .027, seed)));
      const bed = groundAt(x, z);
      const depth = 52 + 40 * smooth((220 - Math.abs(z + 31)) / 165);
      const height = depth + 18 * fbm(z * .011, seed) + 6 * rib - 37 * Math.max(0, spur);
      const notch = 1.95 * fbm(z * .079, seed + 17) - 3.4 * smooth((-rib - .21) / .52);
      const top = bed - 4 + tie * (4 + (height + notch) * reach);
      return stations[i] = { x, z, lip, top, bank, tie, foot: bed - 4 };
    }
    const wall = (u, v) => {
      const { x, z, lip, top, foot, tie } = station(u);
      if (v === 1) return [lip, top, z];
      const y = foot + (top - foot) * v;
      const seams = fbm(y * .19 + z * .014, seed) + fbm(z * .19, y * .12);
      const rib = fbm(z * .12 + v * .26, seed + 5);
      const ledge = Math.sin(.32 * y + .48 * seams);
      const shift = (lip - x) * smooth(v * 1.25) + side * tie *
        ((1.38 * seams + 6.3 * rib + .48 * ledge) * Math.sin(v * Math.PI) + 1.8 * smooth((1 - v) * 12) * v);
      return [x + shift, y, z];
    };
    const cap = (u, v) => {
      const { lip, top, z, bank, tie } = station(u);
      if (!v) return [lip, top, z];
      // 崖唇处加密，草皮翻过断面。外半坡逐渐退入原始高程。
      v *= .46 + .54 * v;
      const x = lip + (bank - lip) * v;
      const edge = groundAt(x, z) - 4;
      const swell = 5 + 6.8 * fbm(z * .041, seed + v * 6);
      const roll = 2.7 * (1 - Math.exp(-v * 20)) * (1 - v);
      // 沟槽从崖唇后穿过草坡，靠近两端逐渐收平，立面与草坡共用唇线。
      const fold = fbm(x * .038 + seed, z * .054);
      const hollow = 3.4 * smooth((-fold - .12) / .52);
      const ridges = (4.5 * fold - hollow) * smooth(v * 14) * (1 - smooth((v - .34) / .42));
      const y = top + (edge - top) * smooth((v - .14) / .86) + (roll + ridges + Math.sin(v * Math.PI) * swell) * tie;
      const outer = smooth((v - .48) / .52);
      const height = Math.max(y, edge + 4.18 * tie * (1 - outer));
      return [x, height, z];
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

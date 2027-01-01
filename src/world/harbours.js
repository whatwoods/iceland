// 渔港：港池范围、石堤和木码头。位置以港中心为原点，单位米，[东, 北]。
import { project } from './projection.js';

export const harbours = {
  'stykkisholmur-harbour': {
    at: [65.07918, -22.7243],
    calm: [-62, 12, 140],
    moles: [[[-169, -56], [-169, 69], [-70, 100]]],
    piers: [[[-100, -53], [-100, 25]], [[-19, -36], [-19, 33]]],
    berths: [],
    ferry: [[52, -6], [52, 34]],
  },
  'reykjavik-harbour': {
    at: [64.1531, -21.9392],
    calm: [-70, -5, 270],
    // 港口东侧航道的窄水隙在岸距场上被两边的堤头填平。
    channels: [[[252,-166],[281,-231],17], [[329,-45],[357,-45],12]],
    moles: [],
    // Ægisgarður 突堤上有双向车道。两侧各从堤岸接引桥，不在车道下停船。
    piers: [
      [[-255, -35], [-142, 37]],
      [[-276, 1], [-163, 73]],
      [[-137, -152], [-28, -80]],
    ],
    walkways: [
      [[-245,-78],[-261,-39], [[0,.42],[.25,.62],[1,2.44]]],
      [[-261,-39],[-282,-3], [[0,2.44],[1,2.48]]],
      [[-261,-39],[-255,-35], [[0,2.44],[1,1.4]]],
      [[-282,-3],[-276,1], [[0,2.48],[1,1.4]]],
      [[-155,-129],[-143,-156], [[0,1.79],[1,2.06]]],
      [[-143,-156],[-137,-152], [[0,2.06],[1,1.4]]],
    ],
    berths: [],
    ferry: [[-60, -20], [-22, 4]],
  },
  // 埃斯基菲厄泽：Strandgata 沿东岸南下，海面在公路西侧。浮桥从岸向西伸，
  // 北侧靠仓库，南侧避开道路转弯段。渔船只停在栈桥的水上部分。
  'eskifjordur-harbour': {
    at: [65.07223,-14.01788],
    // Strandgata 的弯道。抛石中心离车道中心至少 6.5 m，含路肩和石块外沿。
    streets: [[[54.11,43.63],[.82,10.23]], [[.82,10.23],[23.41,-22.59]]],
    storeLift: [0,0,.49,.65,.77],
    calm: [-42,-39,139],
    moles: [],
    piers: [[[-15,-48],[-77,-48]], [[-15,-98],[-60,-98]]],
    berths: [],
    walkways: [
      [[30,-48],[-15,-48], [[0,1.08],[.31,1.4],[1,1.4]]],
      [[60,-98],[-15,-98], [[0,.32],[.18,1.4],[1,1.4]]],
    ],
  },
  'husavik-harbour': {
    at: [66.046, -17.347],
    // 岸上高程未细化时也不让货台穿进土里，十米岸线到达后随当地地基降低。
    storeLift: [1.02,1.81,1.94,2.04,1.84],
    coastalLift: [.56,.61,.57,.47,.61],
    calm: [12, -37, 150],
    moles: [],
    piers: [[[119, -50], [52, -50]], [[111, -100], [44, -100]], [[-50, -127], [26, -122]]],
    berths: [],
    walkways: [
      [[124,-50],[119,-50], [[0,2.46],[1,1.4]]],
      [[131,-100],[111,-100], [[0,3.49],[.36,3.88],[.64,3.71],[1,1.4]]],
      [[-50,-127],[-74,-128], [[0,1.4],[1,.59]]],
    ],
    coastalProfiles: [
      [[0,1.36],[1,1.4]], [[0,1.35],[1,1.4]], [[0,1.4],[1,.35]],
    ],
    schooner: [[86, -42], [62, -42]],
  },
};
for (const h of Object.values(harbours)) [h.x, h.y] = project(...h.at);

// 船和码头在港内共用水平的水线。百米高程格把岸上的路基摊向海面，
// 有些泊位会高出三米。按真实栈桥覆盖范围铺平，两侧在接岸前收回。
export const waterline = .16;
const basins = Object.values(harbours).map(h => {
  const lines = [];
  let bound = 0;
  const strip = ([a,b], half, end) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx,dy);
    lines.push([h.x + a[0], h.y + a[1], dx/len, dy/len, len, half, end]);
    bound = Math.max(bound, Math.hypot(...a) + half + 12, Math.hypot(...b) + half + 12);
  };
  for (const pier of h.piers) strip(pier, 12.9, 1);
  for (const [a,b,half] of h.channels || []) strip([a,b], half, 1);
  if (h.ferry) strip(h.ferry, 4.7, 1.2);
  if (h.schooner) strip(h.schooner, 4.9, 1.5);
  return {x:h.x,y:h.y,bound,lines};
});
// 港池部分泊位离岸只隔几米。即使低档环带步长达到 16 米，船下也保留稳定的两米网格。
// 网格固定在整米世界坐标，外侧 8 米与地形环衔接，不会随着车辆移动换相位。
const portGrids = Object.values(harbours).map(h=>{
  const pts=h.piers.flat().concat(h.ferry||[],h.schooner||[]);
  const xs=pts.map(p=>p[0]), ys=pts.map(p=>p[1]);
  const x=Math.min(...xs), y=Math.min(...ys);
  const n=Math.ceil((Math.max(Math.max(...xs)-x,Math.max(...ys)-y)+64)/8)*4;
  // 和地形大环共用偶数米原点，边缘逐渐退回粗格时不会再错半格。
  const cx=2*Math.round((h.x+(x+Math.max(...xs))*.5)/2), cy=2*Math.round((h.y+(y+Math.max(...ys))*.5)/2);
  return {cx,cy,x:cx-n,y:cy-n,n,step:2};
});
export function portGrid(x,y) {
  for(const p of portGrids) if((p.cx-x)**2+(p.cy-y)**2<1350**2)return p;
}
export function portBlend(p,x,y) {
  const t = Math.max(0,Math.min(1,(Math.hypot(x-p.cx,y-p.cy)-940)/410));
  return 1-t*t*(3-2*t);
}
export function basinWater(x,y) {
  let edge=6;
  for (const g of basins) {
    if (Math.abs(x-g.x)>g.bound || Math.abs(y-g.y)>g.bound) continue;
    for (const [e,n,u,v,len,half,end] of g.lines) {
      const a=x-e, b=y-n;
      const d=a*u+b*v;
      edge=Math.min(edge, Math.max(-d-end,d-len-end,Math.abs(a*v-b*u)-half));
    }
  }
  if (edge>=6) return 0;
  if (edge<=0) return 1;
  const f=edge/6;
  return 1-f*f*(3-2*f);
}
const gl = v=>v.toFixed(5);
export const basinGLSL = `
float portStrip(vec2 p,vec2 u,float len,float beam,float cap){
  float d=dot(p,u);
  return max(max(-d-cap,d-len-cap),abs(dot(p,vec2(u.y,-u.x)))-beam);
}
float basinWater(vec2 p){
  float a=6.;
  ${basins.map(g=>`if(all(lessThan(abs(p-vec2(${gl(g.x)},${gl(g.y)})),vec2(${gl(g.bound)})))){
    ${g.lines.map(([e,n,u,v,len,half,end])=>`a=min(a,portStrip(p-vec2(${gl(e)},${gl(n)}),vec2(${gl(u)},${gl(v)}),${gl(len)},${gl(half)},${gl(end)}));`).join('\n    ')}
  }`).join('\n  ')}
  return 1.-smoothstep(0.,6.,a);
}`;

// 两港鱼仓的占地由画面和车辆碰撞共用。x 沿山墙，z 指向码头。
export function fishStores(id) {
  return [-2,-1,0,1,2].map(i=>[
    i * 19 + Math.sin(i * 5.1) * 3,
    Math.sin(i * 2.8) * 7 - 14 - (id === 'eskifjordur-harbour' ? i === 1 ? 9 : 5 : 0),
    11 + (i & 1) * 4, 11,
  ]);
}

// 两档都画前沿。防撞条在距墙 1.25 米处，薄盒单独碰撞，转角不加宽。
export const loadingDepth = 1.25;
export function storeBoxes(id) {
  const walls=fishStores(id);
  return walls.concat(walls.map(([x,z,w,d])=>[x,z+(d+loadingDepth)/2,w-.4,loadingDepth]));
}

// 引桥断面为 [沿程比例, 绝对标高]，浮桥端与木码头平接。陡于 1:4 的段做成等高踏步。
export const quayBase = .35;
export function quayProfile(id, geo) {
  const h=harbours[id], scanned=geo.relief?.active?.name===id;
  const rise=scanned && h.coastalLift || h.storeLift;
  const paths=scanned && h.coastalProfiles
    ? h.walkways.map(([a,b],i)=>[a,b,h.coastalProfiles[i]]) : h.walkways || [];
  return { rise,paths };
}
export function* gangway([a,b,profile]) {
  const len = Math.hypot(b[0]-a[0],b[1]-a[1]);
  for (let i=1; i<profile.length; i++) {
    const [t0,y0]=profile[i-1], [t1,y1]=profile[i], rise=y1-y0, span=t1-t0;
    const steps=Math.abs(rise) > .25*len*span ? Math.ceil(Math.abs(rise)/.18) : 1;
    for (let j=0;j<steps;j++) {
      const y=y0+rise*j/steps;
      yield [t0+j*span/steps,t0+(j+1)*span/steps,y,steps>1?y:y1];
    }
  }
}

export function inHarbour(x, y) {
  return Object.values(harbours).some((h) => Math.hypot(x - h.x - h.calm[0], y - h.y - h.calm[1]) < h.calm[2]);
}

/** 港内平静遮罩（海水材质的入口）：1 = 港池里，没有涌浪、白浪和拍岸沫，只剩细纹和倒影。 */
export const harbourGLSL = `float harbourCalm(vec2 p){float c=0.;${Object.values(harbours)
  .map((h) => `c=max(c,1.-smoothstep(${(h.calm[2] * 0.82).toFixed(1)},${h.calm[2].toFixed(1)},distance(p,vec2(${(h.x + h.calm[0]).toFixed(1)},${(h.y + h.calm[1]).toFixed(1)}))));`)
  .join('')}return c;}`;

/** 港区岸上遮罩（地面材质的入口）：1 = 码头一带，不画潮滩黑沙和湿膜，水边是铺装，往里是草坡。 */
export const harbourPortGLSL = `float harbourPort(vec2 p){float c=0.;${Object.values(harbours)
  .map((h) => `c=max(c,1.-smoothstep(${(h.calm[2] * 1.1).toFixed(1)},${(h.calm[2] * 1.35).toFixed(1)},distance(p,vec2(${(h.x + h.calm[0]).toFixed(1)},${(h.y + h.calm[1]).toFixed(1)}))));`)
  .join('')}return c;}
vec3 quayPaving(vec2 p,float grain){vec2 g=abs(fract(p/3.)-.5);float joint=smoothstep(.485,.497,max(g.x,g.y));
return vec3(.30,.29,.272)*(.82+.36*grain)*(1.-.18*joint);}`;

// 只掏出各座鱼仓的门前，不让岸上房屋沿着大块新干地移进泊位。
const husavikDoors = [
  [[110.03,-10.35],[112.81,-19.74],1.5], [[121.54,-25.38],[125.46,-38.61],1.5],
  [[124.46,-43.52],[127.25,-52.91],1.5], [[126.25,-57.82],[130.17,-71.05],1.5],
  [[138.90,-76.68],[141.68,-86.08],1.5],
];
// 百米水域格和两百米海岸场在城里会漫到路上、房前。这些地方按胶囊形抠成干地：[起点, 终点, 半径]，米制 [东, 北] 相对区域中心。
const dryAreas = [
  // 伊萨菲厄泽。61 号沿湾路堤、环岛、636 号和东侧填海码头。
  { at: [66.073, -23.133], caps: [
    [[-1110,-541],[-981,-480],16], [[-981,-480],[-840,-389],13],
    [[-760,-338],[-555,-288],19], [[-455,-250],[-358,-214],19],
    [[-358,-214],[45,17],15],
    [[158,72],[355,180],17], [[355,185],[415,194],24],
    [[384,164],[473,80],16], [[497,68],[498,-205],14],
    [[348,-406],[458,-323],16], [[282,-452],[248,-486],54],
    [[224,-484],[205,-513],26],
    [[685,91],[734,75],27], [[829,4],[878,-14],28],
    [[875,-13],[745,-250],13], [[854,-112],[831,-98],10], [[809,-365],[803,-490],27],
    [[95,-950],[105,-935],16], [[452,429],[486,399],13],
    [[486,399],[499,369],12], [[499,369],[499,330],12],
    [[377,499],[377,602],15], [[446,745],[493,910],14], [[530,1010],[584,1148],13],
  ] },
  // Harpa 南面的 Sæbraut 一带。
  { at: [64.1492, -21.9335], caps: [
    [[181, 6], [181, 6], 60], [[50, -12], [50, -12], 36], [[-44, 0], [-44, 0], 72], [[-125, -50], [-60, -20], 85],
  ] },
  // 埃斯基菲厄泽：为岸边的鱼仓和穿过仓库背后的 Strandgata 路基留出干地。
  { at: [65.07223,-14.01788], caps: [
    [[-42,-10],[13,40],16], [[3,4],[38,-44],11], [[38,-44],[78,-91],13], [[60,-98],[78,-91],9], [[65,-98],[37,-58],10],
  ] },
  // 两处引桥从陆地起步，Ægisgarður 老码头以北保留船池。
  { at: [64.1531, -21.9392], caps: [
    [[-245,-75],[-216,-95],14], [[-250,-177],[-202,-146],15],
    [[-290,117],[-247,44],9], [[-289,119],[-206,166],11],
    [[-158,199],[-83,82],10], [[-83,82],[-39,111],10], [[-39,111],[-112,226],10],
  ] },
  { at: [66.046,-17.347], caps: [[[137,-50],[131,-100],7],[[-74,-128],[-93,-143],10], ...husavikDoors] },
  // 塞济斯菲厄泽：潟湖上穿过的两条路（实地是堤和桥）。
  { at: [65.2612, -14.009], caps: [
    [[-51, -10], [-5, -36], 15], // 彩虹街及沿街木屋
    [[-59, -83], [-18, -111], 17], [[-18, -111], [62, -116], 17], [[-18, -111], [-35, -153], 16], [[-35, -153], [-88, -350], 16],
  ] },
  // 博尔加内斯的双幅路堤和对岸引道，中间保留博尔加峡湾大桥下的海面。
  { at: [64.537925, -21.903653], caps: [
    [[-170, 337], [-134, 224], 13], [[-134, 224], [-86, 130], 15], [[-86, 130], [4, 3], 15],
    [[4, 3], [107, -106], 15], [[107, -106], [278, -265], 15],
    [[694, -694], [804, -851], 9], [[804, -851], [857, -965], 10],
  ] },
  // 阿库雷里南端，沿 1 号路穿过峡湾的堤岸。
  { at: [65.67, -18.071], caps: [
    [[-277, 39], [-122, 28], 10], [[-122, 28], [25, -1], 14], [[25, -1], [93, -18], 10],
    [[93, -18], [384, -115], 10], [[384, -115], [486, -140], 10], [[486, -140], [564, -148], 10],
  ] },
  // 雷克雅未克旧港的 Ægisgarður 码头，有车道的部分。
  { at: [64.1521, -21.9422], caps: [
    [[-52, -41], [25, 16], 10], [[25, 20], [83, 61], 19],
  ] },
];
// 水深和地面着色都需要频繁查询。先按港区粗筛，只在堤岸附近算线段距离。
const groups = dryAreas.map(({ at, caps }) => {
  const [x, y] = project(...at), lines = [];
  let w = 0, h = 0;
  for (const [a, b, radius] of caps) {
    w = Math.max(w, Math.max(Math.abs(a[0]), Math.abs(b[0])) + radius + 6);
    h = Math.max(h, Math.max(Math.abs(a[1]), Math.abs(b[1])) + radius + 6);
    lines.push([x + a[0], y + a[1], x + b[0], y + b[1], radius]);
  }
  return { x, y, w, h, lines };
});
export function townDry(x, y) {
  for (const g of groups) {
    if (Math.abs(x - g.x) > g.w || Math.abs(y - g.y) > g.h) continue;
    for (const [ax, ay, bx, by, r] of g.lines) {
      const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 < r * r) return true;
    }
  }
  return false;
}
const n = (v) => v.toFixed(1);
export const townDryGLSL = `float dryGap(vec2 p,vec2 a,vec2 b,float r){vec2 d=b-a;float t=clamp(dot(p-a,d)/max(dot(d,d),1.),0.,1.);return 1.-smoothstep(r,r+5.,distance(p,a+d*t));}
float townDry(vec2 p){float c=0.;${groups.map(({ x, y, w, h, lines }) =>
  `if(all(lessThan(abs(p-vec2(${n(x)},${n(y)})),vec2(${n(w)},${n(h)})))){${lines
    .map(([ax, ay, bx, by, r]) => `c=max(c,dryGap(p,vec2(${n(ax)},${n(ay)}),vec2(${n(bx)},${n(by)}),${n(r)}));`)
    .join('')}}`).join('')}return c;}`;

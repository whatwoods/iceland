import { project } from './projection.js';
import { towns } from './itineraries.js';

// 外墙：0 波纹铁皮、1 抹灰、2 鱼鳞板、3 压型钢板、4 素混凝土。
// 窗：0 老式带亮子的窄窗、1 战后宽窗、2 公寓宽窗、3 乡间宽窗（对面没有房子可反射）。
const oldQuarters = [
  [64.1462, -21.934, 1250], [64.0685, -21.957, 520], [65.672, -18.086, 620], [65.262, -14.012, 850],
  [66.152, -18.909, 750], [66.0745, -23.124, 650], [65.0755, -22.729, 650], [66.0455, -17.341, 420],
  [63.8635, -21.147, 800], [65.0335, -14.013, 500], [65.3745, -22.918, 400], [65.656, -20.292, 380],
].map(([lat, lon, r]) => [...project(lat, lon), r]);
const centers = towns.map(([, lat, lon]) => project(lat, lon));
const capital = [358000, 407500];

const vivid = [0x843a30, 0xa78e5a, 0x527689, 0x546d59, 0x2f3335, 0xd8d5ca, 0xd3cfbf, 0x76909b, 0xb9a875, 0x35525f, 0xd9d6cc, 0x728a68, 0x6e3c35, 0xb3bfc1, 0xcfc6ad, 0x8f9a9a];
const pale = [0xd9d7cd, 0xd5d1c0, 0xcfd4d0, 0xd8cfb4, 0xc6ccc6, 0xdad8d0, 0xc9bfa6, 0xb7c3c6];
const muted = [0xdad8ce, 0xd6cfb9, 0xcfcdc4, 0xd8c9a2, 0xc2c8c6, 0xdcdad2, 0xb7b4a9, 0xd3d5d0, 0x7c8080, 0xc9b594, 0xd9d6cc, 0xb8c4c9, 0xcbbfae];
const industry = [0x9da3a1, 0x7f8c90, 0xb5b6ab, 0x6b7573, 0xc4c3b8, 0x57748a, 0x8d9089];
const quay = [0xd0d0c7, 0x2f5c82, 0x8c3128, 0xc6c8c2, 0x4d7a72, 0xb58c39, 0x8fa0a4];
const barns = [0xcac7bb, 0xa9aba3, 0xd3d1c6, 0x9a9d97, 0xb7b1a1];
const pick = (list, n) => list[n % list.length];

// 屋面漆号与 house-roof.js 的色表同序。
export const roofs = { red: 0, brick: 1, black: 2, grey: 3, green: 4, blue: 5, zinc: 6, brown: 7, pale: 8, turf: 9 };
const { red, brick, black, grey, green, blue, zinc, brown, pale: light } = roofs;
const roofMix = {
  old: [red, black, green, zinc, brick, red, grey, blue, brown],
  town: [red, green, black, brick, blue, light, red, grey, red, green],
  suburb: [grey, black, red, brown, zinc, grey, light],
  farm: [red, red, brick, green, red, grey, zinc, blue],
  shed: [zinc, red, light, grey, brick, zinc, green],
};

const districts = new Map();
export function district(x, y, count) {
  const key = Math.floor(x / 128) + Math.floor(y / 128) * 16384;
  let name = districts.get(key);
  if (name) return name;
  if (oldQuarters.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r)) name = 'old';
  else if (Math.hypot(x - capital[0], y - capital[1]) < 9500) name = 'suburb';
  else if (centers.some(([cx, cy]) => Math.hypot(x - cx, y - cy) < 1100)) name = 'town';
  else name = count(x, y) > 11 ? 'town' : 'farm';
  if (districts.size > 4000) districts.clear();
  districts.set(key, name);
  return name;
}

// n 是整栋的标识，翼楼共用。
export function finish(kind, area, where, n, harbour) {
  let hash = Math.imul(n ^ (n >>> 9), 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  const roll = (hash >>> 4) % 100, dice = (hash >>> 13) % 9973;
  const shed = kind === 5 || kind === 6 || kind === 7;
  let wall, clad, win = where === 'farm' ? 3 : 1, roof;
  if (kind === 5) {
    wall = pick(harbour ? quay : industry, dice);
    clad = roll < 72 ? 3 : roll < 86 ? 0 : 4;
    roof = pick(roofMix.shed, roll);
  } else if (kind === 6) {
    wall = pick(barns, dice);
    clad = roll < 45 ? 0 : roll < 72 ? 4 : 1;
    roof = pick(roofMix.farm, roll);
  } else if (kind === 7) {
    wall = where === 'old' ? pick(vivid, dice) : pick(barns, dice);
    clad = roll < 55 ? 0 : 2;
    roof = pick(roofMix.shed, roll);
  } else if (kind === 8) {
    wall = pick([0xdcdad1, 0xd8d6cb, 0xdad9d3, 0xc9cbc4], dice);
    clad = roll < 45 ? 0 : roll < 70 ? 2 : 1;
    win = 0;
    roof = pick([red, red, brick, green, black], dice);
  } else if (where === 'old') {
    const small = area < 250 || (area < 350 && (kind===1 || kind===11));
    wall = small ? pick(dice % 100 < 14 ? muted : vivid, dice) : pick(roll < 22 ? vivid : muted, dice);
    clad = small ? (roll < 87 ? 0 : roll < 94 ? 2 : 1) : 1;
    win = small || roll < 60 ? 0 : 2;
    roof = pick(roofMix.old, roll);
  } else if (where === 'suburb') {
    wall = pick(muted, dice);
    clad = roll < 78 ? 1 : roll < 90 ? 4 : 0;
    win = kind === 2 || area > 330 ? 2 : 1;
    roof = pick(roofMix.suburb, roll);
  } else if (where === 'farm') {
    wall = roll < 82 ? pick([0xdcdad1, 0xd9d6ca, 0xd6d6cf, 0xd3ccb4], dice) : pick(vivid, dice);
    clad = roll < 48 ? 1 : roll < 88 ? 0 : 2;
    roof = pick(roofMix.farm, dice);
  } else {
    wall = roll < 34 ? pick(vivid, dice) : pick(pale, dice);
    clad = area > 420 ? 1 : roll < 64 ? 0 : roll < 84 ? 1 : 2;
    win = kind === 2 ? 2 : 1;
    roof = pick(roofMix.town, roll);
  }
  // 白檐板：老城和教堂；其余随墙色压暗。
  const trim = !shed && (where === 'old' || kind === 8 || clad !== 1) ? 1 : 0;
  // 窗套：白为主，浅墙有时用深灰或暗红；整栋一致。
  const bright = (wall >> 16) + ((wall >> 8) & 255) + (wall & 255) > 560;
  const frame = shed || kind === 8 || !bright || dice % 100 < 58 ? 0 : dice % 100 < 88 ? 1 : 2;
  return { wall, clad, win, roof, trim, code: kind + 16 * clad + 128 * win + 1024 * frame };
}

// 墙面与山墙共用。凹凸写进 tilt（沿墙、竖直），走样前淡成平均明暗。
export const claddingGLSL = `
float roomSeed(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
vec3 rustOn(vec3 c,float k,float tone){return mix(c,mix(vec3(.105,.042,.021),vec3(.27,.105,.040),tone),clamp(k,0.,.88));}
vec3 cladding(float skin,vec2 p,vec3 paint,float seed,float foot,vec4 wear,vec4 run,vec4 grit,float wet,out vec2 tilt){
  float age=fract(seed*7.31),px=max(fwidth(p.x),.0004),py=max(fwidth(p.y),.0004);
  float luma=dot(paint,vec3(.25,.60,.15));
  // 朝天的一面先褪色，褪得不匀。
  vec3 c=mix(paint,vec3(luma)*.42+paint*.66,(.10+.34*age)*smoothstep(.25,.80,wear.a*.55+run.r*.45));
  c*=.975+.05*wear.r;
  float splash=exp(-max(foot,0.)*2.6);
  tilt=vec2(0.);
  if(skin<.5||(skin>2.5&&skin<3.5)){
    bool wide=skin>2.5;
    float pitch=wide?.25:.092,k=1.-smoothstep(.20,.58,px/pitch),t=fract(p.x/pitch);
    float groove;
    if(wide){
      // 梯形压型板：平顶、斜腰、平底。
      float a=.012+px;
      float up=smoothstep(.42-a/pitch,.42,t)-smoothstep(.56,.56+a/pitch,t),dn=smoothstep(.86-a/pitch,.86,t);
      tilt.x=(up-dn)*.55*k;groove=smoothstep(.50,.56,t)*(1.-smoothstep(.86,.93,t));
      c*=mix(.95,1.02-.15*groove-.12*(up+dn),k);
    }else{
      tilt.x=cos(t*6.28318)*.60*k;groove=.5-.5*sin(t*6.28318);
      c*=mix(.905,1.05-.27*groove*groove,k);
    }
    float sheet=floor(p.x/(pitch*9.)+.5);
    c*=1.+(.09*roomSeed(vec2(sheet,seed*91.))-.045)*(1.-smoothstep(.2,1.2,px));
    float len=wide?6.4:2.44,l=fract((p.y+seed*2.)/len)*len,bleed=exp(-(len-l)*2.4)*step(foot,40.);
    float fine=1.-smoothstep(.010,.045,py);
    c*=1.-.42*smoothstep(len-.016-py,len-.004,l)*fine;
    vec2 nail=vec2(mod(p.x-pitch*.25,pitch*4.)-pitch*2.,mod(l,.80)-.10);
    float dot1=(1.-smoothstep(.008,.013+px,length(nail)))*(1.-smoothstep(.004,.013,px));
    float drip=exp(-max(-nail.y,0.)*9.)*step(nail.y,0.)*(1.-smoothstep(.006,.020+px,abs(nail.x)))*(1.-smoothstep(.006,.03,px));
    c=mix(c,vec3(.20,.20,.19),dot1*.7);
    float loss=run.r*.70+wear.a*.22+.17*bleed+.13*splash;
    float rust=smoothstep(.90-.30*age*age,1.10-.24*age*age,loss)*(wide?.45:.7);
    rust+=drip*.65*age*step(.45,wear.a)+bleed*age*.24*smoothstep(.54,.74,run.r);
    c=rustOn(c,rust,grit.b);
    c*=1.-.10*wet;
  }else if(skin>1.5&&skin<2.5){
    float t=fract(p.y/.152),k=1.-smoothstep(.20,.60,py/.152);
    tilt.y=.13*k;
    float lap=(1.-smoothstep(.0,.055+py*4.,t))+.55*smoothstep(.93,1.,t);
    c*=mix(.93,1.03-.42*lap,k);
    float board=floor(p.y/.152);
    c*=1.+.09*(roomSeed(vec2(board,floor(p.x/3.7+roomSeed(vec2(board,seed))*3.))+seed)-.5)*k;
    float peel=smoothstep(.70-.10*age,.76-.08*age,grit.r*.50+run.a*.16+wear.r*.34+.10*splash)*k*step(.55,age);
    // 漆从板条下缘的积水处先起，成短横条。
    peel*=1.-smoothstep(.10+.45*roomSeed(vec2(floor(p.x*3.1),board)),.16+.45*roomSeed(vec2(floor(p.x*3.1),board)),t);
    c=mix(c,mix(vec3(.30,.27,.225),paint,.45)*(.8+.4*grit.b),peel*.5);
    c*=1.-.17*wet;
  }else{
    // 冰岛抹灰里掺贝壳砂，近看是粗粒，远看有雨痕和补丁。
    float k=1.-smoothstep(.004,.022,max(px,py));
    bool bare=skin>3.5;
    tilt=(vec2(grit.b,grit.r)-.5)*(bare?.26:.42)*k;
    c=bare?mix(c,vec3(luma)*vec3(.98,.99,.96),.55):c;
    c*=1.+(bare?.16:.24)*(grit.b-.5)*k+.045*(grit.r-.5);

    float crack=(1.-smoothstep(.02,.055+py*3.,wear.g))*smoothstep(.52,.72,wear.a)*step(.5,age);
    c*=1.-.24*crack*k;
    float soot=smoothstep(.46,.88,run.r);
    c*=1.-(.046+.075*age)*soot;
    c=mix(c,vec3(.115,.125,.085),.36*splash*smoothstep(.35,.8,run.r+.25*wear.r));
    if(bare){
      vec2 form=vec2(p.x/2.44,p.y/1.22),joint=abs(fract(form+.5)-.5)*vec2(2.44,1.22);
      c*=1.-.20*(1.-smoothstep(.006,.016+max(px,py),min(joint.x,joint.y)))*(1.-smoothstep(.1,.5,max(px,py)));
    }
    c*=1.-.27*wet*(.55+.45*soot);
  }
  c*=1.-.26*splash*(.5+.5*wear.r);
  return max(c,vec3(.004));
}
// 切线朝墙的水平方向，墙面竖直时有定义。
vec3 tiltWall(vec3 n,vec2 tilt,mat4 view){
  vec3 up=normalize((view*vec4(0.,1.,0.,0.)).xyz),side=normalize(cross(up,n)+vec3(1e-5));
  return normalize(n+side*tilt.x+up*tilt.y);
}
`;

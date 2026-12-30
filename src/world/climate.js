import { outputGLSL, linearOutput } from '../render/scene-color.js';
import * as T from 'three';
import { region } from './itineraries.js';
import { skyLight } from './sky-light.js';
import { lampGLSL, lampUniforms } from './lamps.js';

// 雨雪、车轮扬起物和草木用同一近地风向。水平分量按 Three 的 x、z 排列。
export function surfaceWind(wind, out) {
  const x = 1.05 + 2.7 * wind;
  return out.set(x, 0, .45 * x);
}

// 各列分别控制云量、降水、雾消光、风速、沙尘和降雪。
const weather = {
  clear: [0.33, 0, 0.000036, 0.22, 0, 0],
  cloudy: [0.84, 0, 0.000085, 0.42, 0, 0],
  rain: [0.95, 0.84, 0.00062, 0.53, 0, 0],
  fog: [0.8, 0, 0.0038, 0.13, 0, 0],
  wind: [0.54, 0, 0.00007, 1, 0, 0],
  sandstorm: [0.71, 0, 0.0019, 0.96, 1, 0],
  snow: [0.94, 0, 0.0014, 0.51, 0, 1],
};
const names = {
  晴: 'clear',
  多云: 'cloudy',
  小雨: 'rain',
  雾: 'fog',
  大风: 'wind',
  风沙: 'sandstorm',
  雪: 'snow',
  自动: 'auto',
};
const seasons = { 夏: 'summer', 秋: 'autumn', 冬: 'winter', 春: 'spring' };
const zones = [
  'Reykjanes',
  'Snæfellsnes',
  'Norðurland',
  'Austfirðir',
  'Hálendið',
  'Gullni hringurinn',
  'Suðausturland',
  'Suðurland',
  'Vestfirðir',
];
export function climate(texture, sun, light, ambient) {
  const states = zones.map((name, i) => ({ name, sky: i % 3 ? 'cloudy' : 'clear', ttl: 60 + i * 13 }));
  let season = 'summer',
    override = null,
    hour = 20.5,
    zone = states[0],
    seed = 97337;
  let cellX, cellY;
  const values = weather.clear.slice();
  const scalar = (value) => ({ value });
  const u = {
    linearOutput,
    cloudObserver: scalar(new T.Vector2()),
    windTravel: scalar(0),
    field: scalar(texture),
    sun: scalar(sun),
    seconds: scalar(0),
    cloud: scalar(0.33),
    rain: scalar(0),
    mist: scalar(0.000036),
    wind: scalar(0.22),
    sand: scalar(0),
    flakes: scalar(0),
    winter: scalar(0),
    autumn: scalar(0),
    daylight: scalar(1),
    gold: scalar(0),
    curtain: scalar(0),
    detailLevel: scalar(2),
    wetness: scalar(0),
    movingClouds: scalar(1),
    nearShadow: scalar(0),
    townShadow: scalar(null),
    carShadowOn: scalar(0),
    carProjection: scalar(new T.Matrix4()),
    townProjection: scalar(new T.Matrix4()),
    townShadowReady: scalar(0),
    shadowDepth: scalar(null),
    lightMatrix: scalar(light.shadow.matrix),
    ...lampUniforms(),
    roadWx: scalar(new T.Vector4(8, 0, 0, 0)),
    keyDir: scalar(new T.Vector3(0, 1, 0)),
    // 0–5 晴空系数，6 云受的直射光，7 云受的天光；beamTint、fillTint 是地面用的显示色。
    skyK: scalar(Array.from({ length: 8 }, () => new T.Vector3())),
    beamTint: scalar(new T.Vector3(1, 1, 1)),
    fillTint: scalar(new T.Vector3(1, 1, 1)),
    groundMist: scalar(0),
  };
  const entry = new Float64Array(25), cloudEntry = new Float64Array(25);
  // 天光和直射光的色相来自大气表，亮度沿用显示色里的配比。
  function tints(overcast) {
    skyLight(sun.y, entry);
    // 云在一两公里高处，太阳落到地平线下还照得到。
    skyLight(sun.y + .022, cloudEntry);
    const k = u.skyK.value, tone = (c, i) => { const l = .2126 * c[i] + .7152 * c[i + 1] + .0722 * c[i + 2]; return [l, c[i] / Math.max(l, 1e-6), c[i + 1] / Math.max(l, 1e-6), c[i + 2] / Math.max(l, 1e-6)]; };
    // 黄昏的多次散射只是估算，偏黄偏灰：低太阳时把天边往橙红、天顶往蓝推，和照片对过。
    const late = 1 - T.MathUtils.smoothstep(sun.y, -.02, .26), dusk = 1 - T.MathUtils.smoothstep(sun.y, -.09, .05);
    const edge = [1 + .49 * late + .12 * dusk, 1 - .12 * late - .04 * dusk, 1 - .34 * late - .14 * dusk];
    const top = [1 - .10 * late - .20 * dusk, 1 - .02 * late, 1 + .16 * late + .23 * dusk];
    for (let i = 0; i < 6; i++) {
      const m = i === 0 || i === 3 ? top : edge;
      k[i].set(entry[i * 3] * m[0], entry[i * 3 + 1] * m[1], entry[i * 3 + 2] * m[2]).multiplyScalar(.36);
    }
    const high = tone(cloudEntry, 18), fill = tone(entry, 21);
    k[6].set(high[1], high[2], high[3]).multiplyScalar(.92 * Math.min(1, high[0] / .74) ** .45);
    k[7].set(fill[1] ** .6, fill[2] ** .6, fill[3] ** .6).multiplyScalar(.26);
    const mix = (a, b) => a + (b - a) * overcast, soft = (x, e) => Math.min(1.42, x ** e);
    // 贴着地平线时固定直射光色温，冰雪覆盖下相机的白平衡偏向受光面。
    const low = tone(sun.y < .03 ? skyLight(.03, cloudEntry) : entry, 18);
    const chroma = .45 - .13 * u.winter.value * late;
    u.beamTint.value.set(1.02 * soft(low[1], chroma), .985 * soft(low[2], chroma), .93 * soft(low[3], chroma));
    // 太阳低时相机按天光曝光，背阴处不至于一片黑。
    const shade = .48 + .10 * late;
    u.fillTint.value.set(mix(.96 * shade * soft(fill[1], .34), .64), mix(shade * soft(fill[2], .30), .705), mix(1.06 * shade * soft(fill[3], .34), .77));
  }
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const keyDir = u.keyDir.value;
  let snowStock = 0;
  function lighting() {
    const lat = (64 * Math.PI) / 180,
      decl = ((season === 'summer' ? 23.44 : season === 'winter' ? -23.44 : 0) * Math.PI) / 180;
    // 冰岛钟表使用 UTC，西经十九度的太阳正午晚约七十六分钟。
    const a = ((hour - 12 - 19 / 15) * Math.PI) / 12;
    let y = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(a);
    // 夏季把地平线下的浅暮光压到地平线上方，保留北方午夜长光。
    if (season === 'summer') y = Math.max(0.013, y + 0.055 * Math.exp(-Math.max(0, y) * 8));
    sun
      .set(
        -Math.cos(decl) * Math.sin(a),
        y,
        -(Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(a)),
      )
      .normalize();
    colour(a, decl);
  }
  // 日落赛事会直接改太阳的位置，改完单独调一次。
  function colour(a = 0, decl = 0) {
    const lat = (64 * Math.PI) / 180, day = T.MathUtils.smoothstep(sun.y, -0.14, 0.07);
    // 满月与太阳相对：冬夜高、夏夜低。
    const md = -decl * .86, ma = a + Math.PI;
    const my = Math.sin(lat) * Math.sin(md) + Math.cos(lat) * Math.cos(md) * Math.cos(ma);
    const m = keyDir.set(-Math.cos(md) * Math.sin(ma), my, -(Math.cos(lat) * Math.sin(md) - Math.sin(lat) * Math.cos(md) * Math.cos(ma))).normalize();
    u.moon.value.set(m.x, m.y, m.z, T.MathUtils.smoothstep(-sun.y, .10, .20) * T.MathUtils.smoothstep(m.y, -.02, .16) * (1 - .82 * T.MathUtils.smoothstep(u.cloud.value, .45, .95)));
    if (sun.y > -.10) keyDir.copy(sun);
    const warm = (1 - T.MathUtils.smoothstep(sun.y, 0.015, 0.33)) * day * (1 - 0.73 * u.cloud.value);
    u.daylight.value = day;
    u.gold.value = warm;
    u.curtain.value = u.winter.value * (1 - T.MathUtils.smoothstep(sun.y, -.20, -.10)) * (1 - T.MathUtils.smoothstep(u.cloud.value, 0.38, 0.77));
    const overcast = T.MathUtils.smoothstep(u.cloud.value, .36, .97);
    tints(T.MathUtils.smoothstep(u.cloud.value, .30, .95));
    const b = u.beamTint.value, f = u.fillTint.value;
    light.color.setRGB(b.x, b.y, b.z);
    const cloud = u.cloud.value;
    const direct = 1 - .34 * T.MathUtils.smoothstep(cloud, .33, .84) - .52 * T.MathUtils.smoothstep(cloud, .84, .98);
    // 高处的云还受光，地面的直射已经消退；切换日月阴影方向时主光强度为零。
    const disc = T.MathUtils.smoothstep(sun.y, -.016, .016);
    b.multiplyScalar(disc);
    light.intensity = 2.65 * day * direct * disc + .30 * u.moon.value.w;
    if (sun.y <= -.10) light.color.setRGB(.60, .77, 1);
    // 无风的清晨和傍晚，低地贴着一层三四十米厚的薄雾；雨停不下来时谷底也有一点。
    const still = 1 - T.MathUtils.smoothstep(u.wind.value, .24, .50);
    u.groundMist.value = .00034 * still * day * (1 - T.MathUtils.smoothstep(sun.y, .05, .36)) + .00012 * u.rain.value;
    const l = .2126 * f.x + .7152 * f.y + .0722 * f.z;
    ambient.color.setRGB(.77 * f.x / l, .77 * f.y / l, .77 * f.z / l);
    ambient.groundColor.setRGB(.265 + .38 * u.winter.value, .24 + .41 * u.winter.value, .20 + .48 * u.winter.value);
    ambient.intensity = .126 + day * (.88 + .36 * overcast) + .06 * u.moon.value.w + .05 * u.curtain.value;
  }
  function setTime(h) {
    if (!Number.isFinite(h)) throw Error('时间必须为有限数');
    hour = ((h % 24) + 24) % 24;
    lighting();
  }
  function setSeason(s) {
    s = seasons[s] || s;
    if (!['summer', 'autumn', 'winter', 'spring'].includes(s)) throw Error('未知季节');
    season = s;
    u.winter.value = +(s === 'winter');
    snowStock = s === 'winter' ? .62 : 0;
    u.autumn.value = +(s === 'autumn');
    lighting();
  }
  function apply(k) {
    const target = weather[override || zone.sky];
    for (let i = 0; i < values.length; i++) values[i] += (target[i] - values[i]) * k;
    snowStock += (Math.max(season === 'winter' ? .5 : 0, values[5]) - snowStock) * (k === 1 ? values[5] : Math.min(1, k * .2));
    u.roadWx.value.set({ summer: 10, autumn: 4, winter: -4, spring: 3 }[season] + 4.5 * values[1] + 1.5 * values[0], snowStock, Math.max(u.wetness.value, .08), Math.max(0, values[3] - .4) * u.winter.value);
    [u.cloud.value, u.rain.value, u.mist.value, u.wind.value, u.sand.value, u.flakes.value] = values;
  }
  function setWeather(w) {
    w = names[w] || w;
    if (w !== 'auto' && !Object.prototype.hasOwnProperty.call(weather, w)) throw Error('未知天气');
    override = w === 'auto' ? null : w;
    apply(1);
    u.wetness.value = u.rain.value;
    lighting();
  }
  function update(dt, x, y) {
    u.seconds.value += dt;
    u.cloudObserver.value.set(x - 500000, y - 400000);
    const previousWind = u.wind.value;
    const cx = Math.floor(x / 500),
      cy = Math.floor(y / 500);
    if (cx !== cellX || cy !== cellY) {
      cellX = cx;
      cellY = cy;
      zone = states.find((z) => z.name === region(x, y)) || states[0];
    }
    for (const s of states) {
      s.ttl -= dt;
      if (s.ttl <= 0) {
        const choices = ['clear', 'cloudy', 'clear', 'rain', 'wind', 'fog'];
        if (season === 'winter') choices.push('snow', 'snow');
        if (['Suðurland', 'Hálendið'].includes(s.name) && season !== 'winter') choices.push('sandstorm');
        s.sky = choices[Math.floor(random() * choices.length)];
        s.ttl = 75 + random() * 135;
      }
    }
    apply(1 - Math.exp(-dt * 0.18));
    // 风程按米连续累计。切换天气可改变云速，云团仍从原来的位置继续移动。
    u.windTravel.value += dt * (4.2 + 5.4 * (previousWind + u.wind.value));
    u.wetness.value +=
      (u.rain.value - u.wetness.value) * (1 - Math.exp(-dt * (u.rain.value > 0.2 ? 0.24 : 0.018)));
    setTime(hour + dt / 100);
  }
  return {
    u,
    setTime,
    setWeather,
    setSeason,
    colour,
    update,
    season: () => season,
    hour: () => hour,
    checkpoint() {
      const before = {
        hour,
        season,
        override,
        zone,
        cellX,
        cellY,
        wet: u.wetness.value,
        values: values.slice(),
      };
      return () => {
        ({ override, zone, cellX, cellY } = before);
        setSeason(before.season);
        values.splice(0, values.length, ...before.values);
        apply(0);
        u.wetness.value = before.wet;
        setTime(before.hour);
      };
    },
    read: () => ({ hour, season, weather: override || zone.sky, region: zone.name }),
  };
}

// 云图集：积云的不透明度和明暗、高积云的不透明度和明暗、阴天云底，五条从上往下排，每条上边是天顶。
export const skyPhotoGLSL = `
// 粗糙水面反射天空时按浪坡的散布把云抹匀，平时为零。
float skyBlur=0.;
#ifdef SKY_DOME
float skyPixel=0.,cloudCap=0.;
vec2 capShift=vec2(0.);
// 云图的初始 mip 偏移、连续画质档位和云影强度。
uniform vec3 cloudBlend;
#endif
uniform vec3 skyK[8];
vec3 skyCurve(vec3 x){
 x=mix(x,1.-.4*exp((.6-x)*2.5),step(.6,x));
 return mix(12.92*x,1.055*pow(max(x,vec3(.0031308)),vec3(.4166667))-.055,step(.0031308,x));
}
vec3 clearSky(float up,float mu){
 float h=max(0.,up),low=1./(1.+13.*h),glow=1./(1.+16.*max(0.,1.-mu));
 vec3 w=1.-exp(-vec3(.050,.112,.272)/(h+.045));
 return w*(1.+.18*h)*max(skyK[0]+low*(skyK[1]+mu*skyK[2])+mu*mu*skyK[3]+glow*(skyK[4]+low*low*skyK[5]),vec3(.012));
}
float sampleCloud(vec2 at,float top,float rows,float lod){
 float rim=1.5*exp2(lod);
#ifdef SKY_DOME
 // 高清、预览两版图集行数不同，缩小时也要避开隔壁一行的云层。
 rim=min(.42*rows,rim*2816./max(1.,float(textureSize(cloudPhoto,0).y)));
#endif
 return textureLod(cloudPhoto,vec2(at.x,(top+clamp(at.y*rows,rim,rows-rim))*3.5511e-4),lod).r;
}
float cloudRow(vec2 at,float top,float rows,float lod){
 float value=sampleCloud(at,top,rows,lod);
#ifdef SKY_DOME
 if(cloudCap>0.)value=mix(value,sampleCloud(at+capShift,top,rows,lod),cloudCap);
#endif
 return value;
}
float cloudRow(vec2 at,float top,float rows){
 return cloudRow(at,top,rows,skyBlur);
}
// 返回场景线性的云色和不透明度。push 是云量的局部起伏。
vec4 cloudVeil(vec3 v,float drift,float mu,float push){
 float h=clamp(v.y,0.,1.);
 float angle=asin(h)*.63661977;
 vec2 at=vec2((atan(v.z,v.x)-atan(sun.z,sun.x))*.15915494+.5+drift,1.-pow(angle,.62));
 float broken=smoothstep(.40,.72,cloud),heavy=smoothstep(.82,.94,cloud);
 float a=0.,s=.5;
#ifdef SKY_DOME
 // 由视线的像素张角换算经纬云图上的采样宽度。临近地平线的垂直压缩最强。
 vec2 extent=vec2(textureSize(cloudPhoto,0));
 float span=max(.15915*extent.x/max(.16,length(v.xz)),extent.y*.0897*(1.-at.y)/max(.006,angle));
 float level=cloudBlend.y;
 float focus=cloudBlend.x;
 // 日光投到云层切平面的方向。只在中近景用云顶与背光面的明暗差强调厚度。
 float relief=min(1.,level)*smoothstep(.035,.24,h);
 vec2 towardSun=vec2(.004*(v.x*sun.z-v.z*sun.x),-.013*(.42+sun.y-h*mu));
 // 经纬云图在天顶会收成放射线。仰角超过 40° 后，逐渐转到云底的水平投影。
 if(h>.65){
  float t=smoothstep(.65,.915,h);
  // 云底的水平坐标轴沿着云影平移的方向。
  vec2 plane=mat2(-.912,-.410,-.410,.912)*v.xz;
  vec2 upper=vec2(.72+drift,.47)+plane*vec2(.157,.382)/h;
  span=mix(span,extent.x*.157/(h*h),t);
  if(h>=.915)at=upper;
  else{cloudCap=t;capShift=upper-at;}
 }
 // 换到更大云图的首帧保持旧图的采样宽度。地表噪声的分辨率没有变。
 skyBlur=clamp(log2(max(.74*exp2(focus),span*skyPixel))+.32,0.,3.+focus);
 vec2 folds=vec2(0.);
 if(level>0.&&heavy<1.){
  // 薄云卷边和明暗随同一张云图漂移，方位角转满一周时使用整数周期。
  float foldMip=max(1.9,skyBlur+.79-focus);
  folds=textureLod(field,at*vec2(7.,1.7),foldMip).ra-.5;
  if(cloudCap>0.)folds=mix(folds,textureLod(field,(at+capShift)*vec2(7.,1.7),foldMip).ra-.5,cloudCap);
  folds*=min(1.,level);
  at+=folds*vec2(.0021,.011);
  push+=dot(folds,vec2(.067,.035));
 }
#endif
 if(broken<1.){
  a=cloudRow(at,0.,640.);s=cloudRow(at,640.,640.);
#ifdef SKY_DOME
  if(level>1.){
   float fringe=cloudRow(at+towardSun,0.,640.);
   s+=(level-1.)*((.09+.21*relief)*(a-fringe)+.118*folds.x+.059*folds.y);
   a=mix(a,fringe,.24*(level-1.));
  }
  // 薄云边缘保留半透明，避免二次截断后还原成锯齿。
  a=clamp(a+(cloud-.33)*.5+.72*push,0.,1.);
  a=mix(a,smoothstep(.06,.96,a),.30);
  s=clamp(s+relief*(.27*(s-.5)+.12*(.59-a)),.0,1.);
#else
  a=smoothstep(.16-push,.86-push*.5,a+(cloud-.33)*.5);
#endif
 }
 if(broken>0.&&heavy<1.){
  vec2 b=vec2(at.x+.31,at.y);
  float a2=smoothstep(.06-push,.70-push,cloudRow(b,1280.,512.)+max(0.,cloud-.62)*1.5),s2=cloudRow(b,1792.,512.);
#ifdef SKY_DOME
  // 保留高积云亮部的层次。主云层的透光区和云底共用风程，避免高光游离。
  if(level>1.)s2+=relief*(level-1.)*.37*(s2-cloudRow(b+towardSun,1792.,512.));
  s2+=relief*(.091*folds.x+.057*folds.y+.092*(s2-.57)-.11*max(0.,s2-.72));
#endif
  a=mix(a,a2,broken);s=mix(s,clamp(.5+(s2-.5)*1.4,0.,1.),broken);
 }
 float glow=1./(1.+16.*max(0.,1.-mu));
 // 低太阳时背着太阳的云整面受光，朝着太阳的云只剩边缘透亮。
 float face=mix(1.,1.-.58*smoothstep(-.45,.75,mu),1.-smoothstep(.06,.40,sun.y));
 vec3 lit=mix(skyK[7],vec3(.30,.315,.335)*min(1.,skyK[6].g*2.),broken*.7)*(.32+.92*s)+skyK[6]*((.065+1.07*s*s)*face*(1.-.60*broken)+glow*glow*(1.-.75*a)*2.2);
 if(heavy>0.){
  float d=cloudRow(at,2304.,512.);
#ifdef SKY_DOME
  if(level>1.)d+=relief*(level-1.)*.44*(d-cloudRow(at+towardSun,2304.,512.));
#endif
  float grey=(.25+.62*d)*(.76+.49*h);
  vec3 deck=vec3(.93,.985,1.05)*grey*(.72+.28*min(1.,skyK[6].g*2.))+skyK[6]*glow*glow*.22*d;
  lit=mix(lit,deck,heavy);a=mix(a,1.,heavy);
 }
#ifdef SKY_DOME
 // 高积云从近处积云的空隙透出。高空风切变使云带略倾，远一层的视角移动较慢。
 if(level>0.&&cloud<.49&&sun.y>-.04&&h>.025&&h<.915&&a<1.){
  vec2 b=vec2(at.x+.24+.090*(at.y-.58)-.43*drift,at.y*1.12-.11);
  float density=sampleCloud(b,1280.,512.,min(3.5+focus,skyBlur+.95));
  float lightness=sampleCloud(b,1792.,512.,skyBlur);
  // 以明暗图里的絮状纹理调制厚度。只取云量图会把薄云截成整片实色。
  float tufts=smoothstep(.41,.74,lightness+.17*folds.x-.09*folds.y-.08*(density-.5));
  float high=.57*min(1.,level)*density*(.21+.79*tufts)*(.92+.22*folds.y);
  high*=smoothstep(.025,.115,h)*(1.-smoothstep(.71,.915,h));
  high*=smoothstep(-.04,.055,sun.y)*(1.-smoothstep(.34,.49,cloud));
  vec3 tint=skyK[7]*(.70+.5*lightness)+skyK[6]*(.22+.82*lightness*lightness+glow*.55);
  float gap=(1.-a)*high;
  a+=gap;
  lit=mix(lit,tint,gap/max(.0001,a));
 }
#endif
 return vec4(lit,a);
}
vec3 skyPhoto(vec3 v,float drift){
 float mu=dot(v,sun);
 vec3 sky=clearSky(v.y,mu);
 vec4 veil=cloudVeil(v,drift,mu,0.);
 veil.a=mix(veil.a,smoothstep(.10,.80,cloud),.07*skyBlur);
 return skyCurve(mix(sky,veil.rgb,veil.a));
}
`;

export const cloudOcclusionGLSL = `
vec2 weatherUV(vec2 meters){
 // surfaceWind 使用 Three 的东、南轴，云影使用地图的东、北轴。
 return mat2(.87,.49,-.49,.87)*(meters-vec2(.912,-.410)*windTravel)*.00021+vec2(.36,.72);
}
float cloudMass(vec2 meters){
 vec2 uv=weatherUV(meters);
 float bank=textureLod(field,uv,1.2).r;
 float folds=textureLod(field,mat2(1.91,-1.49,1.49,1.91)*uv+vec2(.37,.24),1.3).r;
 return .77*bank+.23*folds;
}
float cloudShade(vec2 xy){
 if(movingClouds<.5)return 1.;
 vec2 layer=xy-vec2(500000.,400000.)+vec2(sun.x,-sun.z)*(420./max(.30,sun.y));
 float cover=smoothstep(.33,.88,cloud);
 // 晴天薄云先投下较宽的半影，最厚处仍有一部分直射光透过。
 float thin=1.-smoothstep(.34,.56,cloud);
 float opacity=smoothstep(mix(.54-.06*thin,.34,cover),mix(.74+.03*thin,.64,cover),cloudMass(layer));
 return mix(1.-opacity*mix(.69-.12*thin,.90,cover),.76,.62*smoothstep(.88,.98,cloud));
}`;

export const airGLSL = outputGLSL + lampGLSL + `
vec3 airTransmit=vec3(1.);
uniform sampler2D field,cloudPhoto;uniform vec2 cloudObserver;uniform float windTravel;
uniform float seconds,cloud,rain,mist,wind,sand,flakes,winter,autumn,daylight,gold,curtain,detailLevel,wetness,movingClouds;
uniform vec3 sun,beamTint,fillTint;uniform float groundMist;
${skyPhotoGLSL}
${cloudOcclusionGLSL}
// 贴着地平线的空气色：雾、远山、水面反光和天边用同一个值。
vec3 cloudyAir(vec3 air){return mix(air,vec3(.385,.425,.455)*(.75+.25*min(1.,skyK[6].g*2.)),smoothstep(.36,.95,cloud)*.94);}
vec3 horizonColor(vec3 v){
 if(daylight==0.)return vec3(.063,.088,.121);
 vec3 air=cloudyAir(clearSky(.030+.35*max(0.,v.y),dot(v,sun)));
 vec3 horizon=mix(skyCurve(air),vec3(.54,.47,.37),sand*.85);
 return mix(vec3(.063,.088,.121),horizon,daylight);
}
float starPoints(vec3 v){
 vec2 grid=v.xz/(abs(v.x)+abs(v.y)+abs(v.z))*184.;
 vec2 cell=floor(grid);
 vec3 seed=fract(cell.xyx*vec3(.1031,.1030,.0973));
 seed+=dot(seed,seed.yzx+33.33);
 vec3 random=fract((seed.xxy+seed.yzz)*seed.zyx);
 vec2 delta=fract(grid)-(.14+.72*random.xy);
 float px=clamp(max(length(dFdx(grid)),length(dFdy(grid))),.025,1.);
 float area=.053+.046*random.x;
 float dotSize=1.-smoothstep(max(0.,area-px*.5),area+px*.5,length(delta));
 return dotSize*min(1.,area*1.7/px)*smoothstep(.82,.992,random.z);
}
int auroraSteps=3;
vec3 auroraSky(vec3 v,float phase){
 int steps=auroraSteps;
 if(v.y<.015)return vec3(0.);
 vec2 dir=v.xz/(v.y+.10);
 // 光柱按略倾斜的磁力线定向，沿同一束光采样时共享细纹，镜头转动也不会出现屏幕斜纹。
 vec2 heading=v.xz+vec2(.07,-.15)*v.y;
 heading*=inversesqrt(.12+dot(heading,heading));
 vec2 fold=textureLod(field,heading*1.14+vec2(seconds*.0021,0.),1.).ra;
 float fine=textureLod(field,heading*3.90+vec2(-.005,.002)*seconds,1.).a;
 float ray=.39+.86*fold.y*fold.y+.56*fine*fold.y;
 vec3 sum=vec3(0.);
 float n=float(steps),previous=0.;
 for(int i=0;i<10;i++){
  if(i>=steps)break;
  float k=(float(i)+phase)/n;
  vec2 p=dir*(1.+1.5*k*k);
  vec2 q=p*vec2(.023,.046)+vec2(.55+seconds*.00045,.18);
  float bend=textureLod(field,q*.45+.17,4.).r-.5;
  float r=textureLod(field,q+vec2(.0,.10*bend),3.).r*2.3+.12;
  float d=abs(fract(r)-.5)*.435;
  // 相邻样点横跨光幕时按跨度拓宽峰值，保留光量，抑制远处薄层的条带。
  float delta=i>0?r-previous:0.;previous=r;
  float spread=1./(1.+22.*delta*delta);
  float sheet=sqrt(spread)*exp(-d*d*950.*spread)+.10*exp(-d*d*90.);
  float gate=.22+.95*smoothstep(.30,.66,textureLod(field,p*.0091+vec2(.71-seconds*.0003,.23),3.).a);
  float up=exp(-3.0*k)*smoothstep(0.,.06,k)+.16*k*exp(-1.1*k);
  vec3 tint=mix(vec3(.12,1.,.44),vec3(.50,.20,.78),smoothstep(.18,.80,k));
  tint=mix(vec3(.80,.55,.60),tint,smoothstep(.02,.10,k));
  sum+=sheet*gate*ray*up*tint;
 }
 // 北天光幕的下缘沿地磁方向起伏。向上由绿转紫，细光柱随同一阵扰动掠过。
 float north=smoothstep(.04,.82,dot(heading,vec2(.24,-.97)));
 float height=v.y-(.13+.12*north+.20*(fold.x-.5)+.026*(fold.y-.5));
 float arc=smoothstep(-.019,.025,height)*exp(-max(0.,height)*11.);
 vec3 ribbon=mix(vec3(.10,.89,.47),vec3(.48,.24,.74),smoothstep(.04,.19,height));
 return (sum*(4.4/n)/(v.y+.40)+.23*north*arc*ray*ribbon)*smoothstep(.015,.085,v.y);
}
vec3 skyColor(vec3 v,float sunDiscVisibility){
 float h=max(.001,v.y),mu=clamp(dot(v,sun),-1.,1.),cover=smoothstep(.41,.93,cloud),push=0.;
 // 视线和阳光投到同一片云底，头顶的云量和地面的云影跟着同一阵风走。
#ifdef SKY_DOME
 float movement=cloudBlend.z;
#else
 float movement=movingClouds;
#endif
 if(movement>0.&&h>.04)push=movement*(cloudMass(cloudObserver+vec2(v.x,-v.z)*(420./max(.30,h)))-.5)*.55*smoothstep(.04,.25,h);
 vec3 clear=clearSky(h,mu);
 clear*=mix(vec3(1.),vec3(.67,.76,.78),smoothstep(.015,.38,h)*(1.-cover));
 vec4 veil=cloudVeil(v,windTravel*.000008,mu,push);
 veil.rgb*=(1.-.16*rain)*(1.+push*cover*.9);
 // 天边的云隔着几十公里空气。
 float near=1.-exp(-(h+.006)*mix(12.,30.,cover));
 vec3 lin=mix(clear,mix(cloudyAir(clear),veil.rgb,near),veil.a);
 float disc=smoothstep(.999955,.999972,mu);
 lin+=skyK[6]*sunDiscVisibility*(1.-veil.a)*(disc*9.+.45*exp((mu-1.)*3500.)+.14*exp((mu-1.)*260.));
 vec3 base=skyCurve(lin);
 if(sand>0.)base=mix(base,vec3(.62,.55,.44)*(.72+.45*dot(base,vec3(.3,.6,.1))),sand*(.45+.40*exp(-4.*h)));
 if(daylight<.999){
   float night=1.-daylight;
   vec3 dark=mix(vec3(.059,.082,.117),vec3(.010,.019,.042),smoothstep(.015,.76,h));
   dark+=.03*base;
   dark=mix(dark,vec3(.055,.069,.090)*(.6+.8*veil.g),veil.a*.55);
   dark+=starPoints(v)*vec3(.65,.76,.94)*night*night*(1.-cover)*(1.-veil.a)*smoothstep(.018,.19,h);
   // 月面和海上月光共用一个方向。云盖和地形遮住月面，薄云仍能散射月晕。
   float angle=max(0.,1.-dot(v,moon.xyz));
   float disk=(1.-smoothstep(.000005,.000018,angle))*sunDiscVisibility*(1.-veil.a);
   float halo=(.065/(1.+75.*angle)+.16/(1.+2400.*angle))*(1.-.72*veil.a);
   dark+=vec3(.83,.91,1.)*moon.w*(.90*disk+halo)*smoothstep(.0,.035,h);
   base=mix(dark,base,daylight);
 }
 if(curtain>.001)base=1.-(1.-base)*exp(-1.25*curtain*(1.-.55*veil.a)*auroraSky(v,.5));
 // 人在雾里，头顶也隔着一层，云缝不会透出干净的蓝。
 if(mist>.0002){
   float bank=mix(1.-smoothstep(.0,.37,h),1.,.72*smoothstep(.001,.0035,mist))*smoothstep(.0002,.0025,mist);
   base=mix(base,horizonColor(v),bank*.94);
 }
 return clamp(base,0.,1.);
}
vec3 skyColor(vec3 v){return skyColor(v,1.);}
vec3 haze(vec3 color,vec3 v,float dist,float alt){
 float eyeH=max(0.,cameraPosition.y),landH=max(0.,alt);
 // 低空水汽沿实际视线积分。山坡升到雾顶以后，仅剩稀薄而偏蓝的高空散射。
 float dz=(landH-eyeH)*.0027, start=exp(-eyeH*.0027), end=exp(-landH*.0027);
 float lowAir=abs(dz)<.016?.5*(start+end):(start-end)/dz;
 // 晴天能见度约七十公里：散射按真实的蓝多红少，远山一层比一层蓝、一层比一层淡。
 float molecular=dist/(1.+.00012*(eyeH+landH))*smoothstep(8.,155.,dist);
 float aerosol=dist*(.5*mist+max(0.,mist-.000042))*(.23+1.24*lowAir);
 if(groundMist>0.){
  float a=eyeH*.026,b=landH*.026,d=b-a;
  aerosol+=dist*groundMist*(abs(d)<.02?exp(-a):(exp(-a)-exp(-b))/d);
 }
 vec3 tau=molecular*vec3(.000016,.000026,.000037)+vec3(aerosol);
 // 山谷里较湿的空气集中在近地层。抬起中景背阴面，避免把远处雪脊一并洗白。
 tau+=vec3(.070,.077,.089)*daylight*lowAir*(1.-exp(-.00083*max(0.,dist-90.)));
 vec3 transmit=exp(-tau);airTransmit=transmit;
 vec3 air=horizonColor(v);
 // 山体几乎完全消失时，与同一条视线的天空汇合，远脊不会留下较亮的纸边。
 if(transmit.g<.17&&sand<.95)air=mix(air,skyColor(v),(1.-smoothstep(.045,.17,transmit.g))*(1.-sand));
 // 平方近似线性光：薄雾也能把暗的山体抬起来，亮的雪不会先发灰。
 vec3 seen=sqrt(mix(air*air,color*color,transmit));
 if(detailLevel>.5&&headK.x>.002&&(mist>.0004||flakes>.05)){
  // 浓雾和风雪的回散趋于饱和，给标线和雪辙留出反差。
  vec3 shaft=lampShaft(v,dist,min(1.,mist*300.+flakes*.55))*(1.-.86*daylight);
  seen+=shaft*(1.-min(seen,vec3(1.)))/(1.+3.15*shaft.r);
 }
 return seen;
}
vec3 illuminate(vec3 col,float diffuse,float visibility){
 float beam=.91*(1.-.41*smoothstep(.33,.84,cloud)-.47*smoothstep(.84,.98,cloud));
 return col*(daylight*(fillTint+beamTint*visibility*beam*diffuse)+(vec3(.098,.124,.162)+vec3(.20,.245,.315)*moon.w*moonDiffuse*visibility)*(1.-daylight)+curtain*vec3(.028,.078,.052));
}
`;
export const carShadowGLSL = `
uniform sampler2D townShadow;uniform float carShadowOn;uniform mat4 carProjection;
float carVisibility(vec3 pos){
 if(carShadowOn<.5)return 1.;
 vec3 p=(carProjection*vec4(pos,1.)).xyz*.5+.5;
 if(any(lessThan(p,vec3(.005)))||any(greaterThan(p,vec3(.995))))return 1.;
 vec2 uv=p.xy*128.-.5;
 ivec2 k=ivec2(floor(uv))+ivec2(textureSize(townShadow,0).x-128,0);
 vec2 f=fract(uv);
 float z=p.z-.00065;
 float a=mix(step(z,texelFetch(townShadow,k,0).r),step(z,texelFetch(townShadow,k+ivec2(1,0),0).r),f.x);
 float b=mix(step(z,texelFetch(townShadow,k+ivec2(0,1),0).r),step(z,texelFetch(townShadow,k+1,0).r),f.x);
 return mix(.13,1.,mix(a,b,f.y));
}`;
export const shadowGLSL = carShadowGLSL + `
uniform sampler2D shadowDepth;uniform mat4 lightMatrix,townProjection;uniform float nearShadow,townShadowReady;
float closeVisibility(vec3 pos){
 if(nearShadow<.5)return 1.;
 vec4 at=lightMatrix*vec4(pos+vec3(0.,.06,0.),1.);
 if(any(lessThan(at.xyz,vec3(.001)))||any(greaterThan(at.xyz,vec3(.999))))return 1.;
 vec2 size=vec2(textureSize(shadowDepth,0));
 vec2 px=at.xy*size-.5;
 ivec2 base=ivec2(floor(px));vec2 sub=fract(px);
 // 对深度比较结果插值，阴影边缘随车辆连续移动。
 float z=at.z-.0012;
 float a=step(z,texelFetch(shadowDepth,base,0).r);
 float b=step(z,texelFetch(shadowDepth,base+ivec2(1,0),0).r);
 float c=step(z,texelFetch(shadowDepth,base+ivec2(0,1),0).r);
 float d=step(z,texelFetch(shadowDepth,base+1,0).r);
 float edge=max(abs(at.x-.5),abs(at.y-.5));
 float shadow=mix(mix(a,b,sub.x),mix(c,d,sub.x),sub.y);
 return mix(mix(.13,1.,shadow),1.,smoothstep(.40,.495,edge));
}
float castVisibility(vec3 pos){
 float close=min(closeVisibility(pos),carVisibility(pos));
 if(townShadowReady<.5)return close;
 vec3 uv=(townProjection*vec4(pos,1.)).xyz*.5+.5;
 if(any(lessThan(uv,vec3(.001)))||any(greaterThan(uv,vec3(.999))))return close;
 vec2 p=uv.xy*1024.-.5;
 ivec2 k=ivec2(floor(p));vec2 f=fract(p);float z=uv.z-.00034;
 float near=mix(step(z,texelFetch(townShadow,k,0).r),step(z,texelFetch(townShadow,k+ivec2(1,0),0).r),f.x);
 float far=mix(step(z,texelFetch(townShadow,k+ivec2(0,1),0).r),step(z,texelFetch(townShadow,k+1,0).r),f.x);
 float edge=max(abs(uv.x-.5),abs(uv.y-.5));
 return min(close,mix(mix(.13,1.,mix(near,far,f.y)),1.,smoothstep(.42,.495,edge)));
}`;


import { outputGLSL, linearOutput } from '../render/scene-color.js';
import * as T from 'three';
import { region } from './itineraries.js';
import { lampGLSL, lampUniforms } from './lamps.js';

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
    townProjection: scalar(new T.Matrix4()),
    townShadowReady: scalar(0),
    shadowDepth: scalar(null),
    lightMatrix: scalar(light.shadow.matrix),
    ...lampUniforms(),
    roadWx: scalar(new T.Vector4(8, 0, 0, 0)),
    keyDir: scalar(new T.Vector3(0, 1, 0)),
  };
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
    const day = T.MathUtils.smoothstep(sun.y, -0.14, 0.07);
    // 满月与太阳相对：冬夜高、夏夜低。
    const md = -decl * .86, ma = a + Math.PI;
    const my = Math.sin(lat) * Math.sin(md) + Math.cos(lat) * Math.cos(md) * Math.cos(ma);
    const m = keyDir.set(-Math.cos(md) * Math.sin(ma), my, -(Math.cos(lat) * Math.sin(md) - Math.sin(lat) * Math.cos(md) * Math.cos(ma))).normalize();
    u.moon.value.set(m.x, m.y, m.z, T.MathUtils.smoothstep(-sun.y, .10, .20) * T.MathUtils.smoothstep(m.y, -.02, .16) * (1 - .82 * T.MathUtils.smoothstep(u.cloud.value, .45, .95)));
    if (sun.y > -.10) keyDir.copy(sun);
    const warm = (1 - T.MathUtils.smoothstep(sun.y, 0.015, 0.33)) * day * (1 - 0.73 * u.cloud.value);
    u.daylight.value = day;
    u.gold.value = warm;
    u.curtain.value = u.winter.value * (1 - day) * (1 - T.MathUtils.smoothstep(u.cloud.value, 0.38, 0.77));
    const overcast = T.MathUtils.smoothstep(u.cloud.value, .36, .97);
    light.color.setRGB(1, .98 - .34 * warm, .93 - .56 * warm);
    const cloud = u.cloud.value;
    const direct = 1 - .34 * T.MathUtils.smoothstep(cloud, .33, .84) - .52 * T.MathUtils.smoothstep(cloud, .84, .98);
    light.intensity = 2.30 * day * direct + .30 * u.moon.value.w;
    if (sun.y <= -.10) light.color.setRGB(.60, .77, 1);
    ambient.color.setRGB(.63 + .12 * overcast + .11 * warm, .77 + .045 * overcast, .98 - .16 * warm);
    ambient.groundColor.setRGB(.22 + .44 * u.winter.value, .20 + .44 * u.winter.value, .151 + .48 * u.winter.value);
    ambient.intensity = .077 + day * (.86 + .42 * overcast) + .15 * u.curtain.value;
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

export const skyPhotoGLSL = `
// 粗糙水面反射天空时按浪坡的散布抬高取样级别，平时为零。
float skyBlur=0.;
vec3 skyPhoto(vec3 v,float drift){
 float az=(atan(v.z,v.x)-atan(sun.z,sun.x))/6.2831853+.5;
 float h=asin(clamp(v.y,0.,1.))*.63661977;
 float solar=clamp(asin(clamp(sun.y,-1.,1.))*.63661977,.20,.90);
 float clearH=h<solar ? .533*h/solar : .533+.467*(h-solar)/(1.-solar);
 float height=clamp(h,.003,.997);
 vec3 broken=textureLod(cloudPhoto,vec2(az+drift,.50+height/6.),.50+skyBlur).rgb;
 bool heavy=cloud>=.76;
 float halfTurn=fract(az);
 vec2 texels=vec2(textureSize(cloudPhoto,0));
 float seam=.55*exp2(skyBlur)/texels.x,pad=max(.003,2.2*(exp2(skyBlur)-1.)/texels.y);
 vec2 clearUV=vec2(clamp(fract(halfTurn*2.),seam,1.-seam),(halfTurn<.5?.25:0.)+clamp(clearH,pad,1.-pad)*.25);
 vec2 uv=heavy ? vec2(az+drift,2./3.+height/6.) : clearUV;
 vec3 sky=textureLod(cloudPhoto,uv,skyBlur).rgb;
 float weight=heavy ? smoothstep(.76,.97,cloud) : 1.-smoothstep(.34,.76,cloud);
 return mix(broken,sky,weight);
}
`;

export const cloudOcclusionGLSL = `
vec2 weatherUV(vec2 meters){
 return mat2(.87,.49,-.49,.87)*(meters-vec2(.898,.440)*windTravel)*.00021+vec2(.36,.72);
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
 float opacity=smoothstep(mix(.54,.34,cover),mix(.74,.64,cover),cloudMass(layer));
 return mix(1.-opacity*mix(.69,.90,cover),.76,.62*smoothstep(.88,.98,cloud));
}`;

export const airGLSL = outputGLSL + lampGLSL + `
vec3 airTransmit=vec3(1.);
uniform sampler2D field,cloudPhoto;uniform vec2 cloudObserver;uniform float windTravel;
uniform float seconds,cloud,rain,mist,wind,sand,flakes,winter,autumn,daylight,gold,curtain,detailLevel,wetness,movingClouds;
uniform vec3 sun;
${skyPhotoGLSL}
${cloudOcclusionGLSL}
vec3 horizonColor(vec3 v){
 float toward=dot(v,sun)*.5+.5;
 vec3 noon=mix(vec3(.695,.773,.85),vec3(.89,.86,.79),pow(toward,5.));
 vec3 dusk=mix(vec3(.52,.53,.64),vec3(1.,.67,.41),pow(toward,1.75));
 vec3 horizon=mix(noon,dusk,gold);
 horizon=mix(horizon,vec3(.62,.66,.69),smoothstep(.42,.97,cloud)*.88);
 horizon=mix(horizon,vec3(.54,.47,.37),sand*.85);
 return mix(vec3(.049,.075,.109),horizon,daylight);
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
vec3 auroraSky(vec3 v,float dither){
 int steps=auroraSteps;
 if(v.y<.015)return vec3(0.);
 vec2 dir=v.xz/(v.y+.10);
 vec3 sum=vec3(0.);
 float n=float(steps);
 for(int i=0;i<10;i++){
  if(i>=steps)break;
  float k=(float(i)+dither)/n;
  vec2 p=dir*(1.+1.5*k*k);
  vec2 q=p*vec2(.023,.046)+vec2(.55+seconds*.00045,.18);
  float bend=textureLod(field,q*.45+.17,4.).r-.5;
  float r=textureLod(field,q+vec2(.0,.10*bend),3.).r*2.3+.12;
  float d=abs(fract(r)-.5)*.435;
  float sheet=exp(-d*d*950.)+.10*exp(-d*d*90.);
  float gate=.22+.95*smoothstep(.30,.66,textureLod(field,p*.0091+vec2(.71-seconds*.0003,.23),3.).a);
  float ray=textureLod(field,p*.135+vec2(seconds*.0021,0.),1.).a;
  ray=.30+1.5*ray*ray+.5*textureLod(field,p*.42,1.).a*ray;
  float up=exp(-3.0*k)*smoothstep(0.,.06,k)+.16*k*exp(-1.1*k);
  vec3 tint=mix(vec3(.12,1.,.44),vec3(.50,.20,.78),smoothstep(.18,.80,k));
  tint=mix(vec3(.80,.55,.60),tint,smoothstep(.02,.10,k));
  sum+=sheet*gate*ray*up*tint;
 }
 return sum*(4.4/n)/(v.y+.40)*smoothstep(.015,.085,v.y);
}
vec3 skyColor(vec3 v,float sunDiscVisibility){
 float h=max(.001,v.y),mu=clamp(dot(v,sun),-1.,1.);
 float elevation=asin(clamp(h,0.,1.))*.63661977;
 float cover=smoothstep(.41,.93,cloud);
 vec3 sky=skyPhoto(v,windTravel*.000008)*(1.-.14*rain);
 if(movingClouds>.5 && cover>.05 && h>.025){
   // 视线和阳光投到同一片云底，经过头顶的阴云与地面阴影保持相同风向。
   float deck=cloudMass(cloudObserver+vec2(v.x,-v.z)*(420./max(.30,h)));
   sky*=1.+(.5-deck)*(.38*cover*smoothstep(.025,.20,h));
 }
 float clearDay=daylight*(1.-gold)*(1.-smoothstep(.32,.74,cloud));
 if(clearDay>.01){
   float blue=smoothstep(.035,.31,sky.b-sky.r);
   sky-=blue*clearDay*vec3(.125,.076,.023);
   sky+=clearDay*smoothstep(.67,.91,sky.r)*vec3(.046,.046,.044);
   sky+=clearDay*vec3(.023,.021,.014)*smoothstep(.54,.75,sky.r)*(1.-blue);
 }
 vec3 photo=sky;
 float luma=dot(sky,vec3(.299,.587,.114));
 sky=mix(sky,vec3(1.08,.89,.71)*luma,gold*.45);
 float duskAngle=(atan(v.z,v.x)-atan(sun.z,sun.x))/6.2831853+.50;
 vec3 dusk=textureLod(cloudPhoto,vec2(fract(duskAngle+.033),5./6.+(elevation*.83+.061)/6.),.65).rgb;
 float toward=clamp(dot(v.xz,sun.xz)/max(.001,length(sun.xz)), -1.,1.);
 float duskWeight=smoothstep(.07,.65,gold)*(1.-.84*cover)*(.24+.67*smoothstep(-.62,.94,toward));
 vec3 twilight=mix(vec3(.55,.52,.64),vec3(.24,.34,.51),smoothstep(.015,.72,h));
 dusk=mix(twilight*(.68+.60*dot(dusk,vec3(.28,.61,.11))),dusk,smoothstep(-.64,.65,toward));
 sky=mix(sky,dusk,duskWeight);
 float horizon=(1.-smoothstep(0.,.047,h))*(.43-.17*gold);
 vec3 base=mix(sky,horizonColor(v),horizon);
 base+=vec3(1.,.84,.63)*smoothstep(.99990,.99998,mu)*(1.-cover)*(.12+.63*gold)*sunDiscVisibility;
 if(daylight<.999){
   float night=1.-daylight;
   vec3 dark=mix(vec3(.059,.082,.117),vec3(.010,.019,.042),smoothstep(.015,.76,h));
   dark+=.021*photo;
   dark+=starPoints(v)*vec3(.65,.76,.94)*night*night*(1.-cover)*smoothstep(.018,.19,h);
   base=mix(dark,base,daylight);
 }
 if(curtain>.001){
   float ign=auroraSteps>4?fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))):.5;
   base=1.-(1.-base)*exp(-1.25*curtain*auroraSky(v,ign));
 }
 float bank=(1.-smoothstep(.0,.37,h))*smoothstep(.0002,.0025,mist);
 base=mix(base,horizonColor(v),bank*.94);
 return clamp(base,0.,1.);
}
vec3 skyColor(vec3 v){return skyColor(v,1.);}
vec3 haze(vec3 color,vec3 v,float dist,float alt){
 float eyeH=max(0.,cameraPosition.y),landH=max(0.,alt);
 // 低空水汽沿实际视线积分。山坡升到雾顶以后，仅剩稀薄而偏蓝的高空散射。
 float dz=(landH-eyeH)*.0027, start=exp(-eyeH*.0027), end=exp(-landH*.0027);
 float lowAir=abs(dz)<.016?.5*(start+end):(start-end)/dz;
 float molecular=dist*.000044/(1.+.00032*(eyeH+landH));
 float aerosol=dist*(.5*mist+max(0.,mist-.000042))*(.23+1.24*lowAir);
 molecular*=.50+.50*smoothstep(18.,160.,dist);
 vec3 tau=molecular*vec3(.70,.97,1.34)+vec3(aerosol);
 vec3 transmit=exp(-tau);airTransmit=transmit;
 vec3 horizon=horizonColor(v);
 float forward=pow(max(0.,dot(v,sun)),4.);
 float clearSky=(1.-smoothstep(.50,.97,cloud))*(1.-gold*.86);
 vec3 air=horizon*mix(vec3(1.),vec3(.86,.95,1.045),clearSky*(1.-forward));
 // 厚雨雾的入射光只取天空的大范围色调，保留前方山体，不把天空的云纹贴到岩面上。
 if(mist>.00018 && transmit.g<.82 && sand<.95){
   if(transmit.g>.045){
     float az=(atan(v.z,v.x)-atan(sun.z,sun.x))/6.2831853+.5;
     float height=clamp(.16+.40*max(0.,v.y),.16,.65);
     float lod=max(1.,log2(float(textureSize(cloudPhoto,0).x)/22.));
     vec3 deck=textureLod(cloudPhoto,vec2(az+windTravel*.000008,(4.+height)/6.),lod).rgb*(1.-.14*rain);
     float bank=(1.-smoothstep(.0,.37,max(0.,v.y)))*smoothstep(.0002,.0025,mist);
     float amount=smoothstep(.18,.65,1.-transmit.g)*smoothstep(.00018,.00056,mist)*daylight*(1.-sand);
     air=mix(air,deck,amount*(.83-.78*bank));
   }
   // 山体几乎完全消失时，与同一条视线的天空汇合，远脊不会留下较亮的纸边。
   if(transmit.g<.17)air=mix(air,skyColor(v),(1.-smoothstep(.045,.17,transmit.g))*(1.-sand));
 }
 vec3 seen=mix(air,color,transmit);
 if(detailLevel>.5&&headK.x>.002&&(mist>.0004||flakes>.05))seen+=lampShaft(v,dist,min(1.,mist*300.+flakes*.55));
 return seen;
}
vec3 illuminate(vec3 col,float diffuse,float visibility){
 vec3 sky=mix(vec3(.42,.48,.57),vec3(.68,.72,.76),cloud);
 vec3 direct=mix(vec3(1.02,.98,.86),vec3(1.23,.87,.53),gold);
 float beam=.79*(1.-.34*smoothstep(.33,.84,cloud)-.52*smoothstep(.84,.98,cloud));
 return col*(daylight*(sky+direct*visibility*beam*diffuse)+(vec3(.074,.095,.142)+vec3(.20,.245,.315)*moon.w*moonDiffuse*visibility)*(1.-daylight)+curtain*vec3(.040,.115,.072));
}
`;
export const shadowGLSL = `
uniform sampler2D shadowDepth,townShadow;uniform mat4 lightMatrix,townProjection;uniform float nearShadow,townShadowReady;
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
 return mix(.32,1.,mix(mix(a,b,sub.x),mix(c,d,sub.x),sub.y));
}
float castVisibility(vec3 pos){
 float close=closeVisibility(pos);
 if(townShadowReady<.5)return close;
 vec3 uv=(townProjection*vec4(pos,1.)).xyz*.5+.5;
 if(any(lessThan(uv,vec3(.001)))||any(greaterThan(uv,vec3(.999))))return close;
 vec2 p=uv.xy*vec2(textureSize(townShadow,0))-.5;
 ivec2 k=ivec2(floor(p));vec2 f=fract(p);float z=uv.z-.00034;
 float near=mix(step(z,texelFetch(townShadow,k,0).r),step(z,texelFetch(townShadow,k+ivec2(1,0),0).r),f.x);
 float far=mix(step(z,texelFetch(townShadow,k+ivec2(0,1),0).r),step(z,texelFetch(townShadow,k+1,0).r),f.x);
 return min(close,mix(.17,1.,mix(near,far,f.y)));
}`;


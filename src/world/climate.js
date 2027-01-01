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
  rain: [0.95, 0.84, 0.00043, 0.53, 0, 0],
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
    // 0–4 晴空，5–6 云底和云顶，7 风程。
    skyK: scalar(Array.from({ length: 8 }, () => new T.Vector3())),
    skyPhase: scalar(new T.Vector2()),
    discTint: scalar(new T.Vector3()),
    beamTint: scalar(new T.Vector3(1, 1, 1)),
    fillTint: scalar(new T.Vector3(1, 1, 1)),
    groundMist: scalar(0),
    grazingLight: scalar(0),
    airBack: scalar(new T.Vector3()),
    airSun: scalar(new T.Vector3()),
    directTint: scalar(new T.Vector3()),
    ambientTint: scalar(new T.Vector3()),
  };
  const entry = new Float64Array(24), high = new Float64Array(24);
  const smooth = T.MathUtils.smoothstep, mix = T.MathUtils.lerp;
  let lastHeight;
  function tints(cover, clear, amber) {
    const y = sun.y, k = u.skyK.value;
    if (lastHeight !== y) {
      skyLight(y, entry);
      u.skyPhase.value.set(smooth(y, .005, .06) * (1 - smooth(y, .21, .45)), smooth(y, .40, .69));
      // 云顶比地面晚离开阳光，落日后仍留一道亮边。
      skyLight(y + .025, high);
      lastHeight = y;
    }
    const ice = u.winter.value, late = 1 - smooth(y, .02, .32);
    const dusk = 1 - smooth(y, -.06, .035), twilight = 1 - smooth(y, -.05, .09);
    const blueDay = clear * (1 - smooth(amber, .1, .96));
    const gold = late * (1 - .75 * ice);
    // 以侧向天空为测光基准。把肩部与白平衡烘进五个方向的显示色，片元只做插值。
    const exposure = 6.6 * (.034 / Math.max(.001, entry[7])) ** .68;
    for (let i = 0; i < 5; i++) {
      const horizon = i < 2, forward = i % 2;
      const rgb = k[i].fromArray(entry, 3 * i);
      const l = .21 * rgb.x + .72 * rgb.y + .07 * rgb.z;
      const chroma = horizon ? .39 + .29 * forward * gold : .57;
      const scale = exposure * (horizon ? 1 : 1.22);
      const map = c => Math.sqrt(1 - Math.exp(-scale * mix(l, c, chroma)));
      rgb.set(map(rgb.x), map(rgb.y), map(rgb.z));
      // 白天用偏暖的近地霾过渡到蓝灰天空，保留低太阳时散射表的暖色。
      if (horizon) {
        rgb.x += (.027 + .085 * gold) * (1 - dusk);
        rgb.y += .045 * ice + .060 * twilight;
        rgb.z += .10 * ice + .08 * twilight;
        rgb.lerp(greySky, .62 * ice);
        rgb.x += clear * (-.081 + amber * (.279 + .05 * forward));
        rgb.y += clear * (-.074 + .116 * amber);
        rgb.z += clear * (-.048 - amber * (.056 + .08 * forward));
        rgb.x += .165 * blueDay;
        rgb.y += .108 * blueDay;
        rgb.z += .015 * blueDay;
      } else {
        rgb.x *= .95 - .24 * twilight;
        rgb.x -= (i === 4 ? .105 : .222) * clear;
        rgb.y -= (i === 4 ? .092 : .189 - .099 * amber) * clear;
        rgb.z += .11 * twilight - (i === 4 ? .014 : .091 - .044 * amber) * clear;
        rgb.x += (.038 + .126 * ice) * blueDay;
        rgb.y += (.087 + .122 * ice) * blueDay;
        rgb.z += (.042 + .16 * ice) * blueDay;
      }
      rgb.lerp(i < 2 ? greySky : greyTop, cover * (1 - .58 * dusk));
    }
    const shade = .235 - .037 * twilight + .047 * cover * (1 - twilight);
    k[5].set(shade * .90, shade, shade * (1.24 - .075 * cover));
    const strength = (.755 - .066 * cover - .165 * u.rain.value) * (1 - .51 * twilight);
    k[6].set(strength * (1.07 + .18 * gold * (1 - dusk)), strength, strength * (.91 + .070 * cover - .16 * gold + .29 * twilight));
    k[5].lerp(cloudBase, clear);
    k[6].lerp(cloudLight, clear).lerp(cloudGold, amber * clear);
    const twilightCloud = dusk * smooth(y, -.10, -.03) * (1 - cover);
    k[5].lerp(dayBase, blueDay).addScaledVector(greyTop, .43 * twilightCloud);
    k[6].lerp(dayCloud, blueDay).multiplyScalar(1 - .76 * twilightCloud);
    const flux = .21 * high[18] + .72 * high[19] + .07 * high[20];
    u.discTint.value.fromArray(high, 18).multiplyScalar(smooth(y, -.009, .004) / Math.max(.09, flux));
    // 白天放大云场，减弱远处小片积云的重复感。投影缩放合入原有旋转矩阵。
    const phase = u.windTravel.value * .00015 - .47 - .27 * blueDay;
    const span = 1 - .26 * blueDay;
    k[7].set(span * Math.cos(phase), span * Math.sin(phase), smooth(y, -.005, .043) - .24 * blueDay + .66 * twilightCloud);
    const beam = u.beamTint.value;
    beam.fromArray(high, 18).multiplyScalar(1 / Math.max(.19, flux));
    beam.lerp(whiteLight, .42 + .38 * ice).multiplyScalar(1 - .32 * ice);
    // 日光沿光程变暖。雪面保留蓝色天光，只在直射上补偿低太阳。
    beam.lerp(noonLight, clear).lerp(eveningLight, clear * (1 - smooth(y, .39, .72)) * (1 - ice));
    beam.lerp(snowLight, clear * ice);
    const f = u.fillTint.value.fromArray(entry, 21);
    f.lerp(whiteLight, .75).multiplyScalar(.49 + .07 * late);
    f.lerp(blueHour, twilight * (1 - ice));
    f.lerp(greyFill, cover).lerp(clearFill, clear);
  }
  const dayBase = new T.Vector3(.29, .335, .39), dayCloud = new T.Vector3(.82, .757, .644);
  const cloudBase = new T.Vector3(.29, .333, .428), cloudLight = new T.Vector3(1.20, 1.09, .93);
  const cloudGold = new T.Vector3(.97, .733, .48);
  const noonLight = new T.Vector3(1.10, 1, .87), eveningLight = new T.Vector3(1.60, .90, .36);
  const snowLight = new T.Vector3(1.72, 1.13, .44), clearFill = new T.Vector3(.405, .47, .592);
  const blueHour = new T.Vector3(.49, .57, .69);
  const whiteLight = new T.Vector3(1.045, 1, .945), greyFill = new T.Vector3(.655, .70, .77);
  const greySky = new T.Vector3(.735, .765, .798), greyTop = new T.Vector3(.37, .425, .49);
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const nightFill = new T.Vector3(.115,.145,.19), auroraFill = new T.Vector3(.023,.111,.078);
  const coolAir = new T.Vector3(.43,.55,.72), warmAir = new T.Vector3(1,.77,.55);
  const dawnLight = new T.Vector3(1.99, 1.03, .29);
  const dayBeam = new T.Vector3(1.39, 1, .55);
  const lastLight = new T.Vector3(.815, .53, .47);
  const nightAir = new T.Vector3(.063,.088,.121);
  const keyDir = u.keyDir.value;
  let snowStock = 0;
  function lighting() {
    // 秋季取十月下旬，冰湖傍晚处在日落后的民用暮光。
    const lat = (64 * Math.PI) / 180,
      decl = ((season === 'summer' ? 23.44 : season === 'winter' ? -23.44 : season === 'autumn' ? -12.5 : 0) * Math.PI) / 180;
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
    const lat = (64 * Math.PI) / 180, day = T.MathUtils.smoothstep(sun.y, -.165, .035);
    // 满月与太阳相对：冬夜高、夏夜低。
    const md = -decl * .86, ma = a + Math.PI;
    const my = Math.sin(lat) * Math.sin(md) + Math.cos(lat) * Math.cos(md) * Math.cos(ma);
    const m = keyDir.set(-Math.cos(md) * Math.sin(ma), my, -(Math.cos(lat) * Math.sin(md) - Math.sin(lat) * Math.cos(md) * Math.cos(ma))).normalize();
    u.moon.value.set(m.x, m.y, m.z, T.MathUtils.smoothstep(-sun.y, .10, .20) * T.MathUtils.smoothstep(m.y, -.02, .16) * (1 - .82 * T.MathUtils.smoothstep(u.cloud.value, .45, .95)));
    if (sun.y > -.10) keyDir.copy(sun);
    const warm = (1 - T.MathUtils.smoothstep(sun.y, 0.015, 0.33)) * day * (1 - 0.73 * u.cloud.value);
    u.daylight.value = day;
    const clear = (1 - smooth(u.cloud.value, .33, .84)) * smooth(sun.y, -.005, .043);
    const dawn = u.winter.value * (1 - smooth(hour, 10, 12.7));
    const amber = (1 - smooth(sun.y, .18, .73)) * (1 - u.winter.value + dawn);
    const grazing = clear * amber;
    const highSun = clear * smooth(sun.y, .48, .70);
    // 把低太阳下的近地雾分一些给远山，拉开前后山脊。
    u.mist.value = values[2] + .000053 * highSun + .000046 * grazing;
    u.gold.value = Math.max(warm, grazing);
    u.grazingLight.value = grazing;
    u.curtain.value = u.winter.value * (1 - T.MathUtils.smoothstep(sun.y, -.20, -.10)) * (1 - T.MathUtils.smoothstep(u.cloud.value, 0.38, 0.77));
    const overcast = T.MathUtils.smoothstep(u.cloud.value, .36, .97);
    tints(smooth(u.cloud.value, .30, .95), clear, amber);
    const b = u.beamTint.value, f = u.fillTint.value;
    b.lerp(dawnLight, dawn * clear);
    light.color.setRGB(b.x, b.y, b.z);
    const cloud = u.cloud.value;
    const direct = 1 - .65 * T.MathUtils.smoothstep(cloud, .33, .84) - .24 * T.MathUtils.smoothstep(cloud, .84, .98);
    // 高处的云还受光，地面的直射已经消退；切换日月阴影方向时主光强度为零。
    const disc = T.MathUtils.smoothstep(sun.y, -.016, .016);
    b.multiplyScalar(disc);
    light.intensity = (2.90 + 1.39 * clear) * day * direct * disc + .30 * u.moon.value.w;
    if (sun.y <= -.10) light.color.setRGB(.60, .77, 1);
    // 无风的清晨和傍晚，低地贴着一层三四十米厚的薄雾；雨停不下来时谷底也有一点。
    const still = 1 - T.MathUtils.smoothstep(u.wind.value, .24, .50);
    u.groundMist.value = day * ((.00092 - .00045 * grazing) * still * (1 - smooth(sun.y, .05, .36)) + .000125 * overcast);
    // Three 的灯色是线性的，地形与道路的漫射乘在显示色上。
    const tint = u.directTint.value.copy(b);
    tint.lerp(whiteLight, .45 * clear * disc).multiplyScalar(day * direct * (.98 - .32 * clear + .27 * grazing));
    // 太阳降低时，暖色由掠射光接管，避免两段直射叠加。
    tint.addScaledVector(dayBeam, .27 * highSun * highSun);
    tint.multiplyScalar(1 + grazing * (.12 + .40 * (1 - smooth(sun.y, .06, .21))));
    // 民用暮光期地面仍接收半球漫射光，直射光照常随日落消失。
    const afterglow = .48 * (1 - disc) * smooth(sun.y, -.105, -.026) * (1 - overcast) * (1 - u.winter.value);
    u.ambientTint.value.copy(f).multiplyScalar(day * (1 - .36 * clear - .04 * grazing + .145 * highSun + afterglow)).addScaledVector(nightFill, 1 - day).addScaledVector(auroraFill, u.curtain.value);
    // 太阳贴近地平线时，背阴草坡仍接收整片亮天光。
    u.ambientTint.value.multiplyScalar(1 + .31 * grazing * (1 - smooth(sun.y, .06, .20)));
    const back = u.airBack.value.copy(u.skyK.value[0]).lerp(coolAir, .60 * (1 - overcast));
    const front = u.airSun.value.copy(u.skyK.value[1]).lerp(warmAir, .37 * warm);
    back.lerp(coolAir, .45 * highSun + .21 * overcast).lerp(lastLight, afterglow);
    front.lerp(warmAir, .39 * highSun);
    front.multiplyScalar(1 + .28 * clear * u.rain.value);
    back.lerp(coolAir, .32 * grazing);
    back.lerp(nightAir, 1 - day);
    front.lerp(nightAir, 1 - day).sub(back);
    const l = .2126 * f.x + .7152 * f.y + .0722 * f.z;
    ambient.color.setRGB(.77 * f.x / l, .77 * f.y / l, .77 * f.z / l);
    ambient.groundColor.setRGB(.265 + .38 * u.winter.value, .24 + .41 * u.winter.value, .20 + .48 * u.winter.value);
    ambient.intensity = .126 + day * (.88 + .36 * overcast - .735 * clear + .095 * highSun) + .06 * u.moon.value.w + .05 * u.curtain.value;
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
    // 雨后云缝先打开。路温仍按原有的云量变化计算，避免影响抓地。
    const gap = target === weather.clear && values[1] > .02 ? 1 - (1 - k) ** 4 : k;
    u.cloud.value += (target[0] - u.cloud.value) * gap;
    for (let i = 0; i < values.length; i++) values[i] += (target[i] - values[i]) * k;
    snowStock += (Math.max(season === 'winter' ? .5 : 0, values[5]) - snowStock) * (k === 1 ? values[5] : Math.min(1, k * .2));
    u.roadWx.value.set({ summer: 10, autumn: 4, winter: -4, spring: 3 }[season] + 4.5 * values[1] + 1.5 * values[0], snowStock, Math.max(u.wetness.value, .08), Math.max(0, values[3] - .4) * u.winter.value);
    [, u.rain.value, u.mist.value, u.wind.value, u.sand.value, u.flakes.value] = values;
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
        cloud: u.cloud.value,
        wet: u.wetness.value,
        values: values.slice(),
      };
      return () => {
        ({ override, zone, cellX, cellY } = before);
        setSeason(before.season);
        values.splice(0, values.length, ...before.values);
        u.cloud.value = before.cloud;
        apply(0);
        u.wetness.value = before.wet;
        setTime(before.hour);
      };
    },
    read: () => ({ hour, season, weather: override || zone.sky, region: zone.name }),
  };
}

// 六个球极投影共用一个 R8 采样器。前两排是积云、层积云的厚度和亮度，末排是卷云和雨层云。
export const skyPhotoGLSL = `
float skyBlur=0.;
#ifdef SKY_DOME
float skyPixel=0.;
uniform vec3 cloudBlend;
uniform vec2 skyPhase;
#else
// 独立反射材质只传太阳方向，和主天空使用相同的低太阳散射、高太阳滚降。
#define skyPhase vec2(smoothstep(.005,.06,sun.y)*(1.-smoothstep(.21,.45,sun.y)),smoothstep(.40,.69,sun.y))
#endif
uniform vec3 skyK[8];
vec3 clearSky(float h,float mu){
 float facing=smoothstep(-.55,.97,mu);
 vec3 edge=mix(skyK[0],skyK[1],facing);
 vec3 middle=mix(skyK[2],skyK[3],facing);
 // 低太阳时暖色向上延伸，和蓝天之间留出更宽的过渡带。
 float sunset=skyPhase.x;
 float rim=1./(1.+(6.2-2.6*sunset)*h);
 vec3 sky=mix(mix(middle,edge,rim*rim),skyK[4],smoothstep(.20,.98,h));
 // 低空的金色和高处蓝光之间留一道宽的玫瑰色散射带。
 sky+=vec3(.36,.004,.115)*(rim*(1.-rim)*sunset*(1.-cloud));
 // 背日侧的反暮光在地影上缘，日落后逐渐抬升，最后淹没在蓝调里。
 if(sun.y<.035 && sun.y>-.095){
   float twilight=(1.-smoothstep(-.012,.035,sun.y))*smoothstep(-.095,-.034,sun.y);
   float belt=h-(.078-.90*sun.y);
   float red=exp2(-175.*belt*belt)*smoothstep(.01,.12,h);
   sky+=(vec3(.018,.067,.10)+vec3(.38,.155,.052)*red)
       *twilight*smoothstep(.01,.76,-mu)*(1.-smoothstep(.38,.88,cloud));
 }
 return sky;
}
float cloudTap(vec2 uv,vec2 tile){
 return textureLod(cloudPhoto,(uv+tile)*vec2(.5,.33333333),skyBlur).r;
}
vec4 cloudVeil(vec3 v,float mu){
 float h=max(0.,v.y);
 vec3 flow=skyK[7];
 float broken=smoothstep(.37,.81,cloud),heavy=smoothstep(.66,.94,cloud);
 vec2 p=v.xz/(1.+h);
 vec2 uv=.5+.46*(mat2(flow.x,-flow.y,flow.y,flow.x)*p);
#ifdef SKY_DOME
 float width=float(textureSize(cloudPhoto,0).x);
 skyBlur=max(cloudBlend.x,log2(max(1.,width*.23*skyPixel/(1.+h))));
#else
 skyBlur=min(skyBlur,max(0.,log2(float(textureSize(cloudPhoto,0).x)/64.)));
#endif
 float a=0.,s=0.;
 if(heavy<1.){
   if(broken<1.){
     a=cloudTap(uv,vec2(0.));
     // 去掉实拍云隙里的薄雾底色，暮光时留住较薄的云层。
     a*=a;
     a=mix(a,a*a,flow.z);
     s=cloudTap(uv,vec2(1.,0.));
     vec2 high=.5+.40*p-vec2(.075,.034)*h*flow.y;
     float cirrus=cloudTap(high,vec2(0.,2.));
     float veil=(1.-a)*mix(.065+.40*cirrus,.31*cirrus*cirrus,flow.z);
     s=mix(s,.27+.43*cirrus,veil/max(.001,a+veil));
     a+=veil;
   }
   if(broken>0.){
     vec2 bank=.5+.46*p-vec2(.11,.05)*h*flow.y;
     float density=cloudTap(bank,vec2(0.,1.));
     float lightness=cloudTap(bank,vec2(1.,1.));
     a=mix(a,density,broken);
     s=mix(s,lightness,broken);
   }
 }
 if(heavy>0.){
   float deck=cloudTap(uv,vec2(1.,2.));
   deck=clamp(.48+(deck-.48)*1.32,0.,1.);
   a=mix(a,1.,heavy);
   s=mix(s,deck,heavy);
 }
 float glow=1./(1.+16.*max(0.,1.-mu));
 float silver=glow*(.09+.29*s);
 float contrast=mix(.60+.51*s,.39+1.01*s,flow.z*(1.-broken));
 // 在叠加日轮以前压缩朝阳云顶的峰值，保留亮部的颜色差异。
 float energy=s*contrast+silver;
 if(skyPhase.y>0.){
   float excess=max(0.,energy-.55);
   energy-=skyPhase.y*smoothstep(.12,.78,mu)*excess*excess/(.338+excess);
 }
 vec3 lit=skyK[5]+skyK[6]*energy;
 return vec4(lit,a);
}
vec3 skyPhoto(vec3 v,float drift){
 float h=max(0.,v.y),mu=dot(v,sun);
 vec4 veil=cloudVeil(v,mu);
 return mix(clearSky(h,mu),veil.rgb,veil.a*h/(h+.033));
}
`;

export const cloudOcclusionGLSL = `
// 让云影成片掠过山坡，风程仍与天气和风向共用。
vec2 weatherUV(vec2 meters){
 // surfaceWind 使用 Three 的东、南轴，云影使用地图的东、北轴。
 return mat2(.87,.49,-.49,.87)*(meters-vec2(1.46,-.656)*windTravel)*.00025+vec2(.67,.36);
}
float cloudShade(vec2 xy){
 if(movingClouds<.5)return 1.;
 vec2 layer=xy-vec2(500000.,400000.)+vec2(sun.x,-sun.z)*(420./max(.30,sun.y));
 float cover=smoothstep(.33,.88,cloud);
 // 晴天薄云先投下较宽的半影，最厚处仍有一部分直射光透过。
 float mass=textureLod(field,weatherUV(layer),2.7).r;
 float opacity=smoothstep(.316-.016*cover,.572+.068*cover,mass);
 return 1.-opacity*(.57+.23*cover);
}`;

export const airPathGLSL = `
vec3 airTint(vec3 v,vec3 direction,float dust){
 float forward=.5+.5*dot(v,direction);
 vec3 air=airBack+airSun*(forward*forward);
 return mix(air,vec3(.54,.47,.37),dust*.85);
}
float airPath(float dist,float alt,float density,float cover){
 // 密度按 1/(1+h/H)² 下降，沿直线的均值恰好是两端分母乘积的倒数。
 float eye=max(0.,cameraPosition.y),land=max(0.,alt);
 float valley=groundMist/((1.+.023*eye)*(1.+.023*land));
 float aerosol=density*(.36+.64/((1.+.0016*eye)*(1.+.0016*land)));
 float ceiling=smoothstep(.37,.81,cover)*smoothstep(160.,920.,land)*smoothstep(350.,3800.,dist);
 // 高处的散射主要来自山腰云层，长距离仰视时减少重复计算的均匀雾。
 aerosol*=1.-.67*smoothstep(.43,.81,cover)*(1.-smoothstep(.0001,.00032,density))*smoothstep(160.,650.,land);
 float tau=dist*(aerosol+.000027)+min(dist,1500.)*valley+ceiling*.14;
 return exp2(-1.442695*tau);
}`;

export const airGLSL = outputGLSL + lampGLSL + `
vec3 airTransmit=vec3(1.);
uniform sampler2D field,cloudPhoto;uniform vec2 cloudObserver;uniform float windTravel;
uniform float seconds,cloud,rain,mist,wind,sand,flakes,winter,autumn,daylight,gold,curtain,detailLevel,wetness,movingClouds;
uniform vec3 sun,discTint,beamTint,fillTint,ambientTint,directTint,airBack,airSun;uniform float groundMist,grazingLight;
${skyPhotoGLSL}
${cloudOcclusionGLSL}
${airPathGLSL}
// 贴着地平线的空气色：雾、远山、水面反光和天边用同一个值。
vec3 horizonColor(vec3 v){
 return airTint(v,sun,sand*daylight);
}
float starPoints(vec3 v){
 vec2 grid=v.xz/(abs(v.x)+abs(v.y)+abs(v.z))*184.;
 vec2 cell=floor(grid);
 vec3 seed=fract(cell.xyx*vec3(.1031,.1030,.0973));
 seed+=dot(seed,seed.yzx+33.33);
 vec3 random=fract((seed.xxy+seed.yzz)*seed.zyx);
 vec2 delta=fract(grid)-(.14+.72*random.xy);
 float px=clamp(max(length(dFdx(grid)),length(dFdy(grid))),.025,1.);
 float area=.053+.061*random.x;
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
 float height=v.y-(.076+.077*north+.21*(fold.x-.5)+.030*(fold.y-.5));
 float arc=smoothstep(-.019,.025,height)*exp(-max(0.,height)*13.);
 vec3 ribbon=mix(vec3(.10,.89,.47),vec3(.48,.24,.74),smoothstep(.04,.19,height));
 return (sum*(5.2/n)/(v.y+.40)+.61*north*arc*ray*ribbon)*smoothstep(.015,.085,v.y);
}
vec3 skyColor(vec3 v,float sunDiscVisibility){
 float h=max(.001,v.y),mu=clamp(dot(v,sun),-1.,1.),cover=smoothstep(.37,.81,cloud);
 vec4 veil=cloudVeil(v,mu);
 float depth=h/(h+mix(.022,.012,cover));
 vec3 base=mix(clearSky(h,mu),veil.rgb,veil.a*depth);
 float disc=smoothstep(.999915,.999946,mu);
 float halo=1./(1.+(110.+560.*skyPhase.y)*(1.-mu));
 float transmission=1.-veil.a*(.48+.52*cover);
 base+=discTint*sunDiscVisibility*transmission*(disc*1.8+.31*halo);
 if(sand>0.)base=mix(base,vec3(.62,.55,.44)*(.72+.45*dot(base,vec3(.3,.6,.1))),sand*(.45+.40*exp(-4.*h)));
 if(daylight<.999){
   float night=1.-daylight;
   vec3 dark=mix(vec3(.059,.082,.117),vec3(.010,.019,.042),smoothstep(.015,.76,h));
   dark+=.03*base;
   dark=mix(dark,vec3(.055,.069,.090)*(.6+.8*veil.g),veil.a*.55);
   dark+=starPoints(v)*vec3(1.10,1.24,1.50)*night*night*(1.-cover)*(1.-veil.a)*smoothstep(.018,.19,h);
   // 月面和海上月光共用一个方向。云盖和地形遮住月面，薄云仍能散射月晕。
   float angle=max(0.,1.-dot(v,moon.xyz));
   float disk=(1.-smoothstep(.000005,.000018,angle))*sunDiscVisibility*(1.-veil.a);
   float halo=(.065/(1.+75.*angle)+.16/(1.+2400.*angle))*(1.-.72*veil.a);
   dark+=vec3(.83,.91,1.)*moon.w*(.90*disk+halo)*smoothstep(.0,.035,h);
   base=mix(dark,base,daylight);
 }
 if(curtain>.001)base=1.-(1.-base)*exp(-1.84*curtain*(1.-.55*veil.a)*auroraSky(v,.5));
 // 人在雾里，头顶也隔着一层，云缝不会透出干净的蓝。
 if(mist>.0002){
   float bank=mix(1.-smoothstep(.0,.37,h),1.,.72*smoothstep(.001,.0035,mist))*smoothstep(.0002,.0025,mist);
   base=mix(base,horizonColor(v),bank*.94);
 }
 return clamp(base,0.,1.);
}
vec3 skyColor(vec3 v){return skyColor(v,1.);}
// 山腰的碎云随风掠过。大团决定云底起伏，细絮沿山坡断续，远处仍以整段空气消光为主。
float slopeCloud(vec2 point,float alt,float dist){
 float amount=smoothstep(.42,.83,cloud)*smoothstep(450.,2750.,dist)*smoothstep(120.,360.,alt);
 if(amount<.002)return 1.;
 vec2 uv=weatherUV(point-vec2(500000.,400000.));
 vec4 mass=textureLod(field,uv,1.6);
 float wisp=textureLod(field,uv*3.7+alt*vec2(.00061,-.0015),1.3).r;
 float depth=alt-495.+390.*(mass.r-.5)+142.*(wisp-.5)+65.*(mass.a-.5);
 float strand=1.-smoothstep(0.,260.,abs(depth));
 float cover=smoothstep(.25,.77,.73*mass.r+.46*wisp);
 return 1.-amount*cover*(.21*strand+.055*smoothstep(-180.,330.,depth));
}
vec3 haze(vec3 color,vec3 v,float dist,float alt,float throughCloud){
 float t=airPath(dist,alt,mist,cloud)*throughCloud;
 // 分子散射在蓝通道里衰减更快，雾浓时三个通道都收敛到天边。
 float shift=min(1.-t,t*min(.31,dist*.000017));
 airTransmit=vec3(t+shift,t,t-shift);
 vec3 air=horizonColor(v);
 // 雪地以蓝色天光区分阴面，直射最强的雪脊保留暖白。
 if(winter>0.){
   float shade=1.-smoothstep(.79,.947,color.g);
   vec3 snow=mix(vec3(1.035,1.,.965),vec3(.64,.74,.865),shade);
   color*=mix(vec3(1.),mix(snow,vec3(.84),smoothstep(.33,.84,cloud)),winter*daylight);
 }
 vec3 seen=sqrt(mix(air*air,color*color,airTransmit));
 if(detailLevel>.5&&headK.x>.002&&(mist>.0004||flakes>.05)){
  // 浓雾和风雪的回散趋于饱和，给标线和雪辙留出反差。
  vec3 shaft=lampShaft(v,dist,min(1.,mist*300.+flakes*.55))*(1.-.86*daylight);
  seen+=shaft*(1.-min(seen,vec3(1.)))/(1.+3.15*shaft.r);
 }
 return seen;
}
vec3 haze(vec3 color,vec3 v,float dist,float alt){return haze(color,v,dist,alt,1.);}
vec3 illuminate(vec3 col,float diffuse,float visibility){
 // 低太阳沿粗糙表面掠过，平缓处也能接光，正对太阳的陡坡不重复增亮。
 diffuse=mix(diffuse,min(3.15*diffuse,.31+.84*diffuse),grazingLight);
 vec3 light=ambientTint+directTint*(visibility*diffuse);
 return col*(light+vec3(.20,.245,.315)*(moon.w*moonDiffuse*visibility));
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


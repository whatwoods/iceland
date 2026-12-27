import * as T from 'three';
import { localFords } from './objects.js';
import { wakeContact } from './wake-contact.js';

export function fordUniforms(ground) {
  const u = {
    wakeStrength: { value: 0 },
    fordCenter: { value: new T.Vector2(1e6, 1e6) },
    fordAxis: { value: new T.Vector2() },
    fordWake: { value: new T.Vector4() },
    wakeHull: { value: new T.Vector2() },
  };
  const hull = {};
  let gx,
    gy,
    point = null;
  return {
    u,
    update(car, ox, oy) {
      const cx = Math.floor(car.x / 64),
        cy = Math.floor(car.y / 64);
      if (cx !== gx || cy !== gy) {
        gx = cx;
        gy = cy;
        point = null;
        let nearest = 220;
        for (const p of localFords(car.x, car.y, 240)) {
          const d = Math.hypot(car.x - p[0], car.y - p[1]);
          if (d > nearest) continue;
          const q = ground.roads.nearest(...p, 12);
          if (!q || q.s.edge.attr[4]) continue;
          const { s } = q;
          nearest = d;
          point = p;
          u.fordAxis.value.set(s.dy / s.len, s.dx / s.len);
        }
      }
      if (point) u.fordCenter.value.set(point[0] - ox, oy - point[1]);
      else u.fordCenter.value.set(1e6, 1e6);
      u.wakeStrength.value = wakeContact(car, hull);
      if (u.wakeStrength.value > 0) {
        u.fordWake.value.set(car.x - ox, oy - car.y, hull.ux, -hull.uy);
        u.wakeHull.value.set(hull.half, hull.lead);
      }
    },
  };
}
// 植被也要按同一条河岸避开水面，单独导出。
export const fordShapeGLSL = `
// 河岸弯弯曲曲、宽窄不一；过路处中线仍穿过涉水点。返回 (离中泓的距离, 半宽)。
vec2 fordShape(float stream,float crossing){
 float middle=5.2*sin(stream*.082)+2.1*sin(stream*.21);
 vec4 ragged=textureLod(field,vec2(stream*.021,.37),0.),nick=textureLod(field,vec2(stream,crossing)*.11,0.);
 float half_=3.7+1.5*sin(stream*.12+2.1)+(ragged.a-.5)*2.6;
 return vec2(abs(crossing-middle)+(nick.a-.5)*1.3,max(1.8,half_));
}
`;
export const fordGLSL = `
uniform highp sampler2DArray photoGround;
uniform float wakeStrength;uniform vec2 fordCenter,fordAxis,wakeHull;uniform vec4 fordWake;
${fordShapeGLSL}
// 一层卵石：返回 (盖住的比例, 明暗, 石色)。
vec3 fordCobble(vec2 at,float size,float aa){
 vec2 cell=floor(at/size);
 vec4 h=textureLod(field,(mod(cell,256.)+.5)/256.,0.),k=textureLod(field,(mod(cell.yx+vec2(91.,37.),256.)+.5)/256.,0.);
 vec2 rel=fract(at/size)-.5-(vec2(h.b,k.b)-.5)*.45;
 float turn=6.28*h.b+k.b*3.;
 rel=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*rel*vec2(.85,1.2);
 float radius=.17+.27*fract(h.b*7.31);
 // 轮廓有棱有角，不是一个个圆泡。
 float d=length(rel)*(1.+.62*(textureLod(field,at/size*.19,0.).a-.5)+.30*(textureLod(field,at/size*.53+.4,0.).r-.5));
 float in_=1.-smoothstep(radius-aa/size,radius+aa/size,d);
 float dome=.80+.24*clamp((radius-d)/radius*3.,0.,1.)+.14*(rel.x+rel.y)/radius;
 return vec3(in_,dome,fract(k.b*13.7));
}
// 迎水轮向两侧推起的弓波、后方逐渐散开的斜浪与两道车辙，返回 (坡度, 白沫)。
vec3 carWake(vec2 at){
 vec2 tail=at-fordWake.xy;
 if(wakeStrength<.01||dot(tail,tail)>484.)return vec3(0.);
 vec2 ahead=fordWake.zw,right=vec2(-ahead.y,ahead.x);
 float back=wakeHull.y-dot(tail,ahead),across=dot(tail,right),side=abs(across);
 float energy=wakeStrength,run=max(back,0.),gap=side-wakeHull.x;
 // 采样跟随车轮，移动世界原点时，破碎的浪尖仍连续。
 vec4 torn=textureLod(field,vec2(across*.41+back*.21,back*.29-across*.25)-seconds*vec2(.31,.42),0.);
 float noise=torn.a-.5,arm=gap-run*(.20+.13*energy)+noise*(.14+.05*run);
 float gone=smoothstep(-.46,.34,back)*(1.-smoothstep(3.,6.+11.*energy,run))*exp(-run*.13);
 vec2 out_=right*sign(across)*.94+ahead*.34;
 float ripple=sin(arm*6.2)*exp(-arm*arm*2.)*gone;
 // 车头的弧线在两肩汇入斜浪，斜率和泡沫都用连续的边沿。
 float span=side/max(.25,wakeHull.x),bow=back+.39+.51*energy-.51*span*span+.24*noise;
 float push=exp(-bow*bow*10.)*(1.-smoothstep(.02,.52,gap));
 vec2 crest=normalize(ahead+right*across*1.2)*push*clamp(-bow*4.,-1.,1.);
 float tires=exp(-gap*gap*15.)*(1.-smoothstep(1.,6.,run));
 float foam=(exp(-arm*arm*11.)*.94+tires*.62)*gone*smoothstep(.27,.61,torn.a+.12*tires)
   +push*smoothstep(.23,.59,torn.r)*.94;
 return energy*vec3(out_*ripple*.48+crest*.56,min(1.,foam));
}
vec3 fordWater(vec3 bed,vec3 pos,vec3 V){
 vec2 rel=pos.xz-fordCenter;
 if(dot(rel,rel)>2704.)return bed;
 float stream=dot(rel,fordAxis),crossing=dot(rel,vec2(-fordAxis.y,fordAxis.x));
 float reach=1.-smoothstep(36.,51.,abs(stream));
 vec2 shape=fordShape(stream,crossing);
 float ad=shape.x,half_=shape.y;
 vec2 course=vec2(stream,crossing);
 vec4 noise=texture2D(field,course*vec2(.031,.058));
 float shingle=(1.-smoothstep(half_+.8,half_+3.6+3.*noise.a,ad))*reach*(1.-.85*winter);
 if(shingle<=0.)return bed;
 float cover=(1.-smoothstep(half_-.4,half_+.32,ad))*reach;
 float aa=clamp(length(fwidth(pos.xz)),.004,.3),fine=1.-smoothstep(.06,.22,aa);
 // 保留三层原有的下游流速。浅水越过砾滩后分流，短波横穿主流。
 vec2 current=course+(noise.ar-.5)*vec2(.65,.32);
 vec4 wave=texture2D(field,current*vec2(.118,.278)+(noise.ra-.5)*.08-vec2(seconds*.107,.004*seconds));
 // 中尺度斜波绕过浅滩，细小毛细波沿另一条方向断开。三层仍向下游流动。
 vec2 crossWave=mat2(.83,.558,-.558,.83)*(current-vec2(seconds*.81,0.));
 vec4 chop=texture2D(field,crossWave*vec2(.29,.39)+wave.ra*.078);
 vec4 crisp=texture2D(field,current.yx*vec2(.84,.69)-vec2(0.,seconds*.38)+chop.ar*.067);
 vec3 wake=carWake(pos.xz);
 vec2 slope=vec2((chop.a-.5)*.42+(crisp.r-.5)*.34*fine,(wave.a-.5)*.40+(chop.r-.5)*.36+(crisp.a-.5)*.34*fine);
 vec2 sideAxis=vec2(-fordAxis.y,fordAxis.x);
 vec2 tilt=fordAxis*slope.x+sideAxis*slope.y+wake.xy;
 vec3 normal=normalize(vec3(-tilt.x,1.,-tilt.y));
 // 河滩和河底：深灰褐的砾石，大小两层卵石。
 vec3 stone=texture(photoGround,vec3(rel*.61+tilt*.35,9.)).rgb;
 float grey=dot(stone,vec3(.3,.55,.15));
 vec3 gravel=vec3(.41,.40,.37)*(.55+1.1*grey);
 vec2 wobble=tilt*.55*cover;
 vec3 small=fordCobble(course+wobble,.34,aa),big=fordCobble(course+wobble+17.3,.92,aa);
 vec3 tone=mix(vec3(.24,.235,.22),vec3(.62,.60,.55),small.z)*(.7+.6*grey);
 gravel=mix(gravel,tone*small.y,small.x*fine);
 tone=mix(vec3(.22,.215,.205),vec3(.58,.565,.52),big.z)*(.75+.5*grey);
 gravel=mix(gravel,tone*big.y,big.x*(.4+.6*fine));
 gravel*=.72+.56*grey*fine+.28*(1.-fine);
 float wetBank=1.-smoothstep(half_,half_+1.1,ad);
 gravel*=1.-.24*wetBank;
 vec3 dry=illuminate(gravel,max(0.,sun.y),1.);
 vec3 result=mix(bed,dry,shingle*.94);
 if(cover<=0.)return result;
 vec3 reflected=reflect(-V,normal);reflected.y=.5*(reflected.y+sqrt(reflected.y*reflected.y+.01));reflected=normalize(reflected);
 float angle=clamp(.35*max(V.y,0.)+.65*dot(V,normal),.03,1.);
 // 起伏的水面平均下来不会像镜子：掠视时压低一截。
 float fresnel=.02+.98*pow(1.-angle,4.2)*(.62+.20*fine);
 float depth=(1.-smoothstep(half_-2.6,half_+.1,ad))*(.055+.27*noise.r);
 // 山上下来的水带一点岩粉：浅处是浸黑的卵石，深处发灰绿。
 vec3 silt=illuminate(vec3(.263,.303,.287)*(.88+.24*noise.a),.35+.6*max(0.,sun.y),1.);
 vec3 transmission=exp(-vec3(3.2,2.55,2.95)*depth*(1.2+1.1/sqrt(1.-.56*(1.-V.y*V.y))));
 vec3 water=sqrt(mix(silt*silt,dry*dry*vec3(.50,.49,.44),transmission));
 water=sqrt(mix(water*water,pow(max(vec3(0.),horizonColor(reflected)),vec3(2.)),fresnel));
 // 每个小驼峰朝太阳的一面都闪一下。
 vec3 H=normalize(V+sun);
 water+=vec3(1.,.94,.82)*daylight*(1.-.86*cloud)*step(.01,sun.y)*pow(max(0.,dot(normal,H)),mix(38.,190.,fine))*(.10+.75*fine);
 // 露出水面的大石头，迎水面分流起沫。
 vec2 cell=floor(course/3.1);
 vec4 seed=texture2D(field,cell*.071+.23);
 vec2 pebble=(fract(course/3.1)-(.23+.54*seed.ra))*3.1;
 float radius=.14+.30*seed.g;
 float shape_=length(pebble*vec2(.88,1.28));
 float rock=(1.-smoothstep(radius-.025,radius+.035,shape_))*smoothstep(.45,.70,seed.a);
 water=mix(water,dry*(.85+.5*clamp(-pebble.y/radius+.3,0.,1.)),rock);
 float split=abs(abs(pebble.y)-radius*.67-max(0.,pebble.x)*.23);
 float eddy=(1.-smoothstep(.025,.11,split))*smoothstep(-radius,0.,pebble.x)
   *(1.-smoothstep(.23,1.3,pebble.x))*smoothstep(.45,.70,seed.a)*smoothstep(.28,.71,chop.a);
 // 浅滩的白边和急流里的碎沫。
 vec4 lace=texture2D(field,current*vec2(.41,.66)+.085*(wave.ar-.5)-vec2(seconds*.112,0.));
 float shore=1.-smoothstep(.0,.55,abs(ad-half_+.35+.35*(lace.a-.5)));
 float foam=shore*smoothstep(.38,.64,lace.a*.6+chop.a*.4)
   +smoothstep(.60,.80,wave.a*.55+lace.r*.45)*smoothstep(.45,.62,noise.a)*.65*fine;
 water=mix(water,illuminate(vec3(.90,.92,.90),.35+.6*max(0.,sun.y),1.),min(.88,foam*.72+eddy*.6+wake.z*.85));
 return mix(result,water,cover);
}`;

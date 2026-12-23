// 车漆上的画：0–6 是老样子的白条纹，7 往后是成就给的独有图案（liveries.js 的 f- 那几套）。
// 近景、流畅档、车库转台、定妆照都用这一个函数，只改这里。
// p 是车身坐标：x 左右、y 高、z 前后（车头朝正）。s 把车侧和车顶摊平成一张，图案从门板翻上车顶不断开。
export const coatGLSL = `
float coatHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float coatLine(float d,float w){float a=fwidth(d);return 1.-smoothstep(w-a,w+a,d);}
vec3 coatRoad(vec3 p,float s){
  // 一号公路：柏油，中间断线，两边实线
  float grain=coatHash(floor(vec2(p.x+p.y,p.z+p.y)*220.));
  float soft=clamp(fwidth(p.z)*220.,0.,1.);
  vec3 c=vec3(.032,.034,.038)*(1.+mix(.55*(grain-.5),0.,soft));
  float dash=1.-smoothstep(.29-fwidth(p.z),.29+fwidth(p.z),abs(fract(p.z*.95+.2)-.5)/.95);
  float line=max(coatLine(abs(p.x),.075)*dash*step(.7,p.y),coatLine(abs(abs(p.x)-.56),.032)*step(.7,p.y));
  float side=max(coatLine(abs(p.y-.52),.022),coatLine(abs(p.y-.80),.034)*dash);
  c=mix(c,vec3(.78),max(line,side*step(.62,abs(p.x))));
  return c;
}
vec3 coatAurora(vec3 p,vec2 q){
  // 追光：下摆亮绿，往上化成紫，再没进夜色
  float z=q.x,s=q.y,edge=.58+.09*sin(z*1.7+.6)+.035*sin(z*4.3);
  float t=s-edge,ray=.55+.45*sin(z*21.+3.*sin(z*2.3))*sin(z*7.3+1.);
  ray=mix(ray,.55,clamp(fwidth(z)*9.,0.,1.));
  float glow=smoothstep(-.05,.03,t)*exp(-max(0.,t)*2.7)*(.45+.75*ray);
  float second=smoothstep(-.06,.05,t-.62-.1*sin(z*2.6))*exp(-max(0.,t-.62)*4.2)*.34*ray;
  vec3 night=mix(vec3(.004,.012,.034),vec3(.008,.010,.050),smoothstep(.3,1.6,s));
  vec3 tint=mix(vec3(.02,.86,.34),vec3(.30,.06,.62),smoothstep(.10,.72,t));
  vec2 cell=floor(vec2(z,s)*17.),at=fract(vec2(z,s)*17.)-vec2(.3+.4*coatHash(cell+3.),.3+.4*coatHash(cell+7.));
  float star=step(.90,coatHash(cell))*(1.-smoothstep(.04,.10,length(at)))*smoothstep(1.,1.5,s)*(1.-clamp(fwidth(z)*17.,0.,1.));
  return night+tint*glow+vec3(.05,.62,.42)*second+vec3(.7,.8,1.)*star;
}
vec3 coatRift(vec3 p,vec2 q){
  // 裂隙：黑壳下面透着火，越靠下裂得越开
  vec2 uv=q*2.7,g=floor(uv),f=fract(uv);
  float a=8.,b=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 o=vec2(float(i),float(j)),k=g+o;
    vec2 r=o+.12+.76*vec2(coatHash(k),coatHash(k+19.7))-f;
    float d=dot(r,r);
    if(d<a){b=a;a=d;}else if(d<b)b=d;
  }
  float d=sqrt(b)-sqrt(a),open=mix(.115,.012,smoothstep(.45,1.25,q.y)),px=min(.3,fwidth(uv.y)+fwidth(uv.x));
  float hot=1.-smoothstep(open*.35,open+px,d),halo=exp(-d*mix(7.,26.,smoothstep(.4,1.1,q.y)))*.35;
  vec3 crust=vec3(.013,.012,.012)*(.6+.9*coatHash(g+floor(f*2.)));
  return crust+vec3(.55,.055,.006)*halo+mix(vec3(.75,.09,.008),vec3(1.,.42,.05),hot*hot)*hot;
}
vec3 coatBasalt(vec3 p,vec2 at){
  // 玄武岩：六棱柱的截面，深浅不一，几块长了苔
  vec2 uv=at*5.2,r=vec2(1.,1.7320508),h=r*.5;
  vec2 a=mod(uv,r)-h,b=mod(uv-h,r)-h,q=dot(a,a)<dot(b,b)?a:b,id=uv-q;
  float d=.5-max(abs(q.x),dot(abs(q),vec2(.5,.8660254))),px=min(.2,fwidth(uv.x)+fwidth(uv.y));
  float seed=coatHash(floor(id*4.+.5));
  vec3 c=mix(vec3(.030,.032,.036),vec3(.20,.205,.215),seed*seed);
  if(seed>.95)c=vec3(.13,.16,.03);
  c*=.82+.36*smoothstep(-.4,.4,q.y);
  return mix(vec3(.006),c,smoothstep(.022,.05+px,d));
}
vec3 coatKnit(vec3 p,vec2 q){
  // 毛衣花：一针一格，花样绕车一圈，像冰岛毛衣的肩
  vec2 uv=q/vec2(.046,.040),g=floor(uv),f=fract(uv);
  float col=g.x,row=g.y-14.,m=abs(mod(col,12.)-6.),n=abs(mod(col,6.)-3.);
  vec3 oat=vec3(.60,.53,.41),dark=vec3(.050,.030,.022),white=vec3(.82,.80,.74),grey=vec3(.20,.19,.18),c=oat;
  if(row<-3.){c=dark;if(mod(col+row*2.,4.)<1.)c=oat;}
  else if(row<-2.)c=white;
  else if(row<-1.)c=dark;
  else if(row<6.){c=white;if(abs(m-row)<1.5||(row<2.&&m>4.))c=dark;if(m<2.&&row>2.&&row<5.)c=grey;}
  else if(row<7.)c=dark;
  else if(row<8.)c=oat;
  else if(row<12.){c=grey;if(n<=abs(row-9.5))c=white;}
  else if(row<13.)c=dark;
  else if(row<17.){if(mod(col,4.)<2.&&mod(row,2.)<1.)c=dark;}
  else if(mod(col,6.)<1.&&mod(row,5.)<1.)c=dark;
  float v=abs(fract(f.y+abs(f.x-.5)*.9)-.5),stitch=smoothstep(.0,.34,v)*smoothstep(.0,.12,min(f.x,1.-f.x));
  return c*mix(.55+.55*stitch,.93,clamp(fwidth(uv.x)*1.6,0.,1.));
}
vec3 coatFlag(vec3 p,vec2 q){
  // 冲线：香槟金，方格旗从车尾铺上来，越往前格子越小
  vec2 uv=q*5.4,g=floor(uv),f=abs(fract(uv)-.5);
  float grow=1.-smoothstep(-1.35,.95,p.z),px=min(.3,fwidth(uv.x)+fwidth(uv.y));
  float odd=mod(g.x+g.y,2.),box=max(f.x,f.y),r=.5*sqrt(grow);
  float on=(1.-smoothstep(r-px*.5,r+px*.5,box))*step(.5,odd)*step(.02,grow);
  return mix(vec3(.70,.44,.13),vec3(.012,.012,.013),on);
}
vec3 coatArt(vec3 base,vec3 p,float mode){
  if(mode<.5)return base;
  if(mode<6.5){
    if(p.y<=.55)return base;
    float d=abs(abs(p.x+(mode>3.?.32:0.))-.15*mod(mode,3.));
    return mix(base,vec3(.72),1.-smoothstep(.045,.065,d));
  }
  float s=p.y+max(0.,.86-abs(p.x));
  // 车头车尾朝前后的面，z 几乎不变，改用左右当横坐标，不然图案拉成条。
  vec3 n=cross(dFdx(p),dFdy(p));
  vec2 q=abs(n.z)>.72*length(n)?vec2(p.x,p.y):vec2(p.z,s);
  if(mode<7.5)return coatRoad(p,s);
  if(mode<8.5)return coatAurora(p,q);
  if(mode<9.5)return coatRift(p,q);
  if(mode<10.5)return coatBasalt(p,q);
  if(mode<11.5)return coatKnit(p,q);
  return coatFlag(p,q);
}
`;
/** 图案的数，写进存档的 stripe 字段。 */
export const ART = { road: 7, aurora: 8, rift: 9, basalt: 10, knit: 11, flag: 12 };
/** 小色样，画在 .swatch 的 background 上。 */
export const artSwatch = {
  7: 'linear-gradient(90deg,transparent 47%,#eee 47% 53%,transparent 53%) 0 0/100% 1.1rem no-repeat,linear-gradient(90deg,transparent 47%,#eee 47% 53%,transparent 53%) 0 1.7rem/100% 1.1rem no-repeat,linear-gradient(90deg,transparent 12%,#ddd 12% 15%,transparent 15% 85%,#ddd 85% 88%,transparent 88%),#54575d',
  8: 'linear-gradient(0deg,#0b1a3c 8%,#17e08a 20%,#1b9d86 38%,#5a2f9e 62%,#0a1030 88%)',
  9: 'linear-gradient(62deg,transparent 46%,#ff9a2e 47% 50%,transparent 51%),linear-gradient(128deg,transparent 58%,#ff5a14 59% 62%,transparent 63%),linear-gradient(8deg,#e8490f 0 7%,transparent 16%),#1a1716',
  10: 'conic-gradient(from 30deg at 50% 50%,#6d7075 0 60deg,#3c3f44 0 120deg,#8a8d90 0 180deg,#2b2d31 0 240deg,#7d8226 0 300deg,#53565b 0)',
  11: 'conic-gradient(from 135deg at 50% 0,#3a2a22 90deg,transparent 0) 0 60%/.8rem .8rem repeat-x,linear-gradient(0deg,#3a2a22 0 22%,#efe9da 22% 30%,#cdbd9c 30% 64%,#efe9da 64% 70%,#3a2a22 70% 76%,#cdbd9c 76%)',
  12: 'conic-gradient(#17130c 25%,#d9a441 0 50%,#17130c 0 75%,#d9a441 0) 0 0/1rem 1rem',
};

import towns from '../generated/landuse.js';
import { soilAddressGLSL } from './soil-layout.js';

export function fillTownGround(target, offset) {
  const encoded = atob(towns.cells);
  const bytes = towns.areas.reduce((sum, [, , w, h]) => sum + (w * h) / 4, 0);
  const end = offset + bytes;
  if (end > target.length) throw Error('城镇地类超出基础地形图集容量');
  for (let i = 0; i < encoded.length;) {
    const op = encoded.charCodeAt(i++),
      count = (op & 127) + 1;
    if (op >= 128) {
      target.fill(encoded.charCodeAt(i++), offset, offset + count);
      offset += count;
    } else {
      for (let j = 0; j < count; j++) target[offset++] = encoded.charCodeAt(i++);
    }
  }
  if (offset !== end) throw Error('城镇地类记录长度异常');
  return offset;
}
const cityRects = towns.areas.map(([x, y, w, h]) => `ivec4(${x},${y},${w},${h})`).join(',');

// 草根在格内散开，只种在连续绿地内。不让三米格边缘的短草伸到步道和停车位上。
export function townLawn(cells, x, y) {
  return townPlanting(cells, x, y) === 1;
}

// 负值留空，零交回原地类。硬地相邻一格也不能伸出交叉草片。
export function townPlanting(cells, x, y, pasture = false) {
  let offset = 0;
  for (const [west, south, w, h] of towns.areas) {
    const i = Math.round((x - west) / towns.step), j = Math.round((y - south) / towns.step);
    if (i > 0 && j > 0 && i < w - 1 && j < h - 1) {
      let grass = true;
      for (let row = j - 1; row <= j + 1; row++) {
        for (let col = i - 1; col <= i + 1; col++) {
          const packed = cells[offset + ((row * w + col) >> 2)];
          const kind = (packed >> (2 * (col & 3))) & 3;
          if (kind === 2 || kind === 3 && !pasture) return -1;
          if (!kind) grass = false;
        }
      }
      return grass ? 1 : 0;
    }
    offset += w * h / 4;
  }
  return 0;
}

// 田埂留长草。CPU 的割茬高度和地面着色按同一地块种子取样。
export function parcelSeed(row, column) {
  let n = Math.imul(row, 1103515245) ^ Math.imul(column, 12345);
  n = Math.imul(n ^ (n >>> 16), 2246822519);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

// 每块天然草丛约 20 至 35 米宽。草叶实例和远处地面的色块对齐在同一斜格上。
export function meadowPatch(x, y) {
  const px = x - 500000,
    py = y - 400000;
  const u = px * .047 + py * .021,
    v = py * .031 - px * .009;
  const i = Math.floor(u),
    j = Math.floor(v);
  const a = u - i, b = v - j;
  const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
  const north = parcelSeed(i, j + 1) * (1 - s) + parcelSeed(i + 1, j + 1) * s;
  const south = parcelSeed(i, j) * (1 - s) + parcelSeed(i + 1, j) * s;
  return south * (1 - t) + north * t;
}

export function cutHay(x, y, place) {
  const mapped = place?.cut?.(x,y);
  if (mapped !== undefined) return mapped;
  const dx = x - 460000,
    dy = y - 365000;
  const u = 0.934 * dx + 0.357 * dy;
  const v = -0.357 * dx + 0.934 * dy + 5 * Math.sin(u * 0.009);
  const row = Math.floor(v / 93);
  const rowSeed = parcelSeed(row, 37);
  const span = 110 + 105 * rowSeed;
  const along = u / span + rowSeed * 9;
  const column = Math.floor(along);
  const s = along - column,
    t = v / 93 - row;
  const edge = Math.min(Math.min(s, 1 - s) * span, Math.min(t, 1 - t) * 93);
  const fade = Math.min(1, Math.max(0, (edge - 1.1) / 3.7));
  return fade * fade * (3 - 2 * fade) * parcelSeed(row, column);
}

// 地面和草簇共用同一套底色。
export const turfGLSL = `
vec3 lichenTone(float cushion){
 return mix(vec3(.163,.162,.132),vec3(.49,.50,.34),cushion);
}
// 直出画布缺少中间调提升，草尖和草床共用同一补偿。
const vec3 directGround=vec3(1.14,1.13,1.17);
vec3 mownGrass(float patchiness){
 return mix(vec3(.313,.389,.189),vec3(.397,.446,.246),patchiness);
}
// 草茎在斜射光下相互遮挡，叶片和茎下的地面共用一个衰减。
vec3 canopyShade(float sunHeight,float cloudiness){
 float overcast=smoothstep(.31,.71,cloudiness);
 return mix(vec3(1.-.19*(1.-smoothstep(.13,.38,sunHeight))),vec3(1.097,1.052,1.),overcast);
}
float parcelSeed(ivec2 id){
 uint n=(uint(id.x)*1103515245u)^(uint(id.y)*12345u);
 n=(n^(n>>16))*2246822519u;
 return float(n^(n>>13))*(1./4294967296.);
}
float meadowPatch(vec2 point,float footprint){
 if(footprint>27.)return .5;
 vec2 p=mat2(.047,-.009,.021,.031)*(point-vec2(500000.,400000.));
 ivec2 cell=ivec2(floor(p));
 vec2 f=fract(p);f=f*f*(3.-2.*f);
 float s=mix(parcelSeed(cell),parcelSeed(cell+ivec2(1,0)),f.x);
 float n=mix(parcelSeed(cell+ivec2(0,1)),parcelSeed(cell+1),f.x);
 return mix(mix(s,n,f.y),.5,smoothstep(5.,27.,footprint));
}
float heathExposure(float slope,float height,float bend){
 return clamp(.67*smoothstep(.016,.16,slope)+.86*smoothstep(160.,650.,height)
        +.14*smoothstep(.015,.17,bend)-.09,0.,1.);
}
vec3 groundPlants(float colony,float dry,float tuft,float exposed,vec2 habitat,float dist){
 float straw=smoothstep(.23,.84,.61*dry+.39*(1.-colony));
 vec3 grass=mix(vec3(.238,.353,.177),vec3(.605,.560,.317),straw);
 // 低矮灌丛在迎风坡之间露出褐灰色叶垫。低地湿地的泥隙比割过的牧场暗。
 vec3 heath=mix(vec3(.422,.360,.239),vec3(.298,.362,.182),smoothstep(.19,.75,colony+.13*tuft));
 vec3 field=mix(grass,heath,exposed*(.74+.24*(1.-tuft)));
 if(habitat.g>.003){
   vec3 peat=mix(vec3(.282,.269,.207),vec3(.346,.343,.249),tuft);
   vec3 sedge=mix(vec3(.245,.343,.219),vec3(.541,.527,.313),.63*straw+.26*tuft);
   vec3 fen=mix(peat,sedge,smoothstep(.19,.71,tuft+.38*(colony-.5)));
   field=mix(field,fen,habitat.g);
 }
 field*=mix(vec3(1.),vec3(1.16,.83,.61),autumn*.70);
 if(habitat.r>.003){
   vec3 duff=mix(vec3(.397,.348,.263),vec3(.287,.334,.203),smoothstep(.17,.81,.44*colony+.56*tuft));
   duff*=mix(vec3(1.),vec3(1.17,.89,.72),autumn);
   // 超出逐棵绘制的范围，林地的底色逐渐接续树冠。
   vec3 crowns=mix(vec3(.197,.267,.192),vec3(.316,.370,.225),.64*colony+.36*dry);
   crowns*=mix(vec3(1.),vec3(1.34,.87,.59),autumn*.65);
   float canopy=habitat.r*mix(.48,.98,smoothstep(.21,.71,colony+.16*(tuft-.5)));
   field=mix(field,mix(duff,crowns,smoothstep(180.,850.,dist)),canopy);
 }
 return field;
}
vec3 hayField(vec2 p,float footprint){
 vec2 v=mat2(.934,-.357,.357,.934)*(p-vec2(460000.,365000.));
 v.y+=5.*sin(v.x*.009);
 int row=int(floor(v.y/93.));
 float shift=parcelSeed(ivec2(row,37)), span=110.+105.*shift;
 vec2 scaled=vec2(v.x/span+shift*9.,v.y/93.);
 float cut=parcelSeed(ivec2(row,int(floor(scaled.x))));
 vec2 inside=fract(scaled), size=vec2(span,93.);
 vec2 nearEdge=min(inside,1.-inside)*size;
 float edge=min(nearEdge.x,nearEdge.y);
 float margin=1.-smoothstep(1.1,4.8+min(footprint,6.),edge);
 // 地头转弯处不延伸平行割幅；左右相邻的割幅压草方向相反。
 float run=inside.x*span, crossRow=inside.y*93.+(cut-.5)*run*.27+1.45*sin(run*.023+shift*5.);
 float period=6.1+2.8*cut;
 float lane=sin(crossRow*(6.283185/period))*(1.-smoothstep(period*.16,period*.57,footprint));
 lane*=smoothstep(4.,11.,nearEdge.x)*(1.-margin);
 return vec3(cut*(1.-margin),lane,margin*(1.-smoothstep(6.,18.,footprint)));
}
vec3 pastureColor(vec3 meadow,vec3 fieldInfo,float dry){
 vec3 crop=mix(vec3(.241,.312,.172),vec3(.531,.493,.288),fieldInfo.x*.84+dry*.16);
 crop*=1.+fieldInfo.y*(.026+.113*fieldInfo.x);
 vec3 verge=meadow*vec3(.82,.88,.83);
 return mix(crop,verge,fieldInfo.z*.78);
}
`;

export const toneUniforms = 'uniform sampler2D field;uniform float seconds,wind,winter,autumn,wetness,daylight,cloud;uniform vec3 sun;\n';
// 草簇在顶点里按根的世界坐标取地面同一处的底色。
export const turfToneGLSL = turfGLSL + `
${soilAddressGLSL}
uniform vec2 soilCenter;
// 坡折处草根插值会低于地形尖角，只让参差的叶尖探过折线。
float tuftRise(vec2 fold,float seed,float tip,float dist){
 float crest=min(.059,.45*max(fold.x,fold.y));
 return (.024+tip*(.098+crest)*(.72+.56*seed))*clamp(2.-dist*.145,0.,1.);
}
// 稀疏的苔草少了周围亮梢，按草根所在的苔垫覆盖率补光。
vec3 sparseLight(vec2 xy,float level,float kind,vec2 unitPos,float seed,inout float fade){
 if(kind<3.){
   float fringe=smoothstep(.38,1.,max(abs(unitPos.x),abs(unitPos.y)));
   fade*=1.-(1.-.5*level)*fringe*(.29+.69*seed);
 }
 float moss=0.;
 if(level<1.&&soilReady[1]>.99){
   float mask=textureLod(soilCache,soilAddress(1,xy,vec2(0.))+vec2(2./3.,0.),0.).a;
   moss=max(0.,(128.-255.*mask)/127.);
 }
 vec3 tips=vec3(1.+.080*(1.-abs(level-1.)));
 return mix(directGround*(1.+.78*moss),tips,min(level,1.));
}
vec3 turfTone(vec2 xy,float colony,float exposed,vec2 habitat,float worked,float dist,out float dry){
 if(soilReady[1]>.99){
   vec2 d=abs(xy-soilCenter);
   float fine=(1.-smoothstep(.64*67.,67.,max(d.x,d.y)))*soilReady[0];
   vec4 soil=textureLod(soilCache,soilAddress(1,xy,vec2(0.)),0.);
   if(fine>0.)soil=mix(soil,textureLod(soilCache,soilAddress(0,xy,vec2(0.)),0.),fine);
   dry=smoothstep(-.054,.064,soil.r-soil.g);
   vec3 leaf=soil.rgb*mix(vec3(1.),vec3(1.17,.85,.61),soil.a*autumn);
   // 近处叶片单独受光，低太阳下保留透光的亮边。
   float highSun=smoothstep(.19,.48,sun.y);
   float overcast=smoothstep(.38,.78,cloud);
   float scatter=mix(.075,-.045,highSun)-.126*overcast;
   // 风雨里叶面仍有漫反射，茎下湿土吸光更多。
   float fringe=mix(.093,-.055+.123*wetness,overcast)*smoothstep(4.,9.,dist)*(1.-smoothstep(14.,23.,dist));
   leaf*=mix(vec3(1.),canopyShade(sun.y,cloud),soil.a);
   return leaf*vec3(.99,1.,.99)*(1.+fringe+scatter*(1.-smoothstep(6.,13.,dist)));
 }
 // 首屏环形缓存还没填满时按植被类型估色。
 dry=smoothstep(.17,.86,textureLod(field,xy*.0068,1.).r);
 vec3 canopy=groundPlants(colony,dry,.5,exposed,habitat,dist);
 if(worked>.001)canopy=pastureColor(canopy,hayField(xy,0.),dry)*mix(vec3(1.),vec3(1.14,.84,.61),autumn*.69);
 return canopy;
}`;
export const meadowGLSL = `
in vec2 vegetationCover;
const mat2 windBed=mat2(.030,-.006,.019,.012);
` + turfGLSL + `
vec3 townCell(ivec2 p,ivec2 size,int offset){
 ivec2 cell=clamp(p,ivec2(0),size-1);
 float packedValue=mapByte(ivec2(cell.x>>2,cell.y),vec2(size.x/4,size.y),offset);
 int kind=(int(packedValue*255.+.5)>>(2*(cell.x&3)))&3;
 return vec3(equal(ivec3(kind),ivec3(1,2,3)));
}
vec3 surveyedYard(vec2 point){
 float pixel=max(fwidth(point).x,fwidth(point).y)/${towns.step}.;
 const ivec4 rects[${towns.areas.length}]=ivec4[${towns.areas.length}](${cityRects});
 int offset=int(hydroSize.x*hydroSize.y+aoSize.x*aoSize.y);
 for(int i=0;i<${towns.areas.length};i++){
   ivec4 rect=rects[i];
   vec2 uv=(point-vec2(rect.xy))/${towns.step}.;
   if(all(greaterThanEqual(uv,vec2(0)))&&all(lessThan(uv,vec2(rect.zw-1)))){
     ivec2 a=ivec2(floor(uv));
     vec2 f=fract(uv);
     vec3 mapped=mix(mix(townCell(a,rect.zw,offset),townCell(a+ivec2(1,0),rect.zw,offset),f.x),
          mix(townCell(a+ivec2(0,1),rect.zw,offset),townCell(a+1,rect.zw,offset),f.x),f.y);
     // 在等覆盖率处重建步道边线。未标注区域同样参与归一化，交界处不产生额外亮带。
     vec4 coverage=vec4(mapped,max(0.,1.-dot(mapped,vec3(1.))));
     float best=max(max(coverage.r,coverage.g),max(coverage.b,coverage.a));
     float aa=clamp(1.3*pixel,.037,.55);
     vec4 edge=smoothstep(vec4(-aa),vec4(0.),coverage-best);
     vec3 hard=edge.rgb/dot(edge,vec4(1.));
     return mix(hard,mapped,smoothstep(.45,1.25,pixel));
   }
   offset+=rect.z*rect.w/4;
 }
 return vec3(0.);
}
// 车库入口和步道留一层压实的雪。全雪地不必再采样整套庭院材质。
void pressTownSnow(inout vec3 base,inout float snow,vec3 mapped,float cover,float grit,float dist){
 if(snow>0.&&dist<360.){
   float compact=snow*cover*(.67*mapped.g+.46*mapped.b)*(.72+.36*grit)*(1.-smoothstep(160.,360.,dist));
   base=mix(base,vec3(.23+.16*mapped.b)*(.83+.34*grit),compact);
   snow-=compact;
 }
}
float residentialCover(vec2 point,float id,out vec3 mapped){
 mapped=vec3(0.);
 if(id!=8.&&id!=6.)return 0.;
 mapped=surveyedYard(point);
 if(id==8.)return 1.;
 // 牧场上的村道已有实体路缘和步道，三米宽的步道栅格会在旁边再铺一层。
 mapped.r+=mapped.b;
 mapped.b=0.;
 return mapped.r+mapped.g;
}
vec3 townYard(vec2 point,vec3 mapped,vec3 gravel,vec3 aerial,float grit,float wear,float yardCover,float eyeDistance){
 float green=(aerial.g-aerial.r)/max(.11,aerial.g+aerial.r);
 float lawn=smoothstep(.19,.72,.29+.43*yardCover+green*1.65);
 // 首都住宅街区的空白地块按草坪处理，测绘过的街道与步道仍优先。
 float residential=1.-smoothstep(1350.,1900.,distance(point,vec2(357000.,408000.)));
 lawn=max(lawn,residential);
 float stone=dot(gravel,vec3(.28,.55,.17));
 // 村镇硬地由压实灰砾和细土组成。保留影像中偏绿的院子与空地。
 vec3 aggregate=mix(vec3(.26,.26,.246),vec3(.46,.443,.405),clamp(.73*stone+.64*grit-.12,0.,1.));
 aggregate*=.88+.22*wear;
 float tufts=clamp(.64*yardCover+.24*grit+.32*(wear-.24),0.,1.);
 vec3 turf=mownGrass(.25+.45*tufts)*(.89+.12*grit+.05*stone);
 // 修剪过的草坪仍有顺风的浅纹和枯茬。用地表纹理打散米级航空影像的色块。
 if(eyeDistance<340. && lawn+mapped.r>.01 && mapped.g+mapped.b<.99){
   vec4 stems=texture(field,windBed*(point-origin)+fract(windBed*origin)+(gravel.rg-.35)*.091);
   float stubble=smoothstep(.21,.76,.54*stems.r+.23*wear+.23*grit);
   turf*=mix(vec3(1.),mix(vec3(.87,.90,.89),vec3(1.09,1.06,1.02),stubble),1.-smoothstep(100.,340.,eyeDistance));
   turf*=1.+(.14*(stems.g-.5)+.11*(stems.a-.5))*(1.-smoothstep(70.,340.,eyeDistance));
 }
 turf*=mix(vec3(1.),vec3(1.21,.91,.76),autumn);
 vec3 c=mix(aggregate,turf,lawn)*(1.-dot(mapped,vec3(1.)));
 vec3 asphalt=mix(vec3(.208,.212,.206),vec3(.338,.325,.297),grit)*(.66+.46*wear+.37*stone);
 vec3 path=mix(vec3(.67,.67,.64),vec3(.84,.827,.8),grit)*(.87+.27*stone);
 c+=turf*mapped.r+asphalt*mapped.g+path*mapped.b;
 return surveyColor(c,aerial,(1.-mapped.r)*(1.-residential)*(.14+.23*smoothstep(60.,450.,eyeDistance)));
}
`;

// 近环保留沟渠和机割行，远环只保留田界与收割进度。未测地块仅用在低地草场。
export const hayGLSL = `
uniform sampler2D hayNear,hayFar;
uniform vec2 hayOrigin,hayWide;
void fieldGrass(inout vec3 grass,vec3 base,vec2 p,float grade,float height,float green,bool surveyed,float footprint){
 if(hayOrigin.x==0.||green<.05||grade>.18||height>135.||footprint>=20.)return;
 // 影像已有地块颜色，低地只留草冠的明暗起伏。粗环直接用影像。
 float level=green*(1.-smoothstep(.066,.166,grade))*(1.-smoothstep(96.,135.,height));
 grass=mix(grass,base*(1.06+.35*(grass.g-.42)),level);
 if(surveyed&&footprint>=4.)return;
 vec2 uv=(p-hayWide)/18432.;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return;
 vec2 localUV=(p-hayOrigin)/1536.;
 vec4 data=footprint<4.?textureLod(hayNear,localUV,0.):textureLod(hayFar,uv,0.);
 if(data.b<.005)return;
 float mapped=smoothstep(.34,.55,data.b);
 float weight=green*smoothstep(.02,.23,data.b)*(1.-smoothstep(.066,.166,grade))*
   (1.-smoothstep(49.+47.*mapped,89.+46.*mapped,height));
 float cut=data.r;
 float angle=data.g*3.141593;
 float lane=0.;
 if(footprint<2.){
   vec2 axis=vec2(cos(angle),sin(angle));
   vec2 v=p-vec2(460000.,350000.);
   float along=dot(axis,v),across=dot(vec2(-axis.y,axis.x),v);
   lane=sin((across+.55*sin(along*.023))*.85)*(1.-smoothstep(.75,3.9,footprint));
 }
 float ditch=smoothstep(.61,.83,data.b);
 float change=surveyed?.065:.23;
 float value=1.+change*(cut-.5)+lane*.037;
 grass*=mix(1.,value*(1.-.47*ditch),weight);
}
`;

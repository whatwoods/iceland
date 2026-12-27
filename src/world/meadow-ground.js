import towns from '../generated/landuse.js';
import layout from './imagery-layout.json';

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

export function cutHay(x, y) {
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
const turfGLSL = `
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
 vec3 grass=mix(vec3(.271,.343,.191),vec3(.545,.529,.352),straw);
 // 低矮灌丛在迎风坡之间露出褐灰色叶垫。低地湿地的泥隙比割过的牧场暗。
 vec3 heath=mix(vec3(.369,.323,.231),vec3(.283,.338,.193),smoothstep(.19,.75,colony+.13*tuft));
 vec3 field=mix(grass,heath,exposed*(.74+.24*(1.-tuft)));
 if(habitat.g>.003){
   vec3 peat=mix(vec3(.282,.269,.207),vec3(.346,.343,.249),tuft);
   vec3 sedge=mix(vec3(.305,.363,.233),vec3(.498,.498,.346),.63*straw+.26*tuft);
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
 vec3 crop=mix(vec3(.26,.356,.145),vec3(.59,.568,.315),fieldInfo.x*.84+dry*.16);
 crop*=1.+fieldInfo.y*(.026+.113*fieldInfo.x);
 vec3 verge=meadow*vec3(.82,.88,.83);
 return mix(crop,verge,fieldInfo.z*.78);
}
`;

export const toneUniforms = 'uniform sampler2D field;uniform float seconds,wind,winter,autumn,wetness,daylight,cloud;uniform vec3 sun;\n';
// 草簇在顶点里按根的世界坐标取地面同一处的底色，噪声频率与 meadowTerrain 一致。
export const turfToneGLSL = turfGLSL + `
vec3 turfTone(vec2 xy,float colony,float exposed,vec2 habitat,float worked,float dist,out float dry){
 mat2 rot=mat2(.81,.586,-.586,.81);
 vec4 basin=textureLod(field,rot*xy*.000071,0.);
 vec4 macro=textureLod(field,xy*.00039+basin.ra*.69,0.);
 vec4 middle=textureLod(field,rot*xy*.0068+macro.ra*.67+basin.ar*.48,1.);
 dry=smoothstep(.17,.86,.41*macro.r+.33*middle.r+.13);
 vec2 uv=(xy-vec2(${layout.island[0]}.,${layout.island[1]}.))/vec2(${layout.island[2]-layout.island[0]}.,${layout.island[3]-layout.island[1]}.);
 float pasture=dot(textureLod(islandPhoto,vec2(uv.x,(1.-uv.y)*.5),1.).rgb,vec3(.25,.57,.18));
 vec3 canopy=groundPlants(colony,dry,.5,exposed,habitat,dist);
 if(worked>.001)canopy=pastureColor(canopy,hayField(xy,0.),dry)*mix(vec3(1.),vec3(1.14,.84,.61),autumn*.69);
 return canopy*(.965+.14*middle.r+clamp((pasture-.32)*.54,-.12,.19));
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
vec3 townYard(vec2 point,vec3 gravel,vec3 aerial,float grit,float wear,float yardCover,float eyeDistance){
 float green=(aerial.g-aerial.r)/max(.11,aerial.g+aerial.r);
 float lawn=smoothstep(.29,.74,yardCover+green*1.65);
 float stone=dot(gravel,vec3(.28,.55,.17));
 // 村镇硬地由压实灰砾和细土组成。保留影像中偏绿的院子与空地。
 vec3 aggregate=mix(vec3(.26,.26,.246),vec3(.46,.443,.405),clamp(.73*stone+.64*grit-.12,0.,1.));
 aggregate*=.88+.22*wear;
 vec3 turf=mix(vec3(.237,.289,.153),vec3(.409,.427,.256),yardCover)*(.88+.23*grit);
 vec3 mapped=surveyedYard(point);
 vec3 c=mix(aggregate,turf,lawn)*(1.-dot(mapped,vec3(1.)));
 vec3 asphalt=mix(vec3(.228,.236,.234),vec3(.330,.332,.306),grit)*(.83+.24*wear);
 vec3 path=mix(vec3(.42,.414,.389),vec3(.54,.524,.477),grit)*(.87+.27*stone);
 c+=turf*mapped.r+asphalt*mapped.g+path*mapped.b;
 return surveyColor(c,aerial,.14+.38*smoothstep(50.,430.,eyeDistance));
}
`;

export const meadowLowTerrain = `
 float mossHabitat=0.;
 if((layer==3||layer==0)&&(id==5||id==6||id==7)&&snow<.95){
   vec2 habitat=vegetationCover;
   float growth=id==5?max(habitat.r,habitat.g):1.;
   if(id==5)mossHabitat=growth*(1.-smoothstep(.12,.32,1.-N.y));
   if(growth>.015){
     vec4 litter=texture(field,windBed*groundMeters+fract(windBed*origin)+(broad.ra-.5)*.17);
     float straw=.62*grain+.23*broad.a+.15*litter.r;
     float colony=meadowPatch(xy,plantPixel);
     float exposed=heathExposure(1.-N.y,altitude,terrainBend);
     float tuft=smoothstep(.22,.77,.68*litter.r+.32*litter.a);
     vec3 canopy=groundPlants(colony,straw,tuft,exposed,habitat,d);
     if(id==7){
       vec3 crop=pastureColor(canopy,hayField(xy,plantPixel),straw)*mix(vec3(1.),vec3(1.14,.84,.61),autumn*.69);
       canopy=mix(crop,canopy,max(habitat.r,habitat.g));
     }
     dry=mix(dry,canopy,(1.-snow)*growth*(.80-.38*smoothstep(160.,1150.,d)));
     // 低档没有逐层草叶。贴近地面时，用现有的草叶底色和枯枝噪声补回草根遮光。
     float undergrowth=(1.-smoothstep(4.,14.,d))*(1.-smoothstep(.004,.036,1.-N.y));
     float groundLight=clamp(.804-.105*(1.-smoothstep(2.5,4.9,d))+.31*(litter.b-.5)+.35*(ground.g-.30),.57,1.03);
     dry*=mix(1.,groundLight,undergrowth*growth*(1.-snow));
   }
 }
 if(id==8&&snow<.95&&layer==2&&!parking)
   dry=mix(dry,townYard(xy,ground,islandColor(xy),grain,grain,texture(field,xy*.022).a,d),1.-snow);
`;

export const meadowTerrain = `
 float grassyRelief=0.;
 float mossHabitat=0.;
 float urbanCover=weight(ids,w,8)*bare*(1.-steep)*(1.-sandCover)*(1.-carpark);
 if(urbanCover>.008){
   vec3 grain=textureGrad(photoGround,vec3(baseUV,2.),du,dv).rgb;
   vec3 yard=townYard(xy,grain,aerialColor,clods.r,stones.a,middle.r,dist);
   col=mix(col,yard,urbanCover);
   material.response.rg=mix(material.response.rg,vec2(.5),urbanCover*.42);
   grassyRelief=urbanCover*.027*(clods.a+stones.r)*(1.-smoothstep(30.,100.,dist));
 }
 float wild=weight(ids,w,6),farm=weight(ids,w,7),mossHeath=weight(ids,w,5);
 float grassLand=bare*(1.-steep)*(1.-sandCover)*(1.-max(sea,inland))*(1.-carpark)*(1.-hot);
 vec2 habitat=vegetationCover;
 // 林缘在粗地形三角网格内插值，用同一地点的地表纹理恢复非直线的边缘。
 habitat=clamp(habitat+habitat*(1.-habitat)*((middle.r-.5)*.83+(macro.a-.5)*.42),0.,1.);
 float nativeCover=max(habitat.r,habitat.g);
 mossHabitat=grassLand*min(moss,mossHeath)*nativeCover;
 float grassShare=wild*(1.-westLava*.65)+farm;
 float growth=(grassShare+mossHeath*nativeCover)*grassLand;
 if(growth>.012){
   float worked=farm/max(.001,grassShare+mossHeath*nativeCover)*(1.-nativeCover);
   vec2 comb=windBed*uvLocal+fract(windBed*origin)+(middle.ra-.5)*.20+(stones.ra-.5)*.07;
   vec4 stems=texture(field,comb);
   float thatch=stems.a;
   float dry=smoothstep(.17,.86,.41*macro.r+.33*middle.r+.16*stems.r+.10*clods.a);
   float dampTuft=smoothstep(.44,.73,.48*middle.g+.34*stones.r+.18*macro.a);
   float pasture=dot(aerialColor,vec3(.25,.57,.18));
   float footprint=max(length(du),length(dv))/.29;
   float colony=meadowPatch(xy,footprint);
   float exposed=heathExposure(slope,altitude,terrainBend)*(1.-worked);
   float tuft=smoothstep(.22,.77,.58*stems.r+.25*thatch+.17*stones.r);
   vec3 canopy=groundPlants(colony,dry,tuft,exposed,habitat,dist);
   vec3 fieldInfo=vec3(0.);
   if(worked>.004){
     fieldInfo=hayField(xy,footprint);
     vec3 crop=pastureColor(canopy,fieldInfo,dry)*mix(vec3(1.),vec3(1.14,.84,.61),autumn*.69);
     canopy=mix(canopy,crop,worked);
   }
   canopy*=.92+.14*middle.r+.09*thatch+clamp((pasture-.32)*.54,-.12,.19);
   col=mix(col,canopy,growth*(.93-.41*smoothstep(95.,1150.,dist)));
   float cut=worked*fieldInfo.x;
   float nearLeaves=1.-smoothstep(38.,115.,dist);
   if(nearLeaves*growth>.01){
     vec2 base=uvLocal*.70+fract(origin*.70)+(stones.ra-.5)*.09+(middle.ra-.5)*.36;
     float lengthScale=(1.-.75*cut)*(1.-.50*habitat.r)*mix(.78,1.12,tuft);
     vec2 ray=vec2(V.x,-V.z)*(.115/max(V.y,.19))*.70*lengthScale;
     vec2 dx=du*(.70*.484375/.29),dy=dv*(.70*.484375/.29);
     vec3 turf=col*(.60+.17*clods.r+.09*cut+.10*habitat.r);
     float plantTint=clamp(.48+.24*exposed+.40*nativeCover+.38*cut,0.,.94);
     float trimmed=max(cut,habitat.r*.78);
     for(int i=0;i<4;i++){
       float height=(float(i)+.5)*.25;
       vec2 offset=vec2(i%2,i/2)*.5;
       vec2 uv=offset+.0078125+fract(base+height*ray)*.484375;
       vec3 slice=textureGrad(photoGround,vec3(uv,12.),dx,dy).rgb;
       vec2 leaf=slice.gb/max(slice.r,.01);
       float pigment=smoothstep(.21,.86,.42*leaf.x+.53*dry+.19*(thatch-.5)+autumn*.22-dampTuft*.11);
       vec3 strand=mix(vec3(.270,.340,.178),vec3(.647,.602,.364),pigment);
       strand=mix(strand,canopy*(.81+.34*leaf.y),plantTint);
       strand*=.71+.35*leaf.y+.27*height;
       float coverage=1.-pow(1.-clamp(slice.r,0.,1.),1.4/(.38+.62*clamp(V.y,0.,1.)));
       turf=mix(turf,strand,coverage*(1.-trimmed*smoothstep(.35,1.,height)*.76));
     }
     col=mix(col,turf,growth*nearLeaves);
   }
   col*=1.+growth*(.12*(thatch-.5)+.09*(stones.a-.5))*(1.-smoothstep(65.,240.,dist));
   material.response.rg=mix(material.response.rg,vec2(.5),growth*.66);
   material.response.a=mix(material.response.a,.98,growth*.86);
   material.response.b=mix(material.response.b,.63+.32*tuft,habitat.g*(1.-habitat.r)*growth);
   grassyRelief+=growth*(.028*clods.a+.053*stones.a+.12*middle.r+.042*dampTuft)*(1.-.74*cut)*(1.-smoothstep(150.,600.,dist));
   grassyRelief+=growth*(1.-worked)*(.074*tuft*(habitat.g+.55*habitat.r)+.073*colony*exposed)*(1.-smoothstep(85.,310.,dist));
 }
`;

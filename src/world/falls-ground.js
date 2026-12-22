// 黛提瀑布四周是冰碛荒漠：航拍底色和分类图都偏绿，按地点改成灰褐碎石，草和矮灌也不长。
const at = [619586, 593274], reach = 1500;
export const inFallsDesert = (x, y) => Math.abs(x - at[0]) < reach && Math.abs(y - at[1]) < reach &&
  Math.hypot(x - at[0], y - at[1]) < reach - 150;

export const fallsDesertGLSL = `
float fallsDesert(vec2 p){
 vec2 d=p-vec2(${at[0]}.,${at[1]}.);
 if(abs(d.x)>${reach}. || abs(d.y)>${reach}.)return 0.;
 float ragged=(texture(field,p*.0027).r-.5)*420.+(texture(field,p*.019).a-.5)*90.;
 return 1.-smoothstep(${reach - 420}.,${reach}.,length(d)+ragged);
}
// metres 是局部水平米坐标，碎石按两档尺度铺，远处收成带斑驳的灰褐。
// 高程里缓成土坡的峡壁按坡度画成成层的玄武岩。
vec3 desertGravel(vec3 col,vec2 p,vec2 metres,float dist,float slope,float height){
 float amount=fallsDesert(p);
 if(amount<.002)return col;
 float near=1.-smoothstep(60.,320.,dist);
 vec3 grit=texture(photoGround,vec3(metres*.31,2.)).rgb,wide=texture(photoGround,vec3(metres*.043,2.)).rgb;
 float g=dot(mix(wide,grit,.35+.35*near),vec3(.27,.61,.12));
 vec4 patchy=texture(field,p*.0061);
 vec3 tone=mix(vec3(.365,.330,.268),vec3(.440,.405,.335),smoothstep(.30,.72,patchy.r));
 tone=mix(tone,vec3(.280,.268,.240),smoothstep(.58,.80,patchy.a)*.55);
 vec3 rubble=tone*(.52+1.05*g);
 float wall=smoothstep(.07,.26,slope);
 if(wall>0.){
   float warp=(texture(field,p*.011).r-.5)*9.;
   float bed=texture(field,vec2((height+warp)*.013,.37+metres.x*.0009)).a;
   float crack=texture(field,vec2(dot(metres,vec2(.71,.70))*.034,height*.0016)).g;
   float column=texture(field,vec2(dot(metres,vec2(.69,-.72))*.11,height*.004)).r;
   vec3 rock=mix(vec3(.330,.308,.262),vec3(.440,.405,.335),smoothstep(.34,.66,bed))*(.76+.32*crack+.14*column)*(.84+.40*g);
   rubble=mix(rubble,rock,wall);
 }
 return mix(col,rubble,amount);
}
`;

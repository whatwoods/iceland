// 本地 OSM 的雷尼斯主停车场轮廓，坐标为 ISN93 米。
const outline = [[497701,322147],[497713,322141],[497715,322148],[497772,322123],
  [497785,322102],[497784,322091],[497790,322087],[497785,322078],
  [497779,322079],[497773,322066],[497720,322085],[497701,322094],[497688,322125]];

// 地面车辙和两排静态车共用本地轴与间距。
export const reynisLot = { x:497736, y:322109, c:Math.cos(-.365), s:Math.sin(-.365), pitch:6.5, offset:10 };

export function inParking(x,y) {
  if (x<497688 || x>497790 || y<322066 || y>322148) return false;
  let inside=false;
  for(let i=0,j=outline.length-1;i<outline.length;j=i++){
    const [ax,ay]=outline[i],[bx,by]=outline[j];
    if((ay>y)!==(by>y) && x<ax+(bx-ax)*(y-ay)/(by-ay)) inside=!inside;
  }
  return inside;
}
export const parkingGLSL = `
bool reynisParking(vec2 p){
 if(p.x<497688. || p.x>497790. || p.y<322066. || p.y>322148.)return false;
 const vec2 pts[${outline.length}]=vec2[](${outline.map(([x,y])=>'vec2('+x+'.,'+y+'.)').join(',')});
 bool inside=false;vec2 b=pts[${outline.length-1}];
 for(int i=0;i<${outline.length};i++){
   vec2 a=pts[i];
   if((a.y>p.y)!=(b.y>p.y) && p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y))inside=!inside;
   b=a;
 }
 return inside;
}
// 雷尼斯碎石场内的通道和倒车痕，用场地局部米坐标避免浮动原点切换时纹理漂移。
vec3 parkingGravel(vec2 delta,vec3 chips,vec2 grit,float wet,float pixel){
 vec2 axis=vec2(${reynisLot.c},${reynisLot.s});
 vec2 p=vec2(dot(delta,axis),dot(delta,vec2(-axis.y,axis.x)));
 float lane=abs(p.y+.48*sin(p.x*.17)+.17*(grit.x-.5));
 float bay=abs(mod(p.x+${reynisLot.pitch*.5},${reynisLot.pitch})-${reynisLot.pitch*.5});
 float span=1.-smoothstep(32.,39.,abs(p.x));
 float turn=smoothstep(3.,7.,abs(p.y))*(1.-smoothstep(${reynisLot.offset+1}.,${reynisLot.offset+3}.,abs(p.y)))*span;
 float track=min(abs(lane-.83),abs(lane-2.63));
 float print=1.-smoothstep(.12,.32+pixel,abs(bay-.79+grit.y*.11));
 float rut=max(turn*print,(1.-smoothstep(.15,.53+pixel,track))*span);
 float compressed=max(turn*(1.-smoothstep(1.,1.63,bay)),span*(1.-smoothstep(2.8,4.2,lane)));
 rut*=1.-smoothstep(.12,.56,pixel);
 float damp=wet*(.16+.34*smoothstep(.43,.72,grit.x+.14*rut));
 return chips*vec3(.68,.66,.65)*(1.05-.16*compressed-.19*rut+.26*(grit.y-.5))*(1.-damp);
}`;

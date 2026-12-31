// 高压水束被空气撕开，重水滴落回喷口附近，轻汽沿主风向越过水柱。
export const breakJet = `
 float rim=fract(seed*53.7);
 float spreadTime=smoothstep(.04,.75,k);
 vec2 radial=vec2(cos(ang),sin(ang));
 if(mist){
   p.xz+=vec2(1.,.45)*k*(3.+wind*6.)+radial*spreadTime*1.5;
   size*=1.62;
   fade*=1.68;
 }else{
   // 初速和滞空时间匹配约二十余米高的喷柱，余压水团落在它的两侧。
   float power=smoothstep(14.,39.,spray.z);
   p.y*=.88-.26*power;
   p.xz+=radial*(.48+spreadTime*(.65+rim*rim*3.2)+k*(1.-power)*2.);
   p.xz+=vec2(1.,.45)*(.8+wind*2.8)*k*k;
   float core=1.-smoothstep(.32,.76,rim);
   size*=mix(1.35,.44,spreadTime)*(.48+.93*core);
   p.y+=position.x*dot(radial,vec2(.65,.29))*spreadTime*size;
   fade*=mix(.61,.28,spreadTime);
 }
`;

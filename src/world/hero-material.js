export const atlasCell = `
vec3 sampleCell(sampler2D atlasMap,vec2 cell,vec2 uv){
  return textureGrad(atlasMap,(cell+.008+.984*fract(uv))*.5,dFdx(uv)*.492,dFdy(uv)*.492).rgb;
}
`;

// 实拍式正射图集按米投影；悬挑外檐和朝上的湿岩使用不同苔盖。
export const heroSurface = `
// 哈帕低层能透过玻璃看到暗楼板与门厅，高处更多映出天空。
vec3 harpaPane(vec3 glass,vec3 light,vec2 face,vec2 back,float seed,float fold){
  float lobby=1.-smoothstep(3.,18.,face.y);
  float floorEdge=abs(fract((back.y+.4)/6.3)-.5);
  float deck=smoothstep(.431,.478,floorEdge);
  float panel=smoothstep(.21,.88,seed);
  float dust=texture2D(field,face*vec2(.27,.035)).r;
  vec3 tint=mix(vec3(.61,.76,.79),vec3(.93,.97,.91),panel);
  vec3 pane=mix(glass,vec3(dot(glass,vec3(.26,.64,.10))),.30*daylight);
  pane*=tint*(.91+.15*dust)*(1.-.38*fold);
  return mix(pane,vec3(.084,.09,.09)*light,daylight*(.13+.45*lobby)*deck);
}
${atlasCell}
vec3 heroColor(float k,vec2 face,vec3 surfaceNormal,vec3 local,vec3 V,float grain){
  vec2 st=face*.12;
  vec3 stone=sampleCell(heroAtlas,vec2(step(20.5,k),1.),st);
  vec3 result=stone;
  if(k==37.){
    vec2 uv=local.xz*.39;
    vec3 pebbles=sampleCell(waterAtlas,vec2(0),uv);
    vec3 gravel=sampleCell(waterAtlas,vec2(0),uv*.43+grain*.27);
    result=mix(pebbles,gravel,.29)*mix(.66,1.03,grain);
  }
  else if(k==39.){
    float snow=smoothstep(170.,460.,local.y+grain*45.)*smoothstep(.18,.69,surfaceNormal.y);
    result=mix(stone*vec3(.70,.77,.85),vec3(.78,.85,.89),snow);
  }
  else if(k==40.){
    vec3 basalt=sampleCell(heroAtlas,vec2(1),face*vec2(.049,.075));
    float band=smoothstep(.15,.85,texture2D(field,face*vec2(.035,.16)).g);
    result=basalt*mix(vec3(1.02,.85,.68),vec3(1.28,1.03,.75),band);
  }
  else if(k==41.)result=vec3(.30,.38,.135)*(.74+.43*grain);
  else if(k==42.)result=vec3(.84,.72,.32);
  else if(k==38.){
    float ledge=smoothstep(.24,.68,surfaceNormal.y+.18*sin(local.y*.39+local.x*.013));
    result=mix(stone*vec3(.76,.74,.63),vec3(.30,.36,.13)*(.78+.45*grain),ledge);
  }
  else if(k<21.5 || k==26.){
    float moss=smoothstep(.05,.57,surfaceNormal.y+(grain-.5)*.47);
    if(k==26.)moss=.82;
    vec3 green=mix(vec3(.23,.30,.056),vec3(.56,.56,.14),grain);
    if(k==20. || k==26.){
      vec2 broad=face*vec2(.020,.024)+vec2(.27,.39);
      vec2 mirrored=1.-abs(2.*fract(broad*.5)-1.);
      vec3 cliff=textureGrad(photoGround,vec3(mirrored.x,1.-mirrored.y,4.),dFdx(broad),dFdy(broad)).rgb;
      stone=mix(stone,cliff,.88);
      green=mix(green,cliff*vec3(1.08,1.21,.88),.69);
      moss*=.65;
    }
    float wet=smoothstep(.34,.76,texture2D(field,face*vec2(.10,.022)).r)*(1.-moss);
    result=mix(stone*(1.-wet*.29),green*(.56+.85*stone.g),moss)+wet*.06*pow(1.-abs(dot(surfaceNormal,V)),3.);
  }
  else if(k==22.)result=sampleCell(heroAtlas,vec2(0),face*.19)*vec3(1.14,1.11,1.05);
  else if(k==23. || k==36.){
    vec3 ice=sampleCell(heroAtlas,vec2(1,0),face*(k==23.?.017:.45));
    float rim=pow(1.-abs(dot(surfaceNormal,V)),2.);
    vec3 glacial=mix(ice*vec3(.66,1.,1.08),vec3(.84,.94,.99),.22+.30*max(0.,surfaceNormal.y)+.32*rim);
    float bend=sin(local.z*.0018)*141.+sin(local.z*.0064)*26.;
    float moraine=min(abs(local.x-bend-234.),abs(local.x-bend+460.));
    float ash=(1.-smoothstep(7.,29.,moraine))*(.58+.29*grain);
    result=mix(glacial,vec3(.20,.23,.23),ash);
  }
  else if(k==24.){
    float angle=atan(local.z,local.y-1.39);
    vec2 skin=vec2(local.x*.59,angle*.76);
    vec3 metal=sampleCell(waterAtlas,vec2(0,1),skin);
    float span=abs(fract(skin.x+.5)-.5);
    float aa=min(.18,fwidth(skin.x));
    float seam=(1.-smoothstep(.009,.032+aa,span))*(1.-smoothstep(.04,.18,aa));
    float rivet=1.-smoothstep(.08,.24,length(vec2(seam>.04?span*9.:1.,fract(angle*16.)-.5)));
    float oxide=texture2D(field,skin*.33+vec2(.06,.2)).r;
    float drip=texture2D(field,vec2(local.x*1.3,local.y*.17)).g;
    float corrosion=smoothstep(.45,.82,.6*oxide+.4*drip+.11*seam);
    float low=1.-smoothstep(.26,1.36,local.y);
    vec3 skinColor=mix(metal,vec3(.55,.54,.50),.32);
    result=skinColor*mix(vec3(1.),vec3(.66,.48,.36),corrosion)
      *(1.-.23*seam-.31*rivet-.47*low);
    // 透过舷窗才看得到对面的内壁。机头凹痕的法线也会偏转，不能据此判内外。
    float across=dot(V.xz,vec2(-axisX.z,axisX.x));
    float inside=smoothstep(.18,.72,-across*local.z)*(1.-smoothstep(1.1,1.46,abs(local.z)));
    result*=1.-.81*inside;
  }
  else if(k==25.)result=vec3(.41,.14,.092)*(.7+.45*grain);
  else if(k==34.)result=sampleCell(waterAtlas,vec2(0,0),face*.78)*(.78+.27*grain);
  else if(k==29.)result=mix(vec3(.087,.14,.17),horizonColor(reflect(-V,surfaceNormal)),.24);
  else if(k==33.)result=vec3(.29,.23,.15)*(.66+.55*grain);
  else if(k==35.)result=vec3(.27,.29,.29)*(.7+.41*grain);
  else {
    vec3 paint=k==27.?vec3(.57,.16,.095):k==28.?vec3(.90,.89,.84):k==30.?vec3(.115,.126,.12):
    k==31.?vec3(.52,.72,.78):vec3(.83,.84,.78);
    float boards=fract(face.y*5.2);
    result=paint*(.95-.20*(1.-smoothstep(.015,.07+fwidth(boards),boards))+.045*grain);
  }
  return result;
}`;

export const civicSurface = `
// 错缝铺装。斜视时让砖缝和单砖色差一起退掉。
vec3 streetStone(vec2 uv, vec3 paint, bool walk, float grain){
  float across=abs(uv.x);
  vec2 grid=uv*(walk?vec2(4.16667,6.25):vec2(1.22,2.04));
  vec2 width=fwidth(grid);
  grid.x+=.5*mod(floor(grid.y),2.);
  float fade=1.-smoothstep(.36,1.25,max(width.x,width.y));
  vec2 d=abs(fract(grid+.5)-.5);
  vec2 aa=max(.5*width,vec2(.003));
  vec2 gap=walk?vec2(.021,.031):vec2(.009,.015);
  vec2 joint=1.-smoothstep(gap-aa,gap+aa,d);
  float block=fract(41.71*fract(dot(floor(grid),vec2(.1391,.2417))))-.5;
  float grit=texture(photoGround,vec3(uv*.38,11.)).r;
  float chips=texture2D(field,uv*1.73).a;
  float wear=smoothstep(.48,.84,.44*grain+.56*chips+.14*block*fade+.20*joint.y*fade);
  vec3 stone=vec3(.35,.34,.32);
  if(walk){
    float lane=smoothstep(2.14,2.18,across);
    stone=mix(mix(paint,stone,.36+.58*wear),vec3(.42,.40,.36),lane);
    float kerb=smoothstep(2.49,2.52,across);
    stone=mix(stone,vec3(.165,.161,.155)*(.72+.72*grit),kerb);
    stone*=1.-.28*(1.-smoothstep(.012,.07,abs(across-2.52)));
    fade*=1.-kerb;
  }else{
    // 雕像为圆心。放射步道用浅花岗石，深色小方砖勾出环道和两侧镶边。
    vec2 q=uv-vec2(-5.,42.);
    float r=length(q),lane=abs(sin(6.*atan(q.x,q.y+.001)+.42))*r/6.;
    float band=min(abs(r-12.),min(abs(r-32.),lane));
    float aaBand=clamp(fwidth(r)*.5,.05,.8);
    float path=1.-smoothstep(1.58-aaBand,1.58+aaBand,band);
    stone=mix(vec3(.41,.399,.38),vec3(.61,.604,.58),path);
    stone*=1.-.54*(1.-smoothstep(.18,.25+aaBand,abs(band-1.63)));
    stone*=1.-.18*architectureJoint(r*.25,.032);
    float foot=length(max(abs(uv-vec2(-5.,42.))-vec2(2.55,3.05),vec2(0.)));
    stone*=.60+.4*smoothstep(0.,1.65,foot);
  }
  return stone*(.53+.73*grit+.21*grain+.18*chips+fade*(.23*block-.45*max(joint.x,joint.y)));
}
// 两翼六边柱节距 .92 米，塔身的细肋节距 .68 米。
vec3 castStone(float kind,vec2 face,float grain){
  vec2 uv=vec2(local.x+local.z*.37,local.y);
  float run=texture2D(field,uv*vec2(.62,.026)).r;
  float sand=texture(photoGround,vec3(face*.58,11.)).r;
  float joint=architectureJoint(local.y/2.65,.008)*(1.-abs(normalize(objectNormal).y));
  float side=abs(local.x), groove=0.;
  if(kind==62.&&local.z<15.&&local.y>1.){
    float wing=architectureJoint((side-4.546)/.92,.105);
    float rib=architectureJoint((side-1.94)/.68,.09);
    groove=mix(wing*step(4.65,side),rib*step(1.95,side),step(12.,local.z));
    groove*=smoothstep(2.,5.,local.z)*(1.-smoothstep(54.,56.,local.y));
  }else if(kind==74.){
    groove=architectureJoint((side-6.9)/.96+.5,.094)*step(11.,local.z);
  }
  float stain=smoothstep(.43,.74,run*.85+.15*grain);
  float damp=1.-smoothstep(.1,3.2,local.y+grain);
  return vec3(.701,.674,.622)*(.80+.29*sand+.16*grain-.21*stain-.19*joint-.31*groove-.28*damp);
}
`;

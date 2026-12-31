// 路缘顶石随侧立面通缝。宽度按实际米数，避免在窄街上跟着路幅一起缩小。
export const streetFinish = `
  // 按街道里程定位开挖回填和铸铁检修盖。避开路口、标线和积雪。
  if(abs(v.z+.25)<.001 && lat<=1. && dist<72.){
    float visibilityM=(1.-smoothstep(29.,72.,dist))*(1.-cover_);
    float aa=max(.004,pixel*.62);
    float margin=(1.-lat)*halfRoad;
    float dust=1.-smoothstep(.0,.46+.43*(chips-.5)+.18*grain,margin);
    c=mix(c,vec3(.40,.366,.308)*(.75+.47*aggregate.r),dust*.53*visibilityM);
    c*=1.-.36*visibilityM*(1.-smoothstep(.0,.105,margin));
    float slab=floor(q.y/32.);
    float pick=hash(vec2(slab,halfRoad));
    vec2 service=q-vec2((pick>.5?1.:-1.)*halfRoad*.59,32.*slab+6.+19.*fract(pick*13.));
    vec2 box=abs(service)-vec2(.51+.18*pick,1.03+.87*pick);
    float cut=max(box.x,box.y)+.068*(chips-.5)+.022*grain;
    float tar=1.-smoothstep(-aa,aa,cut);
    float seal=stripeCoverage(abs(cut),.019,aa);
    c*=1.-visibilityM*(.145*tar+.31*seal);
    float radius=length(service);
    if(radius<.46){
      float rim=stripeCoverage(abs(radius-.319),.013,aa);
      float ring=stripeCoverage(abs(radius-.246),.009,aa);
      vec2 grid=abs(fract(mat2(16.,16.,-16.,16.)*service)-.5);
      float tread=smoothstep(.20,.36,min(grid.x,grid.y))*(1.-smoothstep(.01,.04,pixel));
      vec3 iron=vec3(.209,.203,.189)*(.97+.55*tread+.25*grain-.68*rim-.47*ring);
      c=mix(c,iron,(1.-smoothstep(.354-aa,.354+aa,radius))*visibilityM);
    }
    float seam=margin-.39+.052*(chips-.5)+.092*(shoulder-.5);
    c*=1.-.32*stripeCoverage(abs(seam),.009,aa)*smoothstep(.37,.57,repair)*visibilityM;
  }
  if(v.z<-.5 || (v.z>-.4 && v.z<0. && lat>1.)){
    float outM=max(0.,lat-1.)*halfRoad;
    float aaM=clamp(fwidth(outM),.002,.09);
    float curb=1.-smoothstep(.176-aaM,.18+aaM,outM);
    vec2 uvM=vec2(v.y,local.y);
    if(N.y>.5)uvM.y=outM;
    vec4 speck=texture2D(field,uvM*1.84);
    float pitM=texture(photoGround,vec3(N.y>.5?tile*.76:uvM*.76,13.)).r;
    float nick=(speck.a-.5)*.013;
    float gapM=abs(outM-.18+nick);
    float rimM=abs(fract(v.y+.5)-.5);
    float jointM=1.-smoothstep(.005,.012+min(.09,fwidth(v.y)),rimM);
    float dirtM=.53*speck.r+.31*shoulder+.16*chips;
    vec3 stoneM=vec3(.413,.401,.373)*(.91+.20*hash(vec2(floor(v.y),7.))-.37*jointM);
    c=mix(c*vec3(1.53,1.54,1.57),stoneM*1.34,curb);
    c*=clamp(.76+.61*pitM+.42*(speck.b-.5)+.34*(dirtM-.5),.5,1.26);
    c*=1.-.35*(1.-smoothstep(.002,.008+aaM,gapM));
    c*=1.+.19*(1.-smoothstep(.0,.018+aaM,outM))*step(.5,N.y)-.19*wetness;
    float soilM=smoothstep(1.32,1.49,outM+.36*(dirtM-.5)+.21*grain+.18*(chips-.5));
    float replaced=step(.86,hash(vec2(floor(v.y*.51),floor(outM*2.))));
    c*=1.-.095*replaced*(1.-curb)-.18*jointM*(1.-curb);
    c=mix(c,vec3(.17,.151,.103)*(.70+.55*chips),soilM*.72);
  }
`;

// 背光墙脚、沿壁双管和抱箍。用里程和离地高度保证曲线段连续。
export const tunnelFinish = `
  // 挑出的门圈只有立面和内缘，里程与横距均为零。
  if(v.z==2.&&v.x==0.&&v.y==0.){
    float castT=texture(photoGround,vec3((tile+vec2(local.y))*.32,13.)).g;
    c*=.69+1.1*castT+.16*grain;
  }
  if(tunnelWall&&v.x>.37){
    float dyT=clamp(fwidth(v.x),.002,.2);
    float dsT=clamp(fwidth(v.y),.002,.5);
    vec2 uvT=vec2(v.y,v.x);
    // 拱顶按水平面投影，避免用逐三角形求出的切线作纹理坐标。
    float domeT=smoothstep(3.65,4.55,v.x);
    vec3 aggregateT=mix(texture(photoGround,vec3(uvT*.48,14.)).rgb,texture(photoGround,vec3(tile*.48,14.)).rgb,domeT);
    vec2 bumpT=mix(texture(photoResponse,vec3(uvT*.48,10.)).rg,texture(photoResponse,vec3(tile*.48,10.)).rg,domeT)-.5;
    float wetT=texture2D(field,uvT*vec2(.73,.055)).a;
    float depositT=smoothstep(.51,.83,wetT)*(1.-domeT);
    float stoneT=dot(aggregateT,vec3(.25,.59,.16));
    float roughT=mix(texture2D(field,uvT*.38).r,texture2D(field,tile*.38).r,domeT);
    float ringT=abs(mod(v.y+3.,6.)-3.);
    float seamT=(1.-smoothstep(.016,.036+dsT,ringT))*(1.-smoothstep(.12,.48,dsT));
    c=vec3(.355,.36,.367)*(.52+1.33*stoneT-.24*depositT+.31*grain+.36*(roughT-.5)-.31*seamT);
    vec3 bumpNormalT=mix(along_*bumpT.x+vec3(0.,bumpT.y,0.),vec3(bumpT.x,0.,-bumpT.y),domeT);
    Nd=normalize(round_+.73*bumpNormalT);
    c*=.73+.27*smoothstep(.26,1.32,v.x);
    float courseT=1.-smoothstep(.91-dyT,.94+dyT,v.x);
    c=mix(c,c*vec3(.60,.63,.67),courseT);
    float railT=abs(v.x-2.12)-.087;
    float shadeT=1.-smoothstep(.02,.136+dyT,abs(railT+.032));
    float wallT=1.-smoothstep(.06,.16,dyT);
    float conduitT=1.-smoothstep(.035-dyT,.044+dyT,abs(railT));
    float hoopT=(1.-smoothstep(.021,.03+dsT,abs(mod(v.y+1.5,3.)-1.5)))*(1.-smoothstep(.14,.17+dyT,abs(v.x-2.12)));
    c*=1.-.44*shadeT*wallT;
    c=mix(c,vec3(.102,.116,.123)+.195*(1.-smoothstep(.0,.024+dyT,abs(railT+.016))),conduitT*wallT);
    c=mix(c,vec3(.39,.38,.35),hoopT*wallT*(1.-smoothstep(.09,.32,dsT)));
  }
`;

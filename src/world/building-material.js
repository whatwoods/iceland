import * as T from 'three';
import { skyPhotoGLSL } from './climate.js';
import { claddingGLSL } from './building-style.js';

const varyings = `
varying vec2 wallPoint;
varying float aboveGrade;
flat varying vec4 wallFace;
flat varying vec4 building;
flat varying vec4 wallSun;
varying vec3 wallEye;
`;

const openings = `
float boxCover(vec2 p,vec2 halfSize,float aa){
  vec2 q=abs(p)-halfSize;
  return 1.-smoothstep(-aa,aa,max(q.x,q.y));
}
float ruled(float coordinate,float pitch,float width){
  float pixel=fwidth(coordinate);
  float d=abs(fract(coordinate/pitch+.5)-.5)*pitch;
  return (1.-smoothstep(width*.5,width*.5+pixel,d))*(1.-smoothstep(.23*pitch,.61*pitch,pixel));
}
// 窗后数米的墙、地板和顶面有不同的视差；室内灯和店架用同一组交点遮挡。
vec3 roomInterior(vec2 inner,vec2 hole,vec2 sight,float family,bool display,bool home,out float light){
  vec2 ray=-sight;
  vec2 bounds=hole+vec2(display?.53:.34,.39);
  vec2 wallDist=(bounds-sign(ray)*inner)/max(abs(ray),vec2(.001));
  float depth=display?2.6:1.93;
  float hit=max(.01,min(depth,min(wallDist.x,wallDist.y)));
  vec2 at=inner+ray*hit;
  bool side=wallDist.x<=min(wallDist.y,depth),cap=wallDist.y<min(wallDist.x,depth);
  float x=side?hit-depth*.5:at.x;
  vec3 finish=mix(vec3(.18,.145,.105),vec3(.25,.267,.241),family);
  vec3 room=finish*(side?.71:1.);
  if(cap)room=at.y>0.?vec3(.34,.32,.265):vec3(.095,.082,.068);
  float cov=.005+min(.12,max(fwidth(inner.x),fwidth(inner.y)));
  if(!cap){
    if(display){
      float y=at.y+bounds.y;
      float shelf=ruled(y,.58,.038);
      float cell=floor(x/.22);
      float h=.12+.23*roomSeed(vec2(cell+family,floor(y/.58)));
      float stock=(1.-smoothstep(h,h+cov,mod(y,.58)))*smoothstep(.017,.045+cov,abs(fract(x/.22)-.5)*.22);
      room=mix(room,finish*(.29+.48*fract(cell*.61+family)),stock*.8);
      room=mix(room,vec3(.27,.217,.158),shelf*.92);
    }else{
      float panel=boxCover(vec2(x+.47*(family-.5),at.y-.20),vec2(.28+family*.16,.22),cov);
      room=mix(room,vec3(.094,.106,.094),panel*.57);
      float desk=(1.-smoothstep(-.46,-.39+cov,at.y))*step(.21,family);
      room=mix(room,vec3(.066,.064,.054),desk*.84);
      float shelf=boxCover(vec2(x-.23,at.y+.36),vec2(.59,.042),cov);
      float spine=ruled(x,.12,.056)*boxCover(vec2(x-.43,at.y+.18),vec2(.25,.14),cov);
      room=mix(room,vec3(.47,.36,.235),max(shelf,spine)*.84);
    }
  }
  float fixture=cap&&at.y>0.?boxCover(vec2(at.x,hit-depth*.52),vec2(display?.48:.18,.078),cov):0.;
  light=.11+.84*dot(room,vec3(.30,.52,.18))+fixture*.63;
  // 吊灯在房间中间，与背墙、窗帘分别按深度偏移。先撞到侧墙时看不到灯。
  if(home&&family>.42){
    float reach=.85+.42*fract(family*3.7);
    vec2 bulb=vec2((fract(family*8.3)-.5)*hole.x,hole.y*.41);
    vec3 delta=vec3(at-bulb,hit-reach);
    float pool=1./(.78+dot(delta,delta));
    light*=.67+pool*.85;
    if(reach<hit){
      vec2 q=inner+ray*reach-bulb;
      float shade=boxCover(q,vec2(clamp(.148-.57*q.y,.08,.22),.092),cov);
      float cord=(1.-smoothstep(.007,.007+cov,abs(q.x)))*step(.07,q.y)*(1.-smoothstep(.016,.07,cov));
      room*=1.-.88*cord;
      room=mix(room,vec3(.39,.34,.25),shade);
      light=mix(light*(1.-cord),.54+.19*(1.-smoothstep(-.09,.09,q.y)),shade);
    }
  }
  return room*(.47+.30*(1.-hit/depth))+.027*fixture;
}
`;

// 用现有的普通深度图做四点比较，斜向檐口的阴影在一个阴影像素内平滑过渡。
export const buildingShadow = `
#include <shadowmap_pars_fragment>
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_BASIC)
float buildingPCF(sampler2D sm,vec2 size,float intensity,float bias,float radius,vec4 coord){
  vec3 p=coord.xyz/coord.w;
  if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.))))return 1.;
  vec2 pix=p.xy*size-.5, f=fract(pix), st=(floor(pix)+.5)/size, texel=1./size;
  float test=p.z+bias;
  vec4 coverage=step(vec4(test),vec4(texture2D(sm,st).r,texture2D(sm,st+vec2(texel.x,0.)).r,texture2D(sm,st+vec2(0.,texel.y)).r,texture2D(sm,st+texel).r));
  return mix(1.,mix(mix(coverage.x,coverage.y,f.x),mix(coverage.z,coverage.w,f.x),f.y),intensity);
}
#define getShadow buildingPCF
#endif
`;

// 实例的父节点只作浮动原点平移。BoxGeometry 的 X/Z 负面绕 Y 轴翻转，
// Y 负面绕 X 轴翻转；和完整模型保持相同的对角线及三角形绕序。
function boxFaces(shader) {
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    vec3 facePosition=position,faceNormal=normal;
    vec3 toEye=cameraPosition-modelMatrix[3].xyz-instanceMatrix[3].xyz;
    if(!isOrthographic && dot(toEye,mat3(instanceMatrix)*normal)<0.){
      faceNormal=-normal;
      facePosition*=normal.y!=0.?vec3(1.,-1.,-1.):vec3(-1.,1.,-1.);
    }
    #define position facePosition
    #define normal faceNormal
    `);
}

// 踏步、烟囱、檐沟、栏杆：按米铺一层污渍，朝上的面冬天积雪。
export function fittingMaterial(climate) {
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    boxFaces(shader);
    for (const name of ['field', 'winter', 'wetness']) shader.uniforms[name] = climate.u[name];
    shader.vertexShader = 'varying vec2 stain;varying float upward;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 metre=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        stain=(abs(normal.y)>.5?metre.xz:vec2(metre.x+metre.z,metre.y*.6))*.52+fract(instanceMatrix[3].xz*vec2(27.,14.)/192.);
        upward=normal.y;`);
    shader.fragmentShader = 'varying vec2 stain;varying float upward;uniform sampler2D field;uniform float winter,wetness;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec4 grime=texture2D(field,stain);
        diffuseColor.rgb*=(.74+.36*grime.r+.10*(grime.b-.5))*(1.-.22*wetness);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.76,.80,.84),winter*step(.5,upward)*(.62+.3*grime.a));`);
  };
  return material;
}

// 同一个窗洞用于遮挡墙面、凹进窗框、室内透视和玻璃反射，窄窗框随像素足迹淡出。
export function buildingMaterial(climate, maps) {
  const material = new T.MeshLambertMaterial();
  const mineral = new T.TextureLoader().load('./tex/rough-concrete.webp');
  mineral.wrapS = mineral.wrapT = T.RepeatWrapping;
  material.onBeforeCompile = (shader) => {
    boxFaces(shader);
    shader.uniforms.mineral = { value: mineral };
    for (const name of ['linearOutput','daylight','sun','cloud','skyK','wetness','cloudPhoto','field','carReflection','localReflection','reflectionCenter'])
      shader.uniforms[name] = climate.u[name];
    shader.uniforms.clapboard = { value: maps };
    shader.vertexShader = varyings + 'uniform vec3 sun;attribute vec4 wallGrades;attribute vec2 buildingInfo;attribute vec3 buildingStyle;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        bool end=abs(normal.x)>.5;
        float width=end?size.z:size.x, height=size.y-buildingInfo.x;
        float side=end?(normal.x>0.?1.:3.):(normal.z>0.?0.:2.);
        vec2 address=floor(mod(instanceMatrix[3].xz,192.)+.49);
        float seed=fract(dot(address,vec2(.1233,.0471))+size.x*.063+size.z*.023);
        wallFace=vec4(width,height,seed,abs(normal.y)>.5?-1.:float(abs(side-buildingInfo.y)<.5));
        vec2 groundPair=mix(wallGrades.xy,wallGrades.zw,position.x+.5);
        aboveGrade=instanceMatrix[3].y+position.y*size.y-mix(groundPair.x,groundPair.y,position.z+.5);
        wallPoint=vec2((end?position.z:position.x)*width,(position.y+.5)*size.y-buildingInfo.x);
        vec3 eye=cameraPosition-(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        vec3 tangent=normalize(mat3(modelMatrix)*(end?instanceMatrix[2].xyz:instanceMatrix[0].xyz));
        vec3 outward=normalize(mat3(modelMatrix)*(end?sign(normal.x)*instanceMatrix[0].xyz:sign(normal.z)*instanceMatrix[2].xyz+vec3(0.,normal.y,0.)));
        wallEye=vec3(dot(eye,tangent),eye.y,dot(eye,outward));
        building=vec4(buildingStyle,buildingInfo.x);
        // 太阳在墙面坐标里的方向；w 是檐口方向（1 有挑檐）和端面标记（2）。
        wallSun=vec4(dot(sun,tangent),sun.y,dot(sun,outward),float(end?size.z>=size.x:size.x>=size.z)+(end?2.:0.));
      `);
    shader.fragmentShader = varyings +
      'uniform float linearOutput,daylight,cloud,wetness,localReflection;uniform vec3 sun,reflectionCenter;uniform sampler2D cloudPhoto,clapboard,field,mineral;uniform samplerCube carReflection;\n' +
      skyPhotoGLSL + claddingGLSL + openings + shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',buildingShadow)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float glass=0., lamp=0., sunlight=1., skyline=0.;
        vec2 wallTilt=vec2(0.), paneTilt=vec2(0.);
        vec3 emission=vec3(0.);
        if(wallFace.w>=0.){
          float type=mod(building.x,16.), skin=mod(floor(building.x/16.),8.), win=mod(floor(building.x/128.),8.), frameTone=floor(building.x/1024.);
          float floors=max(1.,building.z), seed=wallFace.z;
          bool apartment=type==2., shop=type==3., civic=type==4., factory=type==5., barn=type==6.;
          bool garage=type==7., chapel=type==8., greenhouse=type==9.;
          bool dormer=type==13., oldWin=win<.5&&!dormer||dormer, flank=wallSun.w>1.5;
          bool shed=factory||barn||garage, publicFront=shop||civic;
          bool front=wallFace.w>.5&&!dormer;
          bool home=!publicFront&&!shed&&!chapel&&!greenhouse&&!dormer;
          float height=wallFace.y, width=wallFace.x, story=height/floors;
          vec2 p=wallPoint;float aa=clamp(max(fwidth(p.x),fwidth(p.y))*.59,.002,.30);
          float row=clamp(floor(p.y/story),0.,floors-1.);
          float units=front?max(1.,building.y):1.;
          float moduleWidth=width/units;
          float moduleId=min(units-1.,floor((p.x+.5*width)/moduleWidth));
          float u=p.x+width*.5-(moduleId+.5)*moduleWidth;
          float entryWidth=shed?(garage?min(2.68,moduleWidth*.80):clamp(moduleWidth*.52,2.6,4.8)):
            publicFront?min(2.35,moduleWidth*.45):min(1.13,moduleWidth*.48);
          float entryHeight=shed?min(height*.81,4.55):min(story*.84,publicFront?2.62:2.13);
          bool doorwayRow=front && row==0.;
          float margin=doorwayRow?min(moduleWidth*.49,entryWidth*.5+(shed?.60:.26)):0.;
          float run=doorwayRow?max(.16,moduleWidth*.5-margin):moduleWidth;
          float along=doorwayRow?abs(u)-margin:u+.5*moduleWidth;
          bool display=shop && front && row<.5;
          float interval=greenhouse?1.15:shed?(garage?3.1:4.5):publicFront?(display?3.6:3.25):apartment?3.15:oldWin?2.35:3.45;
          float count=max(1.,floor(run/interval+.52)), bay=run/count;
          float index=clamp(floor(along/bay),0.,count-1.);
          float code=moduleId*17.+index+(doorwayRow&&u<0.?31.:0.);
          float family=roomSeed(vec2(seed*37.+code,row*8.1+floor(wallFace.w)));
          // 同一铺面的橱窗、招牌和入口同步开灯。
          float tenant=roomSeed(vec2(seed*49.+moduleId,3.3));
          float shopLight=.14+.86*step(.18,tenant);
          vec2 center=vec2((index+.5)*bay,row*story+min(story*.54,1.64));
          float wide=roomSeed(vec2(seed*53.+floor(wallFace.w),7.+floor(index*.5)));
          float halfWidth=min(bay*.37,oldWin?.47+.17*step(.72,wide):apartment||win==2.?.72+.38*step(.45,wide):.52+.46*step(.48,wide));
          float halfHeight=oldWin?min(.76,story*.262):min(.66,story*.225);
          if(shop||civic){halfWidth=display?bay*.447:min(bay*.35,1.15);halfHeight=min(story*(display?.33:.244),1.20);}
          if(shed){center.y=height*(garage?.65:.73);halfHeight=garage?.28:min(height*.105,.63);halfWidth=min(bay*.33,1.15);}
          if(chapel){halfWidth=min(.58,bay*.24);halfHeight=min(.98,story*.31);}
          if(greenhouse){center.y=row*story+story*.52;halfWidth=bay*.475;halfHeight=story*.45;}
          // 临街底层留出较高的防溅墙裙。
          if(row==0.&&!shed&&!display&&!greenhouse&&!chapel&&!dormer){
            float lift=min(.38,max(0.,story-center.y-halfHeight-.24));
            center.y+=lift*.61;
            halfHeight-=lift*.39;
          }
          vec2 point=vec2(along,p.y)-center;
          vec2 hole=vec2(halfWidth,halfHeight);
          float enough=step(1.24,run)*float(!garage||!front);
          if(dormer){point=vec2(p.x,p.y-.70);center=vec2(0.,.70);hole=vec2(.47,.50);enough=float(!flank);}
          if(barn)enough*=step(.30,family);
          if(factory&&front)enough*=step(4.,run);
          halfWidth=hole.x;halfHeight=hole.y;
          float window=boxCover(point,hole,aa)*enough;
          bool joinery=oldWin&&!shed||chapel;
          vec2 mould=joinery?vec2(.115,.112):skin==1.||skin==4.?vec2(.030,.030):vec2(.075,.078);
          float casing=boxCover(point,hole+mould,aa)*enough;


          vec4 wear=texture2D(field,p*vec2(.22,.19)+vec2(seed,seed*.87));
          vec4 streak=texture2D(field,p*vec2(.55,.045)+vec2(seed*3.,seed));
          vec4 grit=texture2D(field,p*1.3+seed);
          float grey=dot(diffuseColor.rgb,vec3(.26,.60,.14));
          vec3 paint=mix(diffuseColor.rgb,vec3(grey),.18);
          bool plate=skin==1.||skin==4.;
          // 抹灰住宅的勒脚和外墙同为砂浆，换底色后只算一次纹理和雨痕。
          float cap=building.w>0.?(home?.46:publicFront?.12:.26):0., below=1.-smoothstep(cap-aa,cap+aa,p.y);
          vec3 base=home?mix(vec3(.153,.154,.145),paint,.10):mix(vec3(.30,.295,.27),paint,plate&&!shed?.45:.12);
          float foot=p.y+building.w;
          float plaster=skin==1.?below:0.;
          vec3 wall=cladding(skin,p,mix(paint,base,plaster),seed,mix(dormer?2.:max(p.y,0.),foot,plaster),wear,streak,grit,wetness,wallTilt);
          if(plate&&floors>1.){
            float slab=ruled(p.y+.10,story,.026);
            float joint=ruled(p.x+.5*width,bay,.014);
            wall*=1.-.23*slab-.13*joint*(1.-window);
            wall*=1.+.085*ruled(p.y+.14,story,.015);
          }
          if(skin==2.){
            // 木板的裂漆用实拍图里不含门窗的一块。
            vec2 panelUV=p/vec2(2.85,2.40)+vec2(seed,seed*.71);
            vec2 sampleUV=vec2(.51,.012)+.478*(1.-abs(2.*fract(panelUV*.5)-1.));
            float scan=dot(textureGrad(clapboard,sampleUV,1.3*dFdx(panelUV),1.3*dFdy(panelUV)).rgb,vec3(.26,.59,.15));
            wall*=clamp(.52+.70*scan,.62,1.12);
          }
          // 檐下接不到天光，雨水又把灰留在这里。
          float head=height-p.y;
          wall*=1.-(plate?.48:.55)*exp(-max(head,0.)*2.6)*float(!dormer);
          float edge=abs(p.x)-width*.5+.105;
          float corner=smoothstep(-aa,aa,edge)*(1.-smoothstep(-.05-aa,-.05,abs(p.y+.05)-height));
          vec3 white=mix(vec3(.70,.69,.645),paint,.06)*(.86+.18*wear.r);
          vec3 trim=shed?mix(paint,vec3(.25,.27,.26),.43):publicFront&&height>8.?
            mix(vec3(.20,.21,.205),paint,.25):white;
          if(frameTone>.5)trim=mix(vec3(.10,.115,.115),vec3(.235,.05,.035),step(1.5,frameTone));
          bool boarded=!plate&&!shed;
          wall=mix(wall,trim*.92,corner*float(boarded));
          wallTilt*=1.-corner*float(boarded);
          // 石基：抹过灰的混凝土，老屋的地下室露半扇窗。
          if(skin!=1.){
            vec2 rough;
            vec3 plinth=cladding(1.,p,base,seed,foot,wear,streak,grit,wetness,rough);
            wall=mix(wall,plinth,below);wallTilt=mix(wallTilt,rough,below);
          }
          if(plate||below>0.){
            float sand=texture2D(mineral,p*.42+seed).g-.71;
            float gritFine=texture2D(mineral,p*1.07-seed).g-.71;
            wall*=clamp(.89+sand*1.35+gritFine*1.06,.50,1.25);
            wallTilt+=vec2(sand,gritFine)*.82;
            if(home&&below>0.){
              vec2 block=(p-vec2(0.,cap))/vec2(.62,.28);
              block.x+=.5*mod(floor(block.y),2.);
              vec2 gap=min(fract(block),1.-fract(block))*vec2(.62,.28);
              float mortar=1.-smoothstep(.004,.013+aa,min(gap.x,gap.y)+sand*.024);
              vec3 stone=vec3(.14,.145,.14)*(.72+.47*roomSeed(floor(block)+seed)+2.2*sand);
              wall=mix(wall,mix(stone,vec3(.225,.217,.20),mortar),below*(1.-smoothstep(.04,.15,aa)));
            }
          }
          float ledge=1.-smoothstep(-aa,aa,abs(p.y-cap+.035)-.035);
          if(boarded)wall=mix(wall,trim*.80,ledge);
          wall*=1.-.34*exp(min(p.y-cap,0.)*9.)*below*float(boarded||home);
          if(below>.5&&building.w>.86&&(type==1.||type==11.||type==12.)){
            vec2 cellar=vec2(mod(p.x+.5*width,3.1)-1.55,p.y+.40);
            float room0=step(1.2,width*.5-abs(p.x))*float(!front||abs(u)>1.27);
            float frame0=boxCover(cellar,vec2(.40,.20),aa)*room0,pane0=boxCover(cellar,vec2(.345,.145),aa)*room0;
            wall=mix(wall,trim*.8,frame0);wall=mix(wall,vec3(.020,.024,.024),pane0);
            wallTilt*=1.-frame0;
          }
          wall*=1.-wetness*.13*(1.-smoothstep(-.42,.61,p.y));

          float banner=0.;
          if(shop&&front&&row==0.){
            // 店招：一条色板，夜里从里面打亮。
            banner=boxCover(vec2(p.x,p.y-story+.30),vec2(width*.5-.35,.21),aa);
            vec3 hue=seed<.25?vec3(.33,.055,.035):seed<.5?vec3(.045,.12,.22):seed<.75?vec3(.05,.055,.055):vec3(.42,.40,.35);
            // 有压边的金属牌和向下的灯槽，保留无字立面。
            float band=abs(p.y-story+.30);
            float rim=smoothstep(.145-aa,.171+aa,band);
            wall=mix(wall,mix(hue,vec3(.048,.054,.053),rim),banner);
            wallTilt*=1.-banner;
          }
          vec2 toSun=wallSun.xy/max(.16,wallSun.z);
          if(doorwayRow&&u<0.)toSun.x=-toSun.x;
          toSun=clamp(toSun,vec2(-5.),vec2(5.));
          if(mod(wallSun.w,2.)>.5&&!dormer)sunlight*=smoothstep(-.03-aa,.03+aa,head-toSun.y*(boarded?.26:.16));
          // 窗套、窗台凸在墙外，按太阳方向把影子投到墙上。
          float dropped=max(boxCover(point+toSun*.05,hole+mould,aa+.006),
            boxCover(point+toSun*.10+vec2(0.,halfHeight+.068),vec2(halfWidth+.115,.052),aa+.008))*enough;
          if(joinery)dropped=max(dropped,boxCover(point+toSun*.09-vec2(0.,halfHeight+.094),vec2(halfWidth+.15,.043),aa+.008)*enough);
          sunlight*=1.-dropped*(1.-casing);
          float hug=boxCover(point,hole+mould+.05,.05)*enough*(1.-casing);
          wall*=1.-.22*hug;
          // 窗台两角往下淌的水痕。
          float lower=-(point.y+halfHeight+.12);
          float run0=exp(-max(lower,0.)*1.25)*step(0.,lower)*enough*(1.-smoothstep(halfWidth+.02,halfWidth+.16,abs(point.x)));
          run0*=.35+.65*smoothstep(halfWidth*.55,halfWidth+.03,abs(point.x));
          wall*=1.-(plate?.26:.20)*run0*smoothstep(.30,.72,streak.r)*step(p.y,height);
          wallTilt*=1.-casing;

          float reveal=publicFront?.187:.134;
          vec2 sight=clamp(wallEye.xy/max(.16,wallEye.z),vec2(-3.4),vec2(3.4));
          if(doorwayRow && u<0.)sight.x=-sight.x;
          vec2 inner=point-sight*reveal;
          float pane=window*boxCover(inner,hole-vec2(.041,.047),aa);
          vec2 room=(inner-sight*(.27+.18*family))/max(hole,vec2(.13));
          float roomLight=0.;
          vec3 roomColor=vec3(.071,.085,.080);
          if(pane>.003)roomColor=roomInterior(inner,hole,sight,family,display,home,roomLight);
          float blindLevel=mix(.98,-.47,fract(family*7.31));
          float blind=smoothstep(blindLevel-.016,blindLevel+.016,room.y)*step(.66,family)*float(!shed&&!greenhouse&&!display);
          float fold=inner.x-.085*sight.x;
          float drawBack=home?.19+.56*family:.41+.35*family;
          float curtain=smoothstep(drawBack,drawBack+.075+aa,abs(fold/hole.x+.065*sin(2.6*inner.y+seed*6.)))
            *step(.21,fract(family*9.3))*float(!display&&!shed&&!greenhouse);
          vec3 deep=roomColor;
          vec2 clothX=dFdx(inner)*.09,clothY=dFdy(inner)*.09;
          if(curtain*pane>0.){
            vec2 cloth=.5+.5*clamp((inner-.10*sight)/max(hole,vec2(.12)),vec2(-1),vec2(1));
            vec3 clothScan=textureGrad(clapboard,vec2(.163,.676)+cloth*vec2(.160,.192),clothX,clothY).rgb;
            roomColor=mix(roomColor,(vec3(.18,.17,.14)+clothScan*.93)*(.74+.22*cos(fold*45.)*(1.-smoothstep(.02,.08,aa))),curtain);
          }
          roomColor=mix(roomColor,mix(vec3(.25,.245,.215),vec3(.47,.45,.39),family)*(1.-.25*ruled(inner.y,.065,.019)),blind);
          if(greenhouse){
            vec2 bench=inner-sight*.73;
            float leaf=texture2D(field,bench*vec2(.79,1.7)+vec2(family,.32)).a;
            float greens=1.-smoothstep(-.14,.02,bench.y+halfHeight*.22-.53*(leaf-.5));
            roomColor=mix(vec3(.237,.281,.259)*(.85+.21*wear.r),
                          mix(vec3(.072,.110,.068),vec3(.18,.256,.115),leaf),greens);
            roomColor*=1.-.33*ruled(inner.x-sight.x*1.35,1.16,.048);
          }
          // 窗格：老窗中梃加亮子，宽窗一大扇配一条带气窗的窄扇。
          float bar=joinery?.030:.026,postX=joinery||halfWidth<.6?0.:halfWidth*(wide>.74?.36:-.36);
          float topY=halfHeight*(publicFront?.56:joinery?.34:.42);
          bool vent=joinery||(postX==0.||(inner.x-postX)*postX>0.);
          float post=(1.-smoothstep(bar-aa*.5,bar+aa*.5+.002,abs(inner.x-postX)))*step(.40,halfWidth);
          float cross0=(1.-smoothstep(bar-aa*.5,bar+aa*.5+.002,abs(inner.y-topY)))*float(vent);
          vec2 sash=hole-vec2(.041,.047);
          float rim=1.-boxCover(inner,sash-(joinery?.052:.042),aa);
          float mullion=clamp(max(max(post,cross0),rim),0.,1.);
          if(greenhouse||shed)mullion=clamp(ruled(inner.x,2.*halfWidth,.05)+cross0,0.,1.);
          vec2 paneId=vec2(step(postX,inner.x),step(topY,inner.y)*float(vent));
          paneTilt=vec2(roomSeed(paneId+vec2(family*31.,row)),roomSeed(paneId+vec2(row*3.,family*57.)))-.5;
          paneTilt=paneTilt*vec2(.060,.045)+.010*(texture2D(field,inner*.31+family).ra-.5);
          float sill=boxCover(point+vec2(0.,halfHeight+.068),vec2(halfWidth+.115,.052),aa)*enough;
          float drip=boxCover(point+vec2(.018,halfHeight+.146),vec2(halfWidth+.095,.049),aa)*enough;
          wall*=1.-.56*drip;
          // 窗套刷漆的平条，外沿一道落差。
          vec2 lipD=hole+mould-abs(point);
          vec3 casingPaint=trim*(.89+.13*(streak.r-.5)+.09*(grit.r-.5))*(1.-.16*(1.-smoothstep(.006,.014+aa,min(lipD.x,lipD.y))));
          wall=mix(wall,casingPaint,casing);
          // 窗洞侧壁：上沿最暗，迎光的一侧亮。
          wall=mix(wall,trim*(.21+.28*smoothstep(-halfHeight,halfHeight,-point.y)),window);
          wall=mix(wall,trim*(.75+.68*smoothstep(-.047,.043,point.y+halfHeight+.068)),sill);
          if(joinery){
            float topLip=boxCover(point-vec2(0.,halfHeight+.094),vec2(halfWidth+.15,.043),aa)*enough;
            wall=mix(wall,casingPaint*(.91+.19*smoothstep(.064,.14,point.y-halfHeight)),topLip);
          }
          // 白天屋里比外面暗得多，只有贴着玻璃的窗帘接得到天光。
          float veil=max(blind,curtain);
          vec3 seen=mix(deep*.27,roomColor*(home?.54:.39),veil);
          // 玻璃与木压条之间的密封条只在近景分辨得出。
          vec2 lip=sash-abs(inner)-(joinery?.052:.042);
          float seal=1.-smoothstep(.012-aa,.012+aa,min(lip.x,lip.y));
          seen*=1.-.67*seal*(1.-smoothstep(.012,.043,aa));
          float recess=boxCover(inner+toSun*.085,hole,aa+.01);
          float lintel=1.-.67*exp(-max(halfHeight-inner.y,0.)*5.);
          sunlight*=mix(1.,recess,pane);
          // 横梃上缘受光，压条在玻璃上留一道暗线。
          float bevel=(1.-smoothstep(.009,.014+aa,abs(inner.y-topY-bar)))*float(vent);
          float barShade=boxCover(vec2(inner.x,inner.y-topY+.036),vec2(halfWidth,bar),aa+.01)*float(vent);
          seen*=1.-.42*barShade;
          vec3 sashPaint=trim*(.73+.57*bevel+.18*rim);
          wall=mix(wall,mix(seen,sashPaint,mullion)*lintel,pane);
          glass=pane*(1.-mullion);
          float on=display?shopLight:step(publicFront?.41:.56,family)*float(!barn&&!garage);
          float lit=on*(1.-daylight);
          lamp=glass*lit*(1.-blind*.55);
          vec3 bulb=mix(vec3(1.0,.56,.25),vec3(1.,.80,.56),fract(family*5.7));
          if(fract(family*23.)>.93)bulb=vec3(.52,.70,1.);
          if(display)bulb=mix(vec3(1.,.65,.32),vec3(1.,.87,.62),tenant);
          emission=glass*mix(deep*.085,vec3(0.),veil)*daylight
            +lamp*(roomColor*2.3+.05+roomLight*roomLight*2.2)*bulb*(display?.73+.22*tenant:.45+1.1*fract(family*11.3));
          if(lit>.001 && enough>.5){
            // 窗洞内壁与下沿接到室内暖光，窗外墙只保留窄亮边。
            vec2 gap=max(abs(point)-hole,vec2(0.));
            float spill=1.-smoothstep(.01,.18+aa,length(gap));
            float gain=.034*spill+.067*window+.059*sill;
            emission+=lit*bulb*gain*(1.-glass)*(.21+wall);
          }
          if(shop&&doorwayRow){
            float strip=boxCover(vec2(p.x,p.y-story+.462),vec2(width*.5-.42,.024),aa);
            emission+=(1.-daylight)*shopLight*(banner*wall*.31+strip*vec3(.72,.58,.38));
          }
          skyline=win>2.5?.015:.07+.09*wide;

          if(front){
            vec2 doorPoint=vec2(u,p.y-entryHeight*.5);
            vec2 doorSize=vec2(entryWidth,entryHeight)*.5;
            float casingD=boxCover(doorPoint,doorSize+(home?vec2(.138,.116):vec2(.069,.052)),aa);
            float door=boxCover(doorPoint,doorSize-vec2(.014,.014),aa);
            // 左右窗列以门为轴镜像，门本身必须保留同一个视差方向。
            vec2 doorSight=sight, doorSun=toSun;
            if(doorwayRow&&u<0.){doorSight.x=-doorSight.x;doorSun.x=-doorSun.x;}
            vec2 innerDoor=doorPoint-doorSight*.095;
            float leaf=door*boxCover(innerDoor,doorSize-vec2(.038,.024),aa);
            vec3 finish=mix(vec3(.103,.071,.049),paint*.47,seed);
            if(shed){
              finish=mix(vec3(.185,.192,.185),paint*.73,.55);
              float lap=ruled(p.y,barn?.32:.21,.018);
              float glint=ruled(p.y+.023,barn?.32:.21,.013);
              finish*=.90+.20*wear.r-.31*lap+.15*glint;
              float footSeal=1.-smoothstep(.038,.076+aa,p.y);
              float guide=smoothstep(doorSize.x-.16-aa,doorSize.x-.10+aa,abs(u));
              finish=mix(finish,vec3(.044,.053,.053),clamp(footSeal+.75*guide,0.,1.));
              if(barn){
                finish*=1.-.47*(1.-smoothstep(.012,.036+aa,abs(u)));
                float rail=ruled(u,.152,.009);
                finish*=1.-.17*rail;
              }else if(factory||garage){
                float interval=entryWidth/(garage?3.:5.);
                vec2 lightPoint=vec2(mod(u+entryWidth*.5,interval)-interval*.5,p.y-entryHeight*.72);
                float light=boxCover(lightPoint,vec2(interval*.32,entryHeight*.047),aa);
                finish=mix(finish,vec3(.079,.103,.107)*(.90+.27*wear.a),light);
              }
            }else{
              vec2 leafX=dFdx(innerDoor), leafY=dFdy(innerDoor);
              if(!publicFront&&!greenhouse&&leaf>0.){
                vec2 leafUV=clamp(.5+.5*innerDoor/doorSize,0.,1.);
                vec3 timber=textureGrad(clapboard,vec2(.167,.045)+vec2(.158,.36)*leafUV,
                  vec2(.079,.18)*leafX/doorSize,vec2(.079,.18)*leafY/doorSize).rgb;
                vec3 stain=seed<.33?vec3(.027,.072,.074):seed<.66?vec3(.164,.041,.026):vec3(.087,.055,.030);
                finish=stain*(.73+1.9*timber);
              }
              float panel=boxCover(innerDoor+vec2(0.,.40),vec2(entryWidth*.33,entryHeight*.15),aa);
              finish*=1.-.16*panel;
            }
            float doorPanel=boxCover(innerDoor+vec2(0.,entryHeight*.25),vec2(entryWidth*.32,entryHeight*.12),aa);
            finish*=1.-doorPanel*.18*float(!shed);
            if(home)wall*=1.-.36*boxCover(doorPoint,doorSize+vec2(.23,.20),aa+.04);
            wall=mix(wall,trim,casingD);wall=mix(wall,trim*.32,door);wall=mix(wall,finish,leaf);
            wallTilt*=1.-casingD;sunlight*=mix(1.,boxCover(innerDoor+doorSun*.095,doorSize,aa+.01),door);
            vec2 lightSize=(publicFront||greenhouse)?doorSize*vec2(.83,.78):vec2(entryWidth*.29,entryHeight*.15);
            float glazing=leaf*boxCover(innerDoor-vec2(0.,(publicFront||greenhouse)?.04:entryHeight*.19),lightSize,aa)*float(!shed);
            if(publicFront)glazing*=smoothstep(.024,.047+aa,abs(innerDoor.x));
            wall=mix(wall,vec3(.020,.025,.025),glazing);
            float handle=boxCover(innerDoor-vec2(entryWidth*.33,.98-entryHeight*.5),vec2(.063,.025),aa)*leaf*float(!shed);
            wall=mix(wall,vec3(.48,.47,.40),handle);
            glass=mix(glass,glazing,casingD);emission*=1.-casingD;
            emission+=glazing*(1.-daylight)*vec3(.091,.060,.032)*(display?shopLight*1.94:1.);
            if(doorwayRow&&(home||publicFront)&&story>entryHeight+.34){
              // 门楣下照灯。只打亮本单元门板和墙面，不加逐栋点光源。
              vec2 q=vec2(u,p.y-entryHeight-.21);
              float hood=boxCover(q,vec2(publicFront?.32:.153,.078),aa);
              float lens=boxCover(q+vec2(0.,.037),vec2(publicFront?.28:.107,.032),aa);
              wall=mix(wall,vec3(.046,.052,.048)+.56*lens,hood);
              float spread=.17+.81*max(0.,-q.y);
              float beam=smoothstep(-.16,.04+aa,-q.y)*(1.-smoothstep(.18*spread,spread+aa,abs(q.x)));
              float glow=(.044+.52*beam)/(1.+dot(q,q)*2.4);
              float power=(1.-daylight)*(display?shopLight:.63+.37*tenant);
              emission+=power*vec3(1.,.669,.368)*(1.41*lens+glow*(.095+wall)*(1.-glazing));
            }
          }
          float grade=max(0.,aboveGrade+.135*(grit.a-.5));
          float dampFoot=exp(-grade*2.8)*float(building.w>0.);
          wall*=1.-dampFoot*(.27+.35*streak.r)-.28*exp(-grade*16.)*float(building.w>0.);
          wall*=1.-.21*exp(-head*2.)*float(!dormer);
          diffuseColor.rgb=wall*(1.-.62*below*smoothstep(180.,520.,length(vViewPosition)));
        }
      `)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n if(wallFace.w>=0.)normal=tiltWall(normal,wallTilt,viewMatrix);')
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\n reflectedLight.directDiffuse*=sunlight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=emission;')
      .replace('#include <opaque_fragment>', `
        outgoingLight+=diffuseColor.rgb*vec3(.117,.131,.15)*daylight*(1.-.8*glass);
        if(glass>.002){
          vec3 view=normalize(vViewPosition);
          vec3 facet=tiltWall(normal,paneTilt,viewMatrix);
          vec3 ray=inverseTransformDirection(reflect(-view,facet),viewMatrix);
          vec3 sky=skyPhoto(ray,0.);
          sky=mix(sky,vec3(dot(sky,vec3(.25,.60,.15))),.22);
          // 天际线以下映着对街的房子和路面。
          vec3 opposite=mix(vec3(.060,.066,.060),vec3(.135,.135,.128),smoothstep(-.10,.02,ray.y)*step(.05,skyline));
          vec3 environment=mix(opposite,sky*sky,smoothstep(skyline-.035,skyline+.035,ray.y));
          if(localReflection>.5){
            vec3 pos=cameraPosition-inverseTransformDirection(view,viewMatrix)*length(vViewPosition);
            vec3 offset=pos-reflectionCenter;
            float locality=1.-smoothstep(16.,70.,length(offset));
            if(locality>.01){
              float b=dot(offset,ray), travel=-b+sqrt(max(1.,5184.-dot(offset,offset)+b*b));
              vec4 street=textureCube(carReflection,normalize(offset+ray*travel));
              environment=mix(environment,(linearOutput>.5?street.rgb:pow(max(street.rgb,vec3(0.)),vec3(2.2))),street.a*locality*.64);
            }
          }
          environment+=vec3(.043,.078,.115)*smoothstep(-.45,.26,ray.y);
          float fresnel=.205+.71*pow(1.-clamp(dot(normal,view),0.,1.),4.);
          outgoingLight=mix(outgoingLight,environment*(.075+daylight*.925),glass*fresnel*(1.-.67*lamp));
          outgoingLight+=vec3(1.,.86,.64)*glass*daylight*(1.-cloud)*2.6*sunlight*pow(max(0.,dot(ray,sun)),700.);
        }
        #include <opaque_fragment>`);
  };
  return material;
}

import * as T from 'three';
import { skyPhotoGLSL } from './climate.js';

const varyings = `
varying vec2 wallPoint;
flat varying vec4 wallFace;
flat varying vec3 building;
varying vec3 wallEye;
`;

const openings = `
float boxCover(vec2 p,vec2 halfSize,float aa){
  vec2 q=abs(p)-halfSize;
  return 1.-smoothstep(-aa,aa,max(q.x,q.y));
}
float roomSeed(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float ruled(float coordinate,float pitch,float width){
  float pixel=fwidth(coordinate);
  float d=abs(fract(coordinate/pitch+.5)-.5)*pitch;
  return (1.-smoothstep(width*.5,width*.5+pixel,d))*(1.-smoothstep(.23*pitch,.61*pitch,pixel));
}
// 窗后数米的墙、地板和顶面有不同的视差；室内灯和店架用同一组交点遮挡。
vec3 roomInterior(vec2 inner,vec2 hole,vec2 sight,float family,bool display,out float light){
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
    }
  }
  float fixture=cap&&at.y>0.?boxCover(vec2(at.x,hit-depth*.52),vec2(display?.48:.18,.078),cov):0.;
  light=.11+.84*dot(room,vec3(.30,.52,.18))+fixture*.63;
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

// 同一个窗洞用于遮挡墙面、凹进窗框、室内透视和玻璃反射，窄窗框随像素足迹淡出。
export function buildingMaterial(climate, maps) {
  const material = new T.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    for (const name of ['linearOutput','daylight','sun','cloud','skyK','wetness','cloudPhoto','field','carReflection','localReflection','reflectionCenter'])
      shader.uniforms[name] = climate.u[name];
    shader.uniforms.sheetMetal = { value: maps[0] };
    shader.uniforms.clapboard = { value: maps[1] };
    shader.vertexShader = varyings + 'attribute vec2 buildingInfo;attribute vec3 buildingStyle;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 size=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        bool end=abs(normal.x)>.5;
        float width=end?size.z:size.x, height=size.y-buildingInfo.x;
        float side=end?(normal.x>0.?1.:3.):(normal.z>0.?0.:2.);
        vec2 address=floor(mod(instanceMatrix[3].xz,192.)+.49);
        float seed=fract(dot(address,vec2(.1233,.0471))+size.x*.063+size.z*.023);
        wallFace=vec4(width,height,seed,abs(normal.y)>.5?-1.:float(abs(side-buildingInfo.y)<.5));
        wallPoint=vec2((end?position.z:position.x)*width,(position.y+.5)*size.y-buildingInfo.x);
        vec3 eye=cameraPosition-(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        vec3 tangent=normalize(mat3(modelMatrix)*(end?instanceMatrix[2].xyz:instanceMatrix[0].xyz));
        vec3 outward=normalize(mat3(modelMatrix)*(end?sign(normal.x)*instanceMatrix[0].xyz:sign(normal.z)*instanceMatrix[2].xyz+vec3(0.,normal.y,0.)));
        wallEye=vec3(dot(eye,tangent),eye.y,dot(eye,outward));
        building=buildingStyle;
      `);
    shader.fragmentShader = varyings +
      'uniform float linearOutput,daylight,cloud,wetness,localReflection;uniform vec3 sun,reflectionCenter;uniform sampler2D cloudPhoto,sheetMetal,clapboard,field;uniform samplerCube carReflection;\n' +
      skyPhotoGLSL + openings + shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',buildingShadow)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        float glass=0., lamp=0.;
        vec3 emission=vec3(0.);
        if(wallFace.w>=0.){
          float type=building.x, floors=max(1.,building.z), seed=wallFace.z;
          bool apartment=type==2., shop=type==3., civic=type==4., factory=type==5., barn=type==6.;
          bool garage=type==7., chapel=type==8., greenhouse=type==9.;
          bool shed=factory||barn||garage, publicFront=shop||civic;
          bool front=wallFace.w>.5;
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
          float interval=greenhouse?1.15:shed?(garage?3.1:4.5):publicFront?(display?3.6:3.25):apartment?3.15:3.68;
          float count=max(1.,floor(run/interval+.52)), bay=run/count;
          float index=clamp(floor(along/bay),0.,count-1.);
          float code=moduleId*17.+index+(doorwayRow&&u<0.?31.:0.);
          float family=roomSeed(vec2(seed*37.+code,row*8.1+floor(wallFace.w)));
          vec2 center=vec2((index+.5)*bay,row*story+min(story*.54,1.64));
          float halfWidth=min(bay*.37,(apartment?.81:.64)+.42*step(.47,family));
          float halfHeight=min(.75,story*.237);
          if(shop||civic){halfWidth=display?bay*.447:min(bay*.35,1.15);halfHeight=min(story*(display?.33:.244),1.20);}
          if(shed){center.y=height*(garage?.65:.73);halfHeight=garage?.28:min(height*.105,.63);halfWidth=min(bay*.33,1.15);}
          if(chapel){halfWidth=min(.58,bay*.24);halfHeight=min(.98,story*.31);}
          if(greenhouse){center.y=row*story+story*.52;halfWidth=bay*.475;halfHeight=story*.45;}
          vec2 point=vec2(along,p.y)-center;
          vec2 hole=vec2(halfWidth,halfHeight);
          float enough=step(1.24,run)*float(!garage||!front);
          if(barn)enough*=step(.30,family);
          if(factory&&front)enough*=step(4.,run);
          float window=boxCover(point,hole,aa)*enough;
          bool joinery=(type==1.||type==11.||type==12.||chapel) && seed<.76;
          vec2 mould=joinery?vec2(.111,.108):vec2(.067,.071);
          float casing=boxCover(point,hole+mould,aa)*enough;

          // 只裁取图集中不含门窗的板材区域，让板宽保持实际尺寸，窗洞按建筑用途另行排列。
          bool boards=!shed&&!publicFront&&!apartment&&seed<.43;
          vec2 panelUV=p/(boards?vec2(2.85,2.40):vec2(2.35,3.7))+vec2(seed,seed*.71);
          vec2 sampleUV=vec2(.51,.012)+.478*(1.-abs(2.*fract(panelUV*.5)-1.));
          vec3 scan=boards?textureGrad(clapboard,sampleUV,.478*dFdx(panelUV),.478*dFdy(panelUV)).rgb:
            textureGrad(sheetMetal,sampleUV,.478*dFdx(panelUV),.478*dFdy(panelUV)).rgb;
          float grain=dot(scan,vec3(.26,.59,.15));
          vec4 wear=texture2D(field,p*vec2(.22,.19)+vec2(seed,seed*.87));
          vec3 paint=diffuseColor.rgb;
          vec3 wall=paint*clamp((boards?.62:.70)+grain*(boards?.61:.75),.70,1.22);
          float seam=ruled(boards?p.y:p.x,boards?.173:.88,boards?.008:.013);
          if((apartment||civic)&&seed>.32){
            float slab=ruled(p.y+.10,story,.028);
            wall=paint*(.89+.24*grain-.088*slab-.045*ruled(p.x,3.6,.017));
          }else wall*=1.-.11*seam;
          float edge=abs(p.x)-width*.5+.095;
          float corner=smoothstep(-aa,aa,edge);
          vec3 trim=shed?mix(paint,vec3(.25,.27,.26),.43):publicFront&&height>8.?
            mix(vec3(.42,.45,.44),paint,.39):mix(vec3(.78,.773,.711),paint,.15);
          wall=mix(wall,trim*.83,corner*.77);
          float below=1.-smoothstep(-aa,aa,p.y);
          float plinthGrain=texture2D(field,p*1.75+seed).r;
          vec3 plinth=mix(vec3(.123,.132,.122),vec3(.345,.335,.302),.46*wear.a+.54*plinthGrain);
          wall=mix(wall,plinth,below);
          wall*=1.-.11*(1.-smoothstep(-.12,.29+.34*wear.a,p.y))*(1.-below)*wear.r;
          wall*=mix(.86,1.,smoothstep(-.20,.53,p.y))*(1.-.21*(1.-smoothstep(.02,.35,height-p.y)));
          wall*=1.-wetness*(.045+.13*(1.-smoothstep(-.42,.61,p.y)));

          float reveal=publicFront?.11:.095;
          vec2 sight=clamp(wallEye.xy/max(.16,wallEye.z),vec2(-3.4),vec2(3.4));
          if(doorwayRow && u<0.)sight.x=-sight.x;
          vec2 inner=point-sight*reveal;
          float pane=window*boxCover(inner,hole-vec2(.041,.047),aa);
          vec2 room=(inner-sight*(.27+.18*family))/max(hole,vec2(.13));
          float roomLight=0.;
          vec3 roomColor=vec3(.071,.085,.080);
          if(pane>.003)roomColor=roomInterior(inner,hole,sight,family,display,roomLight);
          float blindLevel=mix(.98,-.47,fract(family*7.31));
          float blind=smoothstep(blindLevel-.016,blindLevel+.016,room.y)*step(.50,family)*float(!shed&&!greenhouse);
          float curtain=smoothstep(.53+.29*family,.79+.12*family,abs(room.x+.08*sin(2.6*room.y+seed*6.)))
            *step(.62,fract(family*9.3))*float(!publicFront&&!shed&&!greenhouse);
          vec2 cloth=.5+.5*clamp((inner-.10*sight)/max(hole,vec2(.12)),vec2(-1),vec2(1));
          vec3 clothScan=textureGrad(clapboard,vec2(.163,.676)+cloth*vec2(.160,.192),dFdx(inner)*.09,dFdy(inner)*.09).rgb;
          roomColor=mix(roomColor,(vec3(.18,.17,.14)+clothScan*.93)*(.79+.21*cos(room.x*17.)),curtain);
          roomColor=mix(roomColor,mix(vec3(.25,.245,.215),vec3(.47,.45,.39),family)*(1.-.25*ruled(inner.y,.065,.019)),blind);
          if(greenhouse){
            vec2 bench=inner-sight*.73;
            float leaf=texture2D(field,bench*vec2(.79,1.7)+vec2(family,.32)).a;
            float greens=1.-smoothstep(-.14,.02,bench.y+halfHeight*.22-.53*(leaf-.5));
            roomColor=mix(vec3(.237,.281,.259)*(.85+.21*wear.r),
                          mix(vec3(.072,.110,.068),vec3(.18,.256,.115),leaf),greens);
            roomColor*=1.-.33*ruled(inner.x-sight.x*1.35,1.16,.048);
          }
          float mullion=ruled(inner.x,2.*halfWidth,.068)*step(.70,halfWidth)
            + (1.-smoothstep(.019,.030+aa,abs(inner.y-halfHeight*(publicFront?.56:.22))))*step(.12,family);
          mullion=clamp(mullion,0.,1.);
          float sill=boxCover(point+vec2(0.,halfHeight+.068),vec2(halfWidth+.115,.052),aa)*enough;
          float drip=boxCover(point+vec2(.018,halfHeight+.146),vec2(halfWidth+.095,.049),aa)*enough;
          wall*=1.-.25*drip;
          // 保留木料实拍中的漆边和磨损，框内的窗格及室内仍按实际开间生成。
          vec2 frameUV=clamp(.5+.5*point/(hole+mould),0.,1.);
          vec3 wornFrame=textureGrad(clapboard,vec2(.120,.602)+vec2(.260,.34)*frameUV,
            vec2(.13,.17)*dFdx(point)/hole,vec2(.13,.17)*dFdy(point)/hole).rgb;
          vec3 casingPaint=trim*mix(.84+.12*grain,.63+.59*dot(wornFrame,vec3(.25,.57,.18)),float(!shed&&!greenhouse));
          wall=mix(wall,casingPaint,casing);wall=mix(wall,trim*.48,window);
          wall=mix(wall,trim*(.88+.22*smoothstep(-.047,.043,point.y+halfHeight+.068)),sill);
          if(joinery){
            float topLip=boxCover(point-vec2(0.,halfHeight+.094),vec2(halfWidth+.15,.043),aa)*enough;
            wall=mix(wall,casingPaint*(.91+.19*smoothstep(.064,.14,point.y-halfHeight)),topLip);
          }
          wall=mix(wall,mix(roomColor,trim*.83,mullion),pane);
          glass=pane*(1.-mullion);
          lamp=glass*step(publicFront?.41:.59,family)*float(!barn&&!garage)*(1.-daylight)*(1.-blind*.62);
          emission=glass*roomColor*.14*daylight+lamp*(roomColor*1.1+.028+roomLight*roomLight*1.32)
              *mix(vec3(1.0,.62,.34),vec3(.90,.77,.54),family);

          if(front){
            vec2 doorPoint=vec2(u,p.y-entryHeight*.5);
            vec2 doorSize=vec2(entryWidth,entryHeight)*.5;
            float casingD=boxCover(doorPoint,doorSize+vec2(.069,.052),aa);
            float door=boxCover(doorPoint,doorSize-vec2(.014,.014),aa);
            vec2 innerDoor=doorPoint-sight*.095;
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
              vec2 leafUV=clamp(.5+.5*innerDoor/doorSize,0.,1.);
              vec3 timber=textureGrad(clapboard,vec2(.167,.045)+vec2(.158,.36)*leafUV,
                vec2(.079,.18)*dFdx(innerDoor)/doorSize,vec2(.079,.18)*dFdy(innerDoor)/doorSize).rgb;
              if(!publicFront&&!greenhouse)finish=mix(finish,vec3(.040,.026,.018)+timber*1.42,.63);
              float panel=boxCover(innerDoor+vec2(0.,.40),vec2(entryWidth*.33,entryHeight*.15),aa);
              finish*=1.-.16*panel;
            }
            float doorPanel=boxCover(innerDoor+vec2(0.,entryHeight*.25),vec2(entryWidth*.32,entryHeight*.12),aa);
            finish*=1.-doorPanel*.18*float(!shed);
            wall=mix(wall,trim,casingD);wall=mix(wall,trim*.32,door);wall=mix(wall,finish,leaf);
            vec2 lightSize=(publicFront||greenhouse)?doorSize*vec2(.83,.78):vec2(entryWidth*.29,entryHeight*.15);
            float glazing=leaf*boxCover(innerDoor-vec2(0.,(publicFront||greenhouse)?.04:entryHeight*.19),lightSize,aa)*float(!shed);
            if(publicFront)glazing*=smoothstep(.024,.047+aa,abs(innerDoor.x));
            wall=mix(wall,vec3(.046,.055,.054),glazing);
            float handle=boxCover(innerDoor-vec2(entryWidth*.33,.98-entryHeight*.5),vec2(.063,.025),aa)*leaf*float(!shed);
            wall=mix(wall,vec3(.48,.47,.40),handle);
            glass=mix(glass,glazing,casingD);emission*=1.-casingD;
            emission+=glazing*(1.-daylight)*vec3(.091,.060,.032);
          }
          diffuseColor.rgb=wall;
        }
      `)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=emission;')
      .replace('#include <opaque_fragment>', `
        outgoingLight+=diffuseColor.rgb*vec3(.117,.131,.15)*daylight*(1.-.62*glass);
        if(glass>.002){
          vec3 view=normalize(vViewPosition);
          vec3 ray=inverseTransformDirection(reflect(-view,normal),viewMatrix);
          vec3 sky=skyPhoto(ray,0.);
          vec3 environment=mix(vec3(.063,.076,.068),sky*sky,smoothstep(-.15,.15,ray.y));
          if(localReflection>.5){
            vec3 pos=cameraPosition-inverseTransformDirection(view,viewMatrix)*length(vViewPosition);
            vec3 offset=pos-reflectionCenter;
            float locality=1.-smoothstep(16.,70.,length(offset));
            if(locality>.01){
              float b=dot(offset,ray), travel=-b+sqrt(max(1.,5184.-dot(offset,offset)+b*b));
              vec4 street=textureCube(carReflection,normalize(offset+ray*travel));
              environment=mix(environment,(linearOutput>.5?street.rgb:pow(max(street.rgb,vec3(0.)),vec3(2.2))),street.a*locality*.85);
            }
          }
          float fresnel=.16+.63*pow(1.-clamp(dot(normal,view),0.,1.),4.);
          outgoingLight=mix(outgoingLight,environment*(.075+daylight*.925),glass*fresnel*(1.-.67*lamp));
        }
        #include <opaque_fragment>`);
  };
  return material;
}

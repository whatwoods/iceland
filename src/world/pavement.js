import * as T from 'three';
import { fordGLSL } from './ford.js';
import { localSunlightGLSL } from './sunlight.js';
import { airGLSL, shadowGLSL } from './climate.js';
import { roadStateGLSL, snowGLSL } from './road-state.js';
import { foot } from './roads.js';
import { roadCarsGLSL } from './road-cars.js';
import { junctionEnd, drawJunction, trimJunctions } from './road-junction.js';
import { profiledRoad, roadJoinNormal, roadSurfaceHeight, vergeHeight } from './road-section.js';

// 两套缓冲轮换，取消一轮生成时仍可继续绘制已发布的道路。
function stream(Type, width) {
  const page = 8192;
  let data = new Type(page);
  function resize(capacity, used) {
    if (data.buffer.transferToFixedLength) {
      data = new Type(data.buffer.transferToFixedLength(capacity * Type.BYTES_PER_ELEMENT));
    } else {
      const next = new Type(capacity);
      next.set(data.subarray(0, used));
      data = next;
    }
  }
  return {
    length: 0,
    push(a, b, c) {
      const start = this.length, size = arguments.length;
      if (start + size > data.length) resize(data.length + Math.max(page, Math.ceil(data.length / (4*page))*page), start);
      if (size === 3) {
        data[start] = a;
        data[start+1] = b;
        data[start+2] = c;
      } else for (let i=0; i<size; i++) data[start+i] = arguments[i];
      this.length += size;
    },
    attribute() {
      // 刚离开密集街区时归还多余容量，只改即将发布的后台缓冲。
      const capacity = Math.max(page, Math.ceil(this.length * 1.04 / page) * page);
      if (data.length > capacity + page) resize(capacity, this.length);
      return new T.BufferAttribute(data.subarray(0, this.length), width);
    },
  };
}

// 横断面的外两条带是路肩，纵坐标以米累计，虚线不会跟随浮动原点移动。
export function pavement(scene, ground, jobs, climate) {
  const uniforms = {
    ...climate.u,

    car: { value: new T.Vector3() },
    carVisible: { value: 1 },
    axle: { value: new T.Vector2(.802,1.22) },
    routeAt: { value: 0 },
    lapLength: { value: 0 },
    forward: { value: new T.Vector2() },
    origin: { value: new T.Vector2() },
  };
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -3,
    vertexShader: `attribute vec3 section;varying vec3 roadData;varying vec3 local;
      void main(){roadData=section;local=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(local,1.);}`,
    fragmentShader:
      airGLSL +
      localSunlightGLSL +
      shadowGLSL +
      roadStateGLSL + snowGLSL +
      fordGLSL +
      roadCarsGLSL +
      `uniform vec3 keyDir;varying vec3 roadData;varying vec3 local;uniform vec3 car;uniform vec2 driveWater;uniform sampler2D carHorizon;uniform vec2 forward,origin,axle;uniform float routeAt,lapLength,carVisible;
      uniform sampler2D roadMirror;uniform mat4 roadMatrix;uniform vec4 roadPlane;uniform float roadMirrorOn;
      float soft(vec2 q){return texture2D(field,q/32.).a;}
      vec2 rippleTilt(vec2 pos,float t){
        vec2 sum=vec2(0.);
        for(int layer=0;layer<2;layer++){
          vec2 q=pos*(layer==0?3.3:4.4)+float(layer)*7.31,c=floor(q),f=q-c;
          vec3 h=fract(vec3(c.xyx)*vec3(.1031,.1030,.0973));
          h+=dot(h,h.yzx+33.33);h=fract((h.xxy+h.yzz)*h.zyx);
          float age=fract(t*(.9+.4*h.z)+h.z*7.);
          vec2 d=f-(.28+.44*h.xy);float r=length(d),x=r-age*.3;
          sum+=d/max(r,.001)*(sin(x*70.)*exp(-x*x*1600.)*(1.-age)*(1.-age));
        }
        return sum*.9;
      }
      float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      vec2 chip(vec2 p,float frequency){
        vec2 uv=p*frequency, grid=floor(uv),f=fract(uv);
        float dx=length(dFdx(uv)),dy=length(dFdy(uv));
        float screenWidth=max(.57*max(dx,dy),sqrt(dx*dy));
        if(screenWidth>=1.8)return vec2(0.);
        vec2 adjacent=step(vec2(.5),f)*2.-1.;
        float nearest=4.,second=4.,tone=.5;
        for(int i=0;i<4;i++){
          vec2 offset=vec2(i%2,i/2)*adjacent,cell=mod(grid+offset+mod(origin,4096.)*frequency,4096.);
          vec2 seed=vec2(hash(cell),hash(cell+19.7));
          vec2 delta=offset+.22+.56*seed-f;
          float radius=dot(delta,delta);
          if(radius<nearest){second=nearest;nearest=radius;tone=seed.y;}
          else second=min(second,radius);
        }
        float face=smoothstep(.015,.085,min(1.,second-nearest));
        float contrast=1.-smoothstep(.62,1.8,screenWidth);
        return vec2((tone-.5)*face-.20*(1.-face),face-.7)*contrast;
      }
      void main(){
        vec3 v=roadData;
        bool graded=v.z< -1.5, earth=v.z>4.5 && v.z<=5.;
        if(graded)v.z=max(0.,-2.-v.z);
        bool junctionCenter=v.z>=-.391 && v.z<=-.309;
        bool junction=junctionCenter || (v.z>=-.181 && v.z<=-.099);
        float looseJunction=junction?clamp((v.z+(junctionCenter?.39:.18))/.08,0.,1.):0.;
        float lat=junction?min(.88,abs(v.x)):abs(v.x),dist=length(cameraPosition-local);
        vec2 xy=vec2(local.x,-local.z)+origin;vec2 p=vec2(local.x,-local.z);
        vec4 aggregate=texture2D(field,p*.51+fract(origin*.51));
        float grain=aggregate.b-.5;
        float chips=texture2D(field,p*.125+fract(origin*.125)+aggregate.ra*.014).g;
        float repair=texture2D(field,xy*.008).r;
        float shoulder=texture2D(field,p*.034+fract(origin*.034)).r;
        float verge=1.141+.13*(shoulder-.5)+.065*(chips-.5);
        if(!graded && v.z>=0. && v.z<1.5 && lat>verge+.095*(aggregate.a-.48))discard;
        float tracks=1.-smoothstep(.048,.171,min(abs(lat-.29),abs(lat-.73)));
        vec2 roadUV=vec2(v.y*.13,v.x*4.);
        vec2 wetUV=vec2(v.x*3.3,v.y);
        float downpour=smoothstep(.08,.62,rain);
        float hollow=.45*soft(wetUV*vec2(.53,.10))+.31*soft(wetUV*vec2(.25,.037)+11.)+.24*soft(wetUV*vec2(1.85,.42)+3.);
        hollow+=.066*(smoothstep(.08,.98,lat)-.5)+.05*tracks-.04*tracks*downpour;
        // 路面只剩一两个像素时叉积为零，归一化会得到坏值，再经环境图映到车漆上。
        vec3 N=cross(dFdx(local),dFdy(local)),across=vec3(0.);
        N=dot(N,N)>0.?normalize(N):vec3(0.,1.,0.);
        if(wetness>.001 && v.z>=-.4 && v.z<1.5){
          across=cross(dFdy(local),N)*dFdx(v.x)+cross(N,dFdx(local))*dFdy(v.x);
          across/=max(length(across),.000001);
        }
        if(N.y<0.)N=-N;
        // 积水随实际向外的横坡流向低侧。路冠和排水通畅的斜砾面仍保留干燥骨料。
        if(graded && wetness>.001){
          float runoff=smoothstep(.002,.052,-across.y*sign(v.x));
          hollow+=mix(-.052,.115,runoff)*smoothstep(.34,.94,lat)-.055*(1.-smoothstep(.06,.35,lat));
        }
        float poolAA=min(.13,.52*fwidth(hollow)),dry=.17*(1.-wetness);
        hollow+=.022*(chips-.5);
        float pools=smoothstep(.687-.141*downpour+dry-poolAA,.801-.135*downpour+dry+poolAA,hollow)*step(.001,wetness);
        float film=smoothstep(.42-.09*downpour,.73-.12*downpour,hollow)*mix(.5,1.,downpour);
        bool tunnelFloor=v.z>.42 && v.z<.46;
        bool tunnelWall=v.z>2.9 && v.z<3.1;
        bool tunnel=tunnelFloor||tunnelWall;
        float cover=tunnel?smoothstep(0.,1.,1.-100.*(v.z-(tunnelFloor?.44:3.))):0.;
        float exposed=tunnelFloor?0.:1.;
        float damp=exposed*wetness*max(pools,mix(.08+.67*film,.48+.52*film,downpour));
        vec3 V=normalize(cameraPosition-local);
        vec3 c=vec3(.30);
        float chipMask=1.;
        if(v.z<1.5){
          mat2 turn=mat2(.8,.6,-.6,.8);
          vec3 base=texture(photoGround,vec3(p*.39+fract(origin*.39),11.)).rgb;
          vec3 worn=texture(photoGround,vec3(turn*p*.145+fract(turn*origin*.145),11.)).rgb;
          vec2 grit=chip(p,72.),stone=chip(p,29.);
          float fines=texture2D(field,turn*p*.287+fract(turn*origin*.287)).b;
          float mineral=.48*max(0.,grit.x-.27)+.32*max(0.,stone.x-.30);
          float gritTone=.091*grit.x+.051*stone.x+.103*grain+.056*(fines-.5)+mineral*(.71+.46*chips);
          vec3 asphalt=mix((base*.68+worn*.32)*vec3(.77,.75,.74),vec3(.312,.310,.304),.34)+gritTone;
          asphalt*=.87+.24*repair-tracks*(.041+.075*damp);
          chipMask=clamp(.82+.72*grit.x+.6*grit.y+.40*stone.x,0.,1.);
          float ballast=smoothstep(.973,1.029,lat+.064*(chips-.5)+.087*(shoulder-.5)+.017*stone.x);
          if(v.z>.5)ballast=1.;
          vec3 shingle=mix(vec3(.235,.223,.204),vec3(.396,.372,.328),clamp(.45*repair+.55*shoulder,0.,1.))+.28*stone.x+.072*stone.y+.14*grain;
          c=mix(asphalt,shingle,ballast);
          if(junction)c=mix(c,shingle*(.88+.20*repair),smoothstep(.10,.90,looseJunction+.15*(shoulder-.5)));
          if(v.z>.5 || looseJunction>.035){
            // 碎石路的压实宽度与位置随路基改变，压实处仍能看见细粒和零散骨料。
            float drift=(repair-.5)*.16+(shoulder-.5)*.13;
            float wheelDist=min(abs(abs(v.x+drift)-.30),abs(abs(v.x+.63*drift)-.72));
            float wheel=(1.-smoothstep(.025,.13+.10*shoulder,wheelDist))
                *(.16+.72*smoothstep(.32,.68,.45*repair+.36*shoulder+.19*chips));
            if(junction)wheel*=.35*looseJunction;
            float loose=smoothstep(.34,.76,.49*shoulder+.38*repair+.18*(1.-wheel));
            vec2 bedUV=p*.49+fract(origin*.49);
            vec3 ballastScan=textureGrad(photoGround,vec3(bedUV,2.),dFdx(p)*.49,dFdy(p)*.49).rgb;
            float grains=dot(ballastScan,vec3(.28,.56,.16));
            float cobble=clamp(.42+.80*stone.x+.42*stone.y+.48*(grains-.34),0.,1.);
            vec3 crushed=mix(vec3(.236,.218,.192),vec3(.474,.453,.397),cobble)*(.80+.44*grains);
            vec3 fines=mix(vec3(.259,.247,.217),vec3(.378,.353,.303),.51*repair+.49*shoulder)
                +.085*grain+.19*(grains-.34)+.070*stone.x;
            float phase=v.y*11.4+aggregate.r*2.9+v.x*(2.+2.*repair);
            float crossRidge=sin(phase)*(1.-smoothstep(.65,2.7,fwidth(phase)))
               *smoothstep(.47,.74,repair+.15*(shoulder-.5))*(.29+.71*wheel);
            vec3 unpaved=mix(fines,mix(shingle,crushed,.63),.57+.26*loose-.19*wheel);
            unpaved*=1.-(.032+.047*wetness)*wheel+.042*crossRidge;
            float gravelMix=v.z>.5?1.:smoothstep(.06,.95,looseJunction+.09*(shoulder-.5));
            c=mix(c,unpaved,gravelMix);
            damp=max(damp,exposed*wetness*wheel*smoothstep(.38,.71,shoulder)*.82);
          }
          c*=mix(1.,.60,damp)*mix(1.,.72,pools*exposed);
        }
        if((v.z>=0. && v.z<.5)||junctionCenter){
          float aa=max(.001,fwidth(v.x)*.55);
          float paintEdge=(aggregate.b-.5)*.011+(chips-.5)*.009;
          float center=1.-smoothstep(.015-aa,.015+aa,lat+paintEdge);
          float dy=max(.06,fwidth(v.y));
          float dash=1.-smoothstep(1.55-dy,1.55+dy,abs(mod(v.y+4.5,9.)-4.5));
          float edge=1.-smoothstep(.014-aa,.014+aa,abs(lat-.93)+paintEdge);
          float bare=smoothstep(.66,.81,.55*aggregate.a+.45*chips);
          float wear=(.17+.78*chipMask)*(.92+.11*chips)*(1.-.86*bare)*(1.-.23*damp);
          c=mix(c,vec3(.83,.82,.75),wear*center*dash*float(v.z<.2));
          c=mix(c,vec3(.80,.65,.39),wear*edge*float(!junction)*(.74+.26*smoothstep(.13,.62,aggregate.a)));
        }
        if(earth){
          // 外缘的半埋碎石延伸到原地表。沟底的细料在雨里比两边的火山砾更暗。
          float channel=clamp((v.z-4.55)/.38,0.,1.);
          float exposure=.26+.30*shoulder+.23*repair+.17*channel+.27*(1.-smoothstep(.82,.985,N.y));
          float reach=detailLevel<.5?460.:detailLevel<1.5?620.:800.;
          exposure*=1.-smoothstep(reach*.56,reach,dist);
          if(dist>=reach)discard;
          if(lat>exposure+.21*(chips-.5)+.09*(aggregate.a-.5))discard;
          vec2 uv=p*.57+fract(origin*.57)+vec2(.073,-.049)*local.y;
          vec3 gravel=texture(photoGround,vec3(uv,9.)).rgb;
          float pebbles=dot(gravel,vec3(.27,.55,.18));
          vec3 shingle=mix(vec3(.235,.223,.204),vec3(.396,.372,.328),.45*repair+.55*shoulder)+.14*grain;
          vec3 spoil=mix(vec3(.246,.229,.191),vec3(.39,.369,.324),shoulder)+.67*(gravel-pebbles)
              +(.28+.28*lat)*(pebbles-.34)+.13*grain;
          c=mix(shingle,spoil,smoothstep(0.,.27,lat));
          pools=channel*smoothstep(.35,.68,.55*repair+.45*shoulder)*smoothstep(.79,.98,N.y);
          damp=wetness*(.16+.80*pools);
          c*=1.-.17*channel-.50*damp;
        }
        vec2 anchor=origin-vec2(500000.,400000.);
        bool loose_=v.z>.5&&v.z<1.5;
        vec4 rs=roadState(p,anchor,local.y,earth?1.1+lat*.2:lat,earth?.0:loose_?.45:1.,0.,1.-exposed);
        // 雪先填骨料之间的缝，再盖住顶；冰让柏油变深、发亮。
        float cover_=smoothstep(.0,.55,rs.x*1.5-.5*(1.-rs.x)*(.35+.65*aggregate.a));
        vec4 crust=texture2D(field,roadUV*vec2(.9,1.3)+fract(anchor.x*.01));
        vec3 packed=mix(vec3(.66,.725,.78),vec3(.875,.895,.905),.35+.45*crust.a+.20*shoulder);
        packed=mix(packed,vec3(.50,.52,.535),clamp(rs.w,0.,1.)*(earth?0.:.55)*(.6+.8*crust.r));
        packed*=1.+.10*grain;
        c=mix(c,c*.50+vec3(.030,.044,.054),rs.y*.85);
        c=mix(c,packed,cover_);
        float blown=exposed*groundDrift(p,anchor,dist);
        c=mix(c,vec3(.83,.865,.885),blown*.72);cover_=max(cover_,blown*.72);
        if(v.z>1.5 && v.z<4.5){
          float alongWall=dot(xy,vec2(.69,.72));
          vec2 wall=vec2(alongWall,local.y);
          vec4 form=texture2D(field,wall*vec2(.15,.043));
          float seam=1.-smoothstep(.0,.018+fwidth(alongWall)*.18,abs(fract(alongWall*.31)-.5));
          c=mix(vec3(.37,.375,.352),vec3(.53,.52,.476),form.r)*(.87+.22*form.a-.15*seam);
        }
        if(v.z>2.5 && v.z<4.5)c=vec3(.16,.17,.18)+grain*.06;
        if(v.z>3.5&&v.z<4.5)c=mix(vec3(.24,.255,.155),vec3(.415,.41,.28),repair)*(.78+.32*chips);
        if(v.z<-.5 || (v.z>-.4 && v.z<0. && lat>1.)){
          float seam=min(abs(fract(v.y*.76)-.5),abs(fract(lat*4.6)-.5));
          c=mix(vec3(.49,.48,.46),vec3(.61,.59,.54),chips)*(.89+.10*smoothstep(.012,.042,seam));
        }
        if(abs(v.z)>5.){
          float ahead=v.y-routeAt;
          if(lapLength>0.)ahead=mod(ahead,lapLength);
          float vehicleDistance=length(local.xz-car.xz);
          if(ahead<0. || ahead>110. || vehicleDistance<15.)discard;
          float scale=clamp(.54+dist*.009,.55,1.40);
          float x=abs(v.x)/scale;
          float stripe=mod(v.y+x*1.15*scale,22.)/scale;
          float fade=smoothstep(15.,26.,vehicleDistance);
          if(x>.98 || stripe>.84 || fade<fract(dot(gl_FragCoord.xy,vec2(.7548777,.5698403))))discard;
          gl_FragColor=vec4(emitColor(abs(v.z)>7.?vec3(.94,.51,.145):vec3(.16,.49,.93)),1.);return;
        }
        vec2 rel=vec2(local.x-car.x,car.z-local.z);
        float along=dot(rel,forward),side=dot(rel,vec2(forward.y,-forward.x));
        float contactShadow=1.-carContact(local);
        c*=1.-contactShadow;
        float visibility=castVisibility(local)*localSunlight(local);
        vec3 lampBase=c;moonDiffuse=max(0.,dot(N,moon.xyz));
        vec3 outdoor=illuminate(c,mix(max(.06,dot(N,sun)),max(0.,(dot(N,sun)+.30)/1.30),cover_),visibility);
        if(tunnel){
          // 顶灯按实际里程每 24 米一盏。洞口越远，外光越弱，灯池的照度仍然保留。
          float lampDistance=mod(v.y+12.,24.)-12.;
          float pool=exp(-lampDistance*lampDistance*.039);
          vec3 fixedLight=vec3(.065,.073,.09)+vec3(.26,.216,.162)*pool;
          c=mix(outdoor,c*fixedLight,cover);
        }else c=outdoor;
        vec3 extra=vec3(0.);float glaze=rs.y*(1.-cover_);damp=max(damp*(1.-winter)*(1.-cover_),glaze*.95);
        if(((v.z>=-.4 && v.z<1.5) || (earth && pools>.12)) && damp>.001){
          vec3 camber=graded||earth?vec3(0.):.024*clamp(v.x,-1.,1.)*across;
          vec3 wetN=normalize(N+(1.-pools)*(camber+vec3(aggregate.r-.5,0.,aggregate.a-.5)*(.10-.06*film)));
          float near=(1.-smoothstep(10.,26.,dist))*(1.-smoothstep(.006,.02,fwidth(local.x)+fwidth(local.z)));
          if(rain>.02&&near>.01){
            vec2 tilt=rippleTilt(p+mod(origin,4096.),seconds)*near*smoothstep(0.,.5,rain)*mix(.22,1.,pools);
            wetN=normalize(wetN+vec3(tilt.x,0.,-tilt.y));
          }
          vec3 R=reflect(-V,wetN);
          float grazing=1.-clamp(dot(V,wetN),0.,1.),fres=.04+.96*grazing*grazing*grazing*grazing*grazing;
          float ridge=texture2D(carHorizon,vec2(atan(R.z,R.x)/6.2831853+.5,.5)).r;
          float skyVisible=smoothstep(ridge-.016,ridge+.032,asin(clamp(R.y,-1.,1.)));
          vec3 reflected=mix(vec3(.16,.18,.15)*(.14+.86*daylight),skyColor(R,visibility),skyVisible);
          if(roadMirrorOn>.5){
            vec4 q=roadMatrix*vec4(local,1.);
            vec2 uv=q.xy/q.w*.5+.5,bend=(viewMatrix*vec4(wetN-N,0.)).xy*(.008+.026*downpour);
            float off=abs(dot(roadPlane,vec4(local,1.)));
            float fit=(1.-smoothstep(.22,1.5,off))*(1.-smoothstep(90.,190.,dist))*step(0.,q.w);
            vec2 border=smoothstep(vec2(0.),vec2(.05),min(uv,1.-uv));
            fit*=border.x*border.y;
            if(fit>.004){
              vec4 clear=textureLod(roadMirror,uv+bend,.7*(1.-pools));
              vec4 soft=vec4(0.);
              if(pools<.98)for(int i=0;i<4;i++)soft+=.25*textureLod(roadMirror,uv+bend+vec2(0.,(float(i)-1.5)*.034),2.6);
              vec4 seen=mix(soft,clear,pools);if(linearOutput>.5)seen.rgb=toDisplay(seen.rgb);seen*=fit;
              reflected=reflected*(1.-seen.a)+seen.rgb;
            }
          }
          float gloss=mix(mix(.018+.11*film,.245+.51*film,downpour),mix(.68,.92,downpour),pools)*wetness*exposed;
          gloss=max(gloss*(1.-winter)*(1.-cover_),glaze*.46);
          c=mix(c,reflected,gloss*min(1.,fres*(1.+.45*downpour))*(1.-contactShadow));
          if(wetLamp[0].w>0.){
            float alpha=mix(.30-.10*film,.085+.05*downpour,pools);
            vec3 lampN=normalize(N+(wetN-N)*.45);
            extra+=lampGlint(local,lampN,V,alpha)*gloss*(.62+.9*chips*(1.-pools));
          }
        }
        vec3 lampN=normalize(N+vec3(aggregate.r-.5,0.,aggregate.a-.5)*.10);
        extra+=toScene(lampBase*(.8+.5*chips))*headLight(local,lampN,exposed*winter*.18)*mix(1.,.8,cover)*(1.-.58*damp);
        if(cover_>.2){vec3 HL=normalize(headP-local);extra+=cover_*(vec3(1.,.93,.80)*iceSparkle(local,V,N,HL,dist)*min(1.,beamLobe(-HL)*2.)*step(.01,headK.x)+(daylight+moon.w*.5)*iceSparkle(local,V,N,keyDir,dist))*.8;}
        if(abs(v.z)<1.5 || earth)c=fordWater(c,local,V);
        c=haze(c,-V,dist*(1.-cover),local.y);
        gl_FragColor=vec4(finishColor(c,extra*airTransmit),1.);
      }`,
  });
  const mesh = new T.Mesh(new T.BufferGeometry(), material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  let navigation = null;
  let tag = '',
    sequence = 0,
    anchor = [0, 0];
  const buffers = Array.from({ length: 2 }, () => [
    stream(Float32Array, 3),
    stream(Float32Array, 3),
    stream(Uint32Array, 1),
  ]);
  let staging = 0;
  function* build(x, y, id) {
    if (id !== sequence) return;
    const [positions, section, indices] = buffers[staging];
    positions.length = section.length = indices.length = 0;
    const junctions = new Set();
    const profile = {};
    const offsets = new Float64Array(10);
    const rows = [];
    const tier = climate.u.detailLevel.value;
    const capital = Math.hypot(x - 358000, y - 407500) < 5900;
    const reach = capital && tier < .5 ? 1250 : 2320;
    const detailReach=capital?(tier<.5?125:260):(tier<.5?280:520);
    trimJunctions(ground.roads,x,y,reach,detailReach);
    for (const s of ground.roads.segments(x, y, reach)) {
      if (id !== sequence) return;
      const distance = foot(s, x, y).d;
      if (distance > reach) continue;
      const ux = s.dx / s.len, uy = s.dy / s.len;
      const left = [-uy, ux],
        attr = s.edge.attr;
      const e=s.edge;
      const approachA=s.along<41 ? junctionEnd(ground.roads,e,1) : null;
      const approachB=e.length-s.along-s.len<41 ? junctionEnd(ground.roads,e,-1) : null;
      for(const [node,approach] of [[e.a,approachA],[e.b,approachB]]){
        if(!approach?.cut || junctions.has(node))continue;
        junctions.add(node);
        drawJunction(ground,node,x,y,detailReach,positions,section,indices);
      }
      const lowT=Math.max(0,((approachA?.cut||0)-s.along)/s.len);
      const highT=Math.min(1,(e.length-(approachB?.cut||0)-s.along)/s.len);
      const shaped = profiledRoad(s);
      const n = Math.ceil(s.len / (capital && distance > 420 ? 32 : 16)) * (shaped && distance < 220 ? 2 : 1);
      rows.length = 0;
      if (highT > lowT) {
        rows.push(lowT);
        let t0 = lowT, h0 = ground.roadHeight(s, t0);
        const error = distance < 350 ? .018 : distance < 800 ? .055 : .13;
        for (let j = Math.floor(lowT * n) + 1; j <= Math.ceil(highT * n); j++) {
          const t1 = Math.min(highT, j / n), h1 = ground.roadHeight(s, t1);
          // 坡顶和坡底按弦高补截面，路面、路肩及路缘共用这些里程。
          if ((t1 - t0) * s.len > 4) {
            const mid = (t0 + t1) / 2, hm = ground.roadHeight(s, mid);
            const sag = Math.abs(hm - (h0 + h1) / 2);
            if (sag > error) {
              if (sag > 4 * error) rows.push((t0 + mid) / 2, mid, (mid + t1) / 2);
              else rows.push(mid);
            }
          }
          rows.push(t1);
          t0 = t1;
          h0 = h1;
        }
      }
      const start=lowT>0?left:roadJoinNormal(ground.roads,s,false,left);
      const end=highT<1?left:roadJoinNormal(ground.roads,s,true,left);
      const side = s.half + (s.edge.street || s.edge.access ? 0 : .85);
      // 相邻路段都在隧道内时，路网结点不形成采光口。
      const portalA=attr[5] && !ground.roads.links[e.a].some(([other])=>other!==e && other.attr[5]);
      const portalB=attr[5] && !ground.roads.links[e.b].some(([other])=>other!==e && other.attr[5]);
      function ribbon(low, high, y0, y1, materialId) {
        let a = positions.length / 3;
        const lining=materialId===3, tunnelFace=lining || materialId===.44;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j],
            px = s.x + s.dx * t,
            py = s.y + s.dy * t,
            norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const z = ground.roadHeight(s, t) + 0.04;
          positions.push(px - x + norm[0] * low, z + y0, y - py - norm[1] * low);
          positions.push(px - x + norm[0] * high, z + y1, y - py - norm[1] * high);
          const station=s.along+s.len*t;
          const depth=tunnelFace?Math.min(38,portalA?station:38,portalB?e.length-station:38):0;
          const surface=tunnelFace?materialId+.01*(1-depth/38):materialId;
          section.push(lining?y0:low/s.half,station,surface);
          section.push(lining?y1:high/s.half,station,surface);
          if (j) {
            indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
          }
          a += 2;
        }
      }
      const path = navigation?.segments.get(s);
      const materialId = s.edge.street ? -.25 : attr[5] ? 0.44 : attr[2] ? 1 : attr[3] === 1 ? 0.3 : 0;
      const raisedWalk = s.edge.street && (!capital || distance < (tier < .5 ? 125 : 260));
      const walk = s.edge.village ? .83 : 1.48;
      const edge = side + (s.edge.street && !raisedWalk ? walk : 0);
      if (shaped && highT>lowT) {
        const nearRange = tier < .5 ? 245 : tier < 1.5 ? 270 : 325;
        const nearBank = distance < nearRange;
        // 256 米流送格的对角半径为 181 米。只有车有可能看见的区域才建沟坡网格。
        const drawBank = distance < 185 + (tier < .5 ? 460 : tier < 1.5 ? 620 : 800);
        const columns = nearBank ? 10 : drawBank ? 7 : 3;
        for (let j = 0; j < rows.length; j++) {
          const t = rows[j];
          const px = s.x + s.dx * t, py = s.y + s.dy * t;
          const norm = j === 0 ? start : j === rows.length - 1 ? end : left;
          const blend = nearBank ? Math.max(0, Math.min(1, (nearRange-Math.hypot(px-x,py-y))/72)) : 0;
          for (const sign of [-1, 1]) {
            ground.roadSection(s, t, sign, profile);
            const rim = s.half + profile.shoulder, reach = profile.fillWidth;
            offsets[0] = 0;
            offsets[1] = s.half;
            offsets[2] = offsets[3] = rim;
            const bank = profile.ditchWidth || .21 * reach;
            if (drawBank) {
              offsets[4] = rim + .48 * bank;
              offsets[5] = rim + bank;
              if (nearBank) {
                offsets[6] = rim + bank + .19 * (reach - bank);
                offsets[7] = rim + bank + .39 * (reach - bank);
                offsets[8] = rim + bank + .85 * (reach - bank);
              }
              offsets[columns - 1] = rim + reach;
            }
            let bankZ = 0, toeZ = 0;
            for (let col = 0; col < columns; col++) {
              const d = offsets[col], side = sign * d;
              const wx = px + norm[0] * side, wy = py + norm[1] * side;
              const soil = col >= 3, u = reach > 0 ? (d - rim) / reach : 0;
              let h;
              if (col <= 3) h = roadSurfaceHeight(profile, d);
              else {
                const insideDitch = profile.ditchWidth > 0 && col <= 5;
                h = vergeHeight(profile, d, insideDitch ? profile.center : ground.natural(wx, wy)) + .025*(1-u);
                if (nearBank && blend < 1 && reach > bank) {
                  if (col === 5) {
                    bankZ = h;
                    toeZ = ground.natural(px+norm[0]*sign*(rim+reach),py+norm[1]*sign*(rim+reach));
                  } else if (col > 5 && col < columns-1) {
                    const line = bankZ + (toeZ-bankZ)*(d-rim-bank)/(reach-bank);
                    h = line + blend*(h-line);
                  }
                }
              }
              positions.push(wx - x, h, y - wy);
              const drainage = col === 4 ? Math.min(1, profile.ditchDepth * 2.8) : 0;
              section.push(soil ? u : side / s.half, s.along + s.len * t, soil ? 4.55 + .38 * drainage : -2 - materialId);
              if (j && col !== 0 && col !== 3) {
                const b = positions.length / 3 - 1, a = b - 2 * columns;
                indices.push(a - 1, a, b - 1, a, b, b - 1);
              }
            }
          }
          if ((j & 15) === 15) yield;
        }
      } else if(highT>lowT) ribbon(-edge, edge, 0, 0, materialId);
      if (highT>lowT && raisedWalk) for (const sign of [-1,1]) {
        ribbon(sign*side,sign*side,0,.14,-1);
        ribbon(sign*side,sign*(side+walk),.14,.15,-1);
      }
      if (path) {
        const begin = positions.length / 3;
        const from = Math.min(path.a, path.b),
          to = Math.max(path.a, path.b);
        const count = Math.max(1, Math.ceil(((to - from) * s.len) / 8));
        for (let j = 0; j <= count; j++) {
          const t = from + ((to - from) * j) / count,
            px = s.x + s.dx * t,
            py = s.y + s.dy * t;
          const normal = t === 0 ? start : t === 1 ? end : left;
          for (const off of [-1.45, 1.45]) {
            const h = shaped ? ground.roadSurface(s, t, off) + .056 : ground.roadHeight(s, t) + .096;
            positions.push(px - x + normal[0] * off, h, y - py - normal[1] * off);
            section.push(off, path.start+Math.abs(t-path.a)*s.len, navigation.race ? 8 : 6);
          }
          const k = begin + j * 2;
          if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
      if (highT<=lowT){yield;continue;}
      if (attr[4]) for (const sign of [-1, 1]) ribbon(sign * side, sign * side, 0, -0.6, 2);
      if (attr[5]) {
        for (const sign of [-1, 1]) {
          ribbon(sign * side, sign * side, 0, 3.4, 3);
          ribbon(sign * side, sign * (side * 0.6), 3.4, 4.7, 3);
        }
        ribbon(-side * 0.6, side * 0.6, 4.7, 4.7, 3);
        ribbon(-side * 0.96, side * 0.96, 5.43, 5.43, 4);
        for (const sign of [-1, 1]) ribbon(sign * side * 0.96, sign * (side + 9), 5.43, -1.2, 4);
        for (const end of [0, 1])
          if (end ? s.i === s.edge.segs.length - 1 : s.i === 0) {
            const z = ground.roadHeight(s, end),
              px = s.x + s.dx * end - x,
              py = y - s.y - s.dy * end;
            const k = positions.length / 3;
            for (const [off, h] of [
              [-side - 1, 0],
              [-side, 0],
              [-side - 1, 5.55],
              [-side, 3.4],
              [-side * 0.6, 5.55],
              [-side * 0.6, 4.7],
              [side * 0.6, 5.55],
              [side * 0.6, 4.7],
              [side + 1, 5.55],
              [side, 3.4],
              [side + 1, 0],
              [side, 0],
            ]) {
              positions.push(px + left[0] * off, z + h, py - left[1] * off);
              section.push(0, 0, 2);
            }
            for (let j = 0; j < 10; j++) indices.push(k + j, k + j + 1, k + j + 2);
            for (const sign of [-1, 1]) {
              const start = positions.length / 3;
              const out = end ? 1 : -1;
              for (const [distance, spread, cap, rise] of [
                [0, side + 0.7, 5.5, 1],
                [3.5, side + 1.5, 3.05, 0.54],
                [9, side + 2.8, 0.22, 0],
              ]) {
                const wx = px + ux * out * distance + left[0] * spread * sign;
                const wz = py - uy * out * distance - left[1] * spread * sign;
                const dx = left[0] * sign,
                  dz = -left[1] * sign;
                const grade = ground.natural(wx + x, y - wz);
                const top = (z - grade) * rise + grade + cap;
                const reach = 2.5 + 5.8 * rise;
                const ex = wx + dx * reach,
                  ez = wz + dz * reach;
                const toe = ground.natural(ex + x, y - ez) - 0.31;
                positions.push(
                  wx,
                  Math.min(z, grade) - 0.7,
                  wz,
                  wx,
                  top,
                  wz,
                  wx + dx * 0.38,
                  top + 0.04,
                  wz + dz * 0.38,
                  wx + dx * 0.38,
                  top + 0.055,
                  wz + dz * 0.38,
                  ex,
                  toe,
                  ez,
                );
                section.push(0, distance, 2, 1, distance, 2, 1, distance, 2, 0, distance, 4, 1, distance, 4);
              }
              for (let row = 0; row < 2; row++) {
                const a = start + row * 5;
                for (const col of [0, 1, 3]) {
                  const b = a + col;
                  indices.push(b, b + 1, b + 5, b + 1, b + 6, b + 5);
                }
              }
            }
          }
      }
      yield;
    }
    if (id !== sequence) return;
    const g = new T.BufferGeometry();
    g.setAttribute('position', positions.attribute());
    g.setAttribute('section', section.attribute());
    g.setIndex(indices.attribute());
    staging = 1 - staging;
    mesh.geometry.dispose();
    mesh.geometry = g;
    anchor = [x, y];
  }
  return {
    mesh,
    uniforms,
    navigate(route) {
      navigation = route;
      tag = '';
    },
    update(x, y, ox, oy, carHeight, heading, wheel, showCar = true) {
      const cx = Math.round(x / 256) * 256,
        cy = Math.round(y / 256) * 256,
        key = cx + ',' + cy + ',' + ground.geo.version + ',' + climate.u.detailLevel.value;
      if (tag !== key) {
        tag = key;
        jobs.add(build(cx, cy, ++sequence), 0, 'generate', build);
      }
      mesh.position.set(anchor[0] - ox, 0, oy - anchor[1]);
      uniforms.car.value.set(x - ox, carHeight, oy - y);
      uniforms.carVisible.value = +showCar;
      if (wheel) uniforms.axle.value.set(Math.abs(wheel.x), Math.abs(wheel.z));
      uniforms.routeAt.value=navigation?.progress || 0;
      uniforms.lapLength.value=navigation?.lapLength || 0;
      uniforms.forward.value.set(Math.sin(heading), Math.cos(heading));
      uniforms.origin.value.set(ox, oy);
    },
  };
}

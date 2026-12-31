import * as T from 'three';
import { basaltGLSL } from './basalt.js';
import { gorgeRim } from './plaza-contact.js';
import { ravineGLSL, shingleGLSL } from './hero-banks.js';
import { atlasCell } from './hero-material.js';
import { airGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';
import { cameraDiscard } from './camera-fade.js';
import { snowLightGLSL } from './frozen-ground.js';
import { fallsGLSL } from './falls-material.js';

// 斯科加的湿苔壁和德蒂的裸崖。两者都是立壁，只需混合两个立向投影。
const fallsFace = `
vec3 plungeWall(inout vec3 N, bool south) {
  vec3 a=abs(normalize(objectNormal));
  float side=smoothstep(-.29,.29,a.x-a.z);
  vec2 uv=vec2(local.x+.41*local.z,local.y);
  vec4 fault=texture(field,uv*vec2(.013,.009));
  vec4 crack=texture(field,uv*vec2(.061,.019)+.05*fault.ar);
  float layer=local.y*.142+1.37*fault.r+.49*crack.a;
  float bed=floor(layer);
  vec2 offset=vec2(.37*bed,0.);
  vec2 front=vec2(local.x,-local.y)*.066+offset;
  vec2 flank=vec2(local.z,-local.y)*.066+offset;
  vec3 block=mix(rockTap(0.,front).rgb,rockTap(0.,flank).rgb,side);
  vec3 detail=rockTap(2.,vec2(side>.5?local.z:local.x,local.y)*.23).rgb;
  float g=luma3(block)+1.47*luma3(detail);
  float lip=(1.-smoothstep(0.,.14,fract(layer)))*smoothstep(.28,.72,fault.a);
  float under=smoothstep(.74,1.,fract(layer))*smoothstep(.20,.76,crack.a);
  float joint=1.-smoothstep(.0,.075,abs(crack.r-.5));
  N=tilted(N,.41*g+.046*lip-.09*joint);
  vec3 rock=mix(vec3(.279,.268,.244),vec3(.492,.458,.404),fault.a);
  rock*=(.25+1.42*g)*(1.-.31*under-.29*joint+.19*lip);
  if(!south)return rock;
  float water=1.-smoothstep(12.,34.,abs(local.x)+7.*(fault.a-.5));
  vec3 leaf=rockTap(3.,uv*.11).rgb;
  float shelf=.19*lip+.39*max(N.y,0.)+.26*st.y+.45*fault.r+.29*crack.a;
  float moss=smoothstep(.61,.97,shelf+.48*(leaf.g-.42)-.34*water);
  vec3 matColor=mix(vec3(.142,.148,.081),vec3(.281,.292,.162),fault.r)*(.59+1.02*leaf.g);
  return mix(rock*(.65-.18*water),matColor*vec3(1.13,1.24,1.05),smoothstep(.01,.74,moss+.24*leaf.g));
}`;

// 两座宽瀑在近景占满屏幕。保留岩岸和水体两个批次，分开编译以免每个像素走通用地标程序。
export function plungeMaterials({ uniforms, vertexShader }) {
  const common = airGLSL + localSunlightGLSL + `
    uniform float cameraRange,ditherPhase;
    uniform sampler2D waterAtlas;
    uniform highp sampler2DArray photoGround;
    uniform vec2 siteOrigin;
    varying vec3 st,p,local,n,objectNormal,axisX,c;
    ${atlasCell}
    ${fallsGLSL}
  `;
  const bank = common + basaltGLSL + snowLightGLSL + fallsFace + ravineGLSL + shingleGLSL + `
    void main(){
      ${cameraDiscard}
      vec3 ray=p-cameraPosition;
      float dist=length(ray),sunshine=localSunlight(p);
      vec3 N=normalize(n);
      N=faceforward(N,ray,N);
      vec3 world=p+vec3(siteOrigin.x,0.,-siteOrigin.y);
      float kind=floor(st.z+.5);
      vec3 shade=c*.72;
      if(kind==88.||kind==83.)shade=plungeWall(N,kind==88.);
      else if(kind==82.){
        vec2 face=vec2(local.x+.36*local.z,local.y);
        vec2 veil=texture(field,face*vec2(.041,.012)).ar;
        float seep=smoothstep(.19,.8,veil.x+.27*c.b);
        float shadeEdge=1.-smoothstep(.77,.97,st.y+.21*(veil.y-.5));
        vec3 stone=plungeWall(N,false)*vec3(.59,.64,.66);
        float leaf=rockTap(3.,face*.146).g;
        float moss=smoothstep(.78,1.04,st.y+.36*(veil.x-.39)+.28*(leaf-.35)+.15*max(N.y,0.));
        vec3 carpet=mix(vec3(.112,.18,.079),vec3(.32,.364,.164),leaf);
        shade=mix(stone*(1.-.27*seep),carpet*(.7+.5*veil.y),moss);
        vec3 R=reflect(ray/dist,N);
        float sheen=seep*shadeEdge*(1.-moss)*(.28+.72*smoothstep(-.26,.42,R.y));
        // 悬檐下收不到直射光，渗水处仍反射谷口的天光。
        float recess=(1.-smoothstep(.27,.81,st.y))*(1.-smoothstep(22.,54.,abs(local.x)));
        shade*=(.59+.41*c.r)*(1.-.51*recess);
        shade+=vec3(.112,.152,.196)*sheen*(.51+.49*smoothstep(.06,.51,R.y));
      }
      else if(kind==10.){
        shade=vec3(.55,.48,.376)*(.58+rockTap(2.,local.xz*.67).r);
      }
      else if(kind==87.)shade=plungeWall(N,false)*mix(.24,.87,smoothstep(1.,28.,local.y));
      else if(kind==80.||abs(st.z-${gorgeRim})<.01)shade=ravine(N,ray/dist);
      else if(kind==89.)shade=wetShore(N,ray/dist,false);
      else if(kind==81.)shade=rockyTurf(world,N,c.g,dist);
      else if(kind==84.)shade=barrenCap(world,dist);
      else if(kind==85.)shade=columnFace(local,N,c,dist);
      else if(kind==34.){
        vec2 q=local.xz+vec2(.46,.71)*local.y;
        shade=c*vec3(.43,.46,.49)*(.58+2.7*rockTap(2.,q*.31).g);
      }
      vec3 lit=illuminate(shade,.55+.55*max(0.,dot(N,sun)),mix(1.,sunshine,.6));
      if(winter>0.){
        float drift=texture(field,local.xz*.047).r;
        vec3 ice=vec3(.80,.84,.87);
        vec3 bright=illuminate(ice,.55+.55*max(0.,dot(N,sun)),sunshine);
        lit=mix(lit,snowLight(ice,bright,N,sunshine,1.),winter*smoothstep(.22,.68,N.y+.38*(drift-.5)));
      }
      gl_FragColor=vec4(emitColor(haze(lit,ray/dist,dist,p.y)),1.);
    }`;
  const flow = common + `
    void main(){
      ${cameraDiscard}
      vec3 ray=p-cameraPosition;
      float dist=length(ray),sunshine=localSunlight(p);
      float edge=min(st.x,1.-st.x);
      vec4 seen;
      if(st.z<48.&&abs(c.r-.4)<.01){
        vec3 world=p+vec3(siteOrigin.x,0.,-siteOrigin.y);
        seen.rgb=creekWater(world,-ray/dist,vec2(0.,1.),.05+1.1*smoothstep(0.,.33,edge),.08,0.,sunshine,dist);
        seen.a=smoothstep(0.,.18,edge)*smoothstep(0.,.06,st.y);
      }else if(st.z<48.){
        // 德蒂瀑布下游含沙，白沫沿水流渐稀，普通溪流仍能透见河床。
        float silt=step(.8,c.r);
        vec2 q=local.xz*vec2(.043,.025)-vec2(0.,seconds*.089);
        vec2 ripple=texture(field,q).ra;
        float wake=sampleCell(waterAtlas,vec2(1,0),q*2.43+.53*ripple).g;
        float foam=smoothstep(.53,.83,wake+.31*ripple.r-.15)*(1.-smoothstep(3.,117.,local.z));
        float head=1.-smoothstep(-5.,-.6,local.z);
        vec3 bed=mix(vec3(.20,.258,.249),vec3(.41,.414,.376),silt);
        foam=max(foam,head*(.53+.42*wake));
        vec3 tint=mix(bed*(.86+.26*ripple.r),vec3(.86,.86,.82),foam);
        seen=vec4(illuminate(tint,.68,sunshine),smoothstep(0.,.06,edge));
      }else if(st.z<92.5){
        seen=fallingWater(st.z-90.,c,sunshine);
        if(c.b>.2&&c.b<.36){
          float fall=sqrt(max(st.y,0.))*sqrt(c.r*128.)-seconds*2.21;
          vec2 swirl=texture(field,vec2(local.x*.032,fall*.17)).ra;
          float froth=fallSheet(vec2(local.x*.088,fall*.47)+.24*swirl,.01);
          seen.rgb*=mix(.78,1.56,.52*froth+.48*swirl.x);
          seen.rgb*=.73+.4*smoothstep(.0,18.,local.y);
          if(st.z<90.5)seen.a=max(seen.a,.98*smoothstep(.0,.04,edge));
        }else if(c.b>.38){
          float crest=texture(field,local.xy*vec2(.08,.046)+vec2(0.,seconds*.24)).a;
          // 德蒂的含沙主瀑不透底，细股和气泡在同一层水帘中调亮。
          float foam=fallSheet(vec2(local.x*.17+crest*.29,sqrt(max(.0,st.y))*.94-seconds*.49),.013);
          seen.rgb*=.92+.29*crest+.25*foam;
          seen.a=max(seen.a,smoothstep(.0,.055,edge)*.97);
        }
      }else if(abs(st.z-94.)<.5){
        vec2 ripple=texture(field,local.xz*.082+vec2(0.,seconds*.064)).ra-.5;
        float wake=sampleCell(waterAtlas,vec2(1,0),local.xz*.21+.13*ripple).g;
        float mirror=1.-smoothstep(3.,9.,abs(local.x+3.*ripple.r));
        vec3 water=mix(vec3(.105,.18,.18),vec3(.56,.626,.63),mirror*(.6+.7*ripple.y));
        seen=vec4(illuminate(water*(.75+.55*wake),.65,sunshine),1.-smoothstep(.68,.99,st.y));
      }else if(st.z>95.5){
        seen=rapidsWater(c,normalize(n),-ray/dist,sunshine);
      }else{
        float lace=sampleCell(waterAtlas,vec2(1,0),local.xz*.11-vec2(0.,seconds*.09)).g;
        seen=vec4(illuminate(vec3(.91,.90,.85)*(.8+.24*lace),.6,sunshine),1.-smoothstep(.24,.95,st.y+.25*(lace-.5)));
      }
      vec3 hot=max(vec3(0.),seen.rgb-.78);
      seen.rgb-=hot*hot/(.2+hot);
      gl_FragColor=vec4(emitColor(haze(seen.rgb,ray/dist,dist,p.y)),seen.a);
    }`;
  const options = { uniforms, vertexShader, vertexColors: true, side: T.DoubleSide };
  return [
    new T.ShaderMaterial({ ...options, fragmentShader: bank }),
    new T.ShaderMaterial({ ...options, fragmentShader: flow, transparent: true, depthWrite: false, forceSinglePass: true }),
  ];
}

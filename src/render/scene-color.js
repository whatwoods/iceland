import { HalfFloatType, UnsignedByteType } from 'three';

// 不能写浮点附件时，后期关闭，车漆、湿路和水面仍要能接收显示色倒影。
export function sceneColorType(renderer) {
  return renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
    ? HalfFloatType : UnsignedByteType;
}

// 颜色出口。画到画布写显示色，画进离屏目标写场景线性色，世界里的着色器共用这一对互逆的曲线。
export const linearOutput = { value: 0 };
const knee = .6;

export const curveGLSL = `
vec3 oetf(vec3 c){return mix(12.92*c,1.055*pow(max(c,vec3(.0031308)),vec3(.4166667))-.055,step(.0031308,c));}
vec3 eotf(vec3 c){return mix(c*.0773994,pow((max(c,vec3(.04045))+.055)*.9478673,vec3(2.4)),step(.04045,c));}
vec3 toDisplay(vec3 x){return oetf(mix(x,${1}.-${1 - knee}*exp((${knee}-x)*${1 / (1 - knee)}),step(${knee},x)));}
vec3 toScene(vec3 d){vec3 x=eotf(clamp(d,0.,1.));return mix(x,${knee}-${1 - knee}*log(max((1.-x)*${1 / (1 - knee)},vec3(.02))),step(${knee},x));}
`;
export const outputGLSL = curveGLSL + `
uniform float linearOutput;
vec3 emitColor(vec3 d){return linearOutput>.5?toScene(d):d;}
// d 是过了雾的显示色，extra 是场景线性的灯光；先转线性再加，高光才留得住。
vec3 finishColor(vec3 d,vec3 extra){
 if(max(extra.r,max(extra.g,extra.b))<.0008)return emitColor(d);
 vec3 s=toScene(d)+extra;return linearOutput>.5?s:toDisplay(s);
}
`;

// 湿路和水面把倒影目标清成透明黑。线性过滤或生成较小的纹理层后，采到的颜色已乘过覆盖率。
// 先还原原色，过显示曲线后乘回覆盖率，避免半透明的暗岸比天空还亮。
export const reflectionEdgeGLSL = `
vec3 reflectedColor(vec4 sampleColor){
 if(linearOutput<.5)return sampleColor.rgb;
 return toDisplay(sampleColor.rgb/max(sampleColor.a,.00001))*sampleColor.a;
}
`;

const unit = (x) => Math.min(1, Math.max(0, x));
export const eotf = (d) => d <= .04045 ? d / 12.92 : ((d + .055) / 1.055) ** 2.4;
export const oetf = (x) => x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055;
export const toScene = (d) => { const x = eotf(unit(d)); return x < knee ? x : knee - (1 - knee) * Math.log(Math.max(.02, (1 - x) / (1 - knee))); };
export const toDisplay = (x) => oetf(x < knee ? x : 1 - (1 - knee) * Math.exp((knee - x) / (1 - knee)));

// 泛光包含车漆和灯光。仅让天空亮部产生光柱，近景同时遮住光柱的落点。
export const sunRaysGLSL = `varying vec2 vUv;uniform sampler2D t,tDepth;uniform vec3 at;
float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 float depth=1.-textureLod(tDepth,vUv,0.).r;
 if(depth>.003){gl_FragColor=vec4(0.);return;}
 vec2 d=(at.xy-vUv)*.062;
 vec2 p=vUv+d*noise(gl_FragCoord.xy);
 vec3 c=vec3(0.);
 float k=at.z*(1.-smoothstep(.00003,.003,depth));
 for(int i=0;i<12;i++){
   float sky=step(1.,textureLod(tDepth,p,0.).r);
   c+=textureLod(t,p,0.).rgb*(sky*k);
   p+=d;k*=.90;
 }
 gl_FragColor=vec4(c,1.);
}`;

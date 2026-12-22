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

const unit = (x) => Math.min(1, Math.max(0, x));
export const eotf = (d) => d <= .04045 ? d / 12.92 : ((d + .055) / 1.055) ** 2.4;
export const oetf = (x) => x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055;
export const toScene = (d) => { const x = eotf(unit(d)); return x < knee ? x : knee - (1 - knee) * Math.log(Math.max(.02, (1 - x) / (1 - knee))); };
export const toDisplay = (x) => oetf(x < knee ? x : 1 - (1 - knee) * Math.exp((knee - x) / (1 - knee)));

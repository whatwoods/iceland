// 三列分别存底色/植被、法线/粗糙度/遮蔽、湖面/冰/积雪/沙与苔。
// 每格多留一行一列给双线性过滤，环绕处和对面同步更新。
export const size = 384, stride = size + 1;
export const steps = [.375, 2.5, 16, 36, 112];
export const width = 3 * stride, ringHeight = steps.length * stride;
// 全岛图左右两半叠在环形缓存下面，两侧留一格给线性过滤。
export const halfMap = 1024, height = ringHeight + 2 * halfMap;

// 地面和草根使用同一个环绕地址，车位切换局部原点时也不能改相位。
export const soilAddressGLSL = `
uniform sampler2D soilCache;
uniform float soilReady[${steps.length}];
vec2 soilAddress(int level,vec2 anchor,vec2 meters){
 const float scale[${steps.length}]=float[${steps.length}](${steps.map(n => n.toFixed(3)).join(',')});
 float span=${size}.*scale[level];
 vec2 uv=fract((mod(anchor,span)+meters)/span)*${size}.;
 return (uv+vec2(.5,float(level*${stride})+.5))/vec2(${width}.,${height}.);
}`;

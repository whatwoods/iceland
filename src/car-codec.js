import { Inflate, inflateSync, deflateSync } from 'three/examples/jsm/libs/fflate.module.js';
// 发行版把这个文件单独打成脚本，只暴露默认导出，车模解压、云存档压缩共用一份实现
export default { Inflate, inflateSync, deflateSync };

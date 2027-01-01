// DEM 仍留有旧冰面，顺着实测岸线压回湖面。冰崖网格和车轮在这层底面上取较高者。
export const iceBedGLSL = `
uniform bool iceBed;
float lakeCut(vec2 p){
 vec2 q=p-vec2(632800.,403200.);
 vec2 uv=(mat2(.8,.6,.6,-.8)*q+vec2(2560.,1600.))*.1;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(511.))))return 0.;
 return textureLod(geoMaps,vec3((uv+vec2(1024.5,.5))/vec2(textureSize(geoMaps,0).xy),4.),0.).r;
}`;

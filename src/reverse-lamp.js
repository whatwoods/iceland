import * as T from 'three';

// 在各车原灯位内量取的白灯中心、宽高（毫米）和贴合车尾曲面的横、纵坡度（百分数）。
// 左右合为一个网格。只在挂倒挡时绘制，镜头在车内时也不显示。
const lamps = {
  D:[460,485,-1615,79,43,0,0], C:[449,626,-1815,54,86,-4,-5],
  box:[663,749,-2166,62,58,0,0], open:[526,691,-1797,54,21,58,29],
  pickup:[831,978,-2839,75,31,56,0], camper:[734,799,-2098,86,36,18,9],
  awd:[449,642,-2075,73,34,12,-13], B:[768,1021,-2035,56,35,0,0],
  coupe:[448,536,-2051,116,28,4,0], gt:[595,795,-2137,90,24,51,0],
  buggy:[892,1003,-2834,47,27,37,-8], ev:[520,848,-2195,86,24,40,30],
  classic:[645,720,-2040,48,36,6,-23], super:[576,681,-2103,95,22,41,32],
  mini:[502,430,-1815,68,22,28,0], giulia:[471,582,-1988,84,22,6,10],
  delta:[592,631,-1907,44,55,0,-4], rx7:[498,500,-2096,76,33,22,-10],
  s14:[244,804,-2120,74,56,10,42], stratos:[640,543,-1787,75,27,0,-6],
  duster:[668,967,-1996,59,61,56,26], civic:[695,926,-1933,65,33,68,45],
  m3:[398,758,-2152,67,31,6,20], a45:[535,880,-1994,105,25,24,6],
  f150:[954,874,-2715,65,28,0,0], wrangler:[703,1274,-2054,72,24,0,-9],
  testa:[660,631,-2163,120,28,8,5], p959:[456,551,-2107,95,23,9,59],
  r8:[518,738,-2039,108,24,37,52], baja:[292,1003,-2393,42,15,0,0],
  turbo:[535,700,-2072,70,20,74,153], raid:[816,1154,-2506,86,34,5,0],
};

export function reverseLamp(id, lift) {
  const measure = lamps[id];
  if (!measure) return;
  const [x,y,z,w,h,sx,sy] = measure;
  const pts = [], colors = [], idx = [];
  for (const side of [1,-1]) {
    const start=pts.length/3;
    const add=(u,v,intensity) => {
      const a=u*w/2, b=v*h/2;
      pts.push(side*(x+a)/1000, (y+b)/1000+lift, (z+(sx*a+sy*b)/100)/1000);
      colors.push(intensity*.94,intensity*.985,intensity);
    };
    add(0,0,3.1);
    // 磨砂透镜的边缘比中心暗，避开牌照架和镀铬条。
    for (let i=0;i<16;i++) {
      const a=i*Math.PI/8;
      const rounded=n=>Math.sign(n)*Math.sqrt(Math.abs(n));
      add(rounded(Math.cos(a)),rounded(Math.sin(a)),.44);
      const b=start+i+1, c=start+(i+1)%16+1;
      if (side>0) idx.push(start,c,b);
      else idx.push(start,b,c);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(idx);
  const m=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  const mesh=new T.Mesh(geo,m);
  mesh.name='reverseLamp';
  mesh.renderOrder=3;
  mesh.visible=false;
  return mesh;
}

import * as T from 'three';
import { outputGLSL } from '../render/scene-color.js';

// 前挡实测断面，相对驾驶眼点，横向仍取车身中心。
// 半宽、下沿高程和距离、上沿高程和距离、距中线 50 cm 的弧深、驾驶侧。
// 轴 +x 在车左，+z 在车前。老右舵车和分体式前挡不能套用左舵的连杆位置。
const panes = {
  D: [604,-191,1033,208,780,59,1],
  C: [594,-211,1086,174,606,48,1],
  box: [746,-203,915,162,734,0,-1],
  open: [567,-194,1059,135,479,90,1],
  pickup: [762,-334,1290,272,676,30,1],
  camper: [658,-313,1014,221,507,49,1],
  awd: [597,-198,1172,216,413,69,-1],
  B: [830,-231,641,68,606,0,1],
  coupe: [635,-145,1017,139,583,77,-1],
  gt: [627,-140,1231,113,649,77,1],
  buggy: [677,-255,1243,187,554,69,1],
  ev: [681,-264,1334,200,344,78,1],
  classic: [587,-145,1053,215,520,53,1],
  super: [620,-231,1569,131,661,75,1],
  mini: [553,-192,1175,169,782,91,1],
  giulia: [541,-157,1167,209,638,41,1],
  delta: [565,-185,1130,209,583,32,1],
  rx7: [573,-166,1205,215,478,104,1],
  s14: [615,-193,1285,176,544,49,1],
  stratos: [424,-149,1230,122,629,249,1],
  duster: [618,-150,1187,275,467,53,1],
  civic: [598,-242,1488,150,634,69,1],
  m3: [609,-106,1329,265,564,78,1],
  a45: [578,-121,1235,203,510,63,1],
  f150: [717,-135,1185,256,889,59,1],
  wrangler: [652,-15,898,345,735,0,1],
  testa: [563,-160,1308,113,383,113,1],
  p959: [551,-118,1132,216,668,45,1],
  r8: [559,-166,1443,147,815,90,1],
  baja: [488,-178,1191,212,872,0,1],
  turbo: [599,-227,1343,180,564,106,1],
  raid: [637,-89,1261,319,503,51,1],
};


// 刮臂和雨珠的消退共用一个弧形轨迹。
export function windshield(id, eye) {
  const row=panes[id];
  if (!row) return null;
  const [width,y0,z0,y1,z1,bow,side]=row, half=width*.001;
  const height=Math.hypot(z1-z0,y1-y0)*.001;
  const dy=(y1-y0)*.001/height, dz=(z1-z0)*.001/height;
  const bottom=(eye.y ?? eye[1])+y0*.001, front=(eye.z ?? eye[2])+z0*.001;
  const curve=x=>bow*.004*x*x;
  const split=id==='B', post=split?.08:0;
  const link=(center,reach,length,angle) => {
    const pivot=center*half*side;
    const outer=Math.min(reach*half,length*height), inner=outer*.125;
    return {pivot,outer,inner,start:.091,end:angle,base:Math.min(.035,height*.06)};
  };
  const pair=split?[link(.84,.696,.96,1.68),link(-.195,.72,.96,1.68)]:
    [link(.685,.91,.939,1.707),link(-.151,.80,.87,1.864)];
  return {
    half,side,height,pair,
    point(p,x,h,lift=0) {
      return p.set(x,bottom+h*dy-lift*dz,front+h*dz-curve(x)+lift*dy);
    },
    contact(p,normal,sweep,result) {
      const x=p.x, y=p.y-bottom, z=p.z+curve(x)-front;
      const v=y*dy+z*dz, offset=z*dy-y*dz;
      const d=(sweep.pivot-x)*side, rise=v-sweep.base;
      const radial=Math.hypot(d,rise), angle=Math.atan2(rise,d);
      const edge=Math.min(radial-sweep.inner,sweep.outer-radial,
        (angle-sweep.start)*radial,(sweep.end-angle)*radial);
      if (Math.abs(x)>half || Math.abs(x)<post || Math.abs(offset)>.119 ||
        Math.abs(normal.z)<.18 || v<0 || v>height*1.02 || edge<=0) return result.set(0,0);
      const fraction=(angle-sweep.start)/(sweep.end-sweep.start);
      return result.set(Math.acos(1-2*fraction)/Math.PI,T.MathUtils.smoothstep(edge,0,.017));
    },
  };
}


// 雨中从静止到高速，往返各用 0.64 至 0.88 秒。只在端点切速，松油和刹车不会跳帧。
export function wipeClock() {
  return { phase:-.23, period:.817, last:2, count:0, moved:0 };
}
export function advanceSweep(clock, dt, amount, speed) {
  if (dt<=0) return clock;
  const was=clock.phase;
  clock.phase+=Math.min(.16,dt)/clock.period;
  if (was<0 && clock.phase>=0) {
    clock.period=.885-.156*amount-.094*speed;
    clock.count++;
  }
  if (was<1 && clock.phase>=1) clock.count++;
  if(clock.phase>=2) {
    const delay=.065+1.84*(1-amount)**2*(1-.5*speed);
    clock.last=2+delay/clock.period;
    clock.phase-=clock.last;
  }
  clock.moved=(1-Math.cos(Math.max(0,clock.phase)*Math.PI))*.5;
  return clock;
}


// 两副钢背胶条、连杆及接头合为一批。刮片沿真正的前挡曲面贴合，清扫时一起转动。
export function wiperPair(scene, uniforms) {
  const { daylight, linearOutput, cabinDepth } = uniforms;
  const g=new T.BufferGeometry(), indices=[], strips=[], profiles=[];
  let vertices=0, glass;
  // 座舱里只看得到刮片朝玻璃的一面。各层按离玻璃由远及近的顺序铺，留出一像素的软边。
  function strip(start,end,width,offset,lift,n,tint,fixed=false) {
    for(let j=0;j<=n;j++) {
      profiles.push(-1,j/n,tint,1,j/n,tint);
      const v=vertices;
      if(j)indices.push(v-2,v-1,v, v,v-1,v+1);
      vertices+=2;
    }
    strips.push({start,end,width,offset,lift,n,fixed});
  }
  // 起止位置按臂长计，轴座固定在前挡下沿，连到雨槽。
  for (let k=0;k<2;k++) {
    strip(-.022,.572,.009,-.019,.022,5,.175);
    strip(.516,.556,.013,0,.021,1,.298);
    strip(.49,.602,.010,-.008,.018,1,.137);
    strip(-.026,.093,.016,-.018,.015,1,.138);
    strip(-.092,.003,.014,.009,.014,1,.122,true);
    strip(.255,.83,.006,0,.013,7,.253);
    strip(.137,.996,.008,0,.008,12,.195);
    strip(.125,1,.006,0,.003,12,.098);
  }
  const pos=new T.Float32BufferAttribute(new Float32Array(vertices*3),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',pos);
  g.setAttribute('profile',new T.Float32BufferAttribute(profiles,3));
  g.setIndex(indices);
  const material=new T.ShaderMaterial({
    uniforms:{daylight,linearOutput,cabinDepth}, side:T.DoubleSide, forceSinglePass:true,
    transparent:true, depthWrite:false,
    blending:T.CustomBlending, blendSrc:T.SrcAlphaFactor, blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.OneFactor, blendDstAlpha:T.OneFactor,
    vertexShader:`
    attribute vec3 profile;
    uniform float cabinDepth;
    varying vec3 blade;
    void main() {
      blade=profile;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      if(gl_Position.w>0.&&gl_Position.w<cabinDepth) {
        gl_Position.z=gl_Position.w*(-projectionMatrix[2][2]+projectionMatrix[3][2]/(cabinDepth+.006));
      }
    }`,
    fragmentShader:outputGLSL+`
    uniform float daylight;
    varying vec3 blade;
    void main() {
      vec2 edge=vec2(1.-abs(blade.x),min(blade.y,1.-blade.y))/max(fwidth(blade.xy),vec2(.0001));
      float coverage=clamp(min(edge.x,edge.y),0.,1.);
      float ridge=max(0.,1.-3.*abs(blade.x-.58));
      vec3 rgb=vec3(.89,.94,1.)*blade.z*(.68+.17*blade.x+.37*ridge)*(.48+.52*daylight);
      gl_FragColor=vec4(linearOutput>.5?eotf(rgb):rgb,coverage);
    }`,
  });

  const mesh=new T.Mesh(g,material);
  mesh.name='wipers';
  mesh.renderOrder=13;
  mesh.visible=mesh.frustumCulled=false;
  scene.add(mesh);
  const p=new T.Vector3(), n=p.clone(), t=new T.Vector2();
  let fraction;
  return {
    mesh,
    fit(id, eye, points, normals, contact) {
      fraction=-1;
      glass=windshield(id,eye);
      contact.array.fill(0);
      if(glass) {
        for(let i=0;i<points.count;i++) {
          p.fromBufferAttribute(points,i);
          n.fromBufferAttribute(normals,i);
          for(let j=0;j<2;j++) {
            glass.contact(p,n,glass.pair[j],t);
            contact.array[4*i+2*j]=t.x;
            contact.array[4*i+2*j+1]=t.y;
          }
        }
      }
      contact.needsUpdate=true;
      return !!glass;
    },
    update(moved, frame) {
      mesh.visible=!!glass;
      if(!glass) return;
      mesh.position.copy(frame.position);
      mesh.quaternion.copy(frame.quaternion);
      if(moved===fraction)return;
      fraction=moved;
      let i=0;
      for(let j=0;j<strips.length;j++) {
        const arm=glass.pair[j<strips.length/2?0:1];
        const angle=arm.start+fraction*(arm.end-arm.start);
        const c=Math.cos(angle),s=Math.sin(angle);
        const strip=strips[j];
        for(let v=0;v<=strip.n;v++){
          const a=(strip.fixed?1:arm.outer)*(strip.start+(strip.end-strip.start)*v/strip.n);
          for(let k=-1;k<=1;k+=2) {
            const b=strip.offset+k*strip.width;
            if(strip.fixed) glass.point(p,arm.pivot-glass.side*b,arm.base+a,strip.lift);
            else glass.point(p,arm.pivot-glass.side*(a*c-b*s),arm.base+a*s+b*c,strip.lift);
            pos.setXYZ(i++,p.x,p.y,p.z);
          }
        }
      }
      pos.needsUpdate=true;
    },
    dispose(){scene.remove(mesh);material.dispose();g.dispose();},
  };
}

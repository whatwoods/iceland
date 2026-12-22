import { junctionClearance } from './road-junction.js';
import { profiledRoad } from './road-section.js';
import { reliefSegments } from './local-relief.js';
import { cellStep, gridHeight } from './terrain-grid.js';
import { inParking } from './reynis-parking.js';
import { cutHay, meadowPatch } from './meadow-ground.js';
import { habitatCorners } from './woodland.js';
import { hash, meadow, plantSpan, plantDeformation, plantPigment } from './meadow-plants.js';
import { cameraRange, ditherPhase, cameraDiscard } from './camera-fade.js';
import { loadHero } from './hero-assets.js';
import outcrop from '../generated/outcrop.js';
import * as T from 'three';
import { project, convergence } from './projection.js';
import sites from '../../docs/data/landmarks.json';
import { airGLSL, shadowGLSL } from './climate.js';
import { localSunlightGLSL } from './sunlight.js';

// 草根落在屏幕显示的地形三角形上。物理采样比远处的网格更密，在坡面上两者可能相差一整株草。
function plantingHeight(ground, x, y, centerX, centerY, ringHalf, normal) {
  let originX = 0, originY = 0;
  let step = cellStep(x,y,centerX,centerY,ringHalf);
  let patchGrid = false;
  const patch = ringHalf===12 ? null : ground.geo.relief.active;
  if (patch) {
    const span = (patch.size-1)*(patch.step ?? 10);
    const u = x-patch.x, v = y-patch.y;
    if (Math.min(u,v,span-u,span-v) > 0) {
      patchGrid = true;
      originX = patch.x;
      originY = patch.y;
      step = span/reliefSegments(patch.size);
    }
  }
  const x0=originX+Math.floor((x-originX)/step)*step, y0=originY+Math.floor((y-originY)/step)*step;
  const u=(x-x0)/step, v=(y-y0)/step;
  const east=patchGrid ? ground.height(x0+step,y0) : gridHeight(ground,x0+step,y0,centerX,centerY,step,ringHalf);
  const north=patchGrid ? ground.height(x0,y0+step) : gridHeight(ground,x0,y0+step,centerX,centerY,step,ringHalf);
  const upper=u+v>1;
  const px=upper ? x0+step : x0, py=upper ? y0+step : y0;
  const corner=patchGrid ? ground.height(px,py) : gridHeight(ground,px,py,centerX,centerY,step,ringHalf);
  const dx=upper ? corner-north : east-corner, dy=upper ? corner-east : north-corner;
  if (normal) normal.set(-dx,step,dy).normalize();
  return corner+(u-Number(upper))*dx+(v-Number(upper))*dy;
}
// 细海岸补丁与远处的 200 米岸距格使用同一条岸线。低潮带留给湿沙和退水纹。
function sandGravel(geo, x, y, bed, patch, random) {
  const u = (x - geo.x) / 200, v = (y - geo.y) / 200;
  const i = Math.max(0, Math.min(geo.w - 2, Math.floor(u)));
  const j = Math.max(0, Math.min(geo.h - 2, Math.floor(v)));
  const k = i + j * geo.w, fx = u - Math.floor(u), fy = v - Math.floor(v);
  const near = geo.coast[k] + fx * (geo.coast[k + 1] - geo.coast[k]);
  const far = geo.coast[k+geo.w] + fx * (geo.coast[k+geo.w+1] - geo.coast[k+geo.w]);
  let coast = (near + (far - near) * fy - 127) * 3;
  if (geo.relief.coastal.value) coast = geo.relief.sample(x,y,coast,1);
  if (coast < 16 && bed < 5) return 0;
  const strand = Math.max(0, 1 - Math.abs(coast - 29 - patch * 11) / 12);
  const chance = .055 + .14 * patch * patch + .24 * strand;
  return random < chance ? .023 + .075 * patch + .064 * strand : 0;
}
function gravel() {
  const g = new T.IcosahedronGeometry(1, 1),
    p = g.attributes.position,
    c = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      k = 0.91 + 0.14 * Math.sin(x * 8 + y * 5 + z * 2);
    p.setXYZ(i, x * k, y * k + 0.1 * x * z, z * k);
    const v = 0.72 + 0.25 * Math.max(0, y) + 0.08 * Math.sin(x * 8 + z * 5);
    c.push(v, v, v);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const normals = g.attributes.normal,
    n = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(p, i).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
const airportApron = project(63.9955, -22.6236);
const churchSquare = project(64.1417, -21.9266);
export function nearGround(scene, ground, climate, jobs) {
  const patches = [false, true].map((dense) => coverPatch(scene, ground, climate, jobs, dense));
  const projection = new T.Matrix4(), frustum = new T.Frustum();
  return {
    rock(x,y){return patches[1].rock(x,y);},
    cull(camera) {
      if (!patches[0].root.visible) return;
      camera.updateWorldMatrix(true, false);
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      for (const patch of patches) if (patch.root.visible) patch.cull(frustum);
    },
    update(...args) {
      for (const patch of patches) patch.update(...args);
    },
  };
}
// 流畅档沿用中景植株，在同一根之后截断，保留完整的花序和叶片。
function lowGrassCount(geometry) {
  const indices=geometry.index.array, roots=geometry.attributes.grassRoot;
  let count=Math.min(indices.length,160*3);
  if(count===indices.length)return count;
  const cut=indices[count], x=roots.getX(cut),z=roots.getY(cut);
  while(count && roots.getX(indices[count-1])===x && roots.getY(indices[count-1])===z)count-=3;
  return count;
}
function coverPatch(scene, ground, climate, jobs, dense) {
  const side = dense ? 25 : 45,
    step = dense ? 2.5 : 7,
    slots = side * side,
    root = new T.Group();
  const u = {
    ...climate.u,
    eye: { value: new T.Vector2() },
    offset: { value: new T.Vector2() },
    windPhase: { value: new T.Vector2() },
    innerBand: { value: new T.Vector2() },
    reach: { value: 125 },
  };
  const mossRock = new T.BufferGeometry();
  mossRock.setAttribute('position', new T.Float32BufferAttribute(outcrop.points, 3));
  mossRock.setAttribute('uv', new T.Float32BufferAttribute(outcrop.uv, 2));
  mossRock.setIndex(outcrop.indices);
  mossRock.computeVertexNormals();
  const plantKinds = [1, 2, 3];
  const objects = [gravel(), meadow('grass',dense), meadow('lupin',dense), meadow('sedge',dense), ...(dense ? [mossRock] : [])].map((g, kind) => {
    const vegetation = kind > 0 && kind < 4;
    if (vegetation) g.setAttribute('groundLift', new T.InstancedBufferAttribute(new Float32Array(slots*4), 4).setUsage(T.DynamicDrawUsage));
    const mat = new T.ShaderMaterial({
      uniforms: { ...u, cameraRange, ditherPhase },
      vertexColors: kind === 0,
      side: T.DoubleSide,
      vertexShader: `uniform vec2 eye,offset,windPhase,innerBand;uniform float seconds,wind,reach,winter,wetness;
   ${vegetation ? 'attribute vec3 grassRoot;attribute vec4 groundLift;varying float leafCross;' : ''}
   varying vec3 tint,norm,pos,obj,objectNormal;varying vec2 surfaceUV;
   void main(){vec3 ctr=instanceMatrix[3].xyz;if(ctr.y < -9999. || instanceMatrix[3].w<.5){gl_Position=vec4(2.,2.,2.,1.);return;}float d=length(ctr.xz-eye);float fade=(1.-smoothstep(reach*.77,reach,d))*smoothstep(${vegetation ? 'innerBand.x,innerBand.y' : dense ? '.4,1.1' : '16.,29.'},d);
    ${vegetation ? plantDeformation(dense,kind===3) : 'vec3 p=(instanceMatrix*vec4(position*fade,1.)).xyz;'}
    p.xz+=offset;pos=p;norm=normalize(mat3(instanceMatrix)*(normal/vec3(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),dot(instanceMatrix[1].xyz,instanceMatrix[1].xyz),dot(instanceMatrix[2].xyz,instanceMatrix[2].xyz))));
    obj=position;objectNormal=normal;surfaceUV=uv;tint=instanceColor;
    ${kind === 0 ? 'vec3 scale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));obj*=scale;objectNormal/=max(scale,vec3(.001));' : ''}
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader:
        airGLSL + shadowGLSL + localSunlightGLSL +
        `uniform highp sampler2DArray photoGround;uniform sampler2D lichenPhoto;
    ${vegetation ? 'varying float leafCross;' : ''}
    varying vec3 tint,norm,pos,obj,objectNormal;varying vec2 surfaceUV;
    uniform float cameraRange,ditherPhase;
    void main(){
    ${cameraDiscard}
    vec3 c;
    ${
      kind === 4
        ? 'vec3 axis=pow(abs(normalize(objectNormal)),vec3(3.));axis/=dot(axis,vec3(1.)); vec3 rock=texture2D(lichenPhoto,obj.zy*.62+surfaceUV*.18).rgb*axis.x+texture2D(lichenPhoto,obj.xz*.62+surfaceUV*.18).rgb*axis.y+texture2D(lichenPhoto,obj.xy*.62+surfaceUV*.18).rgb*axis.z;c=rock*vec3(.87,.94,.89)*(.45+.64*smoothstep(-.11,.46,obj.y));'
        : kind === 0
          ? `float layer=tint.r>.5?0.:2.;
    vec3 axis=pow(abs(normalize(objectNormal)),vec3(3.));
    axis/=dot(axis,vec3(1.));
    vec2 grain=tint.gb,dir=normalize(grain-vec2(.5001,.499));
    mat2 spin=mat2(dir.y,dir.x,-dir.x,dir.y);
    float scale=.63+.40*grain.y;
    vec3 stone=texture(photoGround,vec3(spin*obj.zy*scale+grain.yx,layer)).rgb*axis.x+
      texture(photoGround,vec3(spin*obj.xz*scale+grain,layer)).rgb*axis.y+
      texture(photoGround,vec3(spin*obj.xy*scale+grain*1.67,layer)).rgb*axis.z;
    c=stone*(.76+.25*clamp(.49+objectNormal.y*.31,0.,1.))*(.90+.18*grain.x);`
          : plantPigment(kind===3)
    }
    ${vegetation ? '' : 'c=mix(c,c*vec3(1.13,.72,.54),autumn*.68);'}
    c=mix(c,vec3(.77,.82,.87),winter*${vegetation ? 'smoothstep(.18,.91,abs(norm.y))*(.12+.55*surfaceUV.y)' : 'smoothstep(-.3,.65,norm.y)'});
    float visibility=castVisibility(pos)*localSunlight(pos);
    vec3 lampBase=c;moonDiffuse=${vegetation ? '.55' : 'max(0.,dot(normalize(norm),moon.xyz))'};
    c=illuminate(c,${vegetation ? 'max(.15,.76*sun.y+.24*abs(dot(normalize(norm),sun)))' : 'max(0.,dot(normalize(norm),sun))'},visibility);
    vec3 E=headLight(pos,normalize(norm),${vegetation ? '.7' : '.05'});
    c=haze(c,normalize(pos-cameraPosition),length(pos-cameraPosition),pos.y);
    gl_FragColor=vec4(finishColor(c,toScene(lampBase)*E*airTransmit),1.);
   }`,
    });
    const m = new T.InstancedMesh(g, mat, slots);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(slots * 3), 3);
    m.count = 0;
    m.frustumCulled = false;
    root.add(m);
    return m;
  });
  scene.add(root);
  // 草的所有散布记录留在 CPU，仅把可见记录连续写入原有的 GPU 实例缓冲。
  const pools = objects.map((mesh, kind) => {
    const plant = kind > 0 && kind < 4;
    let radius = 0, height = 0;
    if (plant) {
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.computeBoundingBox();
      const bounds = mesh.geometry.boundingSphere;
      radius = bounds.center.length() + bounds.radius;
      height = mesh.geometry.boundingBox.max.y;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    return {
      mesh, radius, height, count: 0, dirty: false,
      matrix: plant ? new Float32Array(slots * 16) : mesh.instanceMatrix.array,
      color: plant ? new Float32Array(slots * 3) : mesh.instanceColor.array,
      lift: plant ? new Float32Array(slots * 4) : null,
      visible: plant ? new Uint16Array(slots) : null,
    };
  });
  const radii = new Float32Array(slots), sphere = new T.Sphere();
  const roadside = {};
  const habitatWeights = new Float32Array(5), slope = new T.Vector3();
  const dummy = new T.Object3D(),
    color = new T.Color(),
    hit = {};
  const keys = new Int32Array(slots).fill(-1);
  const owner = new Int8Array(slots).fill(-1),
    index = new Uint16Array(slots);
  const members = objects.map(() => new Uint16Array(slots));
  function remove(k) {
    const kind = owner[k];
    if (kind < 0) return;
    const pool = pools[kind],
      last = --pool.count,
      to = index[k];
    if (last !== to) {
      pool.matrix.copyWithin(to * 16, last * 16, last * 16 + 16);
      pool.color.copyWithin(to * 3, last * 3, last * 3 + 3);
      if (pool.lift) pool.lift.copyWithin(to*4,last*4,last*4+4);
      members[kind][to] = members[kind][last];
      index[members[kind][to]] = to;
    }
    pool.dirty = true;
    owner[k] = -1;
  }
  function uploadRocks() {
    for (const pool of pools) {
      if (pool.visible || !pool.dirty) continue;
      pool.mesh.count = pool.count;
      pool.mesh.instanceMatrix.needsUpdate = pool.mesh.instanceColor.needsUpdate = true;
      pool.dirty = false;
    }
  }
  let cx,
    cy,
    level = -1,
    version = -1,
    sequence = 0,
    baseX = 0,
    baseY = 0;
  const clearings = sites.filter(s=>s.kind==='relic' || s.kind==='hotspring').map(s=>[
    ...project(s.lat,s.lon),s.kind==='relic' ? 4.2 : Math.max(2,s.size.width_m*.5)*1.65
  ]);
  function* populate(x, y, tier, id) {
    const nearby=clearings.filter(([a,b])=>Math.abs(a-x)<300 && Math.abs(b-y)<300);
    const r = dense ? (tier === 2 ? 12 : 7) : tier === 2 ? 22 : tier === 1 ? 12 : 4;
    const ringHalf = tier === 0 ? 12 : 32;
    const bx = Math.round(x / step),
      by = Math.round(y / step);
    for (let row = 0; row <= r * 2; row++) {
      const j = row % 2 ? -(row+1)/2 : row/2;
      if (id !== sequence) return;
      for (let i = -r; i <= r; i++) {
        const gx = bx + i,
          gy = by + j,
          k = (((gx % side) + side) % side) + side * (((gy % side) + side) % side),
          key = (gx + gy * 131072) | 0;
        if (keys[k] === key) continue;
        keys[k] = key;
        remove(k);
        const px = (gx + hash(gx, gy, 1)) * step,
          py = (gy + hash(gx, gy, 2)) * step,
          type = ground.geo.type(px, py);
        if (type < 3 || type === 8 || type === 9 || (tier===0 && type!==5 && type!==6 && type!==7) || nearby.some(([a,b,r])=>(px-a)**2+(py-b)**2<r*r)) continue;
        const q = ground.roads.nearest(px, py, 12, hit);
        let wetland=false,woodland=false,plantedBed;
        if (type===5 || type===6 || type===7) {
          habitatCorners(px,py,habitatWeights);
          let cover=1;
          if(type===5 && habitatWeights[0]<.999){
            plantedBed=plantingHeight(ground,px,py,x,y,ringHalf,slope);
            cover=T.MathUtils.smoothstep(slope.y,.68,.88);
          }
          const sample=hash(gx,gy,713);
          wetland=sample<habitatWeights[4]*cover;
          woodland=!wetland && sample<(1-habitatWeights[0])*cover;
        }
        // 基础地类把灌丛与苔地合并。同地有实测湿地或林地边界时，采用相应的林下植物。
        const moss = !wetland && !woodland && (type === 5 || (px < 372000 && py < 427000 && (type === 3 || type === 6)));
        const beach = Math.hypot(px - lagoon[0], py - lagoon[1]) < 3500 && ground.geo.coarseHeight(px, py) < 20;
        const grass = (type === 6 || type === 7 || (type === 5 && (wetland || woodland))) && !moss && !beach;
        let gap = q ? q.d - q.s.half : Infinity;
        if (q) {
          if (gap > 0 && gap < 8 && profiledRoad(q.s)) {
            const side = Math.sign((py-q.y)*q.s.dx - (px-q.x)*q.s.dy);
            ground.roadSection(q.s, q.t, side, roadside);
            gap -= roadside.shoulder + roadside.ditchWidth * .48;
          }
          if (gap > 0) gap = Math.min(gap, junctionClearance(ground.roads, q.s, px, py));
        }
        const road = gap < (moss || type===3 ? 3.4 : grass ? .50 : 1.4);
        const value = hash(gx, gy, 23);
        const patch = grass ? meadowPatch(px,py) : .5 + .26*Math.sin(px*.097+Math.sin(py*.061)) + .24*Math.sin(py*.041+px*.024);
        const crop = type === 7 && !wetland && !woodland && gap >= 4.5 ? cutHay(px, py) : 0;
        const blooms = grass && !woodland && crop < .16 && (py < 409000 || px < 342000) && q && patch > .54 && value > .54;
        const kind = moss ? (dense ? 4 : 0) : grass && wetland ? 3 :
          blooms ? 2 : grass && (tier===0 || dense || value > .10) ? 1 : 0;
        if (tier===0 && kind===0) continue;
        const paved = inParking(px, py) ||
          (Math.abs(px - airportApron[0]) < 177 && Math.abs(py - airportApron[1]) < 141) ||
          Math.hypot(px - churchSquare[0], py - churchSquare[1]) < 64;
        const dx = px - 474557.9, dy = py - 336455.6;
        const downstream = -.551 * dx - .834 * dy;
        const gravel = downstream > 0 && downstream < 286 &&
          Math.abs(.834 * dx - .551 * dy - downstream * .31 - 8 * Math.sin(downstream * .019)) < 38;
        const sand = type === 4;
        const shingle = sand && !road && !paved
          ? sandGravel(ground.geo, px, py, ground.geo.base(px, py), patch, value) : 0;
        const valid = !gravel && !road && !paved && !(kind===0 && gap<1.4) && (sand ? shingle > 0 : moss || grass || value > .57);
        const size = moss
          ? 0.26 + value ** 1.6 * (dense ? 1.06 : 1.28)
          : kind === 0
            ? (sand ? shingle : 0.09 + value ** 4 * 0.73)
            : (.68 + .45 * patch) * (.85 + .33 * value);
        if (valid) {
          const pool = pools[kind], dst = pool.count++;
          owner[k] = kind;
          index[k] = dst;
          members[kind][dst] = k;
          const plant = kind > 0 && kind < 4;
          const bed = plant ? plantedBed ?? plantingHeight(ground, px, py, x, y,ringHalf) : ground.height(px, py);
          dummy.position.set(
            px - baseX,
            bed - size * (kind === 0 ? 0.16 : kind === 4 ? 0.17 : 0.012),
            baseY - py,
          );
          dummy.rotation.set(
            kind === 0 ? (value - 0.5) * 0.33 : 0,
            plant && gap<6 ? Math.atan2(q.s.dy,q.s.dx) : value * 6.28,
            kind === 0 ? (value - 0.5) * 0.26 : 0,
          );
          dummy.scale.set(
            size * (1 + 0.71 * value),
            size * (kind === 0 ? 0.25 + value * 0.3 : kind === 4 ? 0.44 + .26*patch : 1 - .77*crop),
            size * 0.87,
          );
          if (plant) {
            if (gap<6) dummy.scale.z=Math.min(dummy.scale.z,Math.max(.12,(gap-.24)/(plantSpan(dense)*.50+.27)));
            dummy.scale.y*=wetland ? .76+.77*patch : woodland ? .47+.28*patch : .68+.71*patch;
            if(tier===0)dummy.scale.y*=1.16;
          }
          dummy.updateMatrix();
          dummy.matrix.toArray(pool.matrix, dst * 16);
          if (plant) {
            const span=plantSpan(dense)*.36,mat=dummy.matrix.elements;
            let rise=0;
            for(let c=0;c<4;c++){
              const ax=(c%2?span:-span),az=c>=2?span:-span;
              const lift=plantingHeight(ground,px+mat[0]*ax+mat[8]*az,py-mat[2]*ax-mat[10]*az,x,y,ringHalf)-bed;
              pool.lift[dst*4+c]=lift;
              rise=Math.max(rise,Math.abs(lift));
            }
            const top=pool.height*dummy.scale.y;
            const gustMargin=.87*top*(.35+top);
            radii[k] = pool.radius*Math.max(dummy.scale.x,dummy.scale.y,dummy.scale.z) + gustMargin + 2.2*rise;
          }
          if (kind === 0) {
            color.setRGB(Number(moss),hash(gx,gy,91),hash(gx,gy,112));
          } else if (plant) {
            color.setRGB(patch, woodland ? .13 : type===7 ? .55 : 1, crop);
          } else color.setScalar(1);
          color.toArray(pool.color, dst * 3);
          pool.dirty = true;
        }
      }
      uploadRocks();
      yield;
    }
  }
  return {
    root,
    cull(frustum) {
      const eye=u.eye.value, offset=u.offset.value, reach2=u.reach.value**2;
      const inner2=u.innerBand.value.x**2;
      for (const kind of plantKinds) {
        const pool=pools[kind], mesh=pool.mesh, matrix=pool.matrix;
        const drawMatrix=mesh.instanceMatrix.array, drawColor=mesh.instanceColor.array;
        const lift=mesh.geometry.attributes.groundLift;
        let count=0, changed=false;
        for (let i=0; i<pool.count; i++) {
          const p=i*16, x=matrix[p+12], z=matrix[p+14];
          const distance2=(x-eye.x)**2+(z-eye.y)**2;
          if (distance2>=reach2 || distance2<=inner2) continue;
          sphere.center.set(x+offset.x,matrix[p+13],z+offset.y);
          sphere.radius=radii[members[kind][i]];
          if (!frustum.intersectsSphere(sphere)) continue;
          if (pool.dirty || count>=mesh.count || pool.visible[count]!==i) {
            for (let j=0;j<16;j++) drawMatrix[count*16+j]=matrix[p+j];
            for (let j=0;j<3;j++) drawColor[count*3+j]=pool.color[i*3+j];
            for (let j=0;j<4;j++) lift.array[count*4+j]=pool.lift[i*4+j];
            pool.visible[count]=i;
            changed=true;
          }
          count++;
        }
        mesh.count=count;
        if (changed) mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=lift.needsUpdate=true;
        pool.dirty=false;
      }
    },
    rock(x,y){
      if(!dense || !root.visible)return false;
      const gx=Math.floor(x/step),gy=Math.floor(y/step);
      for(let j=gy-1;j<=gy+1;j++)for(let i=gx-1;i<=gx+1;i++){
        const k=((i%side+side)%side)+side*((j%side+side)%side);
        if(owner[k]!==4 || keys[k]!==((i+j*131072)|0))continue;
        const px=(i+hash(i,j,1))*step,py=(j+hash(i,j,2))*step;
        if(hash(i,j,23)>.72 && Math.hypot(px-x,py-y)<1.65)return true;
      }
      return false;
    },
    update(x, y, ox, oy, tier, on) {
      const show=on && (!dense || tier>0);
      if (!show) {
        if(root.visible){sequence++;cx=undefined;level=-1;}
        root.visible=false;
        return;
      }
      root.visible=true;
      const x1 = Math.round(x / step),
        y1 = Math.round(y / step);
      const jumped = cx === undefined || Math.abs(x1 - cx) >= side || Math.abs(y1 - cy) >= side;
      if (level !== tier) {
        objects[0].visible=tier>0;
        for (const kind of plantKinds) {
          const geometry = objects[kind].geometry;
          geometry.setDrawRange(0, tier===2 ? Infinity : tier===1 ? geometry.userData.balancedCount : lowGrassCount(geometry));
        }
      }
      if (jumped || level !== tier) {
        baseX = ox;
        baseY = oy;
        owner.fill(-1);
        for (const pool of pools) {
          pool.mesh.count = pool.count = 0;
          pool.dirty = true;
        }
      } else if (Math.abs(x - baseX) > 2048 || Math.abs(y - baseY) > 2048) {
        // 平移现有实例到新的浮动原点，避免行驶中整片石块或草丛消失。
        for (const pool of pools) {
          const matrix = pool.matrix;
          for (let i = 0; i < pool.count; i++) {
            matrix[i * 16 + 12] += baseX - ox;
            matrix[i * 16 + 14] += oy - baseY;
          }
          pool.dirty = true;
        }
        uploadRocks();
        baseX = ox;
        baseY = oy;
      }
      if (jumped || version !== ground.geo.version || level !== tier) {
        keys.fill(-1);
        cx = undefined;
        level = tier;
        version = ground.geo.version;
      }
      u.windPhase.value.set((.092*baseX-.047*baseY)%(Math.PI*2),(-.21*baseX-.16*baseY)%(Math.PI*2));
      if(dense || tier===0)u.innerBand.value.set(.18,.55);
      else if(tier===2)u.innerBand.value.set(16,27);
      else u.innerBand.value.set(9,16);
      u.eye.value.set(x - baseX, baseY - y);
      u.offset.value.set(baseX - ox, oy - baseY);
      u.reach.value = dense ? (tier === 2 ? 28 : 17) : tier === 2 ? 150 : tier===1 ? 79 : 20;
      if (x1 !== cx || y1 !== cy) {
        cx = x1;
        cy = y1;
        jobs.add(populate(x, y, tier, ++sequence), 0, 'groundCover', populate);
      }
    },
  };
}
const lagoon = project(64.064, -16.208);
export function icebergs(scene, ground, climate) {
  const size = 218,
    g = gravel();
  const mat = new T.ShaderMaterial({
    uniforms: {
      ...climate.u,
      drifting: { value: 1 },
      iceBake: { value: new T.TextureLoader().load('./hero/ice-floe.webp') },
      iceRect: { value: new T.Vector4(-1, 0, 2, 2) },
      icePhoto: { value: new T.TextureLoader().load('./tex/hero-surfaces.webp') },
    },
    vertexShader: `varying vec3 n,p,c,seed;varying float thickness;uniform float seconds,drifting;
 void main(){
 c=position;
 seed=fract((17.+float(gl_InstanceID))*vec3(.618034,.754878,.569840));
 vec2 axis=normalize(vec2(seed.x*2.-1.,.44+seed.y));
 float along=dot(c.xz,axis),cut=along-(seed.y-.5)*1.15;
 float sharp=11.+seed.z*29.,groove=exp(-cut*cut*sharp);
 float t=clamp((c.y+.16)/1.26,0.,1.),top=t*t*(3.-2.*t);
 float slope=(seed.z-.5)*.70,depth=.16+.58*seed.x;
 float height=slope*along-depth*groove;
 vec3 q=c;q.y+=top*height;
 // 法线跟随裂口两侧的坡度，迎光面与倒影都使用同一外形。
 float ny=normal.y/max(.24,1.+6.*t*(1.-t)*height/1.26);
 vec2 gradient=axis*top*(slope+depth*groove*2.*sharp*cut);
 vec3 bent=vec3(normal.x-gradient.x*ny,ny,normal.z-gradient.y*ny);
 vec3 scales=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 n=normalize(mat3(instanceMatrix)*(bent/(scales*scales)));
 thickness=min(scales.y,sqrt(scales.x*scales.z));
 p=(modelMatrix*instanceMatrix*vec4(q,1.)).xyz;
 p.x+=drifting*1.35*sin(seconds*.036+instanceMatrix[3].x);p.z+=drifting*1.1*cos(seconds*.028+instanceMatrix[3].z);
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:
      airGLSL + localSunlightGLSL +
      `uniform sampler2D icePhoto,iceBake;uniform float drifting;uniform vec4 iceRect;
 varying vec3 n,p,c,seed;varying float thickness;void main(){
 vec2 uv=(c.xy+.33*c.zy)*.82+seed.xy;
 vec3 scan=textureGrad(icePhoto,(vec2(1,0)+.012+.976*fract(uv))*.5,dFdx(uv)*.488,dFdy(uv)*.488).rgb;
 vec3 N=normalize(n),V=normalize(cameraPosition-p);
 float facing=clamp(abs(dot(N,V)),0.,1.),rim=pow(1.-facing,3.);
 vec4 grain=texture2D(field,c.xy*.23+c.zy*.17+seed.yz);
 float optical=thickness*(.23+.77*facing)*(.75+.40*grain.r);
 vec3 ice=mix(vec3(.62,.78,.81),vec3(.19,.49,.59),1.-exp(-optical*.74))*(.79+.27*scan.b);
 float frost=smoothstep(.31,.92,N.y+.32*(grain.r-.5))*(.35+.48*grain.a);
 ice=mix(ice,vec3(.84,.90,.91),frost);
 float fault=dot(c,vec3(.72+seed.x,.31,-.46))+(grain.r-.5)*.26+seed.y-.55;
 float aa=max(.002,fwidth(fault));
 float seam=(1.-smoothstep(.002,.009+aa,abs(fault)))*(1.-smoothstep(.014,.072,aa));
 ice=mix(ice,vec3(.22,.39,.44),seam*(.37+.39*grain.a));
 ice+=vec3(.23,.24,.22)*seam*smoothstep(-aa,aa,fault);
 float stripe=c.y-.22-(seed.z-.5)*.7-.17*sin(dot(c.xz,vec2(3.,1.6))+seed.x*6.)-.14*(grain.r-.5);
 float ash=(1.-smoothstep(.008,.040+fwidth(stripe),abs(stripe)))*smoothstep(.40,.79,seed.y)*grain.a;
 vec3 bake=texture2D(iceBake,(c.xy-iceRect.xy)/iceRect.zw).rgb;
 ice=mix(ice,vec3(.20,.24,.25),.69*ash)*( .88+.12*bake.b)+.09*rim;
 float sunlight=localSunlight(p);
 vec3 lit=illuminate(ice,max(0.,dot(N,sun)),sunlight);
 lit+=.10*daylight*sunlight*pow(max(0.,dot(sun,reflect(-V,normalize(N+vec3(bake.rg-.5,0.)*.17)))),28.);
 gl_FragColor=vec4(emitColor(haze(lit,-V,length(p-cameraPosition),p.y)),mix(.65+.34*rim,1.,drifting));}`,
  });
  const m = new T.InstancedMesh(g, mat, size),
    d = new T.Object3D();
  const site = sites.find((s) => s.id === 'diamond-beach');
  const shore = project(site.lat, site.lon),
    angle = Math.PI - ((site.facing_deg - convergence(site.lon)) * Math.PI) / 180;
  const beachMat = mat.clone();
  beachMat.uniforms = { ...mat.uniforms, drifting: { value: 0 } };
  beachMat.transparent = true;
  beachMat.depthWrite = false;
  const beach = new T.InstancedMesh(g, beachMat, 116);
  m.layers.enable(3);
  beach.layers.enable(3);
  beach.count = 0;
  beach.frustumCulled = false;
  loadHero('ice-floe')
    .then((data) => {
      mat.uniforms.iceRect.value.fromArray(data.bake);
      const ice = new T.BufferGeometry();
      ice.setAttribute('position', new T.BufferAttribute(data.position, 3));
      ice.setAttribute('normal', new T.BufferAttribute(data.normal, 3));
      ice.setIndex(new T.BufferAttribute(data.index, 1));
      m.geometry = beach.geometry = ice;
      g.dispose();
    })
    .catch((error) => console.error(error));
  m.count = 0;
  m.frustumCulled = false;
  const eastBank = project(64.0492, -16.1809);
  function placeIce(x, y, s, j, alt) {
    d.position.set(x - lagoon[0], alt - s * 0.15, lagoon[1] - y);
    const breadth = hash(j, 7, 41);
    d.rotation.set((hash(j, 4, 2)-.5)*.57, j*2.4, (hash(j, 3, 3)-.5)*.68);
    d.scale.set(s*(.88+1.09*breadth), s*(.28+.81*hash(j, 4, 43)**1.5), s*(.72+.49*hash(j, 2, 71)));
    d.updateMatrix();
    m.setMatrixAt(m.count++, d.matrix);
  }
  for (let j = 0; j < 940 && m.count < size - 58; j++) {
    const x = lagoon[0] + (hash(j, 1, 3) - 0.5) * 3600,
      y = lagoon[1] + (hash(j, 6, 7) - 0.5) * 4400;
    if (ground.geo.type(x, y) !== 1) continue;
    const s = 1.5 + hash(j, 3, 2) ** 2 * 5.4;
    placeIce(x, y, s, j, ground.geo.coarseHeight(x, y));
  }
  const backgroundCount = m.count;
  let version;
  scene.add(m, beach);
  let shoreVersion;
  return (x, y, ox, oy, on) => {
    beach.visible = on && Math.hypot(x - shore[0], y - shore[1]) < 1700;
    beach.position.set(shore[0] - ox, 0, oy - shore[1]);
    if (beach.visible && shoreVersion !== ground.geo.version) {
      shoreVersion = ground.geo.version;
      beach.count = 0;
      for (let i = 0; i < 116; i++) {
        const u = i < 60 ? 73 + (hash(i, 3, 1) - 0.5) * 74 : (hash(i, 3, 1) - 0.5) * 310;
        const v = i < 60 ? -72 + (hash(i, 4, 3) - 0.5) * 78 : (hash(i, 4, 3) - 0.5) * 146;
        const dx = u * Math.cos(angle) + v * Math.sin(angle),
          dy = u * Math.sin(angle) - v * Math.cos(angle);
        const r = 0.25 + hash(i, 2, 5) ** 3 * 2.1;
        d.position.set(dx, ground.geo.base(shore[0] + dx, shore[1] + dy), -dy);
        d.rotation.set(0.18 * Math.sin(i), i * 2.4, 0.21 * Math.cos(i));
        d.scale.set(r*(.83+.79*hash(i, 3, 41)), r*(.44+.51*hash(i, 4, 43)), r);
        d.updateMatrix();
        beach.setMatrixAt(beach.count++, d.matrix);
      }
      beach.instanceMatrix.needsUpdate = true;
    }
    m.position.set(lagoon[0] - ox, 0, oy - lagoon[1]);
    m.visible = on && Math.hypot(x - lagoon[0], y - lagoon[1]) < 16000;
    if (!m.visible || version === ground.geo.version) return;
    version = ground.geo.version;
    m.count = backgroundCount;
    for (let j = 0; j < 58; j++) {
      const west = 22 + hash(j, 9, 5) ** 1.65 * 230,
        north = west * (0.23 + hash(j, 4, 7) * 1.6);
      const px = eastBank[0] - west,
        py = eastBank[1] + north,
        s = 0.95 + hash(j, 2, 8) ** 2 * 4.6;
      placeIce(px, py, s, j + 181, ground.geo.base(px, py));
    }
    m.instanceMatrix.needsUpdate = true;
  };
}

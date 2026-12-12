import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import { env, atmosphere, shadowCode } from './environment.js';

// Short ground cover first. Only nearby chunks need the curved, taller stalks.
function blades() {
  const rand = mulberry32(1007), positions = [];
  for (let i = 0; i < 56; ++i) {
    const x=rand()-.5, z=rand()-.5, w=.014+rand()*.018;
    const a=rand()*Math.PI*2;
    const dx=w*Math.cos(a), dz=w*Math.sin(a);
    const h=.08+.23*rand();
    positions.push(x-dx,-.014,z-dz,x+dx,-.014,z+dz,x+dz*4,h,z-dx*4);
  }
  for (let i=0;i<22;i++) {
    const x=rand()-.5, z=rand()-.5, a=rand()*Math.PI*2;
    const w=.009+rand()*.015, dx=w*Math.cos(a), dz=w*Math.sin(a);
    const h=.21+.26*rand(), lean=.08+.11*rand();
    const l=Math.sin(a)*lean, m=-Math.cos(a)*lean;
    const left=[x-dx,-.01,z-dz], right=[x+dx,-.01,z+dz];
    const tip=[x+l,h,z+m];
    const mid=[x+l*.28,h*.64,z+m*.28];
    const lo=[mid[0]-dx*.61,mid[1],mid[2]-dz*.61];
    const hi=[mid[0]+dx*.61,mid[1],mid[2]+dz*.61];
    positions.push(...left,...right,...lo, ...lo,...right,...hi, ...lo,...hi,...tip);
  }
  return new THREE.Float32BufferAttribute(positions,3);
}

const tuft = blades();

const vertexShader = /* glsl */ `
  attribute vec4 root;
  uniform float seconds;
  uniform int quality;
  uniform vec3 observer;
  varying vec3 grassPos;
  varying vec3 tint;
  varying float blockLight;
  float hash(vec2 p) { return fract(52.982*fract(dot(p,vec2(.06711056,.00583715)))); }
  void main(){
    float r=hash(root.xz);
    vec3 p=position;
    if(r>.5) p.xz=p.zx;
    if(r<.25 || r>.75) p.x=-p.x;
    float height=clamp(position.y*4.,0.,1.);
    bool tall=gl_VertexID>=168;
    float maxDist=quality==3 ? (tall?22.:42.) : (quality==2?37.:22.);
    float d=distance(observer,root.xyz);
    if(d>=maxDist) {
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    float fade=1.-smoothstep(maxDist*.56,maxDist,d);
    float cover=.5+.26*sin(.59*root.x+.73*root.z)+.22*sin(1.02*root.z-.31*root.x);
    float growth=quality==3 ? .61+.68*r+.56*cover : mix(.43,1.36,r);
    p.y*=growth*fade;
    p.xz+=vec2(.25,.11)*p.y*height*(sin(root.x*.8+root.z*.52+seconds*1.73)+.32*sin(root.x*2.-seconds*3.1));
    grassPos=p+root.xyz;
    blockLight=root.w;
    float color=hash(floor(grassPos.xz*18.));
    tint=mix(vec3(.054,.119,.016),vec3(.246,.366,.045),.37*r+.23*color+.40*cover)*(.27+height*1.16);
    if(tall) tint=mix(tint,vec3(.59,.39,.095),smoothstep(.32,.49,position.y)*cover);
    gl_Position=projectionMatrix*viewMatrix*vec4(grassPos,1.);
  }
`;

const fragmentShader = /* glsl */ `
  ${atmosphere}
  ${shadowCode}
  varying vec3 tint,grassPos;
  varying float blockLight;
  void main(){
    float direct = visibility(grassPos,vec3(0.,1.,0.));
    vec3 eye=grassPos-cameraPosition;
    float back=pow(max(dot(normalize(eye),sunDir),0.),4.);
    vec3 light=skyLight*.84+sunColor*(.48+.68*back)*direct+vec3(1.8,.88,.27)*blockLight;
    float fog = storm*smoothstep(7.,24.,length(eye));
    gl_FragColor=vec4(mix(tint*light,horizon,fog),1.);
  }
`;
const material = new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms:env, side:THREE.DoubleSide,
});

export function meadowMesh(roots) {
  if (!roots.length) return null;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position',tuft.clone());
  g.setAttribute('root',new THREE.InstancedBufferAttribute(new Float32Array(roots),4));
  g.instanceCount = roots.length / 4;
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i=0; i<roots.length; i+=4) box.expandByPoint(p.fromArray(roots,i));
  g.boundingSphere = box.expandByScalar(1).getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(g,material);
  mesh.matrixAutoUpdate = false;
  return mesh;
}

export function updateMeadow(mesh, distanceSq, quality) {
  // Include each chunk's half-diagonal so draw range changes outside the fade.
  const range=quality===3 ? 54 : quality===2 ? 49 : 34;
  mesh.visible=quality>0 && distanceSq<range*range;
  if(!mesh.visible) return;
  const full=quality===3 && distanceSq<34*34;
  mesh.geometry.setDrawRange(0, full ? tuft.count : quality>=2 ? 168 : 72);
}

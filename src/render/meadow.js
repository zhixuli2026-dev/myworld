import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import { env, atmosphere, shadowCode } from './environment.js';

// One small, repeated patch of tapered blades. Per-cell rotation and height
// variation break the grid, without adding any blocks or collision shapes.
function blades() {
  const rand = mulberry32(1007), positions = [];
  for (let i = 0; i < 56; ++i) {
    const x=rand()-.5, z=rand()-.5, w=.014+rand()*.018;
    const a=rand()*Math.PI*2;
    const dx=w*Math.cos(a), dz=w*Math.sin(a);
    const h=.08+.23*rand();
    positions.push(x-dx,-.014,z-dz,x+dx,-.014,z+dz,x+dz*4,h,z-dx*4);
  }
  return new THREE.Float32BufferAttribute(positions,3);
}

const tuft = blades();

const vertexShader = /* glsl */ `
  attribute vec4 root;
  uniform float seconds;
  uniform int quality;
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
    float maxDist=quality==2 ? 37. : 22.;
    float d=distance(cameraPosition,root.xyz);
    float fade=1.-smoothstep(maxDist*.56,maxDist,d);
    p.y*=mix(.43,1.36,r)*fade;
    p.xz+=vec2(.32,.14)*p.y*(sin(root.x*.8+root.z*.52+seconds*1.73)+.32*sin(root.x*2.-seconds*3.1));
    grassPos=p+root.xyz;
    blockLight=root.w;
    float color=hash(floor(grassPos.xz*18.));
    tint=mix(vec3(.072,.148,.019),vec3(.215,.33,.047),.68*r+.32*color)*(.35+height*.92);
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
    vec3 light=skyLight*.84+sunColor*(.39+.37*back)*direct+vec3(1.8,.88,.27)*blockLight;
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

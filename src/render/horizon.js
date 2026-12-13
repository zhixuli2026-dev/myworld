import * as THREE from 'three';
import { atmosphere, env } from './environment.js';
import { surfaces } from './surfaces.js';
import { FROST_Z } from '../world/glacier.js';

// Repeatable, world-aligned height samples. The ridges and distant trees share
// the same coordinates. Only new strips call the terrain generator as we move.
const STEP=10, HALF=102, LENGTH=2*HALF+1;
const common = /* glsl */ `
  uniform float nearRadius;
  uniform float polar;
  uniform vec3 observer;
  varying vec3 world;
  varying float zone;
  float heightAt(vec3 p) {
    vec2 d=abs(p.xz-observer.xz);
    float r=max(d.x,d.y)/nearRadius;
    float h=p.y;
    h-=max(0.,h-75.)*.24*smoothstep(1.,2.6,r);
    float cut=4.*(1.-smoothstep(.86,1.17,r))+108.*(1.-smoothstep(.58,.88,r));
    float basin=mix(min(h,60.),h,smoothstep(.72,1.14,r));
    return mix(h-cut,basin,polar);
  }
`;
const tint = /* glsl */ `
  ${atmosphere}
  varying vec3 world;
  varying float zone;
  vec3 haze(vec3 lit,vec3 eye){
    float d=length(eye);
    vec3 dir=eye/d;
    vec3 air=mix(airColor(dir),skyLight*vec3(.31,.54,.85),.93);
    float amount=1.-exp(-d*.00139);
    float amber=pow(max(dot(dir,sunDir),0.),16.);
    air+=vec3(.092,.065,.036)*dusk*amber;
    lit=mix(lit,air,clamp(.055+.85*amount+.32*storm,0.,1.));
    float mist=smoothstep(.20,.76,storm)*smoothstep(40.,139.,d);
    return mix(lit,airColor(dir),max(smoothstep(720.,1010.,d),mist));
  }
`;
const terrainV = /* glsl */ `
  ${common}
  attribute float biome;
  varying vec3 slope;
  void main(){
    world=position;
    world.y=heightAt(position);
    // Leave the steep inner walls to the stepped snow mesh.
    if(polar>0. && biome<2.5){
      float dist=length(world.xz-vec2(0.,${FROST_Z}.));
      world.y=mix(world.y,min(60.,world.y),polar*(1.-smoothstep(113.,132.,dist)));
    }
    slope=normal;
    zone=biome;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const terrainF = /* glsl */ `
  ${tint}
  varying vec3 slope;
  uniform highp sampler2DArray albedo;
  uniform bool detailed;
  void main(){
    if(world.y<seaHeight-.03) discard;
    vec3 eye=world-cameraPosition;
    float tree=noise(world.xz*.14)*.46+noise(world.xz*.39)*.28+noise(world.xz*.025)*.26;
    vec3 n=normalize(vec3(slope.x,abs(slope.y),slope.z)+vec3(.18,0.,.15)*(tree-.5));
    vec3 ground=mix(vec3(.012,.027,.021),vec3(.094,.17,.052),tree);
    ground=mix(ground,vec3(.49,.225,.084)*(.56+.74*tree),1.-smoothstep(-.92,-.22,zone));
    ground=mix(ground,vec3(.15,.144,.132)*(.52+.8*tree),smoothstep(.20,.78,1.-n.y+tree*.29));
    float ice=smoothstep(124.,154.,world.y+tree*22.+zone*5.);
    ground=mix(ground,vec3(.58,.66,.74),max(ice,smoothstep(.53,1.,zone)*(.11+.29*tree))*(.5+.46*n.y));
    if(detailed) {
      vec2 st=(world.xz+world.y*vec2(.34,.57))*.062;
      vec3 crags=texture(albedo,vec3(st,2.)).rgb;
      vec3 scrub=texture(albedo,vec3(st*1.74,8.)).rgb;
      float cliff=smoothstep(.18,.78,1.-n.y+.28*tree);
      ground*=mix(vec3(.44)+scrub*5.4,vec3(.45)+crags*2.55,cliff);
      ground*=.76+.36*noise(st*.97);
    }
    vec3 lit=ground*(skyLight*.75+sunColor*max(dot(n,sunDir),0.)*.48);
    float alpine=polar*smoothstep(.36,1.55,zone);
    if(alpine>0.){
      float rock=volume(world*vec3(.23,.12,.23));
      float grain=volume(world*.94);
      float dust=smoothstep(.22,.7,n.y*.76+rock*.68+grain*.31-.14);
      vec3 frost=mix(vec3(.065,.10,.15),vec3(.67,.77,.87),dust);
      frost*=(.69+.38*grain+.23*tree)*(.72+.28*n.y);
      lit=mix(lit,frost*(skyLight*.9+sunColor*max(dot(n,sunDir),0.)*.44),alpine);
    }
    gl_FragColor=vec4(haze(lit,eye),1.);
  }
`;
const treeV = /* glsl */ `
  ${common}
  attribute vec4 root;
  varying vec2 local;
  uniform int quality;
  void main(){
    float t=abs(root.w);
    world=root.xyz;
    world.y=heightAt(world);
    zone=sign(root.w);
    float variant=fract(root.w*127.);
    float frame=zone<0. ? (variant<.65?3.:2.) : (variant<.36?0.:(variant<.70?1.:2.));
    local=vec2((frame+.50+position.x*.488)*.25,(position.y+.41)/1.41);
    vec2 facing=normalize(cameraPosition.xz-world.xz+vec2(.001));
    world.xz+=vec2(-facing.y,facing.x)*position.x*.56*t;
    world.y+=position.y*t;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const treeF = /* glsl */ `
  ${tint}
  varying vec2 local;
  uniform sampler2D grove;
  void main(){
    if(world.y<seaHeight-.03) discard;
    vec3 spruce=texture2D(grove,local,-.55).rgb;
    float mask=max(spruce.r,max(spruce.g,spruce.b));
    if(mask<.115) discard;
    vec3 eye=world-cameraPosition;
    float f=local.y;
    vec3 tintColor=zone<.0 ? vec3(.14,.175,.17) : vec3(.14,.245,.094);
    float light=clamp(.18+mask*.87,.20,1.);
    vec3 c=mix(tintColor*light,spruce*spruce,.25)*(.35+.65*f);
    float line=smoothstep(.33,.95,f);
    float warm=max(0.,.45*sunDir.y+.31*light)*(.56+.64*line);
    vec3 lit=c*(skyLight*.83+sunColor*warm)*(.44+.54*light);
    lit+=sunColor*vec3(.047,.064,.023)*line*line*light;
    gl_FragColor=vec4(haze(lit,eye),1.);
  }
`;
function batch(scene,geometry,vertexShader,fragmentShader,uniforms) {
  const mesh=new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    vertexShader,fragmentShader,uniforms,side:THREE.DoubleSide,
  }));
  mesh.frustumCulled=false;
  mesh.visible=false;
  mesh.renderOrder=60;
  scene.add(mesh);
  return mesh;
}

// The ordinary 10-block grid smooths out the silhouette just beyond the
// skating surface. Cache a two-block heightfield for the rim, with vertical
// faces only where adjacent samples differ. No chunks or lighting are loaded.
function glacierRim(gen) {
  const step=2,r=134,n=r+1;
  const heights=new Uint8Array(n*n);
  const positions=[],indices=[];
  const quad=(...vertices)=>{
    const i=positions.length/3;
    positions.push(...vertices);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  };
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=i*step-r,z=j*step-r;
    const distance=Math.hypot(x,z);
    const h=distance>52 && distance<130 ? gen.heightAt(x,z+FROST_Z)+1 : 60;
    const factor=Math.min(1,Math.max(0,(130-distance)/12));
    heights[j*n+i]=Math.round(60+Math.max(0,h-60)*factor);
  }
  for(let j=1;j<n;j++)for(let i=1;i<n;i++){
    const x=i*step-r,z=FROST_Z+j*step-r;
    const k=j*n+i,h=heights[k],left=heights[k-1],back=heights[k-n];
    if(h>62)quad(x,h,z, x,h,z+step, x+step,h,z+step, x+step,h,z);
    if(h!==left)quad(x,left,z, x,left,z+step, x,h,z+step, x,h,z);
    if(h!==back)quad(x,back,z, x,h,z, x+step,h,z, x+step,back,z);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('biome',new THREE.BufferAttribute(new Float32Array(positions.length/3).fill(3),1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class Horizon {
  constructor(scene) {
    const geometry = new THREE.PlaneGeometry(1,1,LENGTH-1,LENGTH-1);
    const grove=new THREE.TextureLoader().load(new URL('./grove.webp',import.meta.url).href);
    const uniforms={...env,albedo:surfaces.albedo,detailed:surfaces.detailed,nearRadius:{value:0},grove:{value:grove}};
    this.radius=uniforms.nearRadius;
    this.zones=new Float32Array(LENGTH*LENGTH);
    geometry.setAttribute('biome', new THREE.BufferAttribute(this.zones,1));
    this.mesh=batch(scene,geometry,terrainV,terrainF,uniforms);
    this.rim=new THREE.Mesh(new THREE.BufferGeometry(),this.mesh.material);
    this.rim.renderOrder=this.mesh.renderOrder;
    this.rim.visible=false;
    scene.add(this.rim);
    const trees=new THREE.InstancedBufferGeometry();
    trees.setAttribute('position',new THREE.Float32BufferAttribute([-1,-.41,0,1,-.41,0,-1,1,0,1,1,0],3));
    trees.setIndex([0,1,2,2,1,3]);
    this.roots=new THREE.InstancedBufferAttribute(new Float32Array(4*3*LENGTH*LENGTH),4);
    trees.setAttribute('root',this.roots);
    this.trees=batch(scene,trees,treeV,treeF,uniforms);
    this.heights=new Float32Array(LENGTH*LENGTH);
    this.x=this.z=0;
  }
  update(world,position) {
    this.mesh.visible=env.quality.value>0 && !env.realm.value && !env.submerged.value &&
      world.gen.localDecorations && position.y>49;
    this.trees.visible=this.mesh.visible && env.quality.value>=2;
    this.rim.visible=this.mesh.visible && env.polar.value>0 && !!world.gen.glacier;
    if(this.rim.visible && this.rimSeed!==world.gen.seed){
      this.rim.geometry.dispose();
      this.rim.geometry=glacierRim(world.gen);
      this.rimSeed=world.gen.seed;
    }
    if(!this.mesh.visible) return;
    this.radius.value=world.renderDistance*16;
    const x=Math.round(position.x/STEP), z=Math.round(position.z/STEP);
    if(this.gen===world.gen && Math.abs(this.x-x)<3 && Math.abs(this.z-z)<3) return;
    const dx=x-this.x,dz=z-this.z;
    const geo=this.mesh.geometry, attr=geo.attributes.position;
    const heights=new Float32Array(this.heights.length),zones=new Float32Array(this.heights.length);
    for(let j=0;j<LENGTH;j++)for(let i=0;i<LENGTH;i++) {
      const xx=(x+i-HALF)*STEP, zz=(z+j-HALF)*STEP;
      const index=j*LENGTH+i;
      const previous=this.gen===world.gen && i+dx>=0 && i+dx<LENGTH && j+dz>=0 && j+dz<LENGTH;
      if(previous) {
        const old=(j+dz)*LENGTH+i+dx;
        heights[index]=this.heights[old];
        zones[index]=this.zones[old];
      } else {
        const s=world.gen.terrainAt(xx,zz);
        heights[index]=s.height+1;
        zones[index]=s.biome==='badlands'||s.biome==='dunes' ? -1 :
          s.biome==='glacier' ? 2 : s.biome==='summit'||s.biome==='taiga'?1:0;
      }
      attr.setXYZ(index,xx,heights[index],zz);
    }
    this.heights=heights;
    this.zones.set(zones);
    geo.attributes.biome.needsUpdate=true;
    attr.needsUpdate=true;
    geo.computeVertexNormals();
    let count=0;
    for(let j=0;j<LENGTH-1;j++)for(let i=0;i<LENGTH-1;i++) {
      const k=j*LENGTH+i,h=heights[k],bx=attr.getX(k),bz=attr.getZ(k);
      if(h<64 || h>127 || zones[k]<0 || zones[k]>1 || (bx-position.x)**2+(bz-position.z)**2>670*670) continue;
      let seed=Math.imul(bx,73856093)^Math.imul(bz,19349663);
      for(let q=0;q<3;q++){
        seed=Math.imul(seed^(seed>>>15),0x7feb352d)+0x9E3779B9|0;
        const u=(seed&255)/255, v=((seed>>>8)&255)/255;
        const a=heights[k+1], b=heights[k+LENGTH], c=heights[k+LENGTH+1];
        const y=u+v<1?h+(a-h)*u+(b-h)*v:c+(a-c)*(1.-v)+(b-c)*(1.-u);
        if(y<63.8 || y>127.)continue;
        const t=3.7+((seed>>>16)&255)*.022;
        this.roots.setXYZW(count++,bx+STEP*u,y,bz+STEP*v,t*(zones[k]===1?-1:1));
      }
    }
    this.roots.needsUpdate=true;
    this.trees.geometry.instanceCount=count;
    this.gen=world.gen;
    this.x=x;
    this.z=z;
  }
}

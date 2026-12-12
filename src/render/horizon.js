import * as THREE from 'three';
import { atmosphere, env } from './environment.js';

// Only sample terrain height, never instantiate chunks or change the save. World-aligned
// samples stay fixed while the grid scrolls. Each shift computes just the entering strips.
const STEP = 16, HALF = 86, LENGTH = 2*HALF+1;
const vertex = /* glsl */ `
  uniform float nearRadius;
  varying vec3 world;
  void main(){
    world=position;
    float d=length(world.xz-cameraPosition.xz);
    world.y-=175.*(1.-smoothstep(nearRadius*.70,nearRadius*1.50,d));
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const fragment = /* glsl */ `
  ${atmosphere}
  varying vec3 world;
  void main(){
    if(world.y<seaHeight) discard;
    vec3 ray=world-cameraPosition;
    float d=length(ray);
    ray/=d;
    float tree=noise(world.xz*.13)*.6+noise(world.xz*.53)*.4;
    vec3 n=normalize(cross(dFdx(world),dFdy(world)));
    vec3 ground=mix(vec3(.024,.061,.042),vec3(.12,.18,.083),tree);
    vec3 rock=vec3(.23,.22,.205)*(.7+.55*tree);
    ground=mix(ground,rock,smoothstep(.2,.75,1.-abs(n.y)+tree*.36));
    ground=mix(ground,vec3(.64,.71,.75),smoothstep(118.,142.,world.y+tree*24.));
    vec3 lit=ground*(skyLight+sunColor*max(dot(n,sunDir),0.)*.5);
    vec3 scattering=mix(vec3(.15,.33,.56)*skyLight,airColor(ray),.63);
    float density=1.-exp(-d*.00106);
    lit=mix(lit,scattering,.26+.53*density);
    lit=mix(lit,airColor(ray),max(smoothstep(1040.,1350.,d),storm));
    gl_FragColor=vec4(lit,1.);
  }
`;

export class Horizon {
  constructor(scene) {
    const geometry = new THREE.PlaneGeometry(1,1,LENGTH-1,LENGTH-1);
    this.radius = {value:0};
    this.mesh = new THREE.Mesh(geometry,new THREE.ShaderMaterial({
      vertexShader:vertex,fragmentShader:fragment,uniforms:{...env,nearRadius:this.radius},
      side:THREE.DoubleSide,
    }));
    this.mesh.frustumCulled=false;
    this.mesh.visible=false;
    this.mesh.renderOrder=60;
    scene.add(this.mesh);
    this.heights=new Float32Array(LENGTH*LENGTH);
    this.x=this.z=0;
  }

  update(world, position) {
    this.mesh.visible = env.quality.value>0 && !env.realm.value && !env.submerged.value &&
      world.gen.localDecorations && position.y>49 && env.storm.value<.62;
    if (!this.mesh.visible) return;
    this.radius.value=world.renderDistance*16;
    const x=Math.round(position.x/STEP), z=Math.round(position.z/STEP);
    if (this.gen===world.gen && Math.abs(this.x-x)<3 && Math.abs(this.z-z)<3) return;
    const dx=x-this.x, dz=z-this.z;
    const attr=this.mesh.geometry.attributes.position;
    const heights=new Float32Array(this.heights.length);
    for(let j=0;j<LENGTH;j++) for(let i=0;i<LENGTH;i++) {
      const xx=(x+i-HALF)*STEP, zz=(z+j-HALF)*STEP;
      const previous=this.gen===world.gen && i+dx>=0 && i+dx<LENGTH && j+dz>=0 && j+dz<LENGTH;
      const h=previous ? this.heights[(j+dz)*LENGTH+i+dx] : world.gen.heightAt(xx,zz)+1;
      const index=j*LENGTH+i;
      heights[index]=h;
      attr.setXYZ(index,xx,h,zz);
    }
    this.heights=heights;
    this.gen=world.gen;
    this.x=x;
    this.z=z;
    attr.needsUpdate=true;
  }
}

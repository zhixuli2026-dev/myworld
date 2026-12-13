import * as THREE from 'three';
import { env } from './environment.js';
import { iceUniforms } from './ice.js';
import { mulberry32 } from '../noise.js';
import { ICE_Y } from '../world/glacier.js';
import { RADIUS, WARNING, MAX_STRIKES } from '../ice-storm.js';

// Broken asymmetric crown, broad facets and a long tapered point at y=0.
// Large falling crystals and tumbling fragments share one batch.
function crystalGeometry(){
  const positions=[],uvs=[];
  const ring=(i,level)=>{
    const angle=(i%7)*Math.PI*2/7;
    const r=[.015,.61,1,.74,.045][level]*(1+.16*Math.sin(4*angle));
    const y=[0,.46+.08*Math.sin(2*angle),.74+.08*Math.cos(angle*3),.91+.07*Math.sin(3*angle),1.02][level];
    return [r*Math.cos(angle)+.24*y*y,y,r*Math.sin(angle)-.19*y*y];
  };
  for(let i=0;i<7;i++)for(let j=0;j<4;j++){
    const a=ring(i,j),b=ring(i+1,j),c=ring(i,j+1),d=ring(i+1,j+1);
    for(const [p,u] of [[a,0],[c,0],[b,1],[c,0],[d,1],[b,1]]){
      positions.push(...p);uvs.push(u,p[1]);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geo.computeVertexNormals();
  return geo;
}

const shardVertex=/* glsl */ `
  varying vec3 n,world,local;
  varying vec2 tile;
  void main(){
    mat3 m=mat3(instanceMatrix);
    n=normalize(m*(normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    world=(instanceMatrix*vec4(position,1.)).xyz;
    local=position;
    tile=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const shardFragment=/* glsl */ `
  uniform sampler2D iceSheet;
  uniform vec3 skyLight,sunDir,sunColor;
  uniform float iceY;
  varying vec3 n,world,local;
  varying vec2 tile;
  void main(){
    if(world.y<iceY)discard;
    vec3 V=normalize(cameraPosition-world);
    vec3 N=dot(n,V)<0.?-n:n;
    vec2 coord=vec2(local.x*.37+local.z*.31,local.y*1.43);
    vec3 skin=texture2D(iceSheet,coord).rgb;
    vec3 core=texture2D(iceSheet,coord*1.62+V.xz*.094).rgb;
    float rim=pow(1.-clamp(dot(N,V),0.,1.),3.);
    float edge=1.-smoothstep(.002,.036,min(tile.x,1.-tile.x));
    float vein=smoothstep(.33,.81,skin.r+.37*core.r);
    float face=.5+.5*dot(N,normalize(vec3(-.68,.31,.54)));
    float line=texture2D(iceSheet,coord*vec2(3.5,.54)).g;
    float scatter=.57*face*face+.31*vein+.31*line*line;
    vec3 deep=mix(vec3(.005,.061,.151),vec3(.16,.71,.88),scatter);
    vec3 c=deep*(skyLight*1.33+vec3(.11,.31,.46)+sunColor*.45*max(0.,dot(N,sunDir)));
    c+=vec3(.23,.6,1.17)*(rim*.53+.33*vein);
    c*=.8+.35*core.g+.18*skin.r;
    float crust=smoothstep(.79,1.,tile.y+.082*line);
    c+=vec3(.64,1.03,1.21)*(edge*.38+crust*(.19+.29*face));
    vec3 ray=reflect(-V,N);
    c+=vec3(1.14,1.61,1.84)*pow(max(0.,dot(ray,normalize(vec3(.31,.72,.59)))),23.);
    c+=vec3(.25,1.12,1.75)*exp(-local.y*11.);
    c+=vec3(.43,.88,1.12)*pow(max(0.,dot(ray,normalize(vec3(-.5,.23,-.83)))),12.);
    c*=.66+.34*smoothstep(iceY,iceY+.85,world.y);
    gl_FragColor=vec4(c,1.);
  }
`;

// The true hit radius is the fixed outside circle. The second ring counts
// down. At impact, branching cracks propagate across the same patch of ice.
const markVertex=/* glsl */ `
  attribute vec2 strike;
  varying vec2 ground,state;
  void main(){
    ground=position.xy*5.;
    state=strike;
    gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
  }
`;
const markFragment=/* glsl */ `
  uniform float radius;
  varying vec2 ground,state;
  float hash(float n){return fract(sin(n*57.327)*17541.23);}
  float seam(float delta,float width){
    float aa=max(.008,fwidth(delta)*.69);
    return 1.-smoothstep(width,width+aa,abs(delta));
  }
  void main(){
    float t=state.x, seed=state.y;
    float r=length(ground),a=atan(ground.y,ground.x);
    vec3 light;
    if(t<0.){
      float q=clamp(-t*.5,0.,1.);
      float pulse=.7+.3*cos(19.*q);
      float ring=seam(r-radius,.042);
      float thin=seam(r-radius*q,.032);
      float spokes=step(.42,fract(a*3.8197186))*seam(r-radius+.17,.06);
      float mist=exp(-abs(r-radius)*4.)*.44+.15*(1.-smoothstep(0.,radius,r));
      vec3 tint=mix(vec3(.04,1.45,2.65),vec3(1.55,2.9,3.8),1.-smoothstep(.0,.29,q));
      light=tint*(ring+spokes*.65+thin*.76+mist*pulse)*smoothstep(-2.1,-1.8,t);
    }else{
      float burst=exp(-t*5.);
      float front=seam(r-5.4*sqrt(t),.05)*max(0.,1.-t*1.2);
      float theta=a*2.228169+seed*9.+.1*sin(5.*r+seed*7.)+.045*sin(r*15.+a);
      float k=floor(theta);
      float line=fract(theta)-.5;
      float vein=seam(line*r,.022);
      float fork=seam((line-.31*(r-1.2))*r,.012)*smoothstep(1.2,1.55,r);
      float lengthLimit=1.8+2.74*hash(k+seed*17.);
      float frost=(vein+fork*.64)*(1.-smoothstep(lengthLimit*.48,lengthLimit,r));
      frost*=1.-smoothstep(14.*t,14.*t+.4,r);
      light=vec3(.24,1.17,1.95)*(frost*(.51+burst*1.74)+front+exp(-r*1.9)*(.65+burst*12.));
      light+=vec3(.78,1.45,1.74)*burst*exp(-r*.67);
      light*=1.-smoothstep(1.45,3.6,t);
    }
    gl_FragColor=vec4(light,1.);
  }
`;

// Wind-blown streaks live in world space. Soft expanding plumes use the
// same quad batch but have their own depth-tested, drifting centres.
const mistVertex=/* glsl */ `
  uniform float clock,strength;
  uniform vec3 observer;
  attribute vec4 plume;
  varying vec2 plane;
  varying float opacity,grain;
  void main(){
    vec4 p=plume;
    vec3 centre;
    vec2 size;
    float slant=0.;
    if(p.w<0.){
      float speed=.68-.59*p.w;
      vec3 drift=vec3(clock*5.1*speed,-clock*6.7*speed,clock*1.7);
      vec3 box=vec3(34.,19.,34.);
      centre=observer+mod(p.xyz*box+drift-observer,box)-box*.5;
      centre.y+=4.;
      float d=length(centre-observer);
      float fade=smoothstep(.65,2.3,d)*(1.-smoothstep(12.,17.,d));
      opacity=fade*strength*.69*smoothstep(63.,63.85,centre.y);
      size=vec2(.011+.017*p.x,.055+.12*p.y);
      slant=dot(vec3(.64,0.,.23),vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x));
      grain=0.;
    }else{
      centre=p.xyz;
      float t=p.w;
      size=vec2(.47+1.12*t,.34+t*1.16);
      grain=1.;
      opacity=.32*(1.-smoothstep(.05,1.19,t));
    }
    plane=position.xy;
    vec4 eye=viewMatrix*vec4(centre,1.);
    eye.xy+=vec2(position.x*size.x-position.y*size.y*slant,position.y*size.y);
    gl_Position=projectionMatrix*eye;
  }
`;
const mistFragment=/* glsl */ `
  uniform sampler2D noiseMap;
  varying vec2 plane;
  varying float opacity,grain;
  void main(){
    float alpha=1.-smoothstep(.03,1.,dot(plane,plane));
    if(grain>.5){
      float grainy=texture2D(noiseMap,(plane*4.+.5)/256.).r;
      grainy+=.56*texture2D(noiseMap,(plane*19.+.5)/256.).b;
      alpha=alpha*alpha*grainy;
    }
    gl_FragColor=vec4(vec3(.82,1.31,1.62),opacity*alpha);
  }
`;

const pieces=22, flakes=2450;
function batch(group,geo,max,vertexShader,fragmentShader,options={}){
  const mat=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms:{
    ...env,iceSheet:iceUniforms.iceSheet,iceY:{value:ICE_Y},radius:{value:RADIUS},
    clock:{value:0},strength:{value:0},
  },...options});
  const mesh=new THREE.InstancedMesh(geo,mat,max);
  mesh.frustumCulled=false;
  mesh.count=0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);
  return mesh;
}
const clamp=THREE.MathUtils.clamp;

export class IceStormView {
  constructor(scene){
    this.group=new THREE.Group();
    scene.add(this.group);
    this.transform=new THREE.Object3D();
    this.clock=0;
    this.shards=batch(this.group,crystalGeometry(),MAX_STRIKES*(pieces+1),shardVertex,shardFragment,
      {side:THREE.DoubleSide});
    this.marks=batch(this.group,new THREE.PlaneGeometry(2,2),MAX_STRIKES,markVertex,markFragment,
      {transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
    this.markData=new THREE.InstancedBufferAttribute(new Float32Array(MAX_STRIKES*2),2);
    this.marks.geometry.setAttribute('strike',this.markData);
    this.mist=batch(this.group,new THREE.PlaneGeometry(2,2),flakes+MAX_STRIKES*10,mistVertex,mistFragment,
      {transparent:true,depthWrite:false});
    this.mistData=new THREE.InstancedBufferAttribute(new Float32Array((flakes+MAX_STRIKES*10)*4),4);
    this.mist.geometry.setAttribute('plume',this.mistData);
    const rand=mulberry32(0x51ce);
    this.snow=new Float32Array(flakes*4);
    for(let i=0;i<flakes;i++)this.snow.set([rand(),rand(),rand(),-rand()],4*i);
  }
  put(mesh,x,y,z,rx,ry,rz,w,h,d){
    const obj=this.transform;
    obj.position.set(x,y,z);
    obj.rotation.set(rx,ry,rz);
    obj.scale.set(w,h,d);
    obj.updateMatrix();
    mesh.setMatrixAt(mesh.count++,obj.matrix);
  }
  update(storm,dt){
    const {shards,marks,mist,markData,mistData}=this;
    const high=env.quality.value>=2;
    this.clock+=dt;
    this.group.visible=storm.strength>0 || storm.strikes.length>0;
    if(!this.group.visible)return;
    shards.count=marks.count=0;
    mist.count=storm.cover?0:high?flakes:840;
    mistData.array.set(this.snow.subarray(0,mist.count*4));
    mist.material.uniforms.clock.value=this.clock;
    mist.material.uniforms.strength.value=storm.strength;
    for(const s of storm.strikes){
      const {x,z,age:t,seed}=s;
      if(t<-WARNING)continue;
      markData.setXY(marks.count,t,seed);
      this.put(marks,x,ICE_Y+.033,z,-Math.PI/2,0,0,5,5,5);
      const scale=.72+seed*.58;
      const fall=clamp(1+t/WARNING,0,1);
      const height=(1-fall*fall)*40;
      const settle=clamp(t*10,0,1);
      const sink=clamp((t-.82)*1.06,0,1);
      if(sink<1){
        const eye=env.observer.value;
        const clear=THREE.MathUtils.smoothstep(Math.hypot(eye.x-x,eye.z-z),.51,1.74);
        const size=scale*(.06+.94*clear);
        this.put(shards,x-height*.07,ICE_Y+height-1.36*settle-9.5*size*sink*sink,z+height*.026,
          .12*Math.sin(seed*17),seed*6.+fall*.36,.064+seed*.081,.92*size,8.8*size,.8*size);
      }
      if(t<0 || t>1.9)continue;
      const rand=mulberry32(Math.floor(seed*1e6));
      for(let i=0;i<(high?pieces:10);i++){
        const angle=i*2.4+seed*6.;
        const age=i%4===0 ? t-.88 : t;
        const reach=.38+(1.3+rand()*5.2)*age;
        const y=.24+(3.+rand()*8.3)*age-10.*age*age;
        const length=(.16+rand()*.78)*(1.-t*.43);
        if(age>=0 && y>0)this.put(shards,x+Math.cos(angle)*reach,ICE_Y+y,z+Math.sin(angle)*reach,
          t*7+angle,t*9,t*5+seed,length*.23,length,length*.31);
        if(i<(high?10:5) && t<1.18){
          const distance=.5+Math.sqrt(t)*(1.43+rand()*1.8);
          mistData.setXYZW(mist.count++,x+distance*Math.cos(angle)+t*.91,
            ICE_Y+.36+rand()*1.74*t,z+distance*Math.sin(angle),t);
        }
      }
    }
    shards.instanceMatrix.needsUpdate=marks.instanceMatrix.needsUpdate=true;
    markData.needsUpdate=mistData.needsUpdate=true;
  }
  dispose(){
    this.group.removeFromParent();
    for(const mesh of this.group.children){
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}

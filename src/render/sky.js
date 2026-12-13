import * as THREE from 'three';
import { env, atmosphere } from './environment.js';

const skyFragment = /* glsl */ `
  varying vec3 direction;
  ${atmosphere}
  uniform sampler2D cloudsFar;
  uniform bool skyReady;
  uniform vec3 waterHaze;
  // Folded auroral curtains. Each ribbon has a low green edge, striations
  // running towards the zenith and a diffuse violet upper fringe.
  vec3 aurora(vec3 ray){
    float angle=atan(ray.x,-ray.z);
    float elevation=asin(clamp(ray.y,-1.,1.));
    float time=seconds*.061;
    vec3 sum=vec3(0.);
    for(int i=0;i<3;i++){
      float k=float(i);
      float x=angle+1.84*k+time*.065;
      float bend=.115*sin(3.*x-time*.39)+.078*cos(5.*x+time*.36)+.038*sin(11.*x-.4*time);
      float h=.21+.12*k+bend;
      float field=elevation-h;
      vec2 p=vec2(sin(x),cos(x))*(13.+k*4.);
      float fine=noise(p*7.+vec2(time,2.4*k));
      float broad=noise(p*.28+time*.3);
      float y=field+.033*(noise(p+time*.16)-.5)+.01*fine;
      float veil=smoothstep(-.028,.031,y)*exp(-max(0.,y)*9.4);
      float edge=exp(-abs(y)*44.);
      float bands=.24+.71*fine+.29*noise(p*18.-time*.21);
      vec3 green=mix(vec3(.025,.98,.48),vec3(.035,.56,.87),k*.44);
      vec3 c=mix(green,vec3(.63,.102,.77),smoothstep(.05,.27,y));
      sum+=c*(veil*bands+.18*edge)*(.12+broad*broad)*(.86-.17*k);
    }
    return sum*smoothstep(.035,.18,elevation)*(1.-smoothstep(.70,1.27,elevation));
  }
  // The distant cirrus sheet supplies fine detail while the closer bank is ray marched.
  vec3 distantClouds(vec3 c, vec3 rd) {
    if(!skyReady || rd.y<=0. || rd.y>.76) return c;
    float u=fract(atan(rd.z,rd.x)*.63662-.21+seconds*.00046);
    float v=asin(rd.y)*1.86;
    float edge=smoothstep(0.,.03,min(u,1.-u))*smoothstep(0.,.049,v)*(1.-smoothstep(.85,1.,v));
    vec3 photo=texture2D(cloudsFar,vec2(u,v)).rgb;
    float nearSun=pow(max(0.,dot(rd,sunDir)),20.);
    float cloud=smoothstep(.092,.60,photo.r-.25*max(0.,.63-v));
    float key=smoothstep(.43,1.,photo.r);
    vec3 value=skyLight*(.66+1.05*key) + sunColor*(.03+.67*pow(key,3.)+.13*nearSun*key);
    value+=skyLight*key*pow(key,8.);
    float silver=smoothstep(.56,.96,key)*(.33+.67*nearSun);
    value*=mix(vec3(.61,.64,.74),vec3(1.14,1.04,.94),key);
    value+=sunColor*silver*.27;
    return mix(c,max(value,c*(1.-cloud*.53)),edge*cloud*(1.-.66*storm)*(1.-.94*polar*(1.-sunFade)));
  }
  float density(vec3 p) {
    float a = volume(p)*0.54+volume(p*2.08)*0.26+volume(p*4.24)*0.13+volume(p*9.6)*0.07;
    float edge = abs(p.y-0.52);
    return max(0., (a-0.73+storm*0.34)*4.4-edge*edge*5.);
  }
  // Front-to-back integration through a shallow bank of cumulus with a second
  // optical depth sample towards the sun. World space movement avoids camera-locked clouds.
  vec3 clouds(vec3 sky, vec3 rd, float mu) {
    float travel = inversesqrt(rd.y*rd.y+.026);
    vec2 drift = (cameraPosition.xz + vec2(seconds*1.6, seconds*0.42))*0.0024;
    drift+=blizzard*vec2(.28,.11)*sin(seconds*.18);
    vec3 base = vec3(drift.x+3.7,0.,drift.y+15.8)+rd*(travel*1.74);
    base.y = 0.;
    float steps = quality>=2 && !reflecting ? 13. : (quality>0 ? 7. : 4.);
    float stepLen = travel*.6/steps;
    vec3 shift=vec3(rd.x*stepLen,1./steps,rd.z*stepLen);
    vec3 p = base+shift*.44;
    vec3 sum = vec3(0.);
    float trans = 1.;
    float glow = pow(max(mu,0.),8.);
    for(int i=0;i<13;i++){
      if(float(i)>=steps || trans<.015) break;
      float rho = density(p);
      if(rho>0.01){
        float lit = exp(-4.0*density(p+sunDir*0.23));
        vec3 light = skyLight*(0.59+0.62*p.y) + sunColor*(0.06+0.54*lit+glow*0.08);
        light*=mix(vec3(1.),vec3(.61,.78,.96)*(.45+lit*.73),blizzard);
        float a = 1.-exp(-rho*stepLen*5.2);
        sum += trans*light*a;
        trans *= 1.-a;
      }
      p+=shift;
    }
    vec2 q = base.xz*2.1;
    float fine = noise(q+noise(q*1.3))*0.56 + noise(q*2.45)*0.27 + noise(q*6.)*0.17;
    float cirrus = smoothstep(0.58,0.87,fine) * 0.055;
    vec2 thread=vec2(rd.x*1.4+rd.y*.7,rd.y*9.+rd.z*3.7)*11.;
    thread.y+=noise(thread*.04)*5.+noise(thread*.15)*.87+seconds*.032;
    float wisps=.5*noise(thread)+.28*noise(thread*2.2)+.22*noise(thread*5.41);
    cirrus+=smoothstep(.53,.905,wisps)*smoothstep(.24,.68,rd.y)*.42;
    sky = mix(sky,skyLight+sunColor*0.34,cirrus);
    return mix(sky,sky*trans+sum,smoothstep(0.01,0.19,rd.y));
  }
  void main() {
    vec3 rd=normalize(direction);
    if(submerged) {
      gl_FragColor=vec4(seaHaze(rd,waterHaze),1.);
      return;
    }
    if(realm!=0){
      vec3 ray=rd*3.;
      float a=volume(ray+vec3(0.,0.,seconds*.014));
      float detail=.54*volume(rd*7.+a)+.30*volume(rd*19.)+.16*volume(rd*50.);
      if(realm==1) {
        gl_FragColor=vec4(vec3(.168,.025,.006)*(.3+detail+max(.0,-rd.y)),1.);
      } else {
        float veil=exp(-abs(rd.y+.17+rd.x*.39+detail*.38-.28)*6.);
        float glow=veil*pow(detail*1.36,3.);
        vec3 aurora=mix(vec3(.27,.052,.52),vec3(.032,.43,.47),smoothstep(.25,.76,a));
        vec3 space=vec3(.007,.006,.024)+aurora*(glow*.73+.084*detail);
        vec2 q=vec2(atan(rd.z,rd.x)*122.,asin(rd.y)*122.);
        vec2 dots=textureLod(noiseMap,(floor(q)+.5)/256.,0.).ba;
        float stars=step(.987,dots.x)*(1.-smoothstep(.04,.26,length(fract(q)-.5)))*dots.y;
        gl_FragColor=vec4(space+vec3(.81,.86,1.2)*stars,1.);
      }
      return;
    }
    float mu=dot(rd,sunDir);
    vec3 c=distantClouds(airColor(rd),rd);
    if (rd.y > 0.0) {
      float r=length(rd-sunDir);
      float disk = 1.-smoothstep(.0122,.0136,r);
      c += sunColor*(disk*(reflecting ? .03 : 22.)+.00045/(r*r+.00037)+.22*exp(-r*13.));
      float night=1.-smoothstep(-0.17,0.06,sunDir.y);
      if (night>0.) {
        float radius=length(rd+sunDir);
        vec2 coord=rd.xz/(rd.y+1.0)*520.;
        vec2 star = texture2D(noiseMap,(floor(coord)+0.5)/256.).ba;
        float stars=step(.995,star.x)*(1.-smoothstep(.03,.38,length(fract(coord)-.5)))*star.y;
        float moon=(1.-smoothstep(.022,.023,radius))*(0.83+0.33*noise(rd.xz*470.));
        c+=vec3(0.70,0.82,1.)*night*(moon*2.0+0.2*exp(-radius*27.)+stars*1.6);
      }
      if(polar>.001 && rd.y>.025) {
        float intensity=1.-smoothstep(-.13,.18,sunDir.y);
        c+=aurora(rd)*polar*intensity*(1.-storm*.88+blizzard*.44);
      }
      if (rd.y>0.016) c = mix(clouds(c,rd,mu),c,polar*night*.92*(1.-storm+blizzard*.18));
    }
    if (!reflecting && cameraPosition.y>seaHeight && rd.y<0.) {
      c=mix(c,openSea(rd),smoothstep(0.,.008,-rd.y));
    }
    gl_FragColor=vec4(c,1.);
  }
`;

export function makeSky() {
  const skyReady = { value:false };
  const cloudsFar = new THREE.TextureLoader().load(new URL('./clouds.webp',import.meta.url).href,
    () => { skyReady.value=true; });
  cloudsFar.wrapS = THREE.RepeatWrapping;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...env, cloudsFar:{value:cloudsFar}, skyReady,waterHaze:{value:new THREE.Color()} },
    vertexShader: /* glsl */ `
      varying vec3 direction;
      void main(){
        direction=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }
    `,
    fragmentShader: skyFragment,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 90;
  return mesh;
}

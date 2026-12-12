import * as THREE from 'three';
import { env, atmosphere } from './environment.js';

const skyFragment = /* glsl */ `
  varying vec3 direction;
  ${atmosphere}
  uniform sampler2D cloudsFar;
  uniform bool skyReady;
  // The distant cirrus sheet supplies fine detail while the closer bank is ray marched.
  vec3 distantClouds(vec3 c, vec3 rd) {
    if(!skyReady || rd.y<=0. || rd.y>.76) return c;
    float u=fract(atan(rd.z,rd.x)*.31831-.69+seconds*.00082);
    float v=asin(rd.y)*1.34;
    float edge=smoothstep(0.,.038,min(u,1.-u))*smoothstep(0.,.085,v)*(1.-smoothstep(.90,1.,v));
    vec3 photo=texture2D(cloudsFar,vec2(u,v)).rgb;
    float cloud=smoothstep(.058,.69,photo.r-.29*max(0.,.45-v));
    float key=smoothstep(.31,1.,photo.r);
    vec3 value=skyLight*(.38+.78*key)+sunColor*(.018+.63*key*key);
    return mix(c,value,edge*cloud*(1.-.5*storm));
  }
  float density(vec3 p) {
    float a = volume(p)*0.54+volume(p*2.08)*0.26+volume(p*4.24)*0.13+volume(p*9.6)*0.07;
    float edge = abs(p.y-0.52);
    return max(0., (a-0.627+storm*0.26)*4.4-edge*edge*5.);
  }
  // Front-to-back integration through a shallow bank of cumulus with a second
  // optical depth sample towards the sun. World space movement avoids camera-locked clouds.
  vec3 clouds(vec3 sky, vec3 rd, float mu) {
    float travel = inversesqrt(rd.y*rd.y+.026);
    vec2 drift = (cameraPosition.xz + vec2(seconds*1.6, seconds*0.42))*0.0024;
    vec3 base = vec3(drift.x+3.7,0.,drift.y+15.8)+rd*(travel*1.74);
    base.y = 0.;
    float steps = quality==2 && !reflecting ? 13. : (quality>0 ? 7. : 4.);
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
        float a = 1.-exp(-rho*stepLen*5.2);
        sum += trans*light*a;
        trans *= 1.-a;
      }
      p+=shift;
    }
    vec2 q = base.xz*2.1;
    float fine = noise(q+noise(q*1.3))*0.56 + noise(q*2.45)*0.27 + noise(q*6.)*0.17;
    float cirrus = smoothstep(0.58,0.87,fine) * 0.48;
    sky = mix(sky,skyLight+sunColor*0.34,cirrus);
    return mix(sky,sky*trans+sum,smoothstep(0.01,0.19,rd.y));
  }
  void main() {
    vec3 rd=normalize(direction);
    float mu=dot(rd,sunDir);
    vec3 c=distantClouds(airColor(rd),rd);
    if (rd.y > 0.0) {
      float r=length(rd-sunDir);
      float disk = 1.-smoothstep(.019,.021,r);
      c += sunColor*(disk*12.+0.0019/(r*r+0.00077)+0.22*exp(-r*9.));
      float night=1.-smoothstep(-0.17,0.06,sunDir.y);
      if (night>0.) {
        float radius=length(rd+sunDir);
        vec2 coord=rd.xz/(rd.y+1.0)*520.;
        vec2 star = texture2D(noiseMap,(floor(coord)+0.5)/256.).ba;
        float stars=step(.995,star.x)*(1.-smoothstep(.03,.38,length(fract(coord)-.5)))*star.y;
        float moon=(1.-smoothstep(.022,.023,radius))*(0.83+0.33*noise(rd.xz*470.));
        c+=vec3(0.70,0.82,1.)*night*(moon*2.0+0.2*exp(-radius*27.)+stars*1.6);
      }
      if (rd.y>0.016) c = clouds(c,rd,mu);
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
    uniforms: { ...env, cloudsFar:{value:cloudsFar}, skyReady },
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

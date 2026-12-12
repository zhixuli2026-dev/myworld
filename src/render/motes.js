import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import { env } from './environment.js';

// A fixed, repeatable volume of suspended particles. Coordinates wrap beyond
// the fade radius, so turns, camera movement and teleports require no respawn.
export function makeMotes() {
  const random=mulberry32(9741);
  const seeds=Float32Array.from({length:3*1250},()=>random());
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(seeds,3));
  const material=new THREE.ShaderMaterial({
    uniforms:{...env, pixelHeight:{value:720}},
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader:/* glsl */ `
      uniform float seconds, pixelHeight, sunFade;
      uniform int realm;
      uniform vec3 observer;
      varying vec3 radiance;
      void main(){
        bool ash=realm==1;
        float radius=realm==0 ? 9. : 17.;
        float phase=position.x*267.;
        float time=seconds*(.5+position.z);
        vec3 drift=vec3(sin(phase+.79*time),time,cos(phase+time));
        drift*=ash ? vec3(.63,.82,.59) : vec3(.31,.037,.24);
        vec3 offset=mod(position*radius*2.+drift-observer+radius,radius*2.)-radius;
        float d=length(offset);
        float fade=smoothstep(.42,1.82,d)*(1.-smoothstep(radius*.48,radius,d));
        vec4 v=viewMatrix*vec4(observer+offset,1.);
        float size=(.006+.016*position.y)*(ash ? 1.8 : 1.);
        gl_PointSize=clamp(size*pixelHeight/max(.1,-v.z),1.,13.);
        gl_Position=projectionMatrix*v;
        float glint=.44+.56*sin(phase+time*1.68);
        vec3 c=realm==0 ? vec3(.14,.45,.57)*(.07+.93*sunFade)
          : ash ? vec3(3.85,1.12,.124) : mix(vec3(.41,.23,.83),vec3(.13,.78,.76),position.z);
        radiance=c*fade*glint*glint*(.3+.7*position.y);
      }
    `,
    fragmentShader:/* glsl */ `
      varying vec3 radiance;
      void main() {
        vec2 uv=gl_PointCoord-.5;
        float falloff=max(0.,1.-4.*dot(uv,uv));
        gl_FragColor=vec4(radiance*falloff*falloff,1.);
      }
    `,
  });
  const points=new THREE.Points(geometry,material);
  points.frustumCulled=false;
  points.visible=false;
  return points;
}

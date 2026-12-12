import * as THREE from 'three';
import { WATER_LAYER } from './layers.js';
import { layer } from './surfaces.js';
import { atmosphere, shadowCode } from './environment.js';

export const waterInputs = {
  seaStart: { value: 80 },
  opaque: { value: null },
  terrainDepth: { value: null },
  mirror: { value: null },
  hasMirror: { value: false },
  clipping: { value: new THREE.Vector2() },
  viewport: { value: new THREE.Vector2() },
};

// The extension is slightly below the true water plane and only drawn outside
// the active simulation. A negative block light distinguishes the distant quad.
export function openWater() {
  const g = new THREE.PlaneGeometry(3200, 3200);
  g.rotateX(-Math.PI/2);
  g.setAttribute('shade',new THREE.Float32BufferAttribute([1,1,1,1],1));
  g.setAttribute('light',new THREE.Float32BufferAttribute([1,-1,1,-1,1,-1,1,-1],2));
  g.setAttribute('surface',new THREE.Uint8BufferAttribute(Array(4).fill([layer.water,3,0]).flat(),3));
  const m = new THREE.Mesh(g,null);
  m.layers.set(WATER_LAYER);
  m.renderOrder=50;
  return m;
}

export const waterFragment = /* glsl */ `
  ${atmosphere}
  ${shadowCode}
  uniform vec2 clipping, viewport;
  uniform vec3 fogColor;
  uniform float fogNear, fogFar, seaStart;
  uniform sampler2D opaque, mirror;
  uniform highp sampler2D terrainDepth;
  uniform bool hasMirror;
  float distanceAt(vec2 uv) {
    float depth=texture2D(terrainDepth,uv).r;
    return clipping.x*clipping.y / (clipping.y-depth*(clipping.y-clipping.x));
  }
  // Two travelling wave trains plus capillary ripples, with distance filtering.
  vec2 slopes(vec2 p,float d) {
    float t=seconds;
    vec2 swell=vec2(0.022,0.012)*sin(dot(p,vec2(1.74,.87))+t*1.65)
             +vec2(-.019,.036)*sin(dot(p,vec2(-2.12,4.06))+t*2.1);
    vec2 a=texture2D(noiseMap,p*vec2(2.6,5.8)/256.+vec2(.003,-.002)*t).ba-.5;
    vec2 b=texture2D(noiseMap,(p*vec2(9.,17.)+vec2(-1.6,.83)*t+a)/256.).ba-.5;
    return (swell+.14*a+b*(.104+.086*wetness)*(1.-smoothstep(7.,35.,d)))*(1.-.75*smoothstep(20.,107.,d));
  }
  void main() {
    vec2 uv=gl_FragCoord.xy/viewport;
    float eyeDepth=1./gl_FragCoord.w;
    float thickness=distanceAt(uv)-eyeDepth;
    if(thickness < -.001) discard;
    vec3 ray=vWorld-cameraPosition;
    float dist=length(ray);
    if(vLight.y<0. && length(ray.xz)<seaStart) discard;
    ray/=max(.0001,dist);
    if(materialId==T_LAVA) {
      vec3 p=vWorld*.84+vec3(0.,seconds*.16,seconds*.09);
      float a=volume(p+volume(p*2.1))*0.62+.28*volume(p*3.25)+.10*volume(p*10.);
      vec3 lava=mix(vec3(.28,.016,.005),vec3(4.,.37,.015),smoothstep(.26,.62,a));
      lava+=vec3(4.,2.1,.19)*(1.-smoothstep(.02,.065,abs(a-.53)));
      gl_FragColor=vec4(aerial(lava,ray,dist,fogNear,fogFar,fogColor,0.),1.);
      return;
    }
    vec2 wave=slopes(vWorld.xz,dist);
    if(dist>45.) wave=mix(wave,(texture2D(noiseMap,vWorld.xz*.00065+seconds*.001).ba-.5)*.068,smoothstep(45.,160.,dist));
    vec3 N=normalize(vNormal+vec3(wave.x,0.,wave.y));
    if(dot(ray,N)>0.) N=-N;
    float facing=clamp(dot(-ray,N),0.,1.);
    float fresnel=.024+.976*pow(1.-facing,5.);
    vec3 R=reflect(ray,N);
    float openSky=smoothstep(.08,.8,vLight.x);
    float direct=visibility(vWorld,vec3(0.,1.,0.))*openSky;
    vec2 offset=wave*vec2(.09,.17)*smoothstep(0.,1.,thickness);
    vec2 refractUV=clamp(uv+offset,vec2(.001),vec2(.999));
    float depth=distanceAt(refractUV)-eyeDepth;
    if(depth<0.) {refractUV=uv; depth=thickness;}
    depth=clamp(depth,0.,40.);
    vec3 floorColor=texture2D(opaque,refractUV).rgb;
    vec3 absorption=exp(-depth*vec3(.46,.146,.119));
    vec3 deep=vec3(.008,.193,.226)*(skyLight*.65+sunColor*.21*direct)*openSky;
    deep+=vec3(.062,.12,.11)*max(0.,vLight.y);
    vec2 bed=vWorld.xz+ray.xz*depth;
    float network = volume(vec3(bed*2.9+wave*1.6,seconds*.38));
    float caustic = (1.-smoothstep(0.,.054,abs(network-.5)))*1.45;
    vec3 transmitted=(floorColor*(1.+caustic*sunFade*direct))*absorption+deep*(1.-absorption);
    vec3 reflection=airColor(R);
    if(hasMirror && vNormal.y>.9 && abs(vWorld.y-seaHeight)<.025) {
      vec2 reflectedUV=.5+(vec2(uv.x,1.-uv.y)-.5)*.93+wave*vec2(.10,.29);
      vec2 edge=min(reflectedUV,1.-reflectedUV);
      float fade=smoothstep(0.,.025,min(edge.x,edge.y));
      reflection=mix(reflection,texture2D(mirror,reflectedUV).rgb,fade);
    }
    reflection*=mix(.035,1.,openSky);
    vec3 result=mix(transmitted,reflection,clamp(.095+fresnel*.88,0.,1.));
    float highlight=max(0.,dot(R,sunDir));
    result+=direct*sunColor*(5.5*pow(highlight,820.)+.21*pow(highlight,58.));
    if(submerged) result=mix(floorColor,vec3(.05,.43,.58)*(.32+openSky*.9),.43+fresnel*.35);
    if(!submerged && realm==0 && abs(vWorld.y-seaHeight)<.025 && vNormal.y>.9) {
      float haze = smoothstep(35.,580.,dist)*.58;
      float fog = storm*smoothstep(fogFar*.55,fogFar*1.9,dist);
      float chop = dot(wave,vec2(.23,.86));
      result+=storm*(.42*chop+.12*smoothstep(.085,.18,chop))*skyLight;
      result=mix(result,openSea(ray),haze);
      result=mix(result,horizon,fog);
    } else result=aerial(result,ray,dist,fogNear,fogFar,fogColor,openSky);
    gl_FragColor=vec4(result,1.);
  }
`;

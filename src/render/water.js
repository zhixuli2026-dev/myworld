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
  // Wind ripples have long crests and fine cross-waves. Work in the wind's
  // local frame so the shape and speed remain stable when turning the camera.
  vec2 slopes(vec2 p,float d) {
    mat2 wind=mat2(.76,.65,-.65,.76);
    vec2 q=wind*p;
    float t=seconds;
    vec2 drift=textureLod(noiseMap,(q*vec2(.87,2.6)+vec2(t,-t*.8))/256.,0.).ba-.5;
    vec2 a=textureLod(noiseMap,(q*vec2(2.5,9.)+vec2(-.42*t,t*1.4)+drift*1.4)/256.,0.).ba-.5;
    vec2 b=textureLod(noiseMap,(q*vec2(6.,23.)+vec2(-1.7*t,2.3*t)+a*.83)/256.,0.).ba-.5;
    float fade=1.-smoothstep(6.,31.,d);
    vec2 slope=drift*vec2(.028,.06)+a*vec2(.056,.129)+fade*b*vec2(.034,.092);
    slope+=vec2(.008,.012)*sin(dot(q,vec2(-1.1,6.2))+seconds*2.83+drift.y*3.);
    slope+=vec2(.005,-.009)*sin(dot(q,vec2(3.,-8.2))-seconds*2.15+a.x);
    return 1.32*slope*wind*(1.-.59*smoothstep(22.,96.,d))*(1.+wetness*.81);
  }
  // Distance between neighbouring moving Voronoi sites creates thin, joined
  // light curves. Distort the field separately from surface refraction.
  float caustics(vec2 p) {
    float t=seconds*.47;
    vec2 wave=textureLod(noiseMap,(p*1.32+vec2(t,-t))/256.,0.).ba;
    p=p*2.28+wave*.68+.235*sin(p.yx*3.85+t);
    vec2 cell=floor(p), f=fract(p), nearest=vec2(5.);
    for(int j=-1;j<=1;++j) for(int i=-1;i<=1;++i) {
      vec2 off=vec2(float(i),float(j));
      vec2 a=textureLod(noiseMap,(cell+off+.5)/256.,0.).ba;
      vec2 d=off+.5+.37*sin(a*6.283+t)-f;
      float r=dot(d,d);
      nearest=vec2(min(nearest.x,r),min(nearest.y,max(nearest.x,r)));
    }
    float line=nearest.y-nearest.x;
    return (.155*exp(-line*8.)+.91*exp(-line*44.))*(.25+1.59*wave.y);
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
      vec3 lava=mix(vec3(.048,.009,.005),vec3(1.7,.162,.012),smoothstep(.35,.76,a));
      float seam=abs(a-.53);
      lava+=vec3(5.,1.85,.11)*(1.-smoothstep(.004,.045,seam));
      lava+=vec3(.62,.031,.0)*(1.-smoothstep(.01,.078,seam));
      gl_FragColor=vec4(aerial(lava,ray,dist,fogNear,fogFar,fogColor,0.),1.);
      return;
    }
    vec2 wave=slopes(vWorld.xz,dist);
    if(wetness>.04 && quality>=2 && dist<22.){
      vec2 p=vWorld.xz*2.36, cell=floor(p);
      vec3 r=textureLod(noiseMap,(cell+.5)/256.,0.).rba;
      vec2 delta=fract(p)-.27-.46*r.xy;
      float t=fract(seconds*1.67+r.z*13.);
      float ring=exp(-65.*abs(length(delta)-t*.275));
      wave+=wetness*delta*ring*(1.-t)*1.56*(1.-smoothstep(10.,22.,dist));
    }
    if(dist>45.) wave=mix(wave,(texture2D(noiseMap,vWorld.xz*.0075+seconds*.001).ba-.5)*.052,smoothstep(45.,160.,dist));
    vec3 N=normalize(vNormal+vec3(wave.x,0.,wave.y));
    if(dot(ray,N)>0.) N=-N;
    float facing=clamp(dot(-ray,N),0.,1.);
    float fresnel=.024+.976*pow(1.-facing,5.);
    vec3 R=reflect(ray,N);
    float openSky=smoothstep(.08,.8,vLight.x);
    float direct=visibility(vWorld,vec3(0.,1.,0.))*openSky;
    vec2 offset=wave*vec2(.045,.085)*smoothstep(0.,1.,thickness);
    vec2 refractUV=clamp(uv+offset,vec2(.001),vec2(.999));
    float depth=distanceAt(refractUV)-eyeDepth;
    if(depth<0.) {refractUV=uv; depth=thickness;}
    depth=clamp(depth,0.,40.);
    vec3 floorColor=texture2D(opaque,refractUV).rgb;
    float path=depth/max(.65,eyeDepth/dist);
    vec3 absorption=exp(-path*vec3(.315,.103,.109));
    vec3 deep=vec3(.006,.138,.159)*(skyLight*.78+sunColor*.040*(.69+.31*direct))*openSky;
    deep+=vec3(.062,.12,.11)*max(0.,vLight.y);
    vec2 bed=vWorld.xz+ray.xz*min(path*.68,2.)+wave*min(1.25,.17*path);
    float energy=sunFade*openSky*(.25+.75*direct);
    vec3 transmitted=floorColor*absorption+deep*(1.-absorption);
    if(quality>=2 && dist<24. && path<15. && energy>.01 && !submerged) {
      float pattern=caustics(bed)*(1.-smoothstep(8.,14.,dist));
      pattern*=smoothstep(.25,.55,facing)*(.32+.76*noise(bed*.78));
      vec3 ochre=vec3(1.0,.86,.42)*(vec3(.65)+floorColor*.78);
      transmitted+=ochre*pattern*energy*vec3(1.65,1.85,1.23)*exp(-path*.19)*smoothstep(0.,.5,path);
    }
    vec3 reflection=airColor(R);
    if(hasMirror && vNormal.y>.9 && abs(vWorld.y-seaHeight)<.025) {
      vec2 reflectedUV=.5+(vec2(uv.x,1.-uv.y)-.5)*.93+wave*vec2(.104,.275);
      vec2 edge=min(reflectedUV,1.-reflectedUV);
      float fade=smoothstep(0.,.025,min(edge.x,edge.y));
      reflection=mix(reflection,texture2D(mirror,reflectedUV).rgb,fade);
    }
    reflection*=mix(.035,1.,openSky);
    vec3 result=mix(transmitted,reflection,clamp(.055+fresnel*.86,0.,1.));
    float highlight=clamp(dot(R,sunDir),0.,1.);
    float sparkle=pow(highlight,mix(6400.,1500.,smoothstep(12.,150.,dist)));
    result+=direct*sunColor*(sparkle*12.5+.112*pow(highlight,610.));
    if(submerged) result=mix(floorColor,vec3(.05,.43,.58)*(.32+openSky*.9),.43+fresnel*.35);
    if(!submerged && realm==0 && abs(vWorld.y-seaHeight)<.025 && vNormal.y>.9) {
      float haze = smoothstep(35.,580.,dist)*.32;
      float fog = storm*smoothstep(fogFar*.61,fogFar*3.25,dist);
      float chop = dot(wave,vec2(.23,.86));
      result+=storm*(.19*chop+.075*smoothstep(.085,.18,chop))*skyLight;
      result=mix(result,openSea(ray),haze);
      result=mix(result,horizon,fog);
    } else result=aerial(result,ray,dist,fogNear,fogFar,fogColor,openSky);
    gl_FragColor=vec4(result,1.);
  }
`;

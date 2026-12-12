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
  inverseFocal: { value: new THREE.Vector2() },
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
  uniform vec2 clipping, viewport, inverseFocal;
  uniform highp sampler2DArray albedo;
  uniform bool detailed;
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
  vec3 magma(vec3 world) {
    float time=seconds*.082;
    vec2 p=world.xz+world.y*vec2(.59,.74);
    vec2 flow=textureLod(noiseMap,(p*.81+vec2(-time,time))/256.,0.).ba-.5;
    vec2 q=p+flow*.44;
    vec3 point=vec3(q,time);
    float warp=volume(point*1.34);
    float ridge=volume(point*.76+warp*.56);
    float detail=volume(point*3.43+ridge)+.52*volume(point*9.+warp);
    float grit=noise(q*23.+flow*1.3+time);
    float field=ridge+(detail-.71)*.173+(grit-.5)*.058;
    float width=.058+.201*pow(max(.0,warp),3.);
    float crust=abs(field-.51);
    float heat=1.-smoothstep(.0,width,crust);
    float hairline=abs(detail-.93+grit*.074);
    float thread=(1.-smoothstep(.0,.047,hairline))*(1.-smoothstep(.04,.21,crust));
    vec3 rock=vec3(.036,.016,.014)*(.73+grit);
    if(detailed && quality>0) {
      vec3 ash=texture(albedo,vec3(q*.54,float(T_NETHERRACK-1))).rgb;
      rock+=ash*vec3(.34,.45,.48);
    }
    vec3 molten=vec3(3.65,.29,.016)*heat+vec3(2.7,1.94,.18)*pow(heat,4.);
    molten*=.54+.64*detail;
    molten+=vec3(1.31,.12,.008)*thread+vec3(.66,.046,.006)*exp(-crust*10.);
    float shimmer=.86+.14*sin(time*12.+q.x*2.+q.y);
    return mix(rock,rock*.24,heat)+molten*shimmer*(.66+.51*grit);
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
      vec3 lava=magma(vWorld);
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
    vec3 tilt=mat3(viewMatrix)*vec3(wave.x,0.,wave.y);
    vec2 offset=vec2(tilt.x,tilt.z)*vec2(-.051,.095)*smoothstep(0.,1.,thickness);
    vec2 refractUV=clamp(uv+offset,vec2(.001),vec2(.999));
    float depth=distanceAt(refractUV)-eyeDepth;
    if(depth<0.) {refractUV=uv; depth=thickness;}
    depth=clamp(depth,0.,40.);
    vec3 floorColor=texture2D(opaque,refractUV).rgb;
    float path=depth/max(.65,eyeDepth/dist);
    vec3 absorption=exp(-path*vec3(.315,.103,.109));
    vec3 deep=vec3(.006,.138,.159)*(skyLight*.78+sunColor*.040*(.69+.31*direct))*openSky;
    deep+=vec3(.062,.12,.11)*max(0.,vLight.y);
    float energy=sunFade*openSky*(.25+.75*direct);
    vec3 transmitted=floorColor*absorption+deep*(1.-absorption);
    if(quality>=2 && dist<20. && path<15. && energy>.01 && !submerged) {
      vec3 viewRay=vec3((refractUV*2.-1.)*inverseFocal,-1.);
      vec3 bed=cameraPosition+(viewRay*mat3(viewMatrix))*(eyeDepth+depth);
      float pattern=caustics(bed)*(1.-smoothstep(10.,20.,dist));
      pattern*=smoothstep(.18,.48,facing);
      vec3 filtered=mix(vec3(.42,1.,.86),vec3(1.,.83,.39),dusk);
      transmitted+=filtered*(.31+floorColor*3.1)*pattern*energy*exp(-path*.157)*smoothstep(0.,.4,path);
    }
    vec3 reflection=airColor(R);
    if(hasMirror && vNormal.y>.9 && abs(vWorld.y-seaHeight)<.025) {
      vec2 reflectedUV=.5+(vec2(uv.x,1.-uv.y)-.5)*.93+vec2(tilt.x,-tilt.z)*vec2(.114,.308);
      vec2 edge=min(reflectedUV,1.-reflectedUV);
      float fade=smoothstep(0.,.025,min(edge.x,edge.y));
      reflection=mix(reflection,texture2D(mirror,reflectedUV).rgb,fade);
    }
    reflection*=mix(.035,1.,openSky);
    vec3 result=mix(transmitted,reflection,clamp(.055+fresnel*.86,0.,1.));
    float highlight=clamp(dot(R,sunDir),0.,1.);
    float sparkle=pow(highlight,mix(6400.,1500.,smoothstep(12.,150.,dist)));
    result+=direct*sunColor*(sparkle*11.4+.14*pow(highlight,610.))*(1.-smoothstep(52.,140.,dist));
    if(submerged) {
      vec3 through=refract(ray,N,1.333);
      float window=smoothstep(.63,.70,facing);
      vec3 scattering=seaHaze(ray,fogColor);
      vec3 internal=mix(floorColor*vec3(.18,.57,.65),scattering,.26);
      vec3 above=mix(airColor(through)*openSky,floorColor,.48);
      result=mix(internal,above,window);
    }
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

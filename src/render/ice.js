import * as THREE from 'three';

const sheet=new THREE.TextureLoader().load(new URL('./glacier.webp',import.meta.url).href);
sheet.wrapS=sheet.wrapT=THREE.MirroredRepeatWrapping;
sheet.anisotropy=4;
export const iceUniforms={
  iceSheet:{value:sheet}, iceMirror:{value:null}, iceView:{value:new THREE.Vector2()},
  lakeReflection:{value:false},
};

// Ice is opaque to the depth buffer. Two view-dependent fracture layers give
// the glass a sense of depth independent of the reflected landscape.
export const iceShader = /* glsl */ `
  uniform sampler2D iceSheet, iceMirror;
  uniform vec2 iceView;
  uniform bool lakeReflection;
  vec3 crystal(vec3 p,vec3 N,vec3 V,float d,vec3 U,vec3 B,bool lake) {
    vec2 plane=vec2(dot(p,U),dot(p,B));
    float up=max(0.,N.y);
    float height=p.y-63.;
    vec2 frequency=lake ? vec2(.088) : mix(vec2(.214,.088),vec2(.215),up);
    vec2 q=plane*frequency;
    float f=volume(p*.184);
    vec2 inside=vec2(dot(V,U),dot(V,B))*.083;
    vec3 albedo=texture2D(iceSheet,q+f*.06).rgb;
    vec3 back=texture2D(iceSheet,mat2(.86,.5,-.5,.86)*q*1.17+inside+.032*f).rgb;
    float fissure=smoothstep(.37,.86,albedo.r);
    float frost=smoothstep(.39,.94,back.r);
    float flow=noise(plane*vec2(.84,.053)+f*.37);
    float rock=smoothstep(.19,.88,albedo.g*.58+flow*.26+f*.29);
    vec2 ripple=texture2D(noiseMap,(plane*1.14+f)/256.).ba-.5;
    vec2 ripple2=texture2D(noiseMap,(plane*8.61-f)/256.).ba-.5;
    vec3 n=normalize(N+(U*(ripple.x+.29*ripple2.x)+B*(ripple.y+.29*ripple2.y))*(lake?.014:.21));
    vec3 ray=reflect(-V,n);
    float grazing=pow(1.-clamp(dot(n,V),0.,1.),4.);
    float sun=visibility(p,N)*vLight.x;
    float direct=sun*max(0.,dot(n,sunDir));
    float scatter=.51+.49*dot(n,vec3(-.40,.59,.70));
    vec3 lamp=pow(vLight.y,2.1)*vec3(1.92,.91,.29);
    vec3 sky=skyLight*(.38+.75*scatter)*(.27+.73*vLight.x);
    vec3 reflected=airColor(ray);
    vec3 result;
    if (lake) {
      if(lakeReflection && !reflecting) {
        vec2 uv=gl_FragCoord.xy/iceView;
        vec2 coord=.5+(vec2(uv.x,1.-uv.y)-.5)*.93+ripple*.006+ripple2*.0019;
        reflected=texture2D(iceMirror,coord).rgb;
      }
      float snow=smoothstep(.59,.86,.54*noise(plane*.14)+.24*f+.26*albedo.g);
      vec3 body=mix(vec3(.008,.082,.145),vec3(.075,.31,.44),rock);
      body+=vec3(.41,.68,.84)*(.82*fissure+.34*frost);
      body=mix(body,vec3(.64,.78,.85),snow*.93);
      result=body*(sky+lamp+direct*sunColor*.46);
      result+=vec3(.064,.18,.3)*frost*(.23+sunFade);
      result=mix(result,reflected,(.132+.69*grazing)*(1.-.81*snow));
    } else {
      float crust=smoothstep(.28,1.,up*.41+.11*flow+.39*rock+.22*noise(plane*3.));
      float tip=smoothstep(1.,32.,height);
      vec3 deep=vec3(.009,.109,.244);
      vec3 body=mix(deep,vec3(.237,.718,.84),rock*rock);
      body=mix(body,vec3(.67,.87,.96),min(.89,.79*fissure+.28*frost+.66*crust));
      float facet=(.48+.38*flow+.42*tip)*(.74+.35*scatter);
      result=body*facet*(sky*1.4+sunColor*(direct*.65+.041)+lamp);
      float backlit=pow(max(.0,dot(-V,sunDir)),3.)*sunFade;
      result+=vec3(.019,.19,.315)*(.14+frost+.52*fissure)*(.24+tip+backlit)*vLight.x;
      result+=vec3(.01,.072,.11)*rock*(.34+.66*vLight.x);
      float buried=(1.-smoothstep(-6.,0.,height))*(1.-vLight.x)*polar;
      result+=buried*vec3(.016,.137,.278)*(.19+rock*.51+frost*.4+fissure*.65);
      result=mix(result,reflected,.034+.23*grazing);
    }
    float glint=pow(clamp(dot(ray,sunDir),.0,1.),lake?1800.:87.);
    result+=sun*sunColor*glint*(lake?2.3:.54);
    return result*mix(.22,1.,ao);
  }
`;

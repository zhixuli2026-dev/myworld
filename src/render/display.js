import * as THREE from 'three';
import { env } from './environment.js';

const vertexShader = /* glsl */ `
  varying vec2 st;
  void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }
`;
const prelude = /* glsl */ `
  varying vec2 st;
  uniform sampler2D source;
  uniform vec2 stepUV;
  float brightness(vec3 c) { return dot(c,vec3(.2126,.7152,.0722)); }
`;
const bloom = /* glsl */ `
  uniform highp sampler2D depthMap;
  uniform vec2 sunScreen;
  uniform float rays;
  void main() {
    vec3 sum=vec3(0.);
    for(int i=0;i<4;i++) {
      vec2 uv=st+vec2((i%2)*2-1,(i/2)*2-1)*stepUV;
      vec3 c=texture2D(source,uv).rgb;
      sum+=min(vec3(5.),c)*smoothstep(.95,2.2,brightness(c))*.25;
    }
    float beam=0.;
    if(rays>0.) {
      vec2 dir=sunScreen-st;
      float len=length(dir);
      vec2 q=st;
      for(int i=0;i<14;i++) {
        q+=dir*.044;
        beam+=step(.999999,textureLod(depthMap,q,0.).r);
      }
      beam*=rays*exp(-len*4.4)/14.;
    }
    gl_FragColor=vec4(sum,beam);
  }
`;
const blur = /* glsl */ `
  void main() {
    vec4 c=texture2D(source,st)*.227027;
    vec2 a=stepUV*1.384615,b=stepUV*3.230769;
    c+=(texture2D(source,st+a)+texture2D(source,st-a))*.316216;
    c+=(texture2D(source,st+b)+texture2D(source,st-b))*.070270;
    gl_FragColor=c;
  }
`;
const screen = /* glsl */ `
  uniform sampler2D glow;
  uniform vec3 sunColor;
  uniform int quality;
  uniform float exposure;
  uniform highp sampler2D depthMap, fluidDepth;
  uniform vec2 rangeZ;
  uniform float focal;
  float zAt(vec2 uv) {
    float z=min(textureLod(depthMap,uv,0.).r,textureLod(fluidDepth,uv,0.).r);
    return rangeZ.x*rangeZ.y/(rangeZ.y-z*(rangeZ.y-rangeZ.x));
  }
  vec3 positionAt(vec2 uv) {
    return vec3((uv-.5)/stepUV/focal,-1.)*zAt(uv);
  }
  // Use the less discontinuous neighbour on each axis for stable edge normals.
  float contact() {
    vec3 p=positionAt(st);
    if(-p.z>48.) return 1.;
    vec2 stepX=vec2(stepUV.x,0.), stepY=vec2(0.,stepUV.y);
    vec3 l=p-positionAt(st-stepX), r=positionAt(st+stepX)-p;
    vec3 b=p-positionAt(st-stepY), t=positionAt(st+stepY)-p;
    vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(t.z)<abs(b.z)?t:b));
    vec2 offset=vec2(.7,.7);
    float radius=clamp(.68*focal/-p.z,3.,92.);
    float occ=0.;
    for(int i=0;i<10;i++){
      float f=(float(i)+.5)*.1;
      vec3 delta=positionAt(st+stepUV*offset*(1.+radius*f*f))-p;
      float d=length(delta);
      occ+=max(0.,dot(n,delta)/max(.002,d)-.105)*(1.-smoothstep(.14,.84,d));
      offset=mat2(-.737,.676,-.676,-.737)*offset;
    }
    return max(.48,1.-occ*.165*(1.-smoothstep(28.,48.,-p.z)));
  }
  vec3 aa() {
    vec3 c=texture2D(source,st).rgb;
    vec3 l=texture2D(source,st-vec2(stepUV.x,0.)).rgb;
    vec3 r=texture2D(source,st+vec2(stepUV.x,0.)).rgb;
    vec3 t=texture2D(source,st-vec2(0.,stepUV.y)).rgb;
    vec3 b=texture2D(source,st+vec2(0.,stepUV.y)).rgb;
    vec2 edge=vec2(brightness(r-l),brightness(b-t));
    float contrast=length(edge);
    if(contrast < .03+brightness(c)*.15) return c;
    vec2 along=vec2(-edge.y,edge.x)/contrast*stepUV;
    vec3 filterColor=(texture2D(source,st+along*.65).rgb+texture2D(source,st-along*.65).rgb)*.5;
    return mix(c,filterColor,.55);
  }
  void main(){
    vec3 c=quality>0 ? aa() : texture2D(source,st).rgb;
    if(quality>=2) c*=contact();
    if(quality>0) {
      vec4 halo=texture2D(glow,st);
      c+=halo.rgb*.057+halo.a*sunColor*.018;
    }
    c=max(vec3(0.),c*exposure);
    // Shoulder roll-off retains color in the sky and highlights on the water.
    vec3 film=(c*(2.51*c+.08))/(c*(2.43*c+.59)+.14);
    // Preserve midtone separation across the sky and sunlit foliage.
    film = max(vec3(0.), film*(1.04-.035*film)-.003);
    film=mix(film,vec3(brightness(film)),.025);
    film*=1.-.16*dot(st-.5,st-.5);
    gl_FragColor=vec4(film,1.);
    #include <colorspace_fragment>
  }
`;

export class Display {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.uniforms = {
      fluidDepth:{value:null},rangeZ:{value:new THREE.Vector2()},focal:{value:1},
      source:{value:null}, glow:{value:null}, depthMap:{value:null},
      stepUV:{value:new THREE.Vector2()}, sunScreen:{value:new THREE.Vector2()},
      quality:env.quality, sunColor:env.sunColor, rays:{value:0}, exposure:{value:1},
    };
    const pass = code => new THREE.ShaderMaterial({
      uniforms:this.uniforms, vertexShader, fragmentShader:prelude+code, depthWrite:false, depthTest:false,
    });
    this.copy = pass('void main(){gl_FragColor=texture2D(source,st);}');
    this.extract = pass(bloom);
    this.blur = pass(blur);
    this.output = pass(screen);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2), this.copy);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.sun = new THREE.Vector3();
  }

  draw(material, source, dest, x = 1, y = 1) {
    this.uniforms.source.value = source.texture;
    this.uniforms.stepUV.value.set(x/source.width,y/source.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(dest);
    this.renderer.render(this.scene,this.camera);
  }

  finish(source, depth, a, b, camera, brightness) {
    const u=this.uniforms;
    if(env.quality.value>0) {
      this.sun.copy(env.sunDir.value).add(camera.position).project(camera);
      u.sunScreen.value.set(this.sun.x*.5+.5,this.sun.y*.5+.5);
      u.rays.value = this.sun.z<1 && Math.max(Math.abs(this.sun.x),Math.abs(this.sun.y))<1.02 &&
        !env.submerged.value ? env.sunFade.value : 0;
      u.depthMap.value = depth;
      this.draw(this.extract,source,a);
      this.draw(this.blur,a,b,1.65,0);
      this.draw(this.blur,b,a,0,1.65);
      u.glow.value=a.texture;
    } else u.glow.value=null;
    u.rangeZ.value.set(camera.near,camera.far);
    u.focal.value=camera.projectionMatrix.elements[5]*source.height*.5;
    u.fluidDepth.value=source.depthTexture;
    u.exposure.value=brightness*(env.realm.value ? .89 : 1.18-.46*env.sunFade.value);
    this.draw(this.output,source,null);
  }
}

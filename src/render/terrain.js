import * as THREE from 'three';
import { env, atmosphere, shadowCode } from './environment.js';
import { surfaceDefines, surfaces } from './surfaces.js';
import { waterFragment, waterInputs } from './water.js';

const vertex = /* glsl */ `
  attribute float shade;
  attribute vec2 light;
  attribute vec3 surface;
  uniform float seconds;
  uniform vec2 grid;
  varying vec2 vUv, tile, vLight;
  varying vec3 vWorld, vNormal;
  varying float ao;
  flat varying int materialId;
  flat varying float emission;
  const vec3 faces[7] = vec3[7](vec3(-1,0,0),vec3(1,0,0),vec3(0,-1,0),vec3(0,1,0),
                               vec3(0,0,-1),vec3(0,0,1),vec3(0,1,0));
  void main() {
    vUv = uv;
    tile = clamp((fract(uv*grid)-.02)/.96,0.,1.);
    vLight = light;
    ao = shade;
    materialId = int(surface.x);
    bool outer = surface.y>=7.;
    vNormal = faces[int(surface.y)%7];
    emission = outer ? -1. : surface.z/15.;
    vWorld = (modelMatrix*vec4(position,1.)).xyz;
    bool tree = materialId==T_LEAVES || materialId==T_PINE_NEEDLES;
    bool stem = materialId>=T_REEDS && materialId<=T_DANDELION;
    if(stem && materialId!=T_REEDS) {
      vWorld.y -= .31*tile.y;
    }
    if(tree || stem){
      float phase = seconds*1.62+vWorld.x*0.89+vWorld.z*0.44;
      float wave = sin(phase)+.55*sin(phase*1.7+vWorld.y*0.56);
      vWorld.xz += vec2(1.,0.43)*wave*(tree ? (outer ? .055 : .022) : .105*tile.y*tile.y);
    }
    gl_Position = projectionMatrix*viewMatrix*vec4(vWorld,1.);
  }
`;

const varyings = /* glsl */ `
  varying vec2 vUv, tile, vLight;
  varying vec3 vWorld, vNormal;
  varying float ao;
  flat varying int materialId;
  flat varying float emission;
`;

const textures = /* glsl */ `
  uniform sampler2D map;
  uniform highp sampler2DArray albedo, relief;
  uniform bool detailed;
  bool hasLayer(int i) { return detailed && i>0 && i<=T_DANDELION; }
  bool leaves(int i) { return i==T_LEAVES || i==T_PINE_NEEDLES; }
  vec2 uvFor(int i) {
    vec2 st=tile;
    // Random flips on natural faces break up repetition, preserving the grain direction.
    if(i==T_GRASS_TOP || i==T_DIRT || i==T_STONE || i==T_PEAT || i==T_GRAVEL || leaves(i)) {
      vec3 cell=floor(vWorld-vNormal*0.08);
      if(fract(dot(cell,vec3(.333,.89,.713)))>.5) st.x=1.-st.x;
    }
    if(leaves(i) && emission<0.) st=st*1.47+vec2(.23,.68);
    return st;
  }
  bool clippedLeaf(float alpha) {
    float edge = max(abs(tile.x-.5),abs(tile.y-.5));
    return alpha<.68 || alpha-8.*max(0.,edge-.36)<.33;
  }
`;

const fragment = /* glsl */ `
  ${varyings}
  ${textures}
  ${atmosphere}
  ${shadowCode}
  uniform vec3 fogColor;
  uniform float fogNear, fogFar, skyBrightness;
  void main() {
    if(reflecting && vWorld.y<seaHeight-.005) discard;
    vec3 eye = cameraPosition-vWorld;
    float dist = length(eye);
    vec3 V = eye/max(.001,dist);
    int id = materialId;
    bool foliage = leaves(id);
    bool herb = id>=T_REEDS && id<=T_DANDELION;
    vec2 st = uvFor(id);
    vec3 coord = vec3(st,float(id-1));
    vec4 color;
    vec4 micro = vec4(.5,.5,.86,.5);
    if (hasLayer(id)) {
      color=texture(albedo,coord);
      if(quality>0 && dist<46.) micro=texture(relief,coord);
    } else if(id==T_GRASS_SIDE && detailed) {
      float boundary=.82+.13*(noise(vWorld.xz*7.)-.5)+.065*(noise(vWorld.xz*42.)-.5);
      float cover=smoothstep(boundary-.05,boundary,st.y);
      color=mix(texture(albedo,vec3(st,1.)),texture(albedo,vec3(st,0.)),cover);
      micro=mix(texture(relief,vec3(st,1.)),texture(relief,vec3(st,0.)),cover);
    } else {
      color=texture2D(map,vUv);
    }
    if(emission<0. && (quality==0 || dist<1.75 || dist>55. || clippedLeaf(color.a) || color.g < .062+.056*length(tile-.5))) discard;
    if(color.a<(foliage ? .29 : .37)) discard;
    vec3 base=color.rgb;
    float outside=clamp(vLight.x,0.,1.);
    float variation = noise(vWorld.xz*.31+vWorld.y*.13);
    if (foliage || herb || id==T_GRASS_TOP || id==T_PEAT || id==T_GRASS_SIDE) {
      base*=mix(vec3(.69,.82,.63),vec3(1.22,1.13,.84),variation);
      if(foliage) base *= vec3(1.01,1.29,1.49)*(emission<0. ? 1.21 : .84);
    } else base*=.92+.16*variation;
    if (id==T_COBBLESTONE || id==T_STONE_BRICKS || id==T_PLANKS || id==T_LOG_SIDE) {
      // A narrow bevel on worked blocks catches glancing light.
      vec2 edge = min(st,1.-st);
      vec2 slope = (1.-smoothstep(vec2(0.),vec2(.017),edge))*sign(st-.5);
      micro.xy += slope*.24;
      base *= 1.-.16*max(abs(slope.x),abs(slope.y));
    }
    vec3 N=vNormal;
    vec3 U=abs(N.x)>.5 ? vec3(0,0,1) : vec3(1,0,0);
    vec3 B=abs(N.y)>.5 ? vec3(0,0,1) : vec3(0,1,0);
    vec2 slope=(micro.xy*2.-1.)*(1.-smoothstep(15.,43.,dist));
    if(abs(st.x-tile.x)>.0001) slope.x=-slope.x;
    vec3 n=normalize(N+U*slope.x+B*slope.y);
    float rough = micro.b;
    float wet=wetness*outside*smoothstep(.38,1.,N.y);
    if (realm==0 && vWorld.y>seaHeight-5. && vWorld.y<seaHeight+.7 && id!=T_SNOW) {
      float line=seaHeight+.24+noise(vWorld.xz*3.)*.22;
      wet=max(wet,1.-smoothstep(line-.28,line,vWorld.y));
      if (detailed && (id==T_COBBLESTONE || id==T_STONE_BRICKS || id==T_PEAT)) {
        float moss = wet*smoothstep(.34,.66,noise(vWorld.xz*2.0+vec2(vWorld.y*.78)));
        base=mix(base,texture(albedo,vec3(tile,10.)).rgb,moss*.72);
      }
    }
    base*=1.-wet*.24;
    rough=mix(rough,.24,wet*.82);
    vec3 light=vec3(0.024,0.029,0.042);
    vec3 spec=vec3(0);
    float occ=ao*ao*.66+ao*.34;
    float block=pow(max(vLight.y,0.),2.5);
    light+=vec3(2.34,1.15,.42)*block*(1.+.045*sin(seconds*8.+vWorld.y));
    if(realm==0) {
      float sky=pow(outside,1.65);
      vec3 ambient=skyLight*(.56+.44*n.y)+vec3(.19,.145,.085)*sunFade*(1.-N.y);
      light+=ambient*sky;
      if(id==T_PLANKS || id==T_LOG_SIDE || id==T_STONE_BRICKS || id==T_COBBLESTONE) {
        light+=vec3(.23,.145,.064)*outside*sunFade*max(0.,dot(n,normalize(vec3(-.52,.78,.86))));
      }
      vec3 L=sunDir;
      float facing=dot(n,L);
      float incidence=max(facing,0.);
      if (foliage || herb) incidence=.29+.59*abs(facing);
      float clear=visibility(vWorld,N)*smoothstep(.25,.94,outside);
      float sun=clear*(1.-.28*smoothstep(.54,.8,noise(vWorld.xz*.016+seconds*.002)));
      vec3 direct=sunColor*sun;
      light+=direct*incidence;
      if(foliage || herb) light+=direct*vec3(.42,.54,.16)*pow(max(dot(-V,L),.0),3.);
      // GGX distribution with Schlick Fresnel and Smith masking.
      vec3 H=normalize(V+L);
      float nh=max(dot(n,H),0.);
      float nv=max(dot(n,V),.001);
      float a2=sq(sq(rough));
      float D=a2/(3.14159*sq(nh*nh*(a2-1.)+1.));
      float F=.037+.963*pow(1.-clamp(dot(V,H),0.,1.),5.);
      float k=sq(rough+1.)*.125;
      float G=1./(mix(nv,1.,k)*mix(incidence,1.,k));
      spec=direct*min(1.5,D*F*G*.25)*incidence;
      spec+=skyLight*wet*sky*(.025+.26*pow(1.-nv,4.));
      if(submerged) {
        light*=vec3(.38,.86,1.);
        float stripe=volume(vec3(vWorld.xz*2.+vWorld.y*.2,seconds*.55));
        light+=vec3(.31,.72,.77)*sky*sunFade*smoothstep(.44,.5,stripe)*(1.-smoothstep(.5,.56,stripe));
      }
    } else {
      vec3 tint=realm==1 ? vec3(1.0,.35,.20) : vec3(.58,.46,1.);
      light+=tint*(.39+outside*skyBrightness)*(.78+.22*n.y);
    }
    // Light carried in hand is visual only. It never changes spawning, crop growth or saves.
    if(heldLight>0. && !reflecting && dist<8.) {
      float darkness=1.-sunFade*outside;
      float beam=(.22+.78*max(0.,dot(n,V)))*(1.-smoothstep(3.,8.,dist));
      light+=vec3(1.,.56,.21)*heldLight*beam*darkness*(1.+.037*sin(seconds*13.))/(1.+dist*dist*.52);
    }
    vec3 result=(base*light+spec)*occ;
    if(emission>0.) {
      float bright=id==T_SURVEY_BEACON ? smoothstep(.20,.48,base.g) : smoothstep(.13,.55,max(base.r,base.b));
      result+=base*emission*(.25+bright*3.3);
      if(id==T_SURVEY_BEACON) result*=vec3(.18,1.,.86);
    }
    gl_FragColor=vec4(aerial(result,-V,dist,fogNear,fogFar,fogColor,outside),1.);
  }
`;

function uniforms(atlas) {
  return {
    ...env, ...surfaces,
    map:{value:atlas.texture}, grid:{value:new THREE.Vector2(atlas.cols,atlas.rows)},
    skyBrightness:{value:1}, fogColor:{value:new THREE.Color()}, fogNear:{value:50}, fogFar:{value:100},
  };
}

export function terrainMaterial(atlas, kind) {
  const fluid = kind === 'fluid';
  return new THREE.ShaderMaterial({
    defines: surfaceDefines,
    uniforms: { ...uniforms(atlas), ...(fluid ? waterInputs : {}) },
    vertexShader: vertex,
    fragmentShader: fluid ? varyings + waterFragment : fragment,
    side: kind === 'solid' ? THREE.FrontSide : THREE.DoubleSide,
  });
}

// A single cutout depth pass handles foliage, structures and moving entities.
// Meshes without voxel attributes are opaque (including animals and boats).
export function casterMaterial(atlas) {
  const mat = new THREE.ShaderMaterial({
    defines: surfaceDefines,
    uniforms: uniforms(atlas),
    vertexShader: vertex,
    fragmentShader: varyings + textures + /* glsl */ `
      void main(){
        int i=materialId;
        if (hasLayer(i) && (leaves(i) || i>=T_REEDS)) {
          vec4 texel=texture(albedo,vec3(uvFor(i),float(i-1)));
          if(texel.a<.35 || (emission<0. && (clippedLeaf(texel.a) || texel.g<.09))) discard;
        } else if (!hasLayer(i) && texture2D(map,vUv).a<.37) discard;
        gl_FragColor=vec4(1.);
      }
    `,
    side: THREE.DoubleSide,
    colorWrite:false,
  });
  mat.defaultAttributeValues.surface = [1,3,0];
  mat.defaultAttributeValues.light = [1,0];
  mat.defaultAttributeValues.shade = [1];
  return mat;
}

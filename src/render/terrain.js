import * as THREE from 'three';
import { env, atmosphere, shadowCode } from './environment.js';
import { surfaceDefines, surfaces } from './surfaces.js';
import { waterFragment, waterInputs } from './water.js';
import { geology } from './geology.js';
import { iceUniforms, iceShader } from './ice.js';

const vertex = /* glsl */ `
  attribute float shade;
  attribute vec2 light;
  attribute vec3 surface;
  uniform float seconds;
  uniform vec3 observer;
  uniform bool woodlandReady;
  uniform int quality;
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
    bool needleSpray=materialId==T_PINE_NEEDLES && surface.y==6.;
    bool detailPlant=(materialId>=T_TWIG && materialId<=T_GRASS_BLADE) || needleSpray;
    if(detailPlant) {
      emission=needleSpray ? -2. : 0.;
      float d=distance(observer,vWorld);
      float reach=(materialId==T_TWIG || needleSpray)?72.:48.;
      if(!woodlandReady || quality<3) {
        gl_Position=vec4(2.,2.,2.,1.);
        return;
      }
      vWorld.y-=smoothstep(reach*.73,reach,d)*tile.y*surface.z*.01;
    }
    bool tree = materialId==T_LEAVES || materialId==T_PINE_NEEDLES || materialId==T_TWIG;
    bool stem = materialId>=T_REEDS && materialId<=T_GRASS_BLADE;
    if(stem && !detailPlant && materialId!=T_REEDS) {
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
  uniform bool detailed, woodlandReady, mineralsReady;
  bool hasLayer(int i) {
    return (detailed && i>0 && i<=T_DANDELION) || (woodlandReady && i>=T_TWIG && i<=T_BANK) ||
      (mineralsReady && i>=T_COAL_ORE && i<=T_CRAFTING_SIDE);
  }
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
  bool clippedSpray(vec4 texel) {
    vec2 p=abs(tile-.5);
    float contour=dot(p,p)*.94+max(p.x,p.y)*.38;
    return texel.a<.51 || contour>.41 || texel.g<.026+.13*contour;
  }
`;

const fragment = /* glsl */ `
  ${varyings}
  ${textures}
  ${atmosphere}
  ${shadowCode}
  ${geology}
  ${iceShader}
  uniform vec3 fogColor, observer;
  uniform float fogNear, fogFar, skyBrightness;
  void main() {
    if(reflecting && vWorld.y<seaHeight-.005) discard;
    vec3 eye = cameraPosition-vWorld;
    float dist = length(eye);
    vec3 V = eye/max(.001,dist);
    int id = materialId;
    bool foliage = leaves(id) || id==T_TWIG;
    if(emission< -1.5 && (dist<1.42 || dist>72.)) discard;
    if(id>=T_TWIG && id<=T_GRASS_BLADE) {
      float range=distance(vWorld,observer);
      if(range>(id==T_TWIG?72.:48.) || range<(id==T_TWIG?.92:.38)) discard;
    }
    bool herb = (id>=T_REEDS && id<=T_DANDELION) || id==T_FERN || id==T_GRASS_BLADE;
    vec2 st = uvFor(id);
    vec3 N=vNormal;
    vec3 U=abs(N.x)>.5 ? vec3(0,0,1) : vec3(1,0,0);
    vec3 B=abs(N.y)>.5 ? vec3(0,0,1) : vec3(0,1,0);
    if(id==T_GLACIER || id==T_LAKE_ICE || id==T_FROST_LAMP){
      bool lake=id==T_LAKE_ICE && N.y>.9 && abs(vWorld.y-63.)<.01;
      if(lake && reflecting)discard;
      vec3 ice=crystal(vWorld,N,V,dist,U,B,lake);
      if(id==T_FROST_LAMP){
        float bevel=max(abs(tile.x-.5),abs(tile.y-.5));
        float core=1.-smoothstep(.27,.445,bevel);
        ice=mix(ice*.38,vec3(4.6,1.67,.32)*(1.+.065*sin(2.*seconds)),core);
      }
      gl_FragColor=vec4(aerial(ice,-V,dist,fogNear,fogFar,fogColor,vLight.x),1.);
      return;
    }
    vec2 orientation=vec2(st.x==tile.x ? 1. : -1.,1.);
    int slot=id;
    bool bank = (id==T_GRASS_SIDE || id==T_PEAT) && abs(N.y)<.5;
    bool stone = id==T_COBBLESTONE || id==T_STONE_BRICKS;
    bool wood = id==T_PLANKS || id==T_LOG_SIDE || id==T_TIMBER;
    bool improved = woodlandReady && quality>=2;
    vec3 cell=floor(vWorld-N*.03);
    float seed=fract(dot(cell,vec3(.3771,.214,.731)));
    if(improved) {
      if (id==T_LOG_SIDE) slot=T_OAK_RIDGE;
      if (id==T_PLANKS) slot=T_TIMBER;
      if (id==T_COBBLESTONE) slot=T_FIELDSTONE;
      if (bank) slot=T_BANK;
      if(id==T_GRAVEL || ((id==T_STONE || id==T_DIRT || id==T_SAND || id==T_PEAT) &&
         N.y>.5 && vWorld.y<seaHeight-.2 && vWorld.y>seaHeight-12. && realm==0)) slot=T_RIVERBED;
      if (slot==T_BANK || slot==T_OAK_RIDGE || slot==T_TIMBER || slot==T_FIELDSTONE) {
        if (seed>.5) {st.x=1.-st.x; orientation.x*=-1.;}
        if (slot==T_FIELDSTONE && fract(seed*7.1)>.5) {st.y=1.-st.y; orientation.y=-1.;}
        if (slot==T_BANK) {
          st.x += seed*.52;
          st.y += .115*sin(seed*11.)*sin(st.y*3.14);
        }
      }
      if (slot==T_TIMBER && seed>.29 && seed<.58) slot=T_PLANKS;
    }
    if(mineralsReady && id==T_FURNACE_FRONT_LIT) slot=T_FURNACE_FRONT;
    if(detailed && id==T_FURNACE_SIDE) slot=T_STONE_BRICKS;
    bool natural=slot==T_STONE || slot==T_DIRT || slot==T_END_STONE || slot==T_NETHERRACK ||
      slot==T_SNOW || slot==T_SAND || slot==T_SOUL_SAND || slot==T_TERRACOTTA || slot==T_RIVERBED;
    if (natural) {
      vec2 plane=vec2(dot(vWorld,U),dot(vWorld,B));
      float frequency=slot==T_RIVERBED?.86:slot==T_TERRACOTTA?.41:.57;
      st=plane*frequency+sin(plane.yx*1.24)*.039;
      orientation=vec2(1.);
    }
    vec3 coord = vec3(st,float(slot-1));
    vec4 color;
    vec4 micro = vec4(.5,.5,.86,.5);
    if (natural && hasLayer(slot) && quality==3 && !reflecting) {
      vec2 look=vec2(dot(V,U),dot(V,B))/max(.48,dot(V,N));
      outcrop(coord,dist,look,color,micro);
    } else if (hasLayer(slot)) {
      if (improved && quality==3 && dist<20. && !reflecting && (stone || wood || bank)) {
        // Shallow relief in the tangent plane with a gradual fade at block edges.
        vec2 eyeSlope=vec2(dot(V,U),dot(V,B))*orientation;
        vec2 edge=min(tile,1.-tile);
        float lod=clamp(log2(dist*.35),.0,3.);
        float scale=(stone ? .068 : (slot==T_TIMBER || slot==T_PLANKS) ? .017 : .042);
        vec2 delta=eyeSlope*scale*smoothstep(.0,.09,min(edge.x,edge.y))*(1.-smoothstep(11.,20.,dist))/max(.43,dot(V,N));
        for(int i=0; i<3; ++i){
          float height=textureLod(relief,coord,lod).w;
          coord.xy=st+delta*(height-.44);
        }
      }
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
    if(emission==-1. && (quality==0 || dist<1.75 || dist>55. || clippedLeaf(color.a) || color.g < .062+.056*length(tile-.5))) discard;
    if(emission==-2. && clippedSpray(color)) discard;
    if ((foliage || herb || !hasLayer(slot)) && color.a<(foliage ? .29 : .37)) discard;
    vec3 base=color.rgb;
    float outside=clamp(vLight.x,0.,1.);
    float variation = noise(vWorld.xz*.31+vWorld.y*.13);
    if (foliage || herb || id==T_GRASS_TOP || id==T_PEAT || id==T_GRASS_SIDE) {
      base*=mix(vec3(.69,.82,.63),vec3(1.22,1.13,.84),variation);
      if(foliage) base *= vec3(.68,.87,.995)*(emission<0. ? .86 : .56);
      if(id==T_TWIG) base*=vec3(.99,.64,.82)*(.55+1.05*tile.y);
      if(id==T_FERN || id==T_GRASS_BLADE) base*=vec3(.76,.82,.77)*(.49+.78*tile.y);
      if(bank && improved) base*=.63;
    } else base*=.92+.16*variation;
    if (improved && id==T_PINE_NEEDLES) {
      float frost=noise(vWorld.xz*3.3+vWorld.y)*.55+noise(vWorld.xz*9.1)*.18+
        max(.0,N.y)*.235+storm*.08;
      vec3 snow=mix(vec3(.39,.51,.66),vec3(.87,.91,.95),clamp(color.g*3.,0.,1.));
      base=mix(base*vec3(.65,.95,.82),snow,smoothstep(.53,.84,frost)*.91);
    }
    if (improved && slot==T_OAK_RIDGE) base*=vec3(.77,.62,.48);
    if (improved && slot==T_FIELDSTONE) base*=vec3(.78,.8,.78)*(.61+.48*seed);
    if (slot==T_TIMBER || id==T_PLANKS) base*=vec3(.84,.9,.91);
    if (id==T_TERRACOTTA || id==T_NETHERRACK) base*=.76+.29*noise(vWorld.xz*.55+vWorld.y);
    if (id==T_NETHERRACK) {
      float basalt=smoothstep(.29,.72,variation+.23*noise(vWorld.xz*.11+vWorld.y*.41));
      base*=mix(vec3(.69,.86,.87),vec3(.12,.44,.59),basalt);
    }
    if (id==T_END_STONE) {
      float layers=noise(vWorld.xz*.187+vWorld.y*.15);
      float dust=smoothstep(.24,.78,layers*.75+variation*.25);
      base*=mix(vec3(.31,.35,.67),vec3(.92,1.02,1.19),dust);
    }
    if (quality>=2 && (slot==T_STONE || slot==T_TERRACOTTA)) {
      float strata=vWorld.y*.83+noise(vWorld.xz*.19)*.51+noise(vWorld.xz*.59)*.13;
      float bands=noise(vec2(strata*3.7,strata*.12));
      base*=mix(vec3(.67,.71,.82),vec3(1.2,1.09,.93),bands);
    }
    if (wood || stone || id==T_CHEST_FRONT || id==T_WOOL_WHITE) {
      // A narrow bevel on worked blocks catches glancing light.
      vec2 edge = min(st,1.-st);
      vec2 slope = (1.-smoothstep(vec2(0.),vec2(.017),edge))*sign(st-.5);
      micro.xy += slope*.24;
      base *= 1.-.16*max(abs(slope.x),abs(slope.y));
    }
    vec2 slope=(micro.xy*2.-1.)*(1.-smoothstep(15.,43.,dist));
    slope*=orientation;
    vec3 n=normalize(N+U*slope.x+B*slope.y);
    float rough = micro.b;
    bool mineral=(id>=T_COAL_ORE && id<=T_OBSIDIAN) || id==T_PURPUR_BLOCK;
    if(mineral) rough=.34;
    if(id==T_SNOW) base=mix(base,vec3(.75,.78,.82),.42)*.83;
    float wet=wetness*outside*smoothstep(.38,1.,N.y);
    if(quality>=2 && wet>.09 && !(herb || foliage)){
      float puddle=smoothstep(.41,.69,noise(vWorld.xz*1.38)+.17*noise(vWorld.xz*5.));
      wet*=.42+.7*puddle;
    }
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
    float occ=ao*ao*.76+ao*.24;
    float block=pow(max(vLight.y,0.),2.5);
    light+=vec3(2.34,1.15,.42)*block*(1.+.045*sin(seconds*8.+vWorld.y));
    if(realm==0) {
      float sky=pow(outside,1.85);
      vec3 ambient=skyLight*(.56+.44*n.y)+vec3(.19,.145,.085)*sunFade*(1.-N.y);
      light+=ambient*sky;
      // Broad moonlit key, attenuated under cover. Keep caves independent of the sky.
      float lunar=max(dot(n,-sunDir),.0);
      light+=vec3(.095,.141,.213)*lunar*(1.-sunFade)*sky*(1.-.78*storm);
      if (improved && (wood || stone || id==T_CHEST_FRONT || id==T_WOOL_WHITE || bank || foliage || herb)) {
        // Diffuse sky and warm ground bounce enter from the open side of overhangs.
        vec3 bounce=normalize(vec3(.55,.53,.87));
        float rake=max(dot(n,bounce),0.);
        vec2 projected=vWorld.xz-vWorld.y*vec2(.76,.79);
        float gaps=noise(projected*.81)+.42*noise(projected*3.5+seconds*.009)+.32*noise(projected*16.);
        // Broad openings in the canopy, broken up by smaller animated leaf shadows.
        vec2 cut=projected*vec2(.84,.68)+seconds*.003;
        cut+=.072*vec2(sin(cut.y*4.+seconds*.21),sin(cut.x*3.8+seconds*.12));
        float leafMask=texture(albedo,vec3(cut,float(T_TWIG-1))).a;
        float pool=smoothstep(.63,.91,gaps-.33*leafMask);
        float rim=pow(max(0.,dot(n,normalize(vec3(-.24,.61,.76)))),3.);
        float opening=smoothstep(.16,.9,outside);
        float fill=(.15+1.08*pool)*(.68*rake+.48*rim);
        fill*=1.-storm*.83;
        if(wood || stone || id==T_WOOL_WHITE) {
          light*=1.-(.26-.26*pool)*opening*sunFade;
          fill+=max(0.,n.y)*pool*.96;
        }
        light+=sunFade*(.08+.92*opening)*vec3(1.28,.85,.40)*fill;
        if(foliage || herb) light+=skyLight*.37+sunFade*vec3(.27,.19,.062)*pool;
        if (bank) light+=skyLight*.26*outside;
        if (id==T_CHEST_FRONT) light+=skyLight*.57;
      } else if(wood || stone) {
        light+=vec3(.23,.145,.064)*outside*sunFade*max(0.,dot(n,normalize(vec3(-.52,.78,.86))));
      }
      vec3 L=sunDir;
      float facing=dot(n,L);
      float incidence=max(facing,0.);
      if (foliage || herb) incidence=.29+.59*abs(facing);
      float clear=visibility(vWorld,N)*smoothstep(.25,.94,outside);
      if (id==T_TWIG || herb) {
        float glow=smoothstep(.28,.8,noise(vWorld.xz*.66+vWorld.y*.48));
        clear=max(clear,.135*glow*outside);
      }
      float sun=clear*(1.-.28*smoothstep(.54,.8,noise(vWorld.xz*.016+seconds*.002)));
      vec3 direct=sunColor*sun;
      light+=direct*incidence;
      if(improved && N.y>.9 && (wood || id==T_GRASS_TOP || id==T_PEAT)) {
        light+=direct*vec3(.34,.28,.16)*dusk;
      }
      if(foliage || herb) light+=direct*vec3(.39,.55,.16)*pow(max(dot(-V,L),.0),3.);
      if(id==T_TWIG) light+=direct*.33*pow(max(0.,tile.y),2.);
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
      spec+=skyLight*wet*sky*(.024+.27*pow(1.-nv,4.));
      if(wet>.1 && wetness>.14 && !submerged) {
        vec3 bounced=reflect(-V,n);
        spec+=airColor(bounced)*wet*wet*sky*(.017+.21*pow(1.-nv,3.));
      }
      if(submerged) {
        float depth=max(0.,seaHeight-vWorld.y);
        light*=vec3(.45,.88,1.)*exp(-depth*vec3(.115,.053,.032));
        if(quality>=2 && dist<24. && sunFade>.01){
          float stripe=caustics(vWorld)*(1.-smoothstep(11.,24.,dist));
          light+=vec3(1.68,2.71,2.39)*stripe*outside*sunFade*(.24+.76*sun);
        }
      }
    } else {
      // Cave glow and cool raking light keep the relief legible away from lamps.
      vec3 key=normalize(vec3(-.51,.62,.76));
      float rake=max(.0,dot(key,n));
      float vein=noise(vWorld.xz*.19+vWorld.y*.1);
      if (realm==1) {
        vec3 ember=vec3(.98,.30,.131);
        float lavaGlow=1.-smoothstep(30.,58.,vWorld.y);
        light+=vec3(.089,.094,.145)+ember*(.12+rake*.57)*(.35+vein*.66);
        light+=ember*(1.2-N.y)*lavaGlow*(.53+.18*sin(seconds*.62+vein*8.));
        spec+=vec3(.12,.036,.009)*lavaGlow*pow(max(0.,dot(n,normalize(V+key))),8.);
      } else {
        light+=vec3(.152,.157,.34)*(.65+.35*n.y)+vec3(.59,.61,1.09)*rake*(.62+.64*vein);
        light+=vec3(.033,.18,.21)*max(0.,dot(n,normalize(vec3(.68,.21,-.61))))*vein;
        spec+=vec3(.28,.21,.46)*pow(max(0.,dot(n,normalize(V+key))),mineral?16.:37.);
      }
    }
    // Light carried in hand is visual only. It never changes spawning, crop growth or saves.
    if(heldLight>0. && !reflecting && dist<8.) {
      float darkness=1.-sunFade*outside;
      vec3 toLamp=eye+vec3(.34,-.28,.18);
      float beam=(.17+.83*max(0.,dot(n,normalize(toLamp))))*(1.-smoothstep(4.,8.,dist));
      float power=heldLight*darkness*(1.+.037*sin(seconds*13.))/(1.+dist*dist*.32);
      light+=vec3(1.,.56,.21)*beam*power;
      if(mineral || natural) {
        float sheen=pow(max(0.,dot(n,normalize(V+normalize(toLamp)))),14.);
        spec+=vec3(.16,.089,.042)*sheen*power*(mineral?1.6:.46);
      }
    }
    if(realm==0 && outside<.82) {
      float cover=1.-smoothstep(.03,.82,outside);
      vec3 incident=normalize(vec3(.48,.38,.81));
      float rake=max(dot(n,incident),.0);
      light+=cover*vec3(.062,.093,.147)*(.56+1.58*rake);
      if(mineral || stone) spec+=cover*vec3(.1,.14,.20)*(.18+block)*pow(max(0.,dot(n,V)),7.);
    }
    vec3 result=(base*light+spec)*occ;
    if(id==T_FURNACE_FRONT_LIT && mineralsReady){
      vec2 aperture=(tile-vec2(.5,.42))*vec2(1.4,1.85);
      float heat=1.-smoothstep(.33,.43,length(aperture));
      result+=vec3(2.6,.57,.032)*heat*volume(vec3(tile*11.,seconds*2.1));
    }
    if (id==T_SURVEY_BEACON && detailed && quality>=2){
      // Keep the marker silhouette readable while closing the pixelated seams.
      vec2 xy=tile-.5;
      float edge=max(abs(xy.x),abs(xy.y));
      float pane=1.-smoothstep(.32,.37,edge);
      float gem=1.-smoothstep(.205,.238,abs(xy.x)+abs(xy.y));
      vec3 iron=texture(albedo,vec3(st,2.)).rgb*vec3(.21,.34,.32);
      vec3 glass=vec3(.005,.24,.24)*(.48+1.3*abs(xy.y))+
        vec3(.08,.68,.58)*smoothstep(.20,.32,edge);
      result=iron*light+pane*(glass+gem*vec3(.48,2.9,2.58)*(1.+.095*sin(2.1*seconds)));
    } else if(emission>0.) {
      float bright=id==T_SURVEY_BEACON ? smoothstep(.20,.48,base.g) : smoothstep(.13,.55,max(base.r,base.b));
      result+=base*emission*(.25+bright*3.3);
      if(id==T_SURVEY_BEACON) result*=vec3(.18,1.,.86);
    }
    gl_FragColor=vec4(aerial(result,-V,dist,fogNear,fogFar,fogColor,outside),1.);
  }
`;

function uniforms(atlas) {
  return {
    ...env, ...surfaces, ...iceUniforms,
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
      uniform vec3 observer;
      void main(){
        int i=materialId;
        if(i>=T_TWIG && i<=T_GRASS_BLADE && distance(observer,vWorld)>(i==T_TWIG?72.:48.)) discard;
        if (hasLayer(i) && (leaves(i) || (i>=T_REEDS && i<=T_GRASS_BLADE))) {
          vec4 texel=texture(albedo,vec3(uvFor(i),float(i-1)));
          if(texel.a<.35 || (emission==-1. && (clippedLeaf(texel.a) || texel.g<.09)) ||
            (emission==-2. && clippedSpray(texel))) discard;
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

import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import { SEA_LEVEL } from '../world/chunk.js';

function noiseMap() {
  const r = mulberry32(43);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i++) data[i] = r() * 256;
  // G stores the next slice of R, so one bilinear fetch yields 8 corners of 3D noise.
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    data[4 * (256 * y + x) + 1] = data[4 * (256 * ((y + 17) & 255) + ((x + 37) & 255))];
  }
  const tex = new THREE.DataTexture(data, 256, 256);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export const env = {
  noiseMap: { value: noiseMap() },
  observer: { value: new THREE.Vector3() },
  sunDir: { value: new THREE.Vector3() },
  sunColor: { value: new THREE.Color() },
  skyLight: { value: new THREE.Color() },
  horizon: { value: new THREE.Color() },
  zenith: { value: new THREE.Color() },
  sunFade: { value: 1 },
  heldLight: { value: 0 },
  dusk: { value: 0 },
  storm: { value: 0 },
  wetness: { value: 0 },
  seconds: { value: 0 },
  realm: { value: 0 },
  submerged: { value: false },
  reflecting: { value: false },
  quality: { value: 2 },
  shadowVP: { value: new THREE.Matrix4() },
  shadowSize: { value: 0 },
  sunDepth: { value: null },
  seaHeight: { value: SEA_LEVEL + 0.875 },
};
const smooth = THREE.MathUtils.smoothstep;
const grey = new THREE.Color();
const from = new THREE.Color();
function blend(key, a, b, t, sunset, orange) {
  const color = env[key].value;
  color.setRGB(...a).lerp(from.setRGB(...b), t).lerp(from.setRGB(...sunset), orange);
}

// Radiance is linear until the display pass. Daylight used by gameplay stays independent.
export function updateEnvironment(game, dt, underwater) {
  env.observer.value.copy(game.camera.position);
  const day = game.daynight, time = day.time;
  const angle = (time - 0.25) * Math.PI * 2;
  const elevation=Math.sin(angle);
  const lowSun=1.-smooth(Math.abs(elevation),.36,.78);
  const dir = env.sunDir.value.set(Math.cos(angle), elevation*(.72-lowSun*.435),
    -elevation * 0.70 - 0.08).normalize();
  const h = dir.y;
  const dayMix = smooth(h, -0.14, 0.42);
  const sunset = (1 - smooth(h, 0.04, 0.55)) * smooth(h, -0.21, 0.02);
  const low = smooth(h, -0.065, 0.083);
  const realm = game.world.name === 'nether' ? 1 : game.world.name === 'end' ? 2 : 0;
  env.realm.value = realm;
  env.submerged.value = underwater;
  env.seconds.value += dt;
  const item = game.inventory?.selectedStack?.key;
  const intensity = item === 'torch' ? 2.8 : item === 'survey_lantern' ? 4 : 0;
  env.heldLight.value = underwater ? 0 : intensity;
  const weather = game.frontierSky?.kind;
  const target = weather === 'rain' ? 0.76 : weather === 'snow' ? 0.68 : weather === 'fog' ? 0.71 : 0;
  const fade = 1 - Math.exp(-dt * 1.1);
  env.storm.value = realm ? 0 : THREE.MathUtils.lerp(env.storm.value, target, fade);
  env.wetness.value = realm ? 0 : THREE.MathUtils.lerp(env.wetness.value, weather === 'rain' ? 1 : 0, fade * 0.38);
  const cloud = env.storm.value;
  env.sunFade.value = realm ? 0 : low * (1 - cloud);
  env.dusk.value = sunset * (1 - cloud);
  blend('horizon', [0.052,0.102,0.211], [0.51,0.81,1.23], dayMix, [1.19,.65,.369], sunset * 0.76);
  blend('zenith', [0.004,0.010,0.036], [0.014,0.161,0.55], dayMix, [0.009,0.065,0.211], sunset * 0.65);
  blend('skyLight', [0.095,0.155,0.295], [0.37,0.53,0.77], dayMix, [0.34,0.39,0.51], sunset * 0.94);
  blend('sunColor', [0,0,0], [2.25,2.03,1.68], low, [4.6,2.32,0.74], sunset * low);
  env.sunColor.value.multiplyScalar(1 - cloud * 0.99);
  for (const key of ['zenith','horizon','skyLight']) {
    const c = env[key].value;
    const lum = (c.r + c.g + c.b) * 0.25;
    c.lerp(grey.setRGB(lum * .74, lum * .86, lum * .97), cloud);
    if (key==='horizon') c.multiplyScalar(1.-cloud*.56);
    if (key==='zenith') c.multiplyScalar(1.-cloud*.34);
  }
  if (!realm) {
    day.sun.position.copy(dir);
    day.sun.intensity = low * (1 - cloud) * 4.2;
    day.sun.color.setRGB(1, 0.93 - sunset * 0.39, 0.82 - sunset * 0.56);
    day.ambient.intensity = 2.3;
    day.ambient.color.copy(env.skyLight.value);
    if (!underwater) {
      game.scene.fog.color.copy(env.horizon.value);
      game.world.setFog(game.scene.fog.near, game.scene.fog.far, game.scene.fog.color);
    }
  }
}

export const atmosphere = /* glsl */ `
  uniform vec3 sunDir, sunColor, skyLight, horizon, zenith;
  uniform float sunFade, dusk, storm, seconds, seaHeight, wetness, heldLight;
  uniform int realm, quality;
  uniform bool submerged, reflecting;
  uniform sampler2D noiseMap;
  float sq(float a) { return a*a; }
  float noise(vec2 p) {
    vec2 f = fract(p);
    return texture2D(noiseMap, (floor(p) + f*f*(3.0-2.0*f) + 0.5) / 256.0).r;
  }
  float volume(vec3 p) {
    vec3 f = fract(p);
    f = f*f*(3.0-2.0*f);
    vec2 uv = floor(p.xy) + vec2(37.,17.)*floor(p.z) + f.xy;
    vec2 pair=textureLod(noiseMap,(uv+0.5)/256.0,0.).rg;
    return mix(pair.r,pair.g,f.z);
  }
  vec3 airColor(vec3 ray) {
    float toward = max(dot(ray,sunDir),0.);
    float up = clamp(ray.y,0.,1.);
    vec3 sky = mix(zenith,horizon,exp(-9.8*up));
    vec3 mid = vec3(.033,.159,.411)*sunFade;
    sky += mid*(1.-storm)*smoothstep(.032,.24,up)*(1.-smoothstep(.22,.66,up));
    sky += vec3(1.0,0.49,0.16)*dusk*pow(toward,21.)*exp(-9.2*up)*1.64;
    sky += sunColor*0.008*pow(toward,48.);
    return sky;
  }
  vec3 openSea(vec3 rd) {
    float path=pow(max(0.,dot(normalize(vec3(rd.x,-rd.y,rd.z)),sunDir)),505.);
    float overcast=storm*(.68-.46*smoothstep(.0,.42,-rd.y));
    return mix(vec3(.06,.21,.33)*skyLight,airColor(rd),.26+overcast)+sunColor*path*.27;
  }
  vec3 aerial(vec3 c, vec3 ray, float distanceToEye, float nearFog, float farFog, vec3 fog, float outside) {
    if (realm!=0 || submerged) {
      float amount = smoothstep(nearFog,farFog,distanceToEye);
      return mix(c,fog,amount);
    }
    float d = distanceToEye/max(1.,farFog);
    float haze = 1.-exp(-d*(0.068+.54*storm)*outside);
    vec3 air = airColor(ray);
    vec3 result = mix(c, air, haze);
    float farFade=smoothstep(.64,.98,d);
    if (quality>0) {
      float cloud=smoothstep(.34,.89,storm);
      vec3 distant=mix(vec3(.096,.169,.215)*skyLight,air,.088);
      air=mix(distant,air,cloud);
      farFade*=mix(.82,.91,cloud)*outside;
    }
    if(quality==0 && ray.y<0. && cameraPosition.y>seaHeight) {
      air=mix(air,openSea(ray),smoothstep(0.,.008,-ray.y));
    }
    return mix(result,air,farFade);
  }
`;

export const shadowCode = /* glsl */ `
  uniform highp sampler2DShadow sunDepth;
  uniform mat4 shadowVP;
  uniform float shadowSize;
  float visibility(vec3 p, vec3 n) {
    if (shadowSize < 1.) return 1.;
    vec3 st = (shadowVP*vec4(p+n*(0.008+85./shadowSize),1.)).xyz*0.5+0.5;
    float border = max(max(abs(st.x-0.5), abs(st.y-0.5)),abs(st.z-0.5));
    if(border>0.5) return 1.;
    st.z -= 0.00010;
    float v = texture(sunDepth,st);
    vec2 d = vec2(1.22,0.48)/shadowSize;
    v += texture(sunDepth, vec3(st.xy+d,st.z)) + texture(sunDepth, vec3(st.xy-d,st.z));
    d = vec2(-d.y,d.x);
    v += texture(sunDepth, vec3(st.xy+d,st.z)) + texture(sunDepth, vec3(st.xy-d,st.z));
    return mix(v*0.2,1.,smoothstep(0.40,0.495,border));
  }
`;

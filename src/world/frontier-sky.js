import * as THREE from 'three';
import { mulberry32, SimplexNoise } from '../noise.js';

const DROPS = 360;
const wrap = (value, size) => ((value % size) + size) % size;

export function weatherKind(biome, moisture, phase) {
  if (biome === 'glacier') return moisture>.44 ? 'snow' : 'clear';
  if (biome === 'taiga' || biome === 'summit') return moisture > 0.07 ? 'snow' : 'clear';
  const humid = ['marsh', 'river', 'shore', 'ocean'].includes(biome);
  const dry = biome === 'dunes' || biome === 'badlands';
  const rain = biome === 'marsh' ? 0.14 : dry ? 0.69 : 0.3;
  if (moisture > rain) return 'rain';
  if (humid && (phase < 0.36 || phase > 0.72) && moisture > -0.25) return 'fog';
  return 'clear';
}

export class FrontierSky {
  constructor(scene, seed) {
    this.seed = seed;
    this.clock = 0;
    this.kind = 'clear';
    const rand = mulberry32(seed ^ 725761);
    this.storm = new SimplexNoise(seed ^ 94751);
    this.particles = Array.from({ length: DROPS }, () => [rand() * 24, rand() * 15, rand() * 24]);
    const weatherGeometry = (corners) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * corners * 3), 3));
      return g;
    };
    this.rain = new THREE.LineSegments(weatherGeometry(2), new THREE.LineBasicMaterial({
      color: 0xabd4e8, transparent: true, opacity: 0.29, depthWrite: false, fog: false,
    }));
    this.snow = new THREE.Points(weatherGeometry(1), new THREE.PointsMaterial({
      color: 0xfffaf0, size: 0.075, transparent: true, opacity: 0.8, depthWrite: false,
    }));
    this.snow.material.onBeforeCompile = shader => {
      shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>', `
        vec2 flake=gl_PointCoord-.5;
        diffuseColor.a*=1.-smoothstep(.025,.25,dot(flake,flake));
        #include <alphatest_fragment>
      `);
    };
    this.rain.frustumCulled = this.snow.frustumCulled = false;
    scene.add(this.rain, this.snow);
    this.hide();
  }

  hide() {
    this.rain.visible = this.snow.visible = false;
    this.kind = 'clear';
  }

  at(world, x, z, time) {
    const biome = world.gen.terrainAt(x, z).biome;
    const moisture = this.storm.noise3D(x * 0.003, time * 2.3, z * 0.003);
    return weatherKind(biome, moisture, time % 1);
  }

  update(dt, world, pos, light, time) {
    this.clock += dt;
    this.scan = (this.scan ?? 0) - dt;
    if (this.scan <= 0 || this.lastWorld !== world) {
      this.scan = 0.15;
      this.lastWorld = world;
      const x = Math.floor(pos.x), z = Math.floor(pos.z);
      const exposed = world.getSky(x, Math.floor(pos.y + 1.5), z) === 15 && world.surfaceY(x, z) < pos.y + 0.1;
      this.kind = exposed ? this.at(world, x, z, time) : 'clear';
    }
    this.rain.visible = this.kind === 'rain';
    this.snow.visible = this.kind === 'snow';
    if (this.rain.visible) this.animatePrecipitation(this.rain, pos, 15, 2);
    if (this.snow.visible) this.animatePrecipitation(this.snow, pos, 2.1, 1);
  }

  animatePrecipitation(mesh, pos, speed, corners) {
    const attr = mesh.geometry.getAttribute('position');
    for (let i = 0; i < DROPS; i++) {
      const [ox, oy, oz] = this.particles[i];
      const x = pos.x - 12 + wrap(ox + this.clock * 1.6 - pos.x, 24);
      const z = pos.z - 12 + wrap(oz - pos.z, 24);
      const y = pos.y - 4 + wrap(oy - this.clock * speed - pos.y, 15);
      attr.setXYZ(i * corners, x, y, z);
      if (corners === 2) attr.setXYZ(i * corners + 1, x - 0.065, y + 0.5, z);
    }
    attr.needsUpdate = true;
  }
}

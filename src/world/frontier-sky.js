import * as THREE from 'three';
import { mulberry32, SimplexNoise } from '../noise.js';

const CLOUD_SIZE = 96;
const DROPS = 150;
const wrap = (value, size) => ((value % size) + size) % size;

export function weatherKind(biome, moisture, phase) {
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
    this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({
      color: 0xffffff, fog: false, transparent: true, opacity: 0.75, depthWrite: false,
    }), 75);
    this.clouds.frustumCulled = false;
    this.cloudMatrix = new THREE.Matrix4();
    this.cloudCell = '';

    const rand = mulberry32(seed ^ 725761);
    const starPositions = [];
    for (let i = 0; i < 300; i++) {
      const angle = rand() * Math.PI * 2, tilt = rand() * Math.PI / 2;
      starPositions.push(Math.cos(angle) * Math.cos(tilt) * 249, Math.sin(tilt) * 249, Math.sin(angle) * Math.cos(tilt) * 249);
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    this.stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
      color: 0xf2ebda, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false,
    }));

    this.storm = new SimplexNoise(seed ^ 94751);
    this.particles = Array.from({ length: DROPS }, () => [rand() * 24, rand() * 15, rand() * 24]);
    const weatherGeometry = (corners) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * corners * 3), 3));
      return g;
    };
    this.rain = new THREE.LineSegments(weatherGeometry(2), new THREE.LineBasicMaterial({
      color: 0xabd4e8, transparent: true, opacity: 0.5, depthWrite: false, fog: false,
    }));
    this.snow = new THREE.Points(weatherGeometry(1), new THREE.PointsMaterial({
      color: 0xfffaf0, size: 0.075, transparent: true, opacity: 0.8, depthWrite: false,
    }));
    this.rain.frustumCulled = this.snow.frustumCulled = false;
    scene.add(this.clouds, this.stars, this.rain, this.snow);
    this.hide();
  }

  hide() {
    this.clouds.visible = this.stars.visible = this.rain.visible = this.snow.visible = false;
    this.kind = 'clear';
  }

  at(world, x, z, time) {
    const biome = world.gen.terrainAt(x, z).biome;
    const moisture = this.storm.noise3D(x * 0.003, time * 2.3, z * 0.003);
    return weatherKind(biome, moisture, time % 1);
  }

  update(dt, world, pos, light, time) {
    this.clock += dt;
    this.clouds.visible = true;
    this.stars.visible = light < 0.34;
    this.stars.position.copy(pos);
    this.stars.material.opacity = Math.max(0, Math.min(0.9, (0.34 - light) * 4));
    const drift = this.clock * 1.2;
    const cx = Math.floor((pos.x - drift) / CLOUD_SIZE), cz = Math.floor(pos.z / CLOUD_SIZE);
    const key = `${cx},${cz}`;
    if (key !== this.cloudCell) this.rebuildClouds(cx, cz, key);
    this.clouds.position.x = drift;
    this.clouds.material.color.setRGB(0.29 + light * 0.68, 0.32 + light * 0.66, 0.44 + light * 0.55);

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

  rebuildClouds(cx, cz, key) {
    this.cloudCell = key;
    let index = 0;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx, z = cz + dz;
        const rand = mulberry32(this.seed ^ Math.imul(x, 1619) ^ Math.imul(z, 31337));
        const startX = x * CLOUD_SIZE + rand() * 64;
        const startZ = z * CLOUD_SIZE + rand() * 64;
        const height = 130 + rand() * 34;
        for (let i = 0; i < 3; i++) {
          this.cloudMatrix.makeScale(12 + rand() * 24, 2 + rand() * 2, 7 + rand() * 18);
          this.cloudMatrix.setPosition(startX + i * 8, height + i, startZ + rand() * 12);
          this.clouds.setMatrixAt(index++, this.cloudMatrix);
        }
      }
    }
    this.clouds.instanceMatrix.needsUpdate = true;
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

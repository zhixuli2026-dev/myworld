import { REGION_SIZE, SITES, landmarkPoints } from './world/frontier.js';
import { Journey } from './journey.js';

export const EXPEDITIONS = [
  { count: 1, name: '初次勘察', item: 'iron_ingot', amount: 3 },
  { count: 3, name: '边境测绘', item: 'lapis_lazuli', amount: 10 },
  { count: 6, name: '全域探险', item: 'diamond', amount: 3 },
];

export const WAYFARER_TRADES = [
  { item: 'coal', amount: 4, reward: 'torch', quantity: 16 },
  { item: 'wheat', amount: 6, reward: 'bread', quantity: 3 },
  { item: 'gold_ingot', amount: 2, reward: 'lapis_lazuli', quantity: 6 },
  { item: 'quartz', amount: 8, reward: 'blaze_rod', quantity: 1 },
];

export class Expedition {
  constructor(saved, gen) {
    this.gen = gen;
    this.visited = new Set();
    this.explored = new Set(saved?.explored ?? []);
    this.revealed = new Set(saved?.revealed ?? []);
    this.mapRevision = 0;
    this.routeMode = ['direct', 'safe', 'water'].includes(saved?.routeMode) ? saved.routeMode : 'safe';
    this.claimed = new Set();
    for (const id of saved?.visited ?? []) {
      if (this.site(id)) this.visited.add(id);
    }
    for (const count of saved?.claimed ?? []) {
      if (EXPEDITIONS.some((task) => task.count === count)) this.claimed.add(count);
    }
    this.target = saved?.target === 'home' || this.site(saved?.target) ? saved.target : null;
    this.journey = new Journey(this, saved?.journey);
  }

  site(id) {
    if (!this.gen.siteInRegion || typeof id !== 'string' || !/^-?\d+,-?\d+$/.test(id)) return null;
    const [rx, rz] = id.split(',').map(Number);
    if (Math.abs(rx) > 1e6 || Math.abs(rz) > 1e6) return null;
    return this.gen.siteInRegion(rx, rz);
  }

  nearby(x, z, radius) {
    if (!this.gen.siteInRegion) return [];
    const sites = [];
    for (let rz = Math.floor((z - radius) / REGION_SIZE); rz <= Math.floor((z + radius) / REGION_SIZE); rz++) {
      for (let rx = Math.floor((x - radius) / REGION_SIZE); rx <= Math.floor((x + radius) / REGION_SIZE); rx++) {
        const site = this.gen.siteInRegion(rx, rz);
        if (Math.abs(site.x - x) <= radius && Math.abs(site.z - z) <= radius) sites.push(site);
      }
    }
    return sites.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  atBeacon(world, x, y, z) {
    const site = world.getLandmark(x, z);
    if (!site) return null;
    const [bx, by, bz] = landmarkPoints(site).beacon;
    return x === bx && y === by && z === bz ? site : null;
  }

  observe(pos) {
    let changed = false;
    for (const dx of [-26, 0, 26]) for (const dz of [-26, 0, 26]) {
      const key = `${Math.floor((pos.x + dx) / 32)},${Math.floor((pos.z + dz) / 32)}`;
      if (!this.explored.has(key)) { this.explored.add(key); changed = true; }
    }
    const target = this.site(this.target);
    if (target && !this.revealed.has(target.id) && Math.hypot(pos.x - target.x, pos.z - target.z) <= 60) {
      this.revealed.add(target.id);
      changed = true;
    }
    if (changed) this.mapRevision++;
    return changed;
  }

  charted(x, z) { return this.explored.has(`${Math.floor(x / 32)},${Math.floor(z / 32)}`); }

  known(site) { return this.visited.has(site.id) || this.revealed.has(site.id) || this.charted(site.x, site.z); }

  revealNearby(origin, radius, count = 1) {
    const targets = this.nearby(origin.x, origin.z, radius).filter((site) => !this.known(site)).slice(0, count);
    for (const site of targets) this.revealed.add(site.id);
    if (targets.length) this.mapRevision++;
    return targets;
  }

  mapPoint(site) {
    if (this.known(site)) return site;
    const [x, z] = site.id.split(',').map(Number);
    return { ...site, x: x * REGION_SIZE + REGION_SIZE / 2, z: z * REGION_SIZE + REGION_SIZE / 2, approximate: true };
  }

  visit(site) {
    if (this.visited.has(site.id)) return false;
    this.visited.add(site.id);
    this.revealed.add(site.id);
    if (this.target === site.id) this.target = null;
    return true;
  }

  get surveyedKinds() {
    return new Set([...this.visited].map((id) => this.site(id).type)).size;
  }

  claim(task, inventory) {
    if (this.claimed.has(task.count) || this.surveyedKinds < task.count) return false;
    const room = inventory.slots.reduce((total, stack) => {
      if (!stack) return total + 64;
      return total + (stack.key === task.item && stack.durability === 0 ? stack.maxStack - stack.count : 0);
    }, 0);
    if (room < task.amount) return false;
    inventory.add(task.item, task.amount);
    this.claimed.add(task.count);
    return true;
  }

  serialize() {
    return {
      visited: [...this.visited], claimed: [...this.claimed], target: this.target, journey: this.journey.serialize(),
      explored: [...this.explored], revealed: [...this.revealed], routeMode: this.routeMode,
    };
  }
}

export function siteName(site) {
  return SITES[site.type].name;
}

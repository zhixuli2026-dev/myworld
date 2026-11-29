import { B } from './blocks.js';
import { SEA_LEVEL } from './world/chunk.js';
import { sitePoint } from './world/frontier-sites.js';

const axes = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Inspect actual loaded banks so a player's bridge is reflected in the result.
export function findCrossing(game, shallow, destination = null) {
  const { world, player, fieldwork } = game;
  const y = SEA_LEVEL + 1;
  const x0 = Math.floor(player.pos.x), z0 = Math.floor(player.pos.z);
  if (Math.abs(player.pos.y - y) > 14) return null;
  for (let radius = shallow ? 4 : 12; radius <= 36; radius++) {
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz += Math.abs(dx) === radius ? 1 : 2 * radius) {
      if (destination && dx * (destination.x - x0) + dz * (destination.z - z0) < 0) continue;
      const x = x0 + dx, z = z0 + dz;
      if (!fieldwork.standing(world, x, y, z)) continue;
      for (const [u, v] of axes) {
        const cells = [];
        for (let i = 1; i <= 5; i++) {
          const px = x + u * i, pz = z + v * i;
          if (fieldwork.standing(world, px, y, pz)) {
            if (cells.length >= (shallow ? 1 : 2)) {
              return { near: { x: x + 0.5, y, z: z + 0.5 }, far: { x: px + 0.5, y, z: pz + 0.5 }, cells };
            }
            break;
          }
          if (world.getBlock(px, y - 1, pz) !== B.water || world.isSolid(px, y, pz) ||
              (shallow && !world.isSolid(px, y - 2, pz))) break;
          cells.push([px, y - 1, pz]);
        }
      }
    }
  }
  return null;
}

export class TrailCrossing {
  constructor(game) { this.game = game; }

  start() {
    const { game } = this;
    const day = Math.floor(game.daynight.time);
    const destination = game.expeditionUI?.destination();
    if (game.daily || this.active || this.lastDay === day || !destination) return;
    const crossing = findCrossing(game, false, destination) ?? this.ruinCrossing(destination);
    if (!crossing) return;
    this.active = { ...crossing, day, readyAt: game.daynight.time + 0.065, plan: 'bridge',
      returnSite: game.player.expedition.target, returnMarker: game.fieldwork.selectedMarker };
    this.lastDay = day;
    game.markSaveDirty();
    game.audio.tone(195, 0.35, 'triangle', 0.1);
    game.ui.toast('前方水声变急，河岸有搁浅的商货。打开图册可看过河的办法。');
  }

  ruinCrossing(destination) {
    const { player, world } = this.game;
    for (const site of player.expedition.nearby(player.pos.x, player.pos.z, 38)) {
      if (site.type !== 'ruins' || site.layout !== 1 || gap(player.pos, site) > 42) continue;
      const bank = (z) => {
        const [x, y, wz] = sitePoint(site, -2, 0, z);
        return { x: x + 0.5, y, z: wz + 0.5 };
      };
      const ends = [bank(3), bank(7)].sort((a, b) => gap(player.pos, a) - gap(player.pos, b));
      const [near, far] = ends;
      if (gap(near, destination) <= gap(far, destination)) continue;
      const cells = [4, 5, 6].map((z) => sitePoint(site, -2, -1, z));
      if (cells.some(([x, y, z]) => !world.getChunk(x >> 4, z >> 4) || world.isSolid(x, y + 1, z)) ||
          cells.every(([x, y, z]) => world.isSolid(x, y, z))) continue;
      return { near, far, cells };
    }
    return null;
  }

  marker() {
    const event = this.active;
    if (!event) return null;
    const headAcross = event.plan === 'detour' || event.plan === 'bridge' && this.bridgeReady();
    const bank = headAcross ? event.far : event.near;
    return { ...bank, id: 'trail-crossing', label: headAcross ? '对岸取货点' : '雨后受阻的渡口', color: '#89cdda',
      clue: `对岸 X ${Math.floor(event.far.x)} · Z ${Math.floor(event.far.z)}。` };
  }

  bridgeReady() {
    const { game, active } = this;
    return active.cells.every(([x, y, z]) => game.fieldwork.standing(game.world, x, y + 1, z));
  }

  cargoBank() {
    const { active } = this;
    return active.plan === 'wait' && this.game.daynight.time >= active.readyAt ? active.near : active.far;
  }

  select(plan) {
    if (!this.active) return;
    const { game } = this;
    this.active.plan = plan;
    game.fieldwork.selectedMarker = 'trail-crossing';
    game.player.expedition.target = null;
    game.markSaveDirty();
  }

  ready() {
    const { game, active } = this;
    if (!active || game.world.name !== 'overworld' || game.player.dead) return false;
    const waiting = active.plan === 'wait';
    const bank = waiting ? active.near : active.far;
    const opposite = waiting ? active.far : active.near;
    const dx = bank.x - opposite.x, dz = bank.z - opposite.z;
    const pos = game.player.pos;
    // Measure from the water-facing edge of the bank block, including diagonal approaches.
    if (gap(bank, pos) >= 3.5 || (pos.x - bank.x) * dx + (pos.z - bank.z) * dz < -0.5 * Math.hypot(dx, dz)) return false;
    if (waiting) return game.daynight.time >= active.readyAt;
    return active.plan === 'detour' || this.bridgeReady();
  }

  complete() {
    if (!this.ready()) return false;
    const { game, active } = this;
    const rewards = active.plan === 'bridge' ? [['trail_ration', 3], ['torch', 6]] :
      active.plan === 'wait' ? [['trail_ration', 2], ['torch', 4]] : [['trail_ration', 1], ['torch', 2]];
    if (!game.fieldwork.award(`crossing:${active.day}`, rewards)) return false;
    this.active = null;
    if (game.fieldwork.selectedMarker === 'trail-crossing') {
      game.fieldwork.selectedMarker = active.returnMarker;
      game.player.expedition.target = active.returnSite;
    }
    game.markSaveDirty();
    game.ui.toast('已取回渡口的商货。');
    return true;
  }
}

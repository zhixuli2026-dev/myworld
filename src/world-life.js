import { B } from './blocks.js';
import { Mob, MOB_DEFS } from './entities.js';
import { buildEndReturnPortal } from './dimension.js';
import { PLATFORM_Y } from './world/endgen.js';

const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function penned(mob, world) {
  const ox = Math.floor(mob.pos.x), oy = Math.floor(mob.pos.y), oz = Math.floor(mob.pos.z);
  const queue = [[ox, oz]];
  const seen = new Set([ox + ',' + oz]);
  for (const [x, z] of queue) {
    if (Math.max(Math.abs(x - ox), Math.abs(z - oz)) >= 6) return false;
    for (const [dx, dz] of neighbors) {
      const px = x + dx, pz = z + dz;
      const key = px + ',' + pz;
      if (seen.has(key)) continue;
      if (!world.getChunk(px >> 4, pz >> 4)) return false;
      if (world.isSolid(px, oy, pz) || world.isSolid(px, oy + 1, pz)) continue;
      seen.add(key);
      queue.push([px, pz]);
    }
  }
  return true;
}

export function protectAnimal(mob, world) {
  if (mob.tamed || mob.managed) return true;
  if (!mob.def.foods || mob.def.hostile || !penned(mob, world)) return false;
  mob.managed = true;
  return true;
}

export function captureAnimals(game, world) {
  return game.mobs.filter((mob) => !mob.dead && protectAnimal(mob, world)).map((mob) => ({
    type: mob.type, pos: mob.pos.toArray(), home: mob.animalHome ?? mob.pos.toArray(), hp: mob.hp,
    tamed: mob.tamed, managed: true, waiting: !!mob.waiting,
    baby: mob.baby, growAge: mob.growAge, sheared: mob.sheared, regrowTimer: mob.regrowTimer,
    breedCooldown: mob.breedCooldown,
  }));
}

export function restoreAnimals(game, world) {
  for (const saved of world.dormantAnimals ?? []) {
    if (!MOB_DEFS[saved.type] || !saved.pos?.every(Number.isFinite)) continue;
    const mob = new Mob(world, saved.type, ...saved.pos, { baby: saved.baby });
    mob.animalHome = saved.home ?? saved.pos;
    for (const key of ['hp', 'tamed', 'managed', 'waiting', 'growAge', 'sheared', 'regrowTimer', 'breedCooldown']) {
      if (saved[key] !== undefined) mob[key] = saved[key];
    }
    mob.setShearedVisual();
    game.mobs.push(mob);
    game.scene.add(mob.group);
  }
  world.dormantAnimals = undefined;
}

export function captureEndBattle(game, world) {
  const dragon = game.mobs.find((mob) => mob.type === 'ender_dragon' && !mob.dead);
  if (!dragon || world.endBattle?.defeated) return world.endBattle;
  return {
    hp: dragon.hp, pos: dragon.pos.toArray(), phase: dragon.phase, phaseTimer: dragon.phaseTimer,
    flyAngle: dragon.flyAngle, breathCooldown: dragon.breathCooldown,
    chargeTarget: dragon.chargeTarget?.toArray(),
  };
}

export function ensureEndBattle(game, world) {
  if (world.name !== 'end' || game.mobs.some((mob) => mob.type === 'ender_dragon' && !mob.dead)) return;
  world.preload(0, 0, null, 1);
  const previousExit = world.getBlock(0, PLATFORM_Y - 1, 0) === B.end_portal;
  if (world.endBattle?.defeated || (!world.endBattle && previousExit)) {
    world.endBattle = { defeated: true };
    buildEndReturnPortal(world);
    return;
  }
  const save = world.endBattle ?? {};
  const dragon = new Mob(world, 'ender_dragon', ...(save.pos ?? [0, 70, 0]));
  for (const key of ['hp', 'phase', 'phaseTimer', 'flyAngle', 'breathCooldown']) {
    if (save[key] !== undefined) dragon[key] = save[key];
  }
  if (save.chargeTarget) dragon.chargeTarget = dragon.pos.clone().fromArray(save.chargeTarget);
  game.mobs.push(dragon);
  game.scene.add(dragon.group);
}

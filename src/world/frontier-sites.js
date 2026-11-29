import { B } from '../blocks.js';
import { SEA_LEVEL } from './chunk.js';

export function sitePoint(site, dx, dy, dz) {
  const { x, y, z, turn = 0 } = site;
  if (turn === 1) return [x - dz, y + dy, z + dx];
  if (turn === 2) return [x - dx, y + dy, z - dz];
  if (turn === 3) return [x + dz, y + dy, z - dx];
  return [x + dx, y + dy, z + dz];
}

export const sluicePoint = (site) => sitePoint(site, 4, 0, 0);
export const sluiceChannel = (site) => [
  ...[0, 1].map((dy) => ({ pos: sitePoint(site, 5, dy, -1), id: B.sluice_gate })),
  ...[0, 1].map((dy) => ({ pos: sitePoint(site, 6, dy, -1), id: B.water })),
];

export function featureCaches(site) {
  if (site.layout === undefined) return [];
  if (site.type === 'ruins') {
    return site.layout === 0
      ? [{ point: sitePoint(site, 7, 0, -1), loot: [['gold_ingot', 2], ['echo_shard', 2]] }]
      : [{ point: sitePoint(site, -2, 0, 7), loot: [['redstone_item', 4], ['ridge_horn', 1]] }];
  }
  if (site.type === 'harbor' && site.wreck) {
    const { y, distance, offset } = site.wreck;
    return [{ point: sitePoint(site, offset, y - site.y, distance), loot: [['iron_ingot', 3], ['field_bait', 3], ['prism_fragment', 1]] }];
  }
  return [];
}

export function harborWreck(site, gen) {
  const offset = site.layout ? -4 : 4;
  for (let distance = 13; distance <= 20; distance++) {
    const [x, , z] = sitePoint(site, offset, 0, distance);
    const y = gen.heightAt(x, z) + 1;
    if (y < SEA_LEVEL - 2 && y > SEA_LEVEL - 16) return { x, y, z, offset, distance };
  }
  for (const distance of [10, 7]) {
    const [x, , z] = sitePoint(site, 0, 0, distance);
    const y = gen.heightAt(x, z) + 1;
    if (y < SEA_LEVEL - 1) return { x, y, z, offset: 0, distance };
  }
  return null;
}

export function placeSiteFeature(site, write) {
  if (site.layout === undefined) return;
  const put = (dx, dy, dz, id) => write(...sitePoint(site, dx, dy, dz), id);
  if (site.type === 'ruins' && site.layout === 0) {
    for (let dx = 4; dx <= 7; dx++) {
      for (let dz = -3; dz <= 1; dz++) {
        put(dx, -1, dz, B.stone_bricks);
        const wall = dx > 4 && (dz !== -1 || dx === 7 && dz === 0);
        for (let dy = 0; dy < 3; dy++) put(dx, dy, dz, wall ? B.mossy_cobblestone : 0);
        if (dx > 4) put(dx, 2, dz, B.stone_bricks);
      }
      // 溢水线在入口外可见，阀门退水后才能沿走廊直达箱子。
      if (dx > 4) put(dx, 2, -1, B.ochre_rock);
    }
    write(...sluicePoint(site), B.sluice_valve);
    for (const { pos, id } of sluiceChannel(site)) write(...pos, id);
  } else if (site.type === 'ruins') {
    for (let dx = -4; dx <= 0; dx++) {
      for (let dz = 3; dz <= 7; dz++) {
        const bank = dz === 3 || dz === 7;
        put(dx, -4, dz, B.stone_bricks);
        for (let dy = -3; dy <= 2; dy++) put(dx, dy, dz, bank && dy < 0 ? B.stone_bricks : 0);
        if (!bank) put(dx, -3, dz, B.water);
      }
    }
    put(-4, 0, 3, B.trail_post);
    put(-4, 0, 7, B.trail_post);
  } else if (site.type === 'harbor' && site.wreck) {
    const { offset, distance, y } = site.wreck;
    const depth = y - site.y;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        const ridge = Math.abs(dx) === 2;
        put(offset + dx, depth - 1, distance + dz, B.oak_planks);
        for (let dy = 0; dy <= 1; dy++) {
          const hull = ridge && (dy === 0 || dz < 0) && (dz !== 1 || site.layout === 0);
          put(offset + dx, depth + dy, distance + dz, hull ? B.oak_log : B.water);
        }
      }
    }
    put(offset - 1, depth, distance - 2, B.glowstone);
  }
  for (const { point } of featureCaches(site)) write(...point, B.chest);
}

export function featureClue(site) {
  if (site.layout === undefined) return '';
  if (site.type === 'ruins') return site.layout === 0
    ? '东侧的赭石水位线通往闸室，旋转阀门放水。'
    : '南侧两根路标之间断了三格，在原桥面补上方块可通往旧补给箱。';
  if (site.type === 'tower' || site.type === 'grove') return site.layout ? '登顶的梯子在东侧。' : '';
  if (site.type === 'harbor' && site.wreck) return '从栈道下水，浅海的木船残骸里还有补给。';
  return '';
}

import { B } from '../blocks.js';

export const NETHER_TRIAL_SIZE = 96;
const ORIENT = ['北', '东', '南', '西'];

export function realmSite(name, gen, x, z) {
  if (gen.version < 3) return null;
  if (name === 'end') return { id: 'end', name, x: 19, y: 52, z: -16, code: [1, 2], title: '折光台' };
  if (name !== 'nether') return null;
  const rx = Math.floor((x + 22) / NETHER_TRIAL_SIZE), rz = Math.floor((z + 22) / NETHER_TRIAL_SIZE);
  const siteX = rx * NETHER_TRIAL_SIZE + 21, siteZ = rz * NETHER_TRIAL_SIZE + 21;
  return { id: `nether:${rx},${rz}`, name, x: siteX, z: siteZ, y: Math.max(35, gen.surfaceHeight(siteX, siteZ) + 1), title: '暮岩冷却站' };
}

export const realmPos = (site, dx, dy, dz) => [site.x + dx, site.y + dy, site.z + dz];

export function mechanisms(site) {
  const nether = site.name === 'nether';
  return [
    { point: realmPos(site, -2, 0, -3), id: nether ? B.realm_valve : B.realm_prism, label: nether ? '降下冷却闸' : '转动西侧棱镜' },
    { point: realmPos(site, 2, 0, -3), id: nether ? B.realm_valve : B.realm_prism, label: nether ? '关闭热源' : '转动东侧棱镜' },
    { point: realmPos(site, 5, 0, -2), id: B.realm_cache, label: nether ? '取出暮岩鳞片' : '取出折光翼丝' },
    { point: realmPos(site, 0, 3, 1), id: B.realm_shortcut, label: '高处检修控制器' },
  ];
}

export function channel(site) {
  const points = [];
  for (let x = -1; x <= 1; x++) {
    for (let z = -4; z <= -2; z++) points.push(realmPos(site, x, -1, z));
  }
  return points;
}

export function placeRealmSite(site, write) {
  const nether = site.name === 'nether';
  const brick = nether ? B.nether_brick : B.end_stone_bricks;
  const put = (dx, dy, dz, id) => write(...realmPos(site, dx, dy, dz), id);
  for (let x = -6; x <= 6; x++) {
    for (let z = -5; z <= 3; z++) {
      for (let y = -3; y < 5; y++) put(x, y, z, y < 0 ? brick : 0);
      if (x === -6 || x === 6 || z === -5 || z === 3) put(x, 0, z, nether ? B.netherrack : B.purpur_block);
      if (Math.abs(x) >= 5 && Math.abs(z) >= 2) put(x, 1, z, B.glowstone);
    }
  }
  // 入室口以及分隔观测台和资料柜的墙。
  for (const x of [-4, -3, -2]) put(x, 0, 3, 0);
  for (let z = -5; z <= 2; z++) {
    if (z < -1 && z > -5) continue;
    for (let y = 0; y < 3; y++) put(0, y, z, brick);
  }
  if (nether) {
    for (const point of channel(site)) write(...point, B.lava);
    for (const dy of [0, 1]) put(0, dy, -3, B.sluice_gate);
  } else {
    for (let x = -1; x <= 1; x++) for (let z = -4; z <= -2; z++) {
      for (let y = -5; y <= -1; y++) put(x, y, z, 0);
    }
    put(-2, -1, -4, B.glowstone);
    put(2, -1, -2, B.glowstone);
    put(2, 0, -1, B.glowstone);
  }
  for (const { point, id } of mechanisms(site)) write(...point, id);
}

export function paintRealmChunk(name, gen, chunk) {
  if (gen.version < 3) return;
  const bx = chunk.cx * 16, bz = chunk.cz * 16;
  const site = realmSite(name, gen, bx + 8, bz + 8);
  if (Math.abs(site.x - bx - 8) > 15 || Math.abs(site.z - bz - 8) > 14) return;
  placeRealmSite(site, (x, y, z, id) => {
    if (x >= bx && x < bx + 16 && z >= bz && z < bz + 16) chunk.set(x - bx, y, z - bz, id);
  });
}

export { ORIENT };

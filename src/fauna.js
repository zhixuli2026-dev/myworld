export const WILDLIFE = {
  bramble_pouncer: {
    name: '棘影兽', habitat: '林地', call: '灌木窸窣，一长一短', trace: '灌木中有短促的窸窣声', traceName: '断枝与刺毛',
    material: 'briar_fiber', hp: 16, speed: 2.9, damage: 4, color: 0x626c45, accent: 0xe8bb5e,
    notice: 11, stealth: 3.4, fearsLight: true, bait: true, tactic: 'ambush',
  },
  reed_shell: {
    name: '芦泥壳兽', habitat: '湿地和河岸', call: '拖泥声后响起一记闷扣', trace: '湿泥上有成串的浅凹痕', traceName: '废弃泥壳',
    material: 'reed_carapace', hp: 21, speed: 2.15, damage: 5, color: 0x695743, accent: 0x8ad5aa,
    notice: 5.5, stealth: 3, territory: 9, bait: true, tactic: 'shell', armor: true,
  },
  cave_resonator: {
    name: '回声伏兽', habitat: '地下暗室', call: '两声空鸣，第二声渐弱', trace: '前方岩壁响起两声回音', traceName: '响岩碎屑',
    material: 'echo_shard', hp: 14, speed: 1.85, damage: 3, color: 0x56566c, accent: 0xd8b3ee,
    notice: 13, stealth: 2.7, fearsLight: true, bait: true, tactic: 'ranged', ranged: true,
  },
  ridge_ram: {
    name: '风脊岩羊', habitat: '高地和赤岩台地', call: '岩上刨蹄，先两响再一响', trace: '前方石地传来刨蹄声', traceName: '磨落的岩角',
    material: 'ridge_horn', hp: 19, speed: 2.6, damage: 6, color: 0x86735d, accent: 0xffd69b,
    notice: 7.5, stealth: 4.8, territory: 13, tactic: 'ram',
  },
};

export function habitatType(biome, underground, isDay, roll) {
  if (underground) return 'cave_resonator';
  if (biome === 'marsh' || biome === 'shore' || biome === 'river') return 'reed_shell';
  if (['taiga', 'summit', 'badlands'].includes(biome)) return 'ridge_ram';
  if (biome === 'forest' && (!isDay || roll < 0.28)) return 'bramble_pouncer';
  return null;
}

export function wildIntent(profile, { distance, homeDistance, playerHomeDistance, light, quiet, provoked, bait, patrol = false }) {
  if (profile.territory && (homeDistance > profile.territory + 3 || playerHomeDistance > profile.territory + 1)) return 'home';
  if (profile.fearsLight && light >= 11) return 'avoid';
  if (bait && profile.bait) return 'bait';
  const notice = (quiet ? profile.stealth : profile.notice) * (profile.fearsLight && light >= 7 ? 0.65 : 1);
  if (provoked || distance <= notice) return 'attack';
  return homeDistance > (patrol ? 10 : 3) ? 'home' : 'watch';
}

export function clearSight(world, from, to, fromY = 0.8, toY = 0.8) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const dy = to.y + toY - from.y - fromY;
  const steps = Math.ceil(Math.hypot(dx, dy, dz) * 2.5);
  for (let n = 1; n < steps; n++) {
    const t = n / steps;
    if (world.isSolid(from.x + dx * t, from.y + fromY + dy * t, from.z + dz * t)) return false;
  }
  return true;
}

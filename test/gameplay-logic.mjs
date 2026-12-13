import assert from 'node:assert/strict';
import { B } from '../src/blocks.js';
import { WILDLIFE, clearSight, habitatType, wildIntent } from '../src/fauna.js';
import { fishingCatch } from '../src/fishing.js';
import { Chunk } from '../src/world/chunk.js';
import { EndGen } from '../src/world/endgen.js';
import { FrontierGen, landmarkPoints } from '../src/world/frontier.js';
import { featureCaches, sitePoint, sluiceChannel } from '../src/world/frontier-sites.js';
import { weatherKind } from '../src/world/frontier-sky.js';
import { NetherGen } from '../src/world/nethergen.js';
import { channel, mechanisms, realmSite } from '../src/world/realm-sites.js';

const generator = new FrontierGen(12345);
const v2 = new FrontierGen(12345, 2);
const v3 = new FrontierGen(12345, 3);
const structures = {};
for (let z = -5; z <= 5; z++) for (let x = -5; x <= 5; x++) {
  const site = generator.siteInRegion(x, z);
  structures[`${site.type}/${site.layout}`] ??= site;
  const old = v2.siteInRegion(x, z);
  const previous=v3.siteInRegion(x,z);
  assert.deepEqual(landmarkPoints(previous), landmarkPoints(old));
  // Only the four regions touching the new basin move their landmarks.
  if((x===-1 || x===0) && (z===-3 || z===-2)) {
    assert(Math.hypot(site.x,site.z+256)>=116);
  } else assert.deepEqual(site,previous);
  assert.equal(old.layout, undefined);
}

function blockAt(gen) {
  const chunks = new Map();
  return ([x, y, z]) => {
    const key = `${x >> 4},${z >> 4}`;
    if (!chunks.has(key)) chunks.set(key, gen.generateChunk(new Chunk(x >> 4, z >> 4)));
    return chunks.get(key).get(x & 15, y, z & 15);
  };
}

const sample = blockAt(generator);
const oldSample = blockAt(v2);
for (const variant of [0, 1]) {
  const tower = structures[`tower/${variant}`];
  assert.equal(sample(sitePoint(tower, variant ? 2 : 0, 0, 0)), B.ladder);
  assert.equal(oldSample(sitePoint(tower, 0, 0, 0)), B.ladder);
  const ruins = structures[`ruins/${variant}`];
  assert.equal(sample(featureCaches(ruins)[0].point), B.chest);
  if (variant === 0) for (const { pos, id } of sluiceChannel(ruins)) assert.equal(sample(pos), id);
  else assert.deepEqual([3, 4, 5, 6, 7].map((z) => sample(sitePoint(ruins, -2, -1, z))), [B.stone_bricks, 0, 0, 0, B.stone_bricks]);
}
const harbor = Object.values(structures).find((s) => s.type === 'harbor' && s.wreck);
assert.equal(sample(featureCaches(harbor)[0].point), B.chest);
assert.equal(sample([harbor.wreck.x, harbor.wreck.y + 1, harbor.wreck.z]), B.water);

for (const [name, gen, ground] of [['nether', new NetherGen(12345, 3), B.lava], ['end', new EndGen(12345, 3), 0]]) {
  const site = realmSite(name, gen, 0, 0);
  const read = blockAt(gen);
  for (const { point, id } of mechanisms(site)) assert.equal(read(point), id);
  assert.ok(channel(site).every((point) => read(point) === ground));
  assert.equal(realmSite(name, { version: 2 }, 0, 0), null);
}

assert.deepEqual([
  habitatType('forest', false, false, 1), habitatType('marsh', false, true, 1),
  habitatType('meadow', true, true, 1), habitatType('summit', false, true, 1), habitatType('forest', false, true, 1),
], ['bramble_pouncer', 'reed_shell', 'cave_resonator', 'ridge_ram', null]);
const approach = { distance: 5, homeDistance: 0, playerHomeDistance: 5, light: 0 };
assert.equal(wildIntent(WILDLIFE.bramble_pouncer, approach), 'attack');
assert.equal(wildIntent(WILDLIFE.bramble_pouncer, { ...approach, quiet: true }), 'watch');
assert.equal(wildIntent(WILDLIFE.bramble_pouncer, { ...approach, light: 11 }), 'avoid');
assert.equal(wildIntent(WILDLIFE.bramble_pouncer, { ...approach, bait: {} }), 'bait');
assert.equal(wildIntent(WILDLIFE.reed_shell, { ...approach, playerHomeDistance: 11, provoked: true }), 'home');
assert.equal(clearSight({ isSolid: (x) => Math.floor(x) === 2 }, { x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }), false);

assert.equal(weatherKind('marsh', 0, 0.31), 'fog');
assert.equal(weatherKind('marsh', 0.25, 0.51), 'rain');
assert.equal(weatherKind('summit', 0.2, 0.51), 'snow');
assert.equal(weatherKind('dunes', 0.2, 0.51), 'clear');
assert.equal(fishingCatch({ bait: 'field_bait', biome: 'marsh' }, 0.5), 'reed_perch');
assert.equal(fishingCatch({ bait: 'wheat_seeds', biome: 'shore', night: true }, 0.5), 'night_eel');
assert.equal(fishingCatch({ bait: 'wheat_seeds', biome: 'shore', night: false }, 0.5), 'silverfish_food');

console.log('✅ 地貌生态、潜行与光照判定、天气与渔汛、旧生成器、确定性地标和两个维度的实体结构');

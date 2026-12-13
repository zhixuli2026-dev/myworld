import assert from 'node:assert/strict';
import { B } from '../src/blocks.js';
import { Chunk } from '../src/world/chunk.js';
import { FrontierGen } from '../src/world/frontier.js';
import { FROST_Z, ICE_SEED, GATES, SHARDS, START, ICE_Y, CACHE } from '../src/world/glacier.js';
import { IceRace, atIceStart, gold } from '../src/ice-race.js';
import { IceStorm, openSky, WARNING } from '../src/ice-storm.js';

const position=({x,z})=>({x:x+.5,z:FROST_Z+z+.5,y:ICE_Y});
assert(atIceStart(position(START)));
assert(!atIceStart(position(GATES[0])));

for(const seed of [ICE_SEED, 42, -788]) {
  const gen=new FrontierGen(seed);
  const previous=new FrontierGen(seed,3);
  assert.equal(gen.terrainAt(0,FROST_Z).biome,'glacier');
  assert.notEqual(previous.terrainAt(0,FROST_Z).biome,'glacier');
  assert.deepEqual(gen.terrainAt(0,0),previous.terrainAt(0,0));
  assert.equal(previous.glacier,undefined);
  for(const x of [-1,0])for(const z of [-3,-2]) {
    const site=gen.siteInRegion(x,z);
    assert(Math.hypot(site.x,site.z-FROST_Z)>=116);
  }
  const chunks=new Map();
  function block(x,y,z){
    const wz=z+FROST_Z,cx=x>>4,cz=wz>>4,key=cx+','+cz;
    if(!chunks.has(key))chunks.set(key,gen.generateChunk(new Chunk(cx,cz)));
    return chunks.get(key).get(x&15,y,wz&15);
  }
  function clear(a,b){
    const steps=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)*3);
    for(let i=0;i<=steps;i++){
      const x=Math.round(a.x+(b.x-a.x)*i/steps),z=Math.round(a.z+(b.z-a.z)*i/steps);
      const where=seed+' @ '+x+','+z;
      assert.equal(block(x,ICE_Y-1,z),B.lake_ice,'ice '+where);
      assert.equal(block(x,ICE_Y,z),0,'feet '+where);
      assert.equal(block(x,ICE_Y+1,z),0,'head '+where);
    }
  }
  GATES.forEach((gate,i)=>{
    const from=GATES[i-1]??START;
    clear(from,gate);
    const shard=SHARDS.find(s=>s.leg===i);
    if(shard){clear(from,shard);clear(shard,gate)}
    assert.equal(block(gate.x,ICE_Y+8,gate.z),B.glacier);
    assert.equal(block(gate.x,ICE_Y+9,gate.z),B.snow);
  });
  assert.equal(block(-11,ICE_Y,40),0);
  assert.equal(block(-15,ICE_Y-1,40),B.oak_planks);
  const world={
    seed,
    getBlock:(x,y,z)=>block(x,y,z-FROST_Z),
    getChunk:(cx,cz)=>chunks.get(cx+','+cz),
  };
  assert(!openSky(world,-15,FROST_Z+40));
  assert(!openSky(world,0,FROST_Z+GATES[0].z));
  assert(openSky(world,0,FROST_Z+START.z));
  const player={pos:position(START),yaw:0};
  const weather=new IceStorm();
  for(let i=0;i<350;i++)weather.tick(.05,world,player,'wild');
  assert.equal(weather.strength,0);
  for(let i=0;i<100;i++)weather.tick(.05,world,player,'wild');
  assert(weather.strength>.9 && weather.strikes.length);
  for(let i=0;i<540;i++)weather.tick(.05,world,player,'wild');
  assert.equal(weather.strength,0);
  assert.equal(weather.strikes.length,0);
  weather.tick(.05,world,player,'watch');
  const save=weather.serialize(), target=save.strikes[0];
  assert(target && target.age<=-WARNING);
  const waiting=new IceStorm(save);
  assert.deepEqual(waiting.serialize(),save);
  const {x,z}=target;
  player.pos={x,y:ICE_Y,z};
  const dodge=new IceStorm(save);
  const stay=new IceStorm(save);
  const roof=new IceStorm(save);
  const column=world.getChunk(x>>4,z>>4);
  const place=id=>column.set(Math.floor(x)&15,ICE_Y+4,Math.floor(z)&15,id);
  place(B.glass);
  assert.equal(roof.tick(.04,world,player,'watch'),false);
  assert(roof.cover && !roof.strikes.some(s=>s.x===x && s.z===z));
  place(0);
  for(let i=0;i<15;i++)assert(!dodge.tick(.05,world,player,'watch'));
  assert(Number.isFinite(dodge.danger));
  let hits=0;
  for(let i=0;i<56;i++){
    if(stay.tick(.05,world,player,'watch'))hits++;
    assert(!dodge.tick(.05,world,{...player,pos:position(START)},'watch'));
  }
  assert.equal(hits,1);
  assert(stay.slow>0);
  stay.tick(.05,world,player,'calm');
  assert.equal(stay.strikes.length,0);
  assert.equal(stay.slow,0);
  assert.equal(block(CACHE.x,CACHE.y,CACHE.z-FROST_Z),B.chest);
  for(let x=-16;x>=-53;x--){
    const y=ICE_Y-Math.min(9,-15-x);
    for(let h=0;h<=2;h++)assert.equal(block(x,y+h,40),0,'vault clearance '+x);
  }
  for(const x of [-32,-37,-42,-47])assert.equal(block(x,53,40),x===-32 || x===-42 ? B.frost_lamp : B.snow);
  for(let i=0;i<3;i++)assert(block(-32+i,51+i,36));
  const again=new FrontierGen(seed);
  for(const chunk of [...chunks.values()].reverse()) {
    assert.deepEqual(again.generateChunk(new Chunk(chunk.cx,chunk.cz)).data,chunk.data);
  }
}

let race=new IceRace();
assert.equal(race.tick(1,position(GATES[1])),undefined);
assert.equal(race.tick(1,{...position(GATES[0]),y:ICE_Y+5}),undefined);
assert.equal(race.tick(1,position(START)),undefined);
assert.equal(race.next,0);
function run(withShards,secondsPerGate) {
  race.reset();
  for(const [i,gate] of GATES.entries()){
    const shard=SHARDS.find(s=>s.leg===i);
    if(shard && withShards){
      assert.equal(race.tick(0,position(shard)),'crystal');
      assert.equal(race.tick(0,position(shard)),undefined);
      const data=structuredClone(race.serialize());
      race=new IceRace(data);
      assert.deepEqual(race.serialize(),data);
      assert(race.boost>0);
    }
    for(let j=0;j<secondsPerGate*10-1;j++)race.tick(.1,position(START));
    assert.equal(race.tick(.1,position(gate)),i===GATES.length-1?'finish':'gate');
  }
  assert.equal(race.tick(1,position(GATES.at(-1))),undefined);
}
run(false,3);
assert.equal(race.result.unlocked,1);
assert(race.time>gold);
run(true,3);
assert.equal(race.crystals,3);
assert(race.time<gold);
assert.equal(race.result.unlocked,6);
const saved=structuredClone(race.serialize());
race=new IceRace(saved);
assert.equal(race.active,false);
assert(race.record.length>100);
run(true,4);
assert.equal(race.result.pb,false);
assert.equal(race.result.unlocked,0);
assert.deepEqual(race.serialize(),saved);
assert.equal(new IceRace({next:70,elapsed:1}).active,false);
assert.equal(new IceRace({record:[1,NaN]}).record.length,0);
const stormRace=new IceRace({next:4,elapsed:11.5,hits:2,collected:1});
assert.equal(new IceRace(stormRace.serialize()).time,13.5);
console.log('Glacier generation, both routes, progress, replay and one-time rewards passed.');

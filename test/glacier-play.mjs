import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchBrowser,collectPageErrors } from './e2e-helper.mjs';
import { ICE_SLOT, ICE_SEED, ICE_Y, START, FROST_Z } from '../src/world/glacier.js';

const server=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'silent'});
const {browser,page}=await launchBrowser();
try {
  await server.listen();
  const url='http://127.0.0.1:'+server.httpServer.address().port+'/';
  const errors=collectPageErrors(page);
  const enter=async p=>{
    await p.goto(url,{waitUntil:'networkidle'});
    await p.locator('#btn-ice').click();
    await p.waitForFunction(()=>window.__game?.iceTrial?.visible);
  };
  await enter(page);
  const spawn=[START.x+.5,ICE_Y,FROST_Z+START.z+.5];
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.__game;
    return [g.saveSlot,g.dimManager.seed,g.player.pos.toArray()];
  }),[ICE_SLOT,ICE_SEED,spawn]);

  // Simulate movement at 60 Hz. Aim and keys drive the ordinary collision
  // code. Neither the skater position nor checkpoint progress is assigned.
  const run=()=>page.evaluate(async()=>{
    const g=window.__game,p=g.player,trial=g.iceTrial,r=trial.race;
    const {FROST_Z,GATES,SHARDS}=await import('/src/world/glacier.js');
    g.world.preload(0,FROST_Z,null,3);
    let echo=false;
    for(let frame=0;frame<2400 && !r.result;frame++){
      const gem=SHARDS.find((s,i)=>s.leg===r.next && !(r.collected & (1<<i)));
      const target=gem || GATES[r.next];
      const yaw=Math.atan2(p.pos.x-target.x-.5,p.pos.z-FROST_Z-target.z-.5);
      const delta=Math.atan2(Math.sin(yaw-p.yaw),Math.cos(yaw-p.yaw));
      p.yaw+=Math.min(.06,Math.max(-.06,delta));
      p.keys={KeyW:true,ShiftLeft:true,KeyX:Math.abs(delta)>.94};
      p.update(1/60);
      trial.tick(1/60);
      echo ||= trial.trail.echo.visible;
    }
    p.keys={};
    return [r.next,r.crystals,r.result?.unlocked,g.inventory.countOf('diamond'),echo];
  });
  assert.deepEqual(await run(),[8,3,7,3,false]);
  const score=await page.evaluate(async()=>{
    const g=window.__game;
    const {loadGame}=await import('/src/save.js');
    const {CACHE}=await import('/src/world/glacier.js');
    const {x,y,z}=CACHE;
    const supplies=g.world.getTileEntity(x,y,z);
    g.world.setTileEntity(x,y,z,[]);
    await g.save(true);
    const stored=await loadGame(g.saveSlot);
    return [stored.iceRace.best,stored.iceRace.record.length,await loadGame('main'),supplies.length];
  });
  assert(score[0]>0 && score[0]<16 && score[1]>200);
  assert.deepEqual(score.slice(2),[null,4]);
  await enter(page);
  assert.deepEqual(await page.evaluate(async()=>{
    const g=window.__game;
    const {CACHE:{x,y,z}}=await import('/src/world/glacier.js');
    g.world.preload(x,z,null,1);
    return [g.iceTrial.race.best,g.world.getTileEntity(x,y,z).length];
  }),[score[0],0]);
  await page.keyboard.press('r');
  assert.deepEqual(await page.evaluate(()=>window.__game.player.pos.toArray()),spawn);
  assert.deepEqual(await run(),[8,3,0,3,true]);
  await page.keyboard.press('h');
  await page.waitForFunction(()=>window.__game.iceTrial.storm.strikes.length>0);
  assert.deepEqual(await page.evaluate(()=>{
    const t=window.__game.iceTrial;
    return [t.hard,t.race.next,t.race.best,t.normalRace.best,t.stormView.group.visible];
  }),[true,0,null,score[0],true]);
  const first=await run();
  assert.deepEqual(first.slice(0,2),[8,3]);
  assert.equal(first[2]&3,3);
  assert.equal(first[4],false);
  const hard=await page.evaluate(async()=>{
    const g=window.__game,r=g.iceTrial.race;
    await g.save(true);
    return {best:r.best,hits:r.hits,raw:r.elapsed};
  });
  assert(hard.hits>0);
  assert(Math.abs(hard.best-hard.raw-2*hard.hits+6)<1e-5);
  await enter(page);
  assert.deepEqual(await page.evaluate(()=>{
    const t=window.__game.iceTrial;
    return [t.hard,t.race.best,t.normalRace.best];
  }),[true,hard.best,score[0]]);
  await page.keyboard.press('r');
  const repeat=await run();
  assert.deepEqual(repeat,[8,3,0,first[3],true]);
  await page.keyboard.press('h');
  assert.deepEqual(await page.evaluate(()=>{
    const t=window.__game.iceTrial;
    return [t.race.best,t.storm.strikes.length,t.race.hits];
  }),[score[0],0,0]);
  assert.deepEqual(errors.get(),[]);
  await page.close();

  const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const touchErrors=collectPageErrors(phone);
  await enter(phone);
  await phone.locator('#ice-mode').tap();
  await phone.waitForFunction(()=>window.__game.iceTrial.hard);
  await phone.evaluate(()=>{
    const g=window.__game;
    g.touch.joystickOrigin={x:55,y:551};
    g.touch.updateJoystick(55,430);
  });
  await phone.waitForFunction(()=>window.__game.iceTrial.race.next===1 && window.__game.player.sprinting);
  await phone.locator('#ice-restart').tap();
  assert.deepEqual(await phone.evaluate(()=>{
    const g=window.__game;
    return [g.player.pos.toArray(),g.iceTrial.race.next];
  }),[spawn,0]);
  assert.deepEqual(touchErrors.get(),[]);
  console.log('Glacier skating, storm penalties, two leaderboards, cache, ghost, rewards and touch restart passed.');
}finally{
  await browser.close();
  await server.close();
}

import { DayNight } from '../daynight.js';
import { DimensionManager } from '../dimension.js';
import { FRONTIER_VERSION } from '../world/frontier.js';

const $ = id => document.getElementById(id);

// Independent from the game lifecycle. No player, world slot, inventory,
// simulation or autosave is started. The regular chunk and rendering code is used.
export function bindLookout(game) {
  const overlay = $('lookout'), open = $('btn-lookout');
  const { scene, camera, settings, graphics } = game;
  let view, frame, previous, pointer;
  function draw(now) {
    if (!view) return;
    const dt = Math.min(.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    const { world, daynight } = view;
    world.update(camera.position.x, camera.position.z);
    daynight.time = +$('lookout-time').value;
    daynight.update(0);
    scene.fog.near = world.renderDistance * 9.6;
    scene.fog.far = world.renderDistance * 17.92;
    graphics.render(dt,view);
    $('lookout-load').hidden = world.chunks.size >= 49;
    frame = requestAnimationFrame(draw);
  }
  function reset() {
    camera.position.set(30.5,66.12,37.5);
    camera.rotation.set(-.1,.78,0,'YXZ');
  }
  function close() {
    if (!view) return;
    cancelAnimationFrame(frame);
    const {world,daynight} = view;
    world.terrainWorker?.terminate();
    for (const chunk of world.chunks.values()) world.disposeMesh(chunk);
    for (const material of [world.matSolid,world.matFluid,world.matCross]) material.dispose();
    scene.remove(daynight.sun,daynight.ambient);
    scene.background=null;
    scene.fog=null;
    graphics.sea.material=null;
    camera.position.set(0,0,0);
    camera.rotation.set(0,0,0);
    pointer=view=null;
    overlay.hidden=true;
    document.body.classList.remove('viewing');
    $('title-screen').style.display='';
    open.focus();
  }
  open.onclick=()=>{
    if (view || game.running || game.starting) return;
    const world = new DimensionManager(scene,20260721,FRONTIER_VERSION).getOrCreate('overworld');
    world.renderDistance = Math.min(8,settings.get('renderDistance'));
    const daynight = new DayNight(scene,world);
    view={ world,daynight,scene,camera,settings };
    $('title-screen').style.display='none';
    document.body.classList.add('viewing');
    overlay.hidden=false;
    $('lookout-load').hidden=false;
    $('lookout-close').focus();
    reset();
    world.preload(camera.position.x,camera.position.z,null,1);
    previous=performance.now();
    frame=requestAnimationFrame(draw);
  };
  $('lookout-close').onclick=close;
  $('lookout-reset').onclick=reset;
  overlay.onpointerdown=e=>{
    if (e.target!==overlay) return;
    pointer={ id:e.pointerId,x:e.clientX,y:e.clientY };
    overlay.setPointerCapture(e.pointerId);
  };
  overlay.onpointermove=e=>{
    if(e.pointerId!==pointer?.id) return;
    camera.rotation.y+=(e.clientX-pointer.x)*.004;
    camera.rotation.x=Math.min(1.52,Math.max(-1.52,camera.rotation.x+(e.clientY-pointer.y)*.004));
    pointer.x=e.clientX;
    pointer.y=e.clientY;
  };
  overlay.onlostpointercapture=()=>{ pointer=null; };
  window.addEventListener('keydown',e=>{ if(view && e.code==='Escape') close(); });
}

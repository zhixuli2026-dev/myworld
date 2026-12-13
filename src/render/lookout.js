import { FrontierSky } from '../world/frontier-sky.js';
import { DayNight } from '../daynight.js';
import { DimensionManager } from '../dimension.js';
import { FRONTIER_VERSION } from '../world/frontier.js';
import { env } from './environment.js';
import { ICE_SEED,FROST_Z } from '../world/glacier.js';
import { IceStorm } from '../ice-storm.js';
import { IceStormView } from './ice-storm.js';

const $ = id => document.getElementById(id);

// These are seed and camera bookmarks. Materials, terrain, sunlight and water
// are shared with the game. The preview owns no player slot or save timers.
const places = {
  camp: ['水边营地',20260721,30.5,66.12,37.5,.78,-.10],
  glacier: ['冰刺之地',ICE_SEED,.5,65.12,FROST_Z+48.5,0,.19],
  blizzard: ['冰刺之地 · 冰刺暴风雪',ICE_SEED,.5,64.9,FROST_Z+48.5,0,.19],
  spires: ['冰刺之地 · 冰川俯瞰',ICE_SEED,-21.5,95,FROST_Z+57,-.36,-.28],
  vault: ['冰刺之地 · 冰下秘窟',ICE_SEED,-27.5,55.62,FROST_Z+40.5,Math.PI/2,-.16],
  meadow: ['花原山谷',42,0,80.62,0,.12,-.18],
  forest: ['林间山脊',1729,-77,92.62,-77,.31,-.22],
  shoreline: ['沙砾海岸',1729,88,68.62,88,.47,-.18],
  seabed: ['浅海水下',1729,0,61.62,-11,1.08,-.15],
  dunes: ['流沙丘',42,88,77.62,165,.27,-.18],
  winter: ['雪松林',42,22,93.62,-22,.08,-.27,'overworld','snow'],
  alpine: ['霜脊高地',42,-22,107.62,-55,-.55,-.18],
  rain: ['雨中湿地',1729,-44,67.62,-88,-.17,-.07,'overworld','rain'],
  cave: ['火把石窟',42,-11.5,45.62,11.5,1.57,-.16],
  nether: ['下界熔岩海',42,-55,36.62,-35,.14,-.11,'nether'],
  end: ['末地浮岛',42,11,56.62,21,.53,.08,'end'],
};

export function bindLookout(game) {
  const overlay=$('lookout'), open=$('btn-lookout');
  const {scene,camera,settings,graphics}=game;
  const select=$('lookout-place'), time=$('lookout-time');
  for(const [id,[name]] of Object.entries(places)) select.add(new Option(name,id));
  let view,frame,previous,pointer;

  function draw(now) {
    if (!view) return;
    const dt=Math.min(.05,Math.max(0,(now-previous)/1000));
    previous=now;
    const {world,daynight,frontierSky:sky}=view;
    world.update(camera.position.x,camera.position.z);
    daynight.time=+time.value;
    daynight.update(0);
    if (view.cameraFluid) {
      scene.fog.color.setHex(0x126271);
      scene.background=scene.fog.color;
      scene.fog.near=.3;
      scene.fog.far=18+14*daynight.lightLevel;
      world.setFog(scene.fog.near,scene.fog.far,scene.fog.color);
      world.setSkyLight(Math.max(.28,.12+daynight.lightLevel*.88),scene.fog.color);
    } else if (world.name==='overworld') {
      scene.fog.near=world.renderDistance*9.6;
      scene.fog.far=world.renderDistance*17.92;
      if(sky) {
        const snow=sky.kind==='snow';
        scene.fog.near=Math.min(scene.fog.near,snow?13:21);
        scene.fog.far=Math.min(scene.fog.far,snow?45:60);
      }
    } else {
      const end=world.name==='end';
      scene.fog.color.setHex(end ? 0x0a0818 : 0x330a08);
      scene.fog.near=end ? 20 : 25;
      scene.fog.far=end ? 120 : 90;
      world.setSkyLight(end ? .5 : .45,scene.fog.color);
      world.setFog(scene.fog.near,scene.fog.far,scene.fog.color);
    }
    if (sky) {
      sky.clock+=dt;
      if (sky.rain.visible) sky.animatePrecipitation(sky.rain,camera.position,15,2);
      if (sky.snow.visible) sky.animatePrecipitation(sky.snow,camera.position,2.1,1);
    }
    if(view.iceStorm){
      view.iceStorm.tick(dt,world,{pos:camera.position,yaw:camera.rotation.y},'watch');
      view.stormView.update(view.iceStorm,dt);
    }
    graphics.render(dt,view);
    $('lookout-load').hidden=world.chunks.size>=Math.min(49,(world.renderDistance*2+1)**2);
    frame=requestAnimationFrame(draw);
  }

  function reset() {
    const [,,x,y,z,yaw,pitch]=places[select.value];
    camera.position.set(x,y,z);
    camera.rotation.set(pitch,yaw,0,'YXZ');
  }

  function release() {
    cancelAnimationFrame(frame);
    const {world,daynight,frontierSky:sky}=view;
    world.terrainWorker?.terminate();
    view.stormView?.dispose();
    if (sky) for (const m of [sky.rain,sky.snow]) {
      scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    for(const chunk of world.chunks.values())world.disposeMesh(chunk);
    for(const material of [world.matSolid,world.matFluid,world.matCross])material.dispose();
    scene.remove(daynight.sun,daynight.ambient);
    scene.background=null;
    scene.fog=null;
    graphics.sea.material=null;
    env.storm.value=env.wetness.value=env.blizzard.value=0;
    camera.position.set(0,0,0);
    camera.rotation.set(0,0,0);
    pointer=view=null;
  }

  function close() {
    if(!view)return;
    release();
    overlay.hidden=true;
    document.body.classList.remove('viewing');
    $('title-screen').style.display='';
    open.focus();
  }

  function start() {
    const [,seed,,,,,,realm='overworld',weather]=places[select.value];
    const world=new DimensionManager(scene,seed,FRONTIER_VERSION).getOrCreate(realm);
    world.renderDistance=Math.min(8,settings.get('renderDistance'));
    time.disabled=realm!=='overworld' || select.value==='cave' || select.value==='vault';
    view={world,daynight:new DayNight(scene,world),scene,camera,settings,cameraFluid:select.value==='seabed'};
    if(select.value==='cave') view.inventory={selectedStack:{key:'torch'}};
    if(select.value==='blizzard'){
      view.iceStorm=new IceStorm();
      view.stormView=new IceStormView(scene);
    }
    if(weather){
      const sky=view.frontierSky=new FrontierSky(scene,seed);
      sky.kind=weather;
      sky.rain.visible=weather==='rain';
      sky.snow.visible=weather==='snow';
    }
    $('lookout-load').hidden=false;
    reset();
    world.preload(camera.position.x,camera.position.z,null,1);
    previous=performance.now();
    frame=requestAnimationFrame(draw);
  }
  open.onclick=()=>{
    if(view || game.running || game.starting)return;
    $('title-screen').style.display='none';
    document.body.classList.add('viewing');
    overlay.hidden=false;
    $('lookout-close').focus();
    start();
  };
  select.onchange=()=>{
    if(!view)return;
    release();
    if(select.value==='glacier' || select.value==='blizzard')time.value='.95';
    if(select.value==='spires')time.value='.68';
    start();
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

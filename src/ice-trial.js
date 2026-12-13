import { IceRace, timeLabel, bonus, gold, penalty, atIceStart } from './ice-race.js';
import { IceStorm, RADIUS, WARNING } from './ice-storm.js';
import { IceStormView } from './render/ice-storm.js';
import { GATES, START, SHARDS, FROST_Z, ICE_Y, ICE_SLOT, distToBasin } from './world/glacier.js';
import { IceTrail } from './render/ice-trail.js';
import { ItemStack } from './inventory.js';
import './ice-trial.css';

const $=id=>document.getElementById(id);
const prizes=[
  ['frost_mantle',1,'耐寒外衣'],['frost_lamp',8,'冰晶灯 × 8'],['diamond',3,'钻石 × 3'],
];
const stormPrizes=[
  ['survey_lantern',4,'棱镜提灯 × 4'],['frost_lamp',16,'冰晶灯 × 16'],['diamond',6,'钻石 × 6'],
];

export class IceTrial {
  constructor(game,saved) {
    this.game=game;
    this.normalRace=new IceRace(saved);
    this.stormRace=new IceRace(saved?.stormRace);
    this.hard=saved?.hard===true;
    this.storm=new IceStorm(saved?.blizzard);
    this.reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    this.wind=0;
    this.visible=false;
    this.dedicated=game.saveSlot===ICE_SLOT;
    this.hud=$('ice-hud');
    this.canvas=$('ice-map');
    this.redraw=0;
    this.skateSound=0;
    $('ice-restart').onclick=()=>this.restart();
    $('ice-mode').onclick=()=>this.toggleMode();
  }

  get race(){return this.hard?this.stormRace:this.normalRace}

  serialize(){
    return {...this.normalRace.serialize(),hard:this.hard,
      stormRace:this.stormRace.serialize(),blizzard:this.storm.serialize()};
  }

  toggleMode(){
    const g=this.game;
    if(!this.visible || g.paused || g.player.dead || g.ui.hasOpenPanel())return;
    if(this.race.active){
      g.ui.toast(g.touch.active?'请先点重来再切换模式':'按 R 回起点后可切换模式');
      return;
    }
    if(this.race.result)this.restart();
    this.hard=!this.hard;
    this.race.reset();
    this.storm.reset();
    this.redraw=0;
    g.markSaveDirty();
    g.audio.tone(this.hard?659:440,.48,'sine',.24);
  }

  cameraShake(){
    if(!this.storm.shock || this.reduceMotion.matches)return null;
    const scale=this.storm.shock*.012;
    return {pitch:scale*Math.sin(this.storm.shock*31),roll:scale*.53*Math.sin(this.storm.shock*19)};
  }

  weather(dt,mode){
    const g=this.game,s=this.storm;
    const hit=s.tick(dt,g.world,g.player,mode,this.race);
    if(s.strength || s.strikes.length)this.stormView??=new IceStormView(g.scene);
    this.stormView?.update(s,dt);
    this.wind-=dt;
    if(this.wind<=0 && s.strength>.1 && !s.cover){
      g.audio.noise(1.34,390+125*Math.sin(s.phase),'lowpass',.12*s.strength);
      this.wind=.66;
    }
    if(s.whistle && !s.cover){
      g.audio.tone(970,.62,'sine',.078*s.whistle,-620);
      g.audio.noise(.64,2350,'bandpass',.15*s.whistle);
    }
    if(s.impact){
      const gain=s.impact*(s.cover ? .16 : 1);
      g.audio.tone(126,.4,'sine',.64*gain,-76);
      g.audio.noise(.31,3950,'highpass',.28*gain);
      g.audio.noise(.58,480,'lowpass',.68*gain);
    }
    if(s.mode==='wild' && !this.visible && Number.isFinite(s.danger) && !this.warned)
      g.ui.toast('冰刺将落下，快离开蓝色光圈！',1600);
    this.warned=Number.isFinite(s.danger);
    if(hit){
      if(mode==='race'){
        this.race.hits++;
        this.race.boost=0;
      } else if(!g.rules.keepInventory){
        g.player.damage(g.player.fieldGear?.warm?1:3,'冰刺暴风雪');
      }
      g.markSaveDirty();
      this.redraw=0;
    }
  }

  launch(){
    const {world,player,daynight,inventory}=this.game;
    world.preload(START.x,FROST_Z+START.z,null,2);
    player.setSpawn(START.x+.5,ICE_Y,FROST_Z+START.z+.5);
    player.yaw=0;
    player.pitch=.14;
    daynight.time=.923;
    inventory.add('iron_pickaxe',1);
    inventory.add('bread',4);
    inventory.add('snow',16);
  }

  restart(){
    const g=this.game,p=g.player;
    if(!this.visible || p.dead || g.ui.hasOpenPanel() || g.paused || g.boat.riding ||
      g.world.name!=='overworld' || (!this.dedicated && !this.race.next))return;
    const {x,z}=START,wz=FROST_Z+z;
    g.world.preload(x,wz,null,1);
    // Find a clear landing without replacing blocks placed by the player.
    const spot=[[0,0],[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0],[0,-2]].find(([dx,dz])=>
      g.world.isSolid(x+dx,ICE_Y-1,wz+dz) && !g.world.getBlock(x+dx,ICE_Y,wz+dz) &&
      !g.world.getBlock(x+dx,ICE_Y+1,wz+dz));
    if(!spot){g.ui.toast('起点已被改建，请清空冰面上方两格。');return}
    g.resetHeldInputs();
    g.journeyPlay.cancelReturn();
    g.fishing.reset();
    p.pos.set(x+spot[0]+.5,ICE_Y,wz+spot[1]+.5);
    p.vel.set(0,0,0);
    p.yaw=0;p.pitch=.09;p.iceBoost=0;p.fallStart=null;
    p.updateCamera();
    this.race.reset();this.redraw=0;
    this.storm.reset();
    g.markSaveDirty();
    g.audio.tone(392,.33,'sine',.25,196);
  }

  hide(){
    if(this.trail)this.trail.group.visible=false;
    this.hud.hidden=true;
    this.game.player.iceBoost=0;
    this.visible=false;
    document.body.classList.remove('racing');
    this.race.reset();
    if(this.game.player.dead || this.game.world.name!=='overworld'){
      this.storm.reset(true);
      if(this.stormView)this.stormView.group.visible=false;
    }
  }

  feedback(event) {
    const g=this.game, race=this.race;
    g.markSaveDirty();
    if(event==='finish'){
      const gifts=[];
      (this.hard?stormPrizes:prizes).forEach(([key,count,name],index)=>{
        if(race.result.unlocked&(1<<index)){
          g.returnToInventory(new ItemStack(key,count));
          gifts.push(name);
        }
      });
      if(gifts.length){
        g.ui.updateHotbar();
        g.ui.toast('首次达成 · '+gifts.join('、'),4500);
      }
      [523,659,784,1047].forEach((hz,i)=>g.audio.tone(hz,.84,'sine',.29,0,i*.12));
      g.save(true).catch(e=>console.warn('冰原成绩保存失败',e));
    } else if(event==='crystal'){
      g.audio.tone(787,.53,'sine',.32,800);
      g.audio.noise(.39,2240,'bandpass',.11);
    } else {
      const hz=[330,392,440,494,523,659,784][race.next-1];
      g.audio.tone(hz,.45,'sine',.31);
      g.audio.tone(hz*2,.23,'sine',.12,0,.05);
    }
    this.redraw=0;
  }

  tick(dt) {
    const g=this.game,p=g.player,race=this.race;
    const {x,y,z}=p.pos;
    const near=g.world.name==='overworld' && !!g.world.gen.glacier && !p.dead &&
      distToBasin(x,z)<77;
    const gallery=near && y>=50 && y<60 && x>=-60 && x<=-19 && Math.abs(z-FROST_Z-40)<=11;
    if(gallery && !this.inGallery)g.ui.toast('冰下秘窟 · 跳过灯台取宝，跌落后沿木阶返回',4800);
    this.inGallery=gallery;
    const refuge=near && x>=-20 && x<=-9 && Math.abs(z-FROST_Z-40)<=5 && y>=60 && y<67;
    if(refuge && !this.inRefuge && !gallery)g.ui.toast('冰原木屋 · 沿地板下的台阶进入冰下秘窟',3500);
    this.inRefuge=refuge;
    if(!near || gallery || y<ICE_Y-4 || y>ICE_Y+9 || g.boat.riding || p.fly){
      if(this.visible || race.active)this.hide();
      if(this.stormView)this.stormView.group.visible=false;
      this.storm.reset(true);
      return;
    }
    if(refuge || (!this.visible && !this.dedicated && !race.active && !atIceStart(p.pos))){
      if(this.visible || race.active)this.hide();
      this.weather(dt,'wild');
      return;
    }
    if(!this.visible) {
      this.visible=true;
      this.trail??=new IceTrail(g.scene);
      this.hud.hidden=false;
      document.body.classList.add('racing');
    }
    const mode=race.result?'calm':race.active?(this.hard?'race':'calm'):this.hard?'watch':'wild';
    this.weather(dt,mode);
    if(p.dead)return;
    const event=race.tick(dt,p.pos);
    if((event==='gate' && race.next===1) || event==='finish')this.storm.reset();
    p.iceBoost=race.boost;
    if(event)this.feedback(event);
    this.trail.update(race,g,dt);
    this.skateSound-=dt;
    const speed=Math.hypot(p.vel.x,p.vel.z);
    if(this.skateSound<=0 && p.onGround && speed>6.7){
      g.audio.noise(.15,1760+speed*55,'highpass',.014);
      this.skateSound=.20;
    }
    this.redraw-=dt;
    if(this.redraw<=0) {this.redraw=.052;this.updateHud(speed)}
  }

  updateHud(speed){
    const {race,game:g,storm:s,hard}=this;
    const touch=g.touch.active;
    const state=race.result ? (race.result.pb?'刷新纪录':'本圈完成') :
      race.active ? (hard?'困难 · ':'')+'冰拱  '+race.next+' / '+GATES.length : '冰刺之地';
    $('ice-stage').textContent=state;
    $('ice-time').textContent=race.next ? timeLabel(race.time) : hard?'冰刺雨 · 困难':'追光竞速';
    $('ice-record').textContent=race.best?'最佳 '+timeLabel(race.best):'金牌 '+gold+' 秒内';
    $('ice-gems').textContent='◆ '+race.crystals+' / '+SHARDS.length;
    $('ice-motion').textContent=race.result ? '原时 '+timeLabel(race.elapsed) :
      (race.boost>0?'加速  ':'')+Math.round(speed)+' 格/秒';
    $('ice-restart').hidden=!touch || (!this.dedicated && !race.next);
    const mode=$('ice-mode');
    mode.hidden=race.active;
    mode.setAttribute('aria-pressed',String(hard));
    mode.textContent=(touch?'':'H  ·  ')+(hard?'切回普通赛':'冰刺雨挑战 · 困难');
    const warning=$('ice-alert');
    warning.hidden=!s.slow && !Number.isFinite(s.danger);
    if(!warning.hidden)warning.textContent=s.slow ?
      (hard && race.active?'命中  +'+penalty+' 秒':'冰刺命中 · 减速'):'离开光圈  '+s.danger.toFixed(1)+' 秒';
    const brake=touch?'潜行制动':'X 制动';
    const retry=touch?'点重来':'R 重来';
    let hint;
    if(race.result)hint=(hard?'困难 · ':'')+(race.time<=gold?'金牌':race.time<=26?'银牌':'铜牌')+
      ' · 晶石减 '+(bonus*race.crystals)+' 秒'+(hard?' · 命中加 '+(penalty*race.hits)+' 秒':'')+' · '+retry;
    else if(race.active && hard)hint=(race.boost>0?'晶石加速':brake)+' · 命中 '+race.hits+' 次 · '+retry;
    else if(race.active)hint=race.boost>0?'晶石加速 · 用时减 '+bonus+' 秒' :
      race.crystals===0 && race.next<3 ? '追金色箭头 · 蓝晶石加速并减 2 秒' : brake+' · '+retry;
    else if(hard)hint='穿拱开赛 · 避开光圈 · 命中 +'+penalty+' 秒';
    else if(s.strength>.2)hint='冰刺暴风雪 · 躲开光圈，或进木屋避险';
    else if(!atIceStart(g.player.pos) && this.dedicated)hint='冰拱竞速 · 木屋下探宝 · '+retry;
    else hint=(touch?'满推摇杆冲刺':'W 前进 · Shift 冲刺')+' · 穿过冰拱开始计时 · '+brake;
    $('ice-help').textContent=hint;
    this.hud.classList.toggle('complete',!!race.result);
    this.hud.classList.toggle('boosting',race.boost>0);
    this.drawRoute();
  }

  drawRoute(){
    const ctx=this.canvas.getContext('2d');
    const {player}=this.game, {next,collected,active}=this.race;
    const x=player.pos.x-.5,z=player.pos.z-FROST_Z-.5;
    ctx.setTransform(2,0,0,2,108,102);
    ctx.clearRect(-54,-51,108,108);
    ctx.lineCap='round';
    let prev=START;
    for(const [i,p]of GATES.entries()){
      ctx.beginPath();ctx.moveTo(prev.x,prev.z);ctx.lineTo(p.x,p.z);
      ctx.strokeStyle=i<next?'#78f0cd':i===next?'#ffce75':'#b4d7e176';
      ctx.lineWidth=i===next?2.25:1.35;ctx.stroke();
      prev=p;
    }
    for(const [i,p]of GATES.entries()){
      ctx.beginPath();ctx.arc(p.x,p.z,i===next?3.7:2.35,0,Math.PI*2);
      ctx.fillStyle=i<next?'#78f0cd':i===next?'#ffce75':'#d1ede9';ctx.fill();
    }
    for(const [i,p]of SHARDS.entries())if(!(collected&(1<<i))){
      ctx.fillStyle='#50dfff';ctx.save();ctx.translate(p.x,p.z);ctx.rotate(.785);
      ctx.fillRect(-2,-2,4,4);ctx.restore();
    }
    if(active && this.race.record.length) {
      const j=2*Math.floor(this.race.elapsed*10),r=this.race.record;
      if(j+1<r.length){ctx.fillStyle='#ebaeff';ctx.beginPath();ctx.arc(.1*r[j],.1*r[j+1],2,0,Math.PI*2);ctx.fill()}
    }
    for(const s of this.storm.strikes)if(s.age<0 && s.age>=-WARNING){
      ctx.beginPath();ctx.arc(s.x-.5,s.z-FROST_Z-.5,RADIUS,0,Math.PI*2);
      ctx.fillStyle=s.age<-.6?'#5cdbfb':'#ff805d';ctx.fill();
    }
    ctx.save();ctx.translate(Math.max(-48,Math.min(48,x)),Math.max(-44,Math.min(50,z)));
    ctx.rotate(-player.yaw);ctx.beginPath();
    ctx.moveTo(0,-6);ctx.lineTo(4,4);ctx.lineTo(0,2.2);ctx.lineTo(-4,4);ctx.closePath();
    ctx.fillStyle='white';ctx.strokeStyle='#14374c';ctx.lineWidth=1.4;ctx.stroke();ctx.fill();ctx.restore();
    const gate=GATES[next];
    if(gate){
      const bearing=Math.atan2(gate.x-x,z-gate.z)+player.yaw;
      $('ice-arrow').style.transform='rotate('+bearing+'rad)';
      $('ice-dist').textContent=Math.round(Math.hypot(gate.x-x,gate.z-z))+' 格';
    }
  }
}

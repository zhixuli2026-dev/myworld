import { FROST_Z, GATES, ICE_Y, SHARDS, START } from './world/glacier.js';

const limit=1800; // Record at most three minutes of the best line, at 10 Hz.
const countBits=n=>(n&1)+((n>>1)&1)+((n>>2)&1);
export const atIceStart=p=>Math.hypot(p.x-START.x-.5,p.z-FROST_Z-START.z-.5)<6 && Math.abs(p.y-ICE_Y)<2;
export const timeLabel=s=>Math.max(0,s).toFixed(2)+' 秒';
export const bonus=2;
export const penalty=2;
export const gold=16;
const cleanPath=path=>Array.isArray(path) && path.length<=limit*2 && path.length%2===0 &&
  path.every(n=>Number.isInteger(n) && Math.abs(n)<1000) ? path.slice() : [];

// Simulation time stops on pause. Store local coordinates in tenths of a
// block so a record can be replayed without recording input or video.
export class IceRace {
  constructor(data={}) {
    data??={};
    this.best=Number.isFinite(data.best) && data.best>0 ? data.best : null;
    this.record=cleanPath(data.record);
    this.earned=data.earned&7;
    this.reset();
    if(Number.isInteger(data.next) && data.next>0 && data.next<GATES.length &&
        Number.isFinite(data.elapsed) && data.elapsed>=0) {
      this.next=data.next;
      this.collected=data.collected&7;
      this.elapsed=data.elapsed;
      this.hits=Number.isSafeInteger(data.hits) && data.hits>=0 ? data.hits : 0;
      this.path=cleanPath(data.path);
      this.boost=Number.isFinite(data.boost)?Math.max(0,Math.min(data.boost,1.7)):0;
    }
  }
  reset(){
    this.elapsed=this.next=this.collected=this.boost=this.hits=0;
    this.result=null;
    this.path=[];
  }
  serialize(){
    const {best,record,earned,next,elapsed,collected,path,boost,hits}=this;
    return {best,record,earned,...(this.active ? {next,elapsed,collected,path,boost,hits}: {})};
  }
  get active(){return this.next>0 && !this.result}
  get crystals(){return countBits(this.collected)}
  get time(){return Math.max(0,this.elapsed+penalty*this.hits-bonus*this.crystals)}

  tick(dt,position){
    if(this.result)return;
    const x=position.x-.5,z=position.z-FROST_Z-.5;
    if(this.active){
      this.elapsed+=dt;
      this.boost=Math.max(0,this.boost-dt);
      if(this.path.length<limit*2 && this.elapsed*10>=this.path.length/2)
        this.path.push(Math.round(x*10),Math.round(z*10));
    }
    if(position.y<ICE_Y-.35 || position.y>ICE_Y+2.4)return;
    for(let i=0;i<SHARDS.length;i++) {
      const s=SHARDS[i];
      if(s.leg!==this.next || (this.collected&(1<<i)))continue;
      if(Math.hypot(x-s.x,z-s.z)<2.15){
        this.collected|=1<<i;
        this.boost=1.7;
        return 'crystal';
      }
    }
    const gate=GATES[this.next];
    const dx=Math.abs(x-gate.x), dz=Math.abs(z-gate.z);
    if((gate.axis==='x'?dx:dz)>.85 || Math.max(dx,dz)>4.21)return;
    if(!this.next)this.path.push(Math.round(x*10),Math.round(z*10));
    this.next++;
    if(this.next<GATES.length)return 'gate';
    const pb=!this.best || this.time<this.best;
    if(pb){
      this.best=this.time;
      this.record=this.path;
    }
    const rewards=1 | (this.crystals===SHARDS.length?2:0) | (this.time<=gold?4:0);
    this.result={pb,unlocked:rewards&~this.earned};
    this.earned|=rewards;
    this.boost=0;
    return 'finish';
  }
}

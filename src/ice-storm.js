import { B, BLOCKS } from './blocks.js';
import { mulberry32 } from './noise.js';
import { WORLD_HEIGHT } from './world/chunk.js';
import { GATES, ICE_Y, FROST_Z } from './world/glacier.js';
import { atIceStart } from './ice-race.js';

export const WARNING=2, AFTERMATH=3.6, RADIUS=2.2, MAX_STRIKES=32;
const period=72;
const clamp=x=>Math.max(0,Math.min(1,x));
const finite=(value,max)=>Number.isFinite(value) && value>=0 && value<=max ? value : 0;

// Check the loaded column, including glass and roofs added during a warning.
// An unloaded chunk never qualifies as open sky.
export function openSky(world,x,z,floor=ICE_Y){
  const chunk=world.getChunk(x>>4,z>>4);
  if(!chunk)return false;
  for(let y=Math.max(0,floor);y<WORLD_HEIGHT;y++){
    const id=chunk.get(x&15,y,z&15);
    if(id && BLOCKS[id]?.solid)return false;
  }
  return true;
}
function canLand(world,x,z){
  x=Math.floor(x);z=Math.floor(z);
  return world.getBlock(x,ICE_Y-1,z)===B.lake_ice && openSky(world,x,z);
}

// Times and targets are simulation state. The renderer only reads them.
// Negative age is the countdown to impact, positive age is the debris lifetime.
export class IceStorm {
  constructor(saved={}){
    this.phase=finite(saved?.phase,period);
    this.strength=finite(saved?.strength,1);
    this.slow=finite(saved?.slow,1.1);
    this.delay=finite(saved?.delay,2);
    this.wave=finite(saved?.wave,100000)|0;
    this.mode=saved?.mode;
    this.strikes=[];
    if(Array.isArray(saved?.strikes))for(const s of saved.strikes.slice(0,MAX_STRIKES)){
      if(s && Math.abs(s.x)<80 && Math.abs(s.z-FROST_Z)<80 &&
        Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.seed) &&
        s.age>=-3 && s.age<AFTERMATH && Number.isFinite(s.age))
        this.strikes.push({x:s.x,z:s.z,age:s.age,seed:s.seed});
    }
    this.shock=0;
    this.danger=Infinity;
    this.cover=false;
  }

  serialize(){
    const {phase,strength,slow,delay,wave,mode,strikes}=this;
    return {phase,strength,slow,delay,wave,mode,strikes:strikes.map(s=>({...s}))};
  }

  reset(clearSky=false){
    this.strikes.length=0;
    this.wave=this.delay=this.shock=this.slow=0;
    this.danger=Infinity;
    if(clearSky)this.strength=0;
  }

  volley(world,p,race){
    const {x,z}=p.pos;
    const rand=mulberry32((world.seed|0)^Math.imul(this.wave+1,0x27d4eb2d));
    const racing=this.mode==='race';
    const gate=racing && GATES[race.next];
    const heading=gate ? Math.atan2(x-gate.x-.5,z-gate.z-FROST_Z-.5) : p.yaw;
    const dx=-Math.sin(heading),dz=-Math.cos(heading);
    const mark=(wx,wz,lag)=>{
      if(this.strikes.length>=MAX_STRIKES)return false;
      const xx=Math.floor(wx)+.5,zz=Math.floor(wz)+.5;
      if(this.strikes.some(s=>(s.x-xx)**2+(s.z-zz)**2<18) || !canLand(world,xx,zz))return false;
      this.strikes.push({x:xx,z:zz,age:-WARNING-lag,seed:rand()});
      return true;
    };
    const add=(u,v,lag)=>mark(x+dx*u-dz*v,z+dz*u+dx*v,lag);
    if(racing){
      // Aim along the current leg, leaving room to go round either side.
      const reach=Math.min(23,Math.max(9,Math.hypot(p.vel.x,p.vel.z)*WARNING));
      const ahead=Math.min(reach,Math.hypot(x-gate.x-.5,z-gate.z-FROST_Z-.5)-3);
      if(ahead>=5)add(ahead,(rand()-.5)*2,0);
      else add(7,rand()>.5?3:-3,0);
    } else if(!atIceStart(p.pos) && this.wave%3===2 && !this.cover) {
      add(0,0,0);
    }
    for(let i=0;i<3;i++){
      for(let attempt=0;attempt<8;attempt++){
        const reach=4+rand()*(racing?24:16);
        const side=(i===0?-1:i===1?1:rand()-.5)*(1+rand()*(2+reach*.45));
        if(add(reach,side,.12+i*.27))break;
      }
    }
    // Show the next wave across a bend while the skater is still on this
    // leg. Stagger the two sides so the centre lane remains passable.
    const next=racing && GATES[race.next+1];
    if(next){
      const u=next.x-gate.x,v=next.z-gate.z;
      const length=Math.hypot(u,v);
      const gap=Math.hypot(x-gate.x-.5,z-gate.z-FROST_Z-.5);
      for(const side of [-1,1]){
        const along=clamp((33+side*4-gap)/length);
        const t=Math.min(.84,Math.max(.18,along)),offset=side*3.65/length;
        mark(gate.x+.5+u*t-v*offset,gate.z+FROST_Z+.5+v*t+u*offset,.28+side*.19);
      }
    }
    this.wave++;
  }

  tick(dt,world,p,mode,race){
    if(this.mode!==mode){
      this.reset();
      this.mode=mode;
    }
    if(mode==='wild')this.phase=(this.phase+dt)%period;
    const natural=clamp((this.phase-18)/4)*clamp((44-this.phase)/5);
    const target=mode==='wild'?natural:mode==='calm'?0:1;
    this.strength+=Math.max(-dt*.52,Math.min(dt*.58,target-this.strength));
    this.cover=this.strength>0 && !openSky(world,Math.floor(p.pos.x),Math.floor(p.pos.z),Math.floor(p.pos.y+1.5));
    this.slow=Math.max(0,this.slow-dt);
    this.shock=Math.max(0,this.shock-dt*3.1);
    this.danger=Infinity;
    this.impact=this.whistle=0;
    let hit=false;
    this.delay=Math.max(0,this.delay-dt);
    for(let i=this.strikes.length-1;i>=0;i--){
      const s=this.strikes[i],before=s.age;
      s.age+=dt;
      if(s.age>=AFTERMATH || (before<0 && !canLand(world,s.x,s.z))){
        this.strikes.splice(i,1);
        continue;
      }
      if(before>=0)continue;
      const distance=Math.hypot(s.x-p.pos.x,s.z-p.pos.z);
      const close=clamp(1-distance/26);
      const inside=!this.cover && distance<RADIUS && p.pos.y>=ICE_Y-.3 && p.pos.y<ICE_Y+3;
      if(before<-.82 && s.age>=-.82)this.whistle=Math.max(this.whistle,close);
      if(s.age<0){
        if(inside && s.age>=-WARNING)this.danger=Math.min(this.danger,-s.age);
        continue;
      }
      this.impact=Math.max(this.impact,close);
      this.shock=Math.max(this.shock,close*close*(this.cover ? .18 : 1));
      if(inside && !this.slow){
        this.slow=1.1;
        hit=true;
      }
    }
    if(target>.55 && this.delay===0){
      this.volley(world,p,race);
      this.delay=mode==='race'?1.28:1.86;
    }
    return hit;
  }
}

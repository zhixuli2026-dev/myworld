import { B } from '../blocks.js';
import { mulberry32 } from '../noise.js';
import { SEA_LEVEL } from './chunk.js';

// A single named basin north of home. Local coordinates are block addresses,
// including for the gates. The simulation aims at the centres of these blocks.
export const FROST_Z = -256;
export const ICE_Y = SEA_LEVEL + 1;
export const ICE_SEED = 640317;
export const ICE_SLOT = 'glacier-run';
export const START = { x: 0, z: 48 };
export const CACHE = { x:-55, y:54, z:FROST_Z+40,
  loot:[['survey_lantern',3],['silk_rope',12],['trail_ration',3],['gold_ingot',4]] };
export const GATES = [
  [0, 32, 'z'], [-9, 9, 'z'], [-30, -13, 'z'], [-12, -39, 'x'],
  [17, -34, 'x'], [36, -10, 'z'], [31, 19, 'z'], [11, 42, 'x'],
].map(([x,z,axis])=>({x,z,axis}));
export const SHARDS = [
  { x:-24, z:3, leg:2 }, { x:5, z:-43, leg:4 }, { x:40, z:7, leg:6 },
];
export const course = [START,...GATES];
export const distToBasin = (x,z)=>Math.hypot(x,z-FROST_Z);
const smooth = t => (t=Math.min(1,Math.max(0,t)), t*t*(3-2*t));

function trail(x,z) {
  let nearest=Infinity;
  for(let i=1;i<course.length;i++){
    const a=course[i-1], b=course[i];
    const u=b.x-a.x, v=b.z-a.z;
    const t=Math.max(0,Math.min(1,((x-a.x)*u+(z-a.z)*v)/(u*u+v*v)));
    nearest=Math.min(nearest,(x-a.x-t*u)**2+(z-a.z-t*v)**2);
  }
  for (const p of SHARDS) {
    for(const other of [GATES[p.leg-1],GATES[p.leg]]) {
      const u=other.x-p.x, v=other.z-p.z;
      const t=Math.max(0,Math.min(1,((x-p.x)*u+(z-p.z)*v)/(u*u+v*v)));
      nearest=Math.min(nearest,(x-p.x-t*u)**2+(z-p.z-t*v)**2);
    }
  }
  return Math.sqrt(nearest);
}

// Precompute a compact list once per seed. Each chunk only draws its own
// intersection with the leaning, stepped ice needles, regardless of load order.
export class Glacier {
  constructor(seed) {
    const rand=mulberry32(seed^0x68b6d);
    this.spikes=[];
    const add=(x,z,height,width,leanX,leanZ)=>{
      if(trail(x,z)<width+6 || (x>=-25 && x<=-6 && z>=31 && z<=52))return;
      this.spikes.push({x,z,height,width,leanX,leanZ,phase:rand()*6.28});
    };
    // The tallest columns anchor the skyline, with clusters of shorter shards.
    for(const [x,z,h,r,a,b] of [
      [-13,24,24,4,-3,0],[14,25,34,5,5,-2],[20,30,13,2,1,1],
      [9,1,45,5.6,-5,-3],[-8,-14,33,4.5,-6,2],[18,-12,21,3.5,3,0],
      [-42,17,38,6,2,-6],[-49,-20,42,6,-6,4],[-15,-56,31,4,5,5],
      [10,-57,41,5,5,-3],[52,-13,36,4,-6,-3],[48,27,26,4,2,4],
      [5,58,30,4,4,0],[-33,48,33,5,-2,5],
    ]) add(x,z,h,r,a,b);
    for(let i=0;i<135;i++) {
      const x=Math.floor(rand()*202)-101, z=Math.floor(rand()*202)-101;
      const d=Math.hypot(x,z);
      if(d>103 || (d<48 && rand()<.74))continue;
      const h=Math.floor(7+rand()**1.75*31);
      add(x,z,h,1.6+h*.095,(rand()-.5)*h*.32,(rand()-.5)*h*.28);
    }
    for(const p of this.spikes.slice()){
      for(let i=0;i<3;i++){
        const angle=rand()*Math.PI*2,d=p.width+rand()*4;
        const h=Math.floor(3+p.height*(.12+.41*rand()));
        add(Math.round(p.x+d*Math.cos(angle)),Math.round(p.z+d*Math.sin(angle)),
          h,.91+h*.093,Math.cos(angle)*h*.21,Math.sin(angle)*h*.21);
      }
    }
  }

  terrain(x,wz,height,biome,detail,ridge) {
    const z=wz-FROST_Z;
    const d=Math.hypot(x,z);
    const radius=d+detail*5;
    if(radius>=143)return {height,biome};
    const rim=smooth((radius-53)/46);
    const rock=22+25*Math.abs(ridge)+18*detail+7*Math.sin(x*.093+z*.089);
    const drift=Math.max(0,detail*2.8+1.1+Math.sin(z*.26+x*.13)*.6);
    const core=radius<63 && trail(x,z)>5.4 ? Math.min(3,Math.floor(drift)) : 0;
    const rise=core+rim*Math.max(8,rock);
    const blend=smooth((radius-99)/44);
    const ground=Math.floor((SEA_LEVEL+rise)*(1-blend)+height*blend);
    if(radius>122)return {height:ground,biome:ground>SEA_LEVEL+2?'taiga':biome};
    const lake=ground===SEA_LEVEL && radius<67;
    return {height:ground,biome:'glacier',lake};
  }

  decorate(bx,wz,write,gen) {
    const bz=wz-FROST_Z;
    const put=(x,y,z,id)=>write(x,y,z+FROST_Z,id,true);
    for(const p of this.spikes) {
      const extent=p.width+Math.max(Math.abs(p.leanX),Math.abs(p.leanZ))+2;
      if(p.x<bx-extent || p.x>bx+15+extent || p.z<bz-extent || p.z>bz+15+extent)continue;
      const base=gen.heightAt(p.x,p.z+FROST_Z);
      for(let dy=-5;dy<p.height;dy++) {
        const t=Math.max(0,dy/p.height);
        const cx=Math.round(p.x+p.leanX*t),cz=Math.round(p.z+p.leanZ*t);
        const r=p.width*Math.pow(1-t,.72)*(.96+.07*Math.sin(p.phase+t*11));
        const reach=Math.floor(r);
        for(let x=Math.max(bx,cx-reach);x<=Math.min(bx+15,cx+reach);x++)
        for(let z=Math.max(bz,cz-reach);z<=Math.min(bz+15,cz+reach);z++) {
          const dx=Math.abs(x-cx), dz=Math.abs(z-cz);
          if(dx+dz>r*1.41 || (dy<7 && trail(x,z)<5.4))continue;
          const cap=dy>=p.height-1 || (t>.70 && dx+dz>r*1.22);
          put(x,base+dy,z,cap?B.snow:B.glacier);
        }
      }
    }
    for(const {x,z,axis} of GATES) {
      if(x<bx-8 || x>bx+23 || z<bz-8 || z>bz+23)continue;
      for(let cross=-7;cross<=7;cross++)for(let depth=-1;depth<=1;depth++){
        const u=x+(axis==='z'?cross:depth),v=z+(axis==='z'?depth:cross);
        const a=Math.abs(cross);
        const top=9-Math.floor(a*a*.114)-Math.abs(depth);
        const foot=a>=5?0:top-1-(a===4?2:0);
        for(let y=0;y<=top;y++){
          let id=y<foot ? 0 : y===top?B.snow:B.glacier;
          if(a===5 && y===2 && depth!==0)id=B.frost_lamp;
          put(u,ICE_Y+y,v,id);
        }
        put(u,SEA_LEVEL,v,B.lake_ice);
      }
    }
    if(bx<=-8 && bx+15>=-22 && bz<=47 && bz+15>=33) lodge(put);
    if(bx<=-16 && bx+15>=-61 && bz<=52 && bz+15>=28) vault(bx,bz,put);
  }
}

// Timber refuge with a walk-in doorway, warm windows and a deep pitched roof.
function lodge(put) {
  for(let i=-6;i<=6;i++) for(let j=-6;j<=6;j++) {
    const x=-15+i,z=40+j;
    const a=Math.abs(i),b=Math.abs(j);
    for(let y=0;y<=10;y++)put(x,ICE_Y+y,z,0);
    put(x,ICE_Y-1,z,B.snow);
    if(a<=5 && b<=5)put(x,ICE_Y-1,z,B.oak_planks);
    if(a<=4 && b<=4 && (a===4||b===4)){
      for(let y=0;y<5;y++){
        if(i===4 && b<=1 && y<3)continue;
        const window=(y===1||y===2) && (b===4 && a<=2 || a===4 && b===3);
        put(x,ICE_Y+y,z,window && (a===4 || i!==0)?B.frost_lamp:a===b || y===4 ? B.oak_log:B.oak_planks);
      }
      if(a===4)for(let y=5;y<9-b;y++)put(x,ICE_Y+y,z,B.oak_planks);
    }
    const roof=9-b;
    put(x,ICE_Y+roof,z,B.oak_log);
    put(x,ICE_Y+roof+1,z,B.snow);
  }
  for(let y=4;y<=11;y++)for(const i of [-18,-17])put(i,ICE_Y+y,42,B.stone_bricks);
  for(const z of [36,44]){
    for(let y=0;y<5;y++)put(-9,ICE_Y+y,z,B.oak_log);
    put(-9,ICE_Y+2,z+Math.sign(z-40),B.frost_lamp);
  }
  put(-17,ICE_Y,42,B.furnace);
  put(-16,ICE_Y,42,B.crafting_table);
  put(-16,ICE_Y,38,B.frost_lamp);
}

// A sunken gallery under the lodge, sealed from both the surface course
// and any procedural caves. The lower floor leads back to the first jump.
function vault(bx,bz,put) {
  const islands=[[-32,40],[-37,41],[-42,40],[-47,39]];
  for(let x=bx;x<bx+16;x++)for(let z=bz;z<bz+16;z++){
    const d=((x+42)/18)**2+((z-40)/11)**2;
    const w=Math.abs(z-40);
    if(d<1.12){
      const ridge=Math.sin(x*.73+z*.57)*.6+Math.cos(x*1.27-z*.63)*.4;
      const ceiling=61-Math.floor(d*3+1+ridge);
      const rim=d+.076*ridge;
      const ledge=x>=-29 || x<=-51;
      const pad=islands.some(([px,pz])=>Math.abs(x-px)<=1 && Math.abs(z-pz)<=1);
      const h=ledge || pad ? 53 : 50;
      const wall=rim>.93 || (w>5 && ridge>.72);
      for(let y=49;y<=61;y++) {
        const tip=w>3 && y>=ceiling-Math.floor(Math.max(0,ridge)*4);
        let id=wall || tip || y<=h || y>=ceiling ? B.glacier : 0;
        if(!wall && y===h && (ledge || pad))id=B.snow;
        if(y===53 && pad && islands.some(([px,pz])=>x===px && z===pz))id=B.frost_lamp;
        if(y===ceiling && w===4 && x%6===0)id=B.frost_lamp;
        put(x,y,z,id);
      }
    }
    if(x>=-28 && x<=-16 && w<=2){
      const floor=62-Math.min(9,-15-x);
      put(x,floor,z,B.oak_planks);
      for(let y=floor+1;y<=Math.min(62,floor+5);y++){
        const wall=w===2 || (y===floor+5 && x<=-20);
        put(x,y,z,wall ? w===2 && y===floor+2 && x%4===0 ? B.frost_lamp : B.glacier : 0);
      }
    }
  }
  for(let i=0;i<3;i++)for(let z=36;z<=37;z++)
    put(-32+i,51+i,z,i===2?B.frost_lamp:B.oak_planks);
  for(const z of [38,42]) {
    for(let y=54;y<=56;y++)put(CACHE.x,y,z,y===56?B.frost_lamp:B.glacier);
  }
  put(CACHE.x,CACHE.y,CACHE.z-FROST_Z,B.chest);
}

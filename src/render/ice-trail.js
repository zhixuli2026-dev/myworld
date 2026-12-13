import * as THREE from 'three';
import { FROST_Z,GATES,ICE_Y,SHARDS } from '../world/glacier.js';

// Mark the real course in world space, including in the planar reflection.
// Nothing here is a block or a raycast target.
export class IceTrail {
  constructor(scene){
    this.group=new THREE.Group();
    this.group.position.set(.5,ICE_Y,FROST_Z+.5);
    scene.add(this.group);
    this.group.visible=false;
    const crystal=new THREE.OctahedronGeometry(.56);
    const band=new THREE.TorusGeometry(.92,.033,5,40);
    const gold=new THREE.MeshBasicMaterial({color:new THREE.Color(3.8,1.53,.12)});
    const blue=new THREE.MeshBasicMaterial({color:new THREE.Color(.09,2.17,2.87)});
    const white=new THREE.MeshBasicMaterial({color:new THREE.Color(.97,1.9,2.1)});
    this.gate=new THREE.Group();
    this.group.add(this.gate);
    const shape=new THREE.Shape();
    shape.moveTo(-.6,.29);shape.lineTo(0,-.04);shape.lineTo(.6,.29);
    shape.lineTo(.6,.03);shape.lineTo(0,-.35);shape.lineTo(-.6,.03);shape.closePath();
    const vee=new THREE.ShapeGeometry(shape);
    for(let i=0;i<2;i++){
      const arrow=new THREE.Mesh(vee,gold);
      arrow.position.y=i*.48;
      this.gate.add(arrow);
    }
    this.line=new THREE.Group();
    this.group.add(this.line);
    for(let i=0;i<6;i++){
      const paint=new THREE.MeshBasicMaterial({
        color:new THREE.Color(2.3,1.19,.32),transparent:true,depthWrite:false,side:THREE.DoubleSide
      });
      const mark=new THREE.Mesh(vee,paint);
      mark.rotation.x=Math.PI/2;
      mark.scale.set(1.25,1.45,1);
      this.line.add(mark);
    }
    this.markers=SHARDS.map(s=>{
      const pivot=new THREE.Group();
      pivot.position.set(s.x,1.24,s.z);
      const gem=new THREE.Mesh(crystal,blue);
      gem.scale.set(.61,1.36,.61);
      const hoop=new THREE.Mesh(band,white);
      hoop.rotation.x=1.24;
      pivot.add(gem,hoop);
      this.group.add(pivot);
      return pivot;
    });
    this.echo=new THREE.Mesh(new THREE.IcosahedronGeometry(.28),new THREE.MeshBasicMaterial({
      color:new THREE.Color(1.38,.68,2.5),transparent:true,opacity:.72,depthWrite:false
    }));
    this.group.add(this.echo);
    this.time=0;
  }
  update(state,view,dt){
    this.group.visible=!state.result;
    if(!this.group.visible)return;
    this.time+=dt;
    const target=GATES[state.next];
    this.gate.position.set(target.x,3.19+Math.sin(this.time*3)*.18,target.z);
    this.gate.quaternion.copy(view.camera.quaternion);
    // Only mark the active leg. The line stays fixed to the ice through turns.
    this.line.visible=state.active;
    if(state.active){
      const from=GATES[state.next-1];
      const dx=target.x-from.x,dz=target.z-from.z;
      const length=Math.hypot(dx,dz);
      this.line.position.set(from.x,.026,from.z);
      this.line.rotation.y=Math.atan2(-dx,-dz);
      this.line.children.forEach((mark,i)=>{
        mark.position.z=-3-(length-6)*i/5;
        mark.material.opacity=.34+.42*Math.pow(.5+.5*Math.cos(this.time*5-i*1.34),3);
      });
    }
    for(const [i,gem] of this.markers.entries()){
      gem.visible=state.next===SHARDS[i].leg && !(state.collected&(1<<i));
      gem.rotation.y=this.time*1.92;
      gem.position.y=1.34+.22*Math.sin(this.time*2.4+i);
    }
    const index=state.elapsed*10,k=2*Math.floor(index);
    this.echo.visible=state.active && k+3<state.record.length;
    if(this.echo.visible){
      const value=i=>THREE.MathUtils.lerp(state.record[k+i],state.record[k+i+2],index%1)*.1;
      this.echo.position.set(value(0),.82,value(1));
    }
  }
}

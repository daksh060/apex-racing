import * as T from 'three';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import type { SurfaceAuthority } from '../world/SurfaceAuthority';

export type SkidKind='rubber'|'dirt'|'snow'|'wet';
interface TireState {x:number;z:number;valid:boolean;y?:number;last?:number}
const colors:Record<SkidKind,readonly [number,number,number]>={rubber:[.055,.046,.038],dirt:[.24,.16,.09],snow:[.39,.47,.53],wet:[.12,.19,.21]};

/** Circular persistent-ribbon pool. Wheels push points; each slot is four vertices. */
export class SkidMarks implements GameSystem {
  private readonly capacity:number;
  private readonly positions:Float32Array;
  private readonly color:Float32Array;
  private readonly indices:Uint32Array;
  private readonly tires:TireState[]=[{x:0,z:0,valid:false},{x:0,z:0,valid:false},{x:0,z:0,valid:false},{x:0,z:0,valid:false}];
  private readonly geometry=new T.BufferGeometry();
  private readonly material=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false,opacity:.88});
  private mesh?:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>;
  private authority:SurfaceAuthority;
  private engine!:GameEngine;
  private cursor=0;
  private filled=0;
  constructor(authority:SurfaceAuthority,capacity=8192){this.authority=authority;this.capacity=capacity;this.positions=new Float32Array(capacity*12);this.color=new Float32Array(capacity*16);this.indices=new Uint32Array(capacity*6)}

  init(engine:GameEngine):void {
    this.engine=engine;for(let i=0;i<this.capacity;i++){const v=i*4,k=i*6;this.indices[k]=v;this.indices[k+1]=v+1;this.indices[k+2]=v+2;this.indices[k+3]=v;this.indices[k+4]=v+2;this.indices[k+5]=v+3}
    this.geometry.setAttribute('position',new T.BufferAttribute(this.positions,3).setUsage(T.DynamicDrawUsage));
    this.geometry.setAttribute('color',new T.BufferAttribute(this.color,4).setUsage(T.DynamicDrawUsage));
    this.geometry.setIndex(new T.BufferAttribute(this.indices,1));this.geometry.setDrawRange(0,0);
    this.mesh=new T.Mesh(this.geometry,this.material);this.mesh.frustumCulled=false;engine.scene.add(this.mesh);
  }

  pushPoint(tire:number,x:number,z:number,width=.18,kind:SkidKind='rubber',height?:number):void {
    const state=this.tires[tire];if(!state)return;
    if(!state.valid){state.x=x;state.z=z;state.valid=true;state.y=height;return}
    const dx=x-state.x,dz=z-state.z,dist=Math.hypot(dx,dz);if(dist<.55)return;
    const sideX=dz/dist,sideZ=-dx/dist,currentHeight=height??this.authority.getSurfaceAt(x,z).height+.07,slot=this.cursor;
    const previousHeight=state.y??this.authority.getSurfaceAt(state.x,state.z).height+.07;state.y=height;
    const l=slot*12,leftX=x+sideX*width*.5,leftZ=z+sideZ*width*.5,rightX=x-sideX*width*.5,rightZ=z-sideZ*width*.5;
    this.positions[l]=state.x+sideX*width*.5;this.positions[l+1]=previousHeight;this.positions[l+2]=state.z+sideZ*width*.5;
    this.positions[l+3]=state.x-sideX*width*.5;this.positions[l+4]=this.positions[l+1];this.positions[l+5]=state.z-sideZ*width*.5;
    if(state.last!==undefined){
      const prev=state.last*12;
      for(let k=0;k<3;k++){this.positions[l+k]=this.positions[prev+9+k];this.positions[l+3+k]=this.positions[prev+6+k]}
    }
    this.positions[l+6]=rightX;this.positions[l+7]=currentHeight;this.positions[l+8]=rightZ;
    this.positions[l+9]=leftX;this.positions[l+10]=currentHeight;this.positions[l+11]=leftZ;
    const rgb=colors[kind],c=slot*16;for(let v=0;v<4;v++){this.color[c+v*4]=rgb[0];this.color[c+v*4+1]=rgb[1];this.color[c+v*4+2]=rgb[2];this.color[c+v*4+3]=state.last===undefined&&v<2?0:.48}
    state.last=slot;
    const pa=this.geometry.getAttribute('position') as T.BufferAttribute,ca=this.geometry.getAttribute('color') as T.BufferAttribute;
    pa.addUpdateRange(l,12);ca.addUpdateRange(c,16);pa.needsUpdate=true;ca.needsUpdate=true;
    this.cursor=(this.cursor+1)%this.capacity;
    this.geometry.setDrawRange(0,Math.min(++this.filled,this.capacity)*6);
    state.x=x;state.z=z;
  }

  resetTire(tire:number):void {
    const state=this.tires[tire];if(!state)return;
    if(state.last!==undefined){
      const c=state.last*16;this.color[c+11]=this.color[c+15]=0;
      const attr=this.geometry.getAttribute('color') as T.BufferAttribute;attr.addUpdateRange(c,16);attr.needsUpdate=true;
    }
    state.valid=false;state.last=undefined;
  }
  dispose():void {if(this.mesh){this.engine.scene.remove(this.mesh);this.mesh.dispose()}this.geometry.dispose();this.material.dispose();this.tires.forEach(t=>t.valid=false)}
}

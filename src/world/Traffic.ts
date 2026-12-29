import * as T from 'three';
import type {RoadSample} from '../procedural/RoadSplineData';
import {StaticBatch,glass,iron,lamp} from '../assets/architecture/StaticBatch';

/** Two directions on Pacific Crown and a shuttle route through the valley.
 * Vehicles in one lane share a speed and a fixed headway. */
export class Traffic {
  readonly root=new T.Group();
  /** Solid collision circles for nearby vehicles, refreshed with the meshes. */
  readonly obstacles:{x:number;z:number;r:number}[]=[];
  private readonly lanes:{route:RoadSample[];distance:number[];sign:number;count:number;phase:number;speed:number;loop:boolean}[]=[];
  private readonly bodies:T.InstancedMesh[]=[];
  private readonly paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.45,metalness:.25});
  private readonly matrix=new T.Object3D();
  private readonly color=new T.Color();
  private readonly palette=[0xabc1cf,0xf3ecdf,0xb96a52,0x657e8b,0x738576,0xe5bb74];
  constructor(routes:RoadSample[][]){
    for(const id of [0,2]){
      const route=routes[id],distance=[0],loop=id===0;
      for(let i=1;i<=route.length-(loop?0:1);i++){
        const a=route[i-1],b=route[i%route.length];distance.push(distance[i-1]+Math.hypot(b.x-a.x,b.z-a.z));
      }
      for(const sign of [-1,1])this.lanes.push({route,distance,sign,count:loop?56:16,phase:sign<0?73:170,speed:loop?19:12,loop});
    }
    for(let type=0;type<3;type++){
      const b=new StaticBatch(),van=type===1,bus=type===2,w=bus?2.35:1.86,l=bus?8:van?5.3:4.45;
      b.box(0xfafafa,0,.7,0,w,.69,l);
      b.box(glass,0,1.24,van?1.5:0,w*.94,.52,van?1.77:bus?l-.14:2.59);
      b.box(0xe1e7ed,0,1.55,van?1.5:0,w*.92,.13,van?1.8:bus?l-.13:2.55);
      if(van)b.box(0xeeeeec,0,1.53,-1.01,w,1.31,3.26);
      if(bus){b.box(0xf7f7f7,0,1.98,0,w,.88,l);b.box(glass,0,2.14,0,w+.01,.74,l+.02);b.box(0xffffff,0,2.63,0,w,.23,l)}
      for(const side of [-1,1]){
        for(const end of [-1,1])b.add(new T.CylinderGeometry(.36,.36,.22,12).rotateZ(Math.PI/2),0x161b1f,side*(w*.5-.08),.36,end*l*.32);
        b.box(0xff3720,side*w*.35,.81,-l*.5,.32,.14,.05);b.box(0xffefd2,side*w*.35,.81,l*.5,.32,.14,.05);
        if(bus)for(let i=-3;i<=3;i++)b.box(iron,side*w*.505,2.13,1.06*i,.045,.87,.08);
      }
      const group=new T.Group();b.finish(group,'traffic',this.paint,this.paint);
      const mesh=new T.InstancedMesh((group.children[0] as T.Mesh).geometry,this.paint,80);
      mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.count=0;this.bodies.push(mesh);this.root.add(mesh);
    }
    this.root.visible=false;
  }
  update(dt:number,player:{x:number;z:number},ground:(x:number,z:number)=>number){
    for(const m of this.bodies)m.count=0;
    this.obstacles.length=0;
    for(const lane of this.lanes){
      const {distance,route,count,sign}=lane,total=distance.at(-1)!;
      lane.phase=(lane.phase+lane.speed*dt)%total;
      for(let k=0;k<count;k++){
        const raw=sign*(lane.phase+k*total/count),s=((raw%total)+total)%total;
        if(!lane.loop&&Math.min(s,total-s)<22)continue;
        let i=0,hi=distance.length-1;
        while(hi-i>1){const mid=(i+hi)>>1;if(distance[mid]<=s)i=mid;else hi=mid}
        const a=route[i],b=route[(i+1)%route.length],f=(s-distance[i])/(distance[i+1]-distance[i]);
        const x=T.MathUtils.lerp(a.x,b.x,f)-sign*a.tz*a.width*.22,z=T.MathUtils.lerp(a.z,b.z,f)+sign*a.tx*a.width*.22;
        if(Math.hypot(x-player.x,z-player.z)>320)continue;
        const type=k%8===2?2:k%3===0?1:0,obj=this.matrix,h=ground(x,z),fx=sign*a.tx,fz=sign*a.tz;
        obj.position.set(x,h+.025,z);obj.rotation.set(-Math.atan2(ground(x+fx*2,z+fz*2)-h,2),Math.atan2(fx,fz),0,'YXZ');obj.updateMatrix();
        const m=this.bodies[type];m.setMatrixAt(m.count,obj.matrix);m.setColorAt(m.count++,this.color.setHex(this.palette[k%6]));
        const parts=type===0?1:2,reach=type===0?0:type===1?1.15:2.3,radius=type===0?1.2:type===1?1.3:1.42;
        for(let j=0;j<parts;j++){
          const o=parts===1?0:(j?reach:-reach);
          this.obstacles.push({x:x+fx*o,z:z+fz*o,r:radius});
        }
      }
    }
    for(const m of this.bodies){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true}
  }
  dispose(){this.root.removeFromParent();for(const m of this.bodies){m.geometry.dispose();m.dispose()}this.paint.dispose()}
}

export function serviceStation(){
  const b=new StaticBatch();
  b.box(0x646962,0,-1.02,0,17,2,23);
  b.box(iron,0,4.7,0,15,.42,19);b.box(0x297870,0,4.94,0,15.2,.26,19.2);
  for(const x of [-6,6])for(const z of [-7,7]){
    b.box(iron,x,2.32,z,.34,4.64,.34);b.box(lamp,x,4.44,z,.24,.07,3.6);
  }
  for(const z of [-4,4]){
    b.box(0xdbd9cd,0,.92,z,1.2,1.84,.72);b.box(0x286c6b,0,.4,z,1.24,.76,.77);
    b.box(glass,0,1.46,z,1.22,.45,.77);b.box(lamp,0,1.9,z,1.22,.09,.76);
    b.add(new T.TorusGeometry(.38,.04,5,18),iron,.65,.94,z);
  }
  b.box(0x485157,5,1.75,0,4,3.55,11);b.box(glass,2.98,2,0,.1,2.3,10);
  for(let j=-4;j<=4;j+=2)b.box(iron,2.86,1.8,j,.12,3.5,.15);
  return b;
}

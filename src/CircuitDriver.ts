import * as T from 'three';
import type {RoadSample} from './procedural/RoadSplineData';

/** Non-contact opponent with a braking lookahead and a passing line. */
export class CircuitDriver {
  readonly car=new T.Group();
  private readonly paint=new T.MeshStandardMaterial({color:0xf45928,metalness:.47,roughness:.32});
  private readonly dark=new T.MeshStandardMaterial({color:0x121923,roughness:.44});
  private index=0;
  private metres=0;
  private total=0;
  private readonly lapLength:number;
  private speed=0;
  private offset=0;
  private lastTime=0;
  finished=0;
  pace=1;
  constructor(private readonly route:RoadSample[],private readonly alternate=false,private readonly grid=0){
    this.car.visible=false;if(alternate)this.paint.color.setHex(0x95c336);
    let length=0;for(let i=0;i<route.length;i++){const a=route[i],b=route[(i+1)%route.length];length+=Math.hypot(b.x-a.x,b.z-a.z)}
    this.lapLength=length;
  }
  start(scene:T.Scene,root:T.Group){
    this.clear();this.index=this.total=this.speed=this.finished=this.lastTime=0;this.metres=this.grid;
    this.offset=this.alternate?-2.9:2.9;
    const n=this.route.length,seg=(i:number)=>Math.hypot(this.route[(i+1)%n].x-this.route[i].x,this.route[(i+1)%n].z-this.route[i].z);
    while(this.metres>=seg(this.index)){this.metres-=seg(this.index);this.index=(this.index+1)%n}
    root.updateWorldMatrix(true,true);const inv=root.matrixWorld.clone().invert();
    root.traverseVisible(o=>{
      if(!(o instanceof T.Mesh)||!/SM_(Body|Wheel|Glass)/.test(o.name+' '+o.parent?.name))return;
      const part=new T.Mesh(o.geometry,/Wheel|Glass/.test(o.name+' '+o.parent?.name)||/Smoke|Carbon|Rubber/.test(o.material.name)?this.dark:this.paint);
      part.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,o.matrixWorld));this.car.add(part);
    });
    scene.add(this.car);
  }
  update(time:number,player:T.Vector3,ground:(x:number,z:number)=>number,wet:number){
    const n=this.route.length,at=(ahead:number)=>this.route[(this.index+ahead)%n];
    this.lastTime=Math.max(this.lastTime,time-2);
    while(this.lastTime<time&&!this.finished){
      const dt=Math.min(1/30,time-this.lastTime);this.lastTime+=dt;
      const a=at(0),b=at(1),look=at(13),turn=Math.abs(a.tx*look.tz-a.tz*look.tx);
      const dx=player.x-a.x,dz=player.z-a.z,ahead=dx*a.tx+dz*a.tz;
      const passing=ahead>-6&&ahead<45&&Math.abs(dx*a.tz-dz*a.tx)<5;
      const lane=passing?(dx*a.tz-dz*a.tx>(this.alternate?-1:1)?-2.7:2.7):T.MathUtils.clamp((a.tx*look.tz-a.tz*look.tx)*5,-1.8,1.8);
      this.offset=T.MathUtils.damp(this.offset,lane,2.4,dt);
      const target=((this.alternate?36:40)-19*turn)*(1-.22*wet)*this.pace;
      this.speed+=T.MathUtils.clamp(target-this.speed,-10*dt,6.9*dt);
      this.metres+=this.speed*dt;this.total+=this.speed*dt;
      const length=Math.hypot(b.x-a.x,b.z-a.z);
      if(this.metres>=length){this.metres-=length;this.index=(this.index+1)%n}
      if(this.total>=this.lapLength*2)this.finished=this.lastTime;
    }
    const a=at(0),b=at(1),t=this.metres/Math.hypot(b.x-a.x,b.z-a.z);
    const x=T.MathUtils.lerp(a.x,b.x,t)+a.tz*this.offset,z=T.MathUtils.lerp(a.z,b.z,t)-a.tx*this.offset;
    const distance=Math.hypot(x-player.x,z-player.z);
    this.car.visible=!this.finished&&distance>3&&distance<280;
    if(this.car.visible){
      const y=ground(x,z);
      this.car.position.set(x,y+.03,z);
      this.car.rotation.set(-Math.atan2(ground(x+3*a.tx,z+3*a.tz)-y,3),Math.atan2(a.tx,a.tz),0,'YXZ');
    }
  }
  clear(){this.car.visible=false;this.car.removeFromParent();this.car.clear()}
  dispose(){this.clear();this.paint.dispose();this.dark.dispose()}
}

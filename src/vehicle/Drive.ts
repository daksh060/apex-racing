import { MathUtils } from 'three';
import type { IslandWorldResult } from '../world/IslandWorld';
import type { ColliderShape } from '../assets/GeometryUtils';
import type { DriftTrackAsset } from '../world/DriftTrackAsset';

const {clamp,damp}=MathUtils;
const {sin,cos,abs,min,max,hypot,sign}=Math;
const bin=(x:number,z:number)=>Math.floor(x/32)*4096+Math.floor(z/32);

/** Longitudinal wheel force and lateral slip in the car's local +Z frame. */
export class Drive {
  x=0;z=0;y=0;yaw=0;pitch=0;roll=0;speed=0;side=0;steer=0;rpm=0;gear=0;
  slipping=false;paved=true;impact=0;distance=0;
  loose=false;manual=false;assist=false;
  tune=0;
  /** Movable obstacles such as traffic, refreshed by the session each step. */
  dynamic:{x:number;z:number;r:number}[]=[];
  changeGear(delta:number){
    if(!this.manual||this.speed<0||this.shift>0)return;
    const c=this.world.car.catalog,next=clamp(this.gear+delta,0,c.gearRatios.length-1);
    if(next===this.gear||this.speed*9.5493*c.finalDrive*c.gearRatios[next]/c.dimensions.wheelRadius>c.redlineRpm)return;
    this.gear=next;this.shift=.12;
  }
  impactX=0;impactZ=0;
  private rotation=0;private spring=0;private shift=0;
  private previous={x:0,z:0,y:0,yaw:0};
  private obstacles=new Map<number,ColliderShape[]>();
  private trackObstacles=new Map<number,ColliderShape[]>();
  private course?:DriftTrackAsset;
  constructor(private world:IslandWorldResult){
    for(const source of [world.architecture,world.biomes])this.index(this.obstacles,source.getColliderShapes());
  }
  private index(bins:Map<number,ColliderShape[]>,shapes:Iterable<ColliderShape>){
    for(const c of shapes){
      const x=c.kind==='segment'?(c.ax+c.bx)/2:c.x,z=c.kind==='segment'?(c.az+c.bz)/2:c.z;
      const r=3+(c.kind==='segment'?hypot(c.bx-c.ax,c.bz-c.az)/2+c.radius:c.kind==='circle'?c.radius:hypot(c.halfWidth,c.halfDepth));
      for(let a=Math.floor((x-r)/32);a<=Math.floor((x+r)/32);a++)for(let b=Math.floor((z-r)/32);b<=Math.floor((z+r)/32);b++){
        const k=a*4096+b,list=bins.get(k)??[];list.push(c);bins.set(k,list);
      }
    }
  }
  ground(x:number,z:number){
    const trackHeight=this.course?.ground(x,z);if(trackHeight!==undefined)return trackHeight;
    const road=this.world.roads.findNearestRoadPoint(x,z);
    const terrain=this.world.surface.getSurfaceAt(x,z).height;
    if(road.distance>road.width/2+2.8)return terrain;
    return Math.max(road.height,terrain);
  }
  setCourse(course?:DriftTrackAsset):void{
    this.course=course;
    course?.resetCones();
    if(course&&!this.trackObstacles.size)this.index(this.trackObstacles,course.colliders.values());
  }
  /** Require both axle centres on the selected course, excluding access roads. */
  inDriftZone(){
    const half=this.world.car.catalog.dimensions.wheelbase*.5;
    for(const offset of [-half,half]){
      const x=this.x+offset*sin(this.yaw),z=this.z+offset*cos(this.yaw);
      if(this.course){if(!this.course.contains(x,z))return false}
      else {
        const p=this.world.roads.findNearestRoadPoint(x,z);
        if(p.path!==6||p.distance>p.width*.5)return false;
      }
    }
    return true;
  }
  private snapshot(){const p=this.previous;p.x=this.x;p.z=this.z;p.y=this.y;p.yaw=this.yaw}
  reset(p:{x:number;z:number;tx:number;tz:number}){
    this.x=p.x;this.z=p.z;this.yaw=Math.atan2(p.tx,p.tz);this.y=this.ground(p.x,p.z)+.025;
    this.speed=this.side=this.steer=this.rotation=this.gear=this.shift=this.pitch=this.roll=this.spring=this.impact=0;
    this.rpm=this.world.car.catalog.idleRpm;this.slipping=false;this.snapshot();this.world.car.drive(0,0,false);
    for(let i=0;i<4;i++)this.world.skids.resetTire(i);
  }
  private collide(offset:number){
    const list=(this.course?this.trackObstacles:this.obstacles).get(bin(this.x,this.z));
    if(list)for(const c of list){
      const cx=this.x+offset*sin(this.yaw),cz=this.z+offset*cos(this.yaw);
      let dx=0,dz=0,r=this.world.car.catalog.dimensions.width*.49;
      if(c.kind==='segment'){
        const a=c.bx-c.ax,b=c.bz-c.az,t=clamp(((cx-c.ax)*a+(cz-c.az)*b)/(a*a+b*b||1),0,1);
        dx=cx-c.ax-t*a;dz=cz-c.az-t*b;r+=c.radius;
      }else if(c.kind==='box'){
        const u=cos(c.rotation),v=sin(c.rotation),x=cx-c.x,z=cz-c.z;
        const a=x*u-z*v,b=x*v+z*u,ax=a-clamp(a,-c.halfWidth,c.halfWidth),az=b-clamp(b,-c.halfDepth,c.halfDepth);
        dx=u*ax+v*az;dz=u*az-v*ax;
      }else{dx=cx-c.x;dz=cz-c.z;r+=c.radius}
      const d=hypot(dx,dz);if(d>=r||d<.0001)continue;
      dx/=d;dz/=d;this.x+=dx*(r-d);this.z+=dz*(r-d);
      const forward=dx*sin(this.yaw)+dz*cos(this.yaw),side=dx*cos(this.yaw)-dz*sin(this.yaw);
      const incoming=min(0,this.speed*forward+this.side*side);
      if(-incoming>this.impact){this.impactX=-side;this.impactZ=-forward}
      this.speed-=1.24*incoming*forward;this.side-=1.24*incoming*side;this.impact=max(this.impact,-incoming);
    }
    for(const c of this.dynamic){
      const cx=this.x+offset*sin(this.yaw),cz=this.z+offset*cos(this.yaw);
      let dx=cx-c.x,dz=cz-c.z;const r=this.world.car.catalog.dimensions.width*.49+c.r,d=hypot(dx,dz);
      if(d>=r||d<.0001)continue;
      dx/=d;dz/=d;this.x+=dx*(r-d);this.z+=dz*(r-d);
      const forward=dx*sin(this.yaw)+dz*cos(this.yaw),side=dx*cos(this.yaw)-dz*sin(this.yaw);
      const incoming=min(0,this.speed*forward+this.side*side);
      if(-incoming>this.impact){this.impactX=-side;this.impactZ=-forward}
      this.speed-=1.24*incoming*forward;this.side-=1.24*incoming*side;this.impact=max(this.impact,-incoming);
    }
  }
  step(dt:number,gas:number,turn:number,hand:boolean,wet:number){
    this.snapshot();this.impact=0;
    const {car,roads,surface,skids}=this.world,c=car.catalog,d=c.dimensions;
    const road=roads.findNearestRoadPoint(this.x,this.z),dirt=c.tire.compound==='dirt';
     this.paved=this.course?this.course.contains(this.x,this.z):road.distance<road.width*.5+2.8;
     const loose=this.loose=this.course?!this.paved:!this.paved||road.typeId===1;
    const grip=(loose?(dirt?.94:.55):dirt?.89:c.tire.compound==='track'?1.32:1.13)*(1-wet*.3);
    const speed=abs(this.speed),ratios=c.gearRatios,shaft=speed*9.5493*c.finalDrive/d.wheelRadius;
    this.shift-=dt;
    if(this.speed<0)this.gear=0;
    if(this.shift<=0&&!this.manual&&this.speed>=0){
      if(this.gear<ratios.length-1&&shaft*ratios[this.gear]>c.redlineRpm*.94){this.gear++;this.shift=.13}
      else if(this.gear>0&&shaft*ratios[this.gear-1]<c.redlineRpm*.76){this.gear--;this.shift=.09}
    }
    const ratio=ratios[this.gear];this.rpm=clamp(max(shaft*ratio,c.idleRpm+abs(gas)*1250),c.idleRpm,c.redlineRpm);
    const curve=c.torqueCurve;let torque=curve[0].nm;
    for(let i=1;i<curve.length;i++){
      const a=curve[i-1],b=curve[i];torque=MathUtils.lerp(a.nm,b.nm,clamp((this.rpm-a.rpm)/(b.rpm-a.rpm),0,1));
      if(this.rpm<=b.rpm)break;
    }
    const braking=gas*this.speed<0,normal=9.81+.61*c.aero.downforceArea*speed*speed/c.massKg;
    const force=torque*ratio*c.finalDrive*.88*(1+this.tune*.05)/d.wheelRadius;
    const launch=c.id==='kaze-gtr'?1.24:c.id==='apex-v12'?.89:c.drivetrain==='AWD'?.96:.73;
    const traction=normal*grip*launch*(this.assist&&!hand?clamp(1-abs(this.side)*.055,.62,1):1);
    const thrust=braking?normal*grip:gas<0?4.5:this.shift>0||this.rpm>=c.redlineRpm?0:min(force/c.massKg,traction);
    const resistance=.61*c.aero.dragArea*speed*speed/c.massKg+(loose?(dirt?.8:1.9):.24)+(gas?0:.63)+(hand?3.7:0);
    const accel=gas*thrust+9.81*sin(this.pitch)*(speed>.3||gas?1:0);
    const v=this.speed+accel*dt;this.speed=clamp(sign(v)*max(0,abs(v)-resistance*dt),-12,105);
    // In a +Z-forward vehicle, driver right is local -X.
    const correction=this.assist&&!hand&&this.speed>4?clamp(Math.atan2(this.side,speed)*.48,-.19,.19):0;
    this.steer=damp(this.steer,-turn*.55/(1+.006*speed*speed)+correction,turn?7:10,dt);
    const limit=normal*grip/max(6,speed)*(hand?2.15:1.08);
    const yawRate=clamp(this.speed*Math.tan(this.steer)/d.wheelbase*(hand?1.45:1),-limit,limit);
    this.rotation=damp(this.rotation,yawRate,hand?4:9,dt);
    const delta=this.rotation*dt;this.yaw+=delta;
    const lateral=this.side*cos(delta)-this.speed*sin(delta);
    this.speed=this.speed*cos(delta)+this.side*sin(delta);
    this.side=lateral*Math.exp(-dt*grip*(hand?(c.id==='supra-a90'?.82:1.15):c.drivetrain==='RWD'?4.6:7.2));
    const u=sin(this.yaw),w=cos(this.yaw);
    // Sweep overlapping nose, cabin and tail discs in sub-radius increments.
    const extent=(d.length-d.width)*.5,steps=max(1,Math.ceil(hypot(this.speed,this.side)*dt/.42));
    for(let i=0;i<steps;i++){
      this.x+=(this.speed*u+this.side*w)*dt/steps;this.z+=(this.speed*w-this.side*u)*dt/steps;
      this.collide(extent);this.collide(0);this.collide(-extent);
    }
    const front=this.ground(this.x+u*d.wheelbase/2,this.z+w*d.wheelbase/2);
    this.course?.moveCones(this.x,this.z,this.yaw,this.speed,dt);
    const rear=this.ground(this.x-u*d.wheelbase/2,this.z-w*d.wheelbase/2);
    const height=(front+rear)*.5+.025;
    const spring=2*(c.suspension.frontNPerM+c.suspension.rearNPerM)/c.massKg;
    this.spring+=((height-this.y)*spring-4*c.suspension.dampingNsPerM*this.spring/c.massKg)*dt;
    this.y=clamp(this.y+this.spring*dt,height-.045,height+d.rideHeight);
    this.pitch=damp(this.pitch,-Math.atan2(front-rear,d.wheelbase)-accel*.0017,14,dt);
    this.roll=damp(this.roll,this.rotation*this.speed*(dirt?.006:.003),9,dt);
    this.slipping=speed>7&&abs(this.side)>2.6;
    for(let i=0;i<2;i++){
      if(!this.slipping&&!hand){skids.resetTire(i);continue}
      const offset=(i-.5)*d.track,x=this.x-u*d.wheelbase/2+w*offset,z=this.z-w*d.wheelbase/2-u*offset;
      skids.pushPoint(i,x,z,.22,loose?'dirt':'rubber',this.ground(x,z)+.035);
    }
    car.drive(this.speed*dt,this.steer,braking||hand);this.distance+=speed*dt;
    const sample=surface.getSurfaceAt(this.x,this.z);
    return (sample.waterDepth>.55&&this.y<sample.height+sample.waterDepth-.25)||Math.max(abs(this.x),abs(this.z))>1990;
  }
  render(alpha:number){
    const obj=this.world.car.root,p=this.previous,{lerp}=MathUtils;
    obj.position.set(lerp(p.x,this.x,alpha),lerp(p.y,this.y,alpha),lerp(p.z,this.z,alpha));
    obj.rotation.set(this.pitch,lerp(p.yaw,this.yaw,alpha),this.roll,'YXZ');
  }
}

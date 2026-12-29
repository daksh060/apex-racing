import * as T from 'three';

type Point={x:number;z:number;tx:number;tz:number};
/** A non-contact circuit rival. Its pace changes only between laps. */
export class PaceRival {
  private readonly car=new T.Group();
  private readonly glass=new T.MeshBasicMaterial({color:0x50caff,transparent:true,opacity:.32,depthWrite:false});
  private readonly times=[0];
  private readonly leadUnit:number;
  private lapTime=0;
  private index=0;
  private firstLap=0;
  private split=0;
  private lap=0;
  private leadTime=0;
  pace=1;
  /** Rival starts this many metres up the road so the grid is not stacked on the player. */
  lead=12;
  get finishTime(){return this.lapTime+this.firstLap}
  get position(){return this.car.position}
  constructor(private route:Point[]){
    let length=0,leadUnit=0;
    for(let i=0;i<route.length;i++){
      const a=route[i],b=route[(i+1)%route.length],look=route[(i+8)%route.length];
      const seg=Math.hypot(a.x-b.x,a.z-b.z),dt=seg/((35-18*Math.min(1,Math.abs(a.tx*look.tz-a.tz*look.tx)))*Math.min(1,.24+i*.06));
      if(length<this.lead&&length+seg>=this.lead)leadUnit=this.times[i]+dt*(this.lead-length)/seg;
      this.times.push(this.times[i]+dt);length+=seg;
    }
    this.leadUnit=leadUnit||this.lead/length*this.times.at(-1)!;
  }
  start(scene:T.Scene,root:T.Group,best?:number){
    this.clear();this.lap=this.index=this.split=0;
    const nominal=this.times.at(-1)!;
    const first=(best?T.MathUtils.clamp(best*.49,nominal*.65,nominal*1.6):nominal)/this.pace;
    this.leadTime=this.leadUnit*(first/nominal);
    this.firstLap=this.lapTime=first;
    root.updateWorldMatrix(true,true);
    const inv=root.matrixWorld.clone().invert();
    root.traverseVisible(node=>{
      if(!(node instanceof T.Mesh)||!/(SM_Body|SM_Wheel|monocoque)/i.test(node.name+' '+node.parent?.name))return;
      const part=new T.Mesh(node.geometry,this.glass);
      part.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,node.matrixWorld));this.car.add(part);
    });
    this.car.visible=false;scene.add(this.car);
  }
  update(time:number,player:T.Vector3,ground:(x:number,z:number)=>number){
    const virtual=time+this.leadTime;
    if(this.lap===0&&virtual>=this.firstLap){
      this.lap=1;this.index=0;
      const pace=this.split?this.split*.98/this.firstLap:1.12;
      this.lapTime=this.firstLap*T.MathUtils.clamp(pace,.88,1.12);
    }
    const fraction=this.lap===0?virtual/this.firstLap:virtual<this.finishTime?(virtual-this.firstLap)/this.lapTime:2;
    const t=Math.min(1,Math.max(0,fraction))*this.times.at(-1)!;
    while(this.index<this.route.length-1&&t>=this.times[this.index+1])this.index++;
    const i=this.index,a=this.route[i],b=this.route[(i+1)%this.route.length];
    const f=T.MathUtils.clamp((t-this.times[i])/(this.times[i+1]-this.times[i]||1),0,1);
    const x=T.MathUtils.lerp(a.x,b.x,f),z=T.MathUtils.lerp(a.z,b.z,f);
    const distance=Math.hypot(x-player.x,z-player.z);
    this.car.visible=fraction<=1&&distance>4&&distance<220;
    this.car.position.set(x,this.car.visible?ground(x,z)+.04:0,z);
    this.car.rotation.y=Math.atan2(T.MathUtils.lerp(a.tx,b.tx,f),T.MathUtils.lerp(a.tz,b.tz,f));
  }
  checkpoint(time:number,sector:number){
    if(sector<=30)this.split=time*30/sector;
    const index=Math.floor(((sector-1)%30+1)*this.route.length/30);
    const expected=(sector>30?this.firstLap:0)+this.times[index]/this.times.at(-1)!*(sector>30?this.lapTime:this.firstLap)-this.leadTime;
    const delta=time-expected;
    return `RIVAL  ${delta<=0?'-':'+'}${Math.abs(delta).toFixed(2)} s`;
  }
  hide(){this.car.visible=false}
  clear(){this.car.removeFromParent();this.car.clear()}
  dispose(){this.clear();this.glass.dispose()}
}

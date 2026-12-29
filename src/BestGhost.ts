import * as T from 'three';
import type {Drive} from './vehicle/Drive';

// Tenths of a second, centimetres, milliradians. Bound storage for idle runs.
type Frame=[number,number,number,number,number,number,number];
const key='apex.racing.circuit-ghost.v1';
export class BestGhost {
  private readonly car=new T.Group();
  private readonly glass=new T.MeshBasicMaterial({color:0xb492ff,transparent:true,opacity:.29,depthWrite:false});
  private run:Frame[]=[];
  private best:Frame[]=[];
  private index=0;
  start(scene:T.Scene,root:T.Group,time?:number){
    this.clear();
    if(time===undefined)return;
    try{
      const data=JSON.parse(localStorage.getItem(key)??'null');
      if(data?.time!==time||!Array.isArray(data.frames)||data.frames.length>18001||data.frames.length<2)return;
      let last=-1;
      for(const f of data.frames){
        if(!Array.isArray(f)||f.length!==7||!f.every(Number.isSafeInteger)||f[0]<=last)return;
        last=f[0];
      }
      this.best=data.frames;
    }catch{return}
    root.updateWorldMatrix(true,true);const inv=root.matrixWorld.clone().invert();
    root.traverseVisible(o=>{
      if(!(o instanceof T.Mesh)||!/^SM_Body/.test(o.name)&&!o.parent?.name.startsWith('SM_Body'))return;
      const part=new T.Mesh(o.geometry,this.glass);part.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,o.matrixWorld));this.car.add(part);
    });
    scene.add(this.car);this.car.visible=false;
  }
  update(time:number,d:Drive){
    const tick=Math.floor(time*10),t=time*10;
    if(tick<=18000&&this.run.at(-1)?.[0]!==tick)this.run.push([tick,Math.round(d.x*100),Math.round(d.y*100),Math.round(d.z*100),Math.round(d.yaw*1000),Math.round(d.pitch*1000),Math.round(d.roll*1000)]);
    while(this.index+1<this.best.length&&this.best[this.index+1][0]<=t)this.index++;
    const a=this.best[this.index],b=this.best[this.index+1];this.car.visible=false;
    if(!a||!b||t<a[0]||b[0]-a[0]>6||Math.hypot(a[1]-b[1],a[3]-b[3])>2400)return;
    const mix=(i:number)=>T.MathUtils.lerp(a[i],b[i],(t-a[0])/(b[0]-a[0]));
    this.car.position.set(mix(1)/100,mix(2)/100,mix(3)/100);
    this.car.rotation.set(mix(5)/1000,mix(4)/1000,mix(6)/1000,'YXZ');
    const dist=Math.hypot(d.x-this.car.position.x,d.z-this.car.position.z);
    this.car.visible=dist>4&&dist<240;
  }
  hide(){this.car.visible=false}
  save(time:number){
    if(time>1800||this.run.length<2)return;
    try{localStorage.setItem(key,JSON.stringify({time,frames:this.run}))}catch{console.warn('Could not store personal-best ghost')}
  }
  clear(){this.car.removeFromParent();this.car.clear();this.best=[];this.run=[];this.index=0}
  dispose(){this.clear();this.glass.dispose()}
}

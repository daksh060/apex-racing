import * as T from 'three';
import type {Drive} from './vehicle/Drive';

const rate=30,capacity=rate*10;
const pose=()=>({position:new T.Vector3(),rotation:new T.Quaternion(),speed:0,weight:0});

/** Fixed-size replay recording. Playback only writes render transforms. */
export class Replay {
  private frames=Array.from({length:capacity},pose);
  private highlight=Array.from({length:rate*7},pose);
  private saved=0;
  private peak=0;
  private playSaved=false;
  private ticks=0;
  private count=0;
  private cursor=0;
  private end=0;
  private readonly car=pose();
  private readonly camera=pose();
  private fov=0;
  private readonly euler=new T.Euler();
  private readonly aim=new T.Vector3();
  private readonly offset=new T.Vector3();
  playing=false;
  get ready(){return this.count>=rate||this.saved>=rate}
  clear(){this.cut();this.saved=this.peak=0}
  cut(){this.count=this.ticks=0}
  record(d:Drive,combo:number){
    if(this.ticks++%4)return;
    const f=this.frames[this.count++%capacity];
    f.position.set(d.x,d.y,d.z);f.rotation.setFromEuler(this.euler.set(d.pitch,d.yaw,d.roll,'YXZ'));
    f.speed=Math.abs(d.speed);f.weight=combo*10+Math.abs(d.side)+f.speed*.1;
    // Copy only the newly reached peak, capping snapshot frequency at 2 Hz.
    if(this.count>=rate&&f.weight>this.peak&&(this.count%15===0||combo>0&&this.peak===0)){
      this.peak=f.weight;this.saved=Math.min(this.count,this.highlight.length);
      for(let i=0;i<this.saved;i++){
        const src=this.frames[(this.count-this.saved+i)%capacity],dst=this.highlight[i];
        dst.position.copy(src.position);dst.rotation.copy(src.rotation);
      }
    }
  }
  begin(root:T.Group,cam:T.PerspectiveCamera){
    this.car.position.copy(root.position);this.car.rotation.copy(root.quaternion);
    this.camera.position.copy(cam.position);this.camera.rotation.copy(cam.quaternion);this.fov=cam.fov;
    const oldest=Math.max(0,this.count-capacity);
    let best=oldest;
    for(let i=oldest;i<this.count;i++)if(this.frames[i%capacity].weight>=this.frames[best%capacity].weight)best=i;
    this.end=Math.min(this.count-1,Math.max(oldest+rate*5,best+rate*2));
    this.cursor=Math.max(oldest,this.end-rate*7);this.playing=true;
    this.playSaved=this.saved>=rate&&(this.count<rate||this.peak>this.frames[best%capacity].weight);
    if(this.playSaved){this.cursor=0;this.end=this.saved-1}
  }
  advance(dt:number,root:T.Group,cam:T.PerspectiveCamera){
    const frames=this.playSaved?this.highlight:this.frames;
    const i=Math.floor(this.cursor),t=this.cursor-i,a=frames[i%capacity],b=frames[Math.min(i+1,this.end)%capacity];
    root.position.lerpVectors(a.position,b.position,t);root.quaternion.slerpQuaternions(a.rotation,b.rotation,t);
    const angle=Math.min(1,(this.end-this.cursor)/(rate*6))*.96;
    this.offset.set(Math.sin(angle)*7,1.7,-Math.cos(angle)*7).applyQuaternion(root.quaternion);
    this.aim.copy(root.position);this.aim.y+=.62;
    cam.position.copy(this.aim).add(this.offset);cam.lookAt(this.aim);cam.fov=45;cam.updateProjectionMatrix();
    this.cursor+=dt*rate*.8;
    return this.cursor>this.end;
  }
  restore(root:T.Group,cam:T.PerspectiveCamera){
    this.playing=false;root.position.copy(this.car.position);root.quaternion.copy(this.car.rotation);
    cam.position.copy(this.camera.position);cam.quaternion.copy(this.camera.rotation);cam.fov=this.fov;cam.updateProjectionMatrix();
  }
}

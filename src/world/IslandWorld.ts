import * as T from 'three';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import { createSurfaceTextures } from '../procedural/TextureFactory';
import type { HeightmapData,HeightmapMessage } from '../procedural/HeightmapWorker';
import { SurfaceAuthority } from './SurfaceAuthority';
import { TerrainSystem } from './TerrainSystem';
import { RoadNetwork } from './RoadNetwork';
import { SkidMarks } from '../vehicle/SkidMarks';
import { WaterSystem } from './WaterSystem';
import { GrassAndBiomeSystem } from '../assets/nature/GrassAndBiomeSystem';
import { ArchitectureSystem } from './ArchitectureSystem';
import { CarBuilder } from '../assets/cars/CarBuilder';
import { EnvReflector } from '../engine/EnvReflector';

export interface IslandWorldOptions {seed?:number;size?:513|1025;textureSize?:number;onProgress?:(value:number,label:string)=>void}
export interface IslandWorldResult {surface:SurfaceAuthority;terrain:TerrainSystem;roads:RoadNetwork;skids:SkidMarks;water:WaterSystem;architecture:ArchitectureSystem;biomes:GrassAndBiomeSystem;car:CarBuilder;reflector:EnvReflector;dispose():void}

function generate(options:IslandWorldOptions,signal:AbortSignal):Promise<{data:HeightmapData;textures:import('../procedural/TextureFactory').SurfacePixels[]}> {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const worker=new Worker(new URL('../procedural/HeightmapWorker.ts',import.meta.url),{type:'module'});
    const close=()=>{worker.terminate();signal.removeEventListener('abort',cancel)};
    const cancel=()=>{close();reject(signal.reason)};
    signal.addEventListener('abort',cancel,{once:true});
    worker.onmessage=(event:MessageEvent<HeightmapMessage>)=>{
      const message=event.data;
      if(message.type==='progress'){options.onProgress?.(message.value,message.label);return}
      close();
      if(message.type==='error'){reject(new Error(message.message));return}
      options.onProgress?.(1,'Island ready');resolve({data:message.data,textures:message.textures});
    };
    worker.onerror=event=>{close();reject(new Error(event.message||'Island worker failed'))};
    worker.onmessageerror=()=>{close();reject(new Error('Invalid island worker response'))};
    worker.postMessage({type:'generate',size:options.size??513,seed:options.seed??20250318,worldSize:4000,textureSize:options.textureSize??1024});
  });
}

export async function buildIslandWorld(engine:GameEngine,options:IslandWorldOptions={}):Promise<IslandWorldResult> {
  const generated=await generate(options,engine.signal),surface=new SurfaceAuthority(generated.data);
  engine.signal.throwIfAborted();
  const textures=createSurfaceTextures(generated.textures,engine.renderer);
  const terrain=new TerrainSystem(surface,textures,()=>engine.atmosphere.reflectionCube);
  const roads=new RoadNetwork(surface,textures,()=>engine.atmosphere.reflectionCube);
  const skids=new SkidMarks(surface),water=new WaterSystem(surface);
  const architecture=new ArchitectureSystem(surface,roads),biomes=new GrassAndBiomeSystem(surface);
  const textureOwner:GameSystem={dispose:()=>textures.dispose()};
  engine.registerSystem(textureOwner);engine.registerSystem(terrain);engine.registerSystem(roads);engine.registerSystem(skids);engine.registerSystem(water);
  engine.registerSystem(architecture);
  for(const footprint of architecture.footprints)biomes.addFootprint(footprint);
  engine.registerSystem(biomes);
  const car=new CarBuilder(surface,architecture),reflector=new EnvReflector(car);
  car.shelterAt=(x,z)=>roads.shelter(x,z);
  engine.registerSystem(car);engine.registerSystem(reflector);
  let disposed=false;
  const result:IslandWorldResult={surface,terrain,roads,skids,water,architecture,biomes,car,reflector,dispose:()=>{
    if(disposed)return;disposed=true;
    engine.unregisterSystem(reflector);engine.unregisterSystem(car);engine.unregisterSystem(biomes);engine.unregisterSystem(architecture);engine.unregisterSystem(water);engine.unregisterSystem(skids);engine.unregisterSystem(roads);
    engine.unregisterSystem(terrain);engine.unregisterSystem(textureOwner);
  }};
  return result;
}

export class FlyCamera implements GameSystem {
  private readonly keys=new Set<string>();
  private readonly look=new T.Vector3();
  private readonly move=new T.Vector3();
  private yaw=0;private pitch=-.12;private dragging=false;private pointerX=0;private pointerY=0;
  private auto=true;private autoAngle=2.88;private elapsed=0;
  private active=true;
  private tour=false;private tourElapsed=0;private tourIndex=0;private tourTimer=0;
  private heroShot=false;private heroElapsed=0;
  orbitGarage(dx:number){this.heroElapsed-=dx*.065}
  private wDownAt=-1;
  private readonly events=new AbortController();
  private engine!:GameEngine;
  private car?:CarBuilder;
  constructor(private readonly canvas:HTMLCanvasElement,private readonly water:WaterSystem,
    private readonly waypoints:readonly import('./ArchitectureSystem').ShowcaseWaypoint[]=[]){}

  setHeroCar(car:CarBuilder):void { this.car=car; }
  setActive(active:boolean):void {this.active=active;this.release();if(active)this.engine?.postProcess.resetHistory()}
  private readonly release=()=>{this.keys.clear();this.dragging=false;this.wDownAt=-1};
  setHeroShot(active:boolean):void {this.heroShot=active;this.heroElapsed=0;this.auto=!active;this.tour=false;if(active)this.engine?.postProcess.resetHistory()}

  init(engine:GameEngine):void {
    this.engine=engine;const camera=engine.camera;camera.position.set(210,330,-1780);camera.lookAt(0,120,0);
    this.yaw=Math.atan2(-camera.position.x,-camera.position.z);this.pitch=-.1;
    const signal=this.events.signal;
    window.addEventListener('keydown',e=>{
      if(!this.active||e.altKey||e.ctrlKey||e.metaKey||!document.getElementById('game')?.hidden)return;
      if(!e.repeat){
        this.keys.add(e.code);
        if(e.code==='KeyW')this.wDownAt=performance.now();
        if(e.code==='F2')this.toggleTour();
        else if(e.code==='KeyH')this.toggleHeroShot();
        else if(this.tour&&(e.code==='ArrowRight'||e.code==='ArrowLeft'))this.advanceTour(e.code==='ArrowRight'?1:-1);
        else if(['KeyW','KeyA','KeyS','KeyD','Space','ControlLeft'].includes(e.code)){
          if(this.tour)this.toggleTour();
          if(this.heroShot)this.toggleHeroShot();
        }
      }
      if(['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','F2','KeyH'].includes(e.code))e.preventDefault();
    },{signal});
    window.addEventListener('keyup',e=>{this.keys.delete(e.code);if(e.code==='KeyW')this.wDownAt=-1},{signal});
    window.addEventListener('blur',this.release,{signal});
    document.addEventListener('visibilitychange',this.release,{signal});
    this.canvas.addEventListener('pointerdown',e=>{this.dragging=true;this.auto=false;this.pointerX=e.clientX;this.pointerY=e.clientY;this.canvas.setPointerCapture(e.pointerId)},{signal});
    this.canvas.addEventListener('pointerup',e=>{this.dragging=false;if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId)},{signal});
    this.canvas.addEventListener('pointercancel',()=>{this.dragging=false},{signal});
    this.canvas.addEventListener('pointermove',e=>{if(!this.dragging)return;const dx=e.clientX-this.pointerX,dy=e.clientY-this.pointerY;this.pointerX=e.clientX;this.pointerY=e.clientY;this.yaw-=dx*.003;this.pitch=T.MathUtils.clamp(this.pitch-dy*.0025,-1.08,.32)},{signal});
  }

  update(dt:number):void {
    if(!this.active)return;
    const camera=this.engine.camera;
    if(this.heroShot&&this.car){
      this.heroElapsed+=dt;
      const centre=this.car.root.getWorldPosition(this.move),yaw=this.car.root.rotation.y,angle=.49+this.heroElapsed*.115;
      // Keep the orbit inside the display pad, even on portrait screens.
      const radius=8+Math.sin(this.heroElapsed*.31)*.2;
      camera.position.set(centre.x+Math.sin(yaw+angle)*radius,centre.y+2.45+Math.sin(this.heroElapsed*.22)*.14,centre.z+Math.cos(yaw+angle)*radius);
      const fov=Math.max(43,T.MathUtils.radToDeg(2*Math.atan(.4/camera.aspect)));
      if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix()}
      this.look.set(centre.x,centre.y+.68,centre.z);camera.lookAt(this.look);return;
    }
    if(camera.fov!==54){camera.fov=54;camera.updateProjectionMatrix()}
    if(this.tour){
      this.tourElapsed+=dt;this.tourTimer-=dt;
      const count=this.waypoints.length,index=Math.min(count-1,this.tourIndex);
      if(count){
        const point=this.waypoints[index],angle=point.yaw+Math.sin(this.tourElapsed*.16)*.19;
        const approach=point.distance*(.76+.24*Math.min(1,this.tourTimer/1.6));
        camera.position.set(point.x+Math.sin(angle)*approach,point.y+point.rise,point.z+Math.cos(angle)*approach);
        this.look.set(point.x,point.y,point.z);
        camera.lookAt(this.look);
        if(this.tourTimer<=0)this.advanceTour(1);
      }
      return;
    }
    const forward=this.keys.has('KeyW')&&this.wDownAt>=0&&performance.now()-this.wDownAt>=260;
    const moving=forward||this.keys.has('KeyS')||this.keys.has('KeyA')||this.keys.has('KeyD')||this.keys.has('Space')||this.keys.has('ControlLeft')||this.keys.has('ShiftLeft');
    if(this.auto&&!moving&&!this.dragging){this.elapsed+=dt;this.autoAngle+=dt*.009;const r=1280+90*Math.sin(this.elapsed*.035);camera.position.set(Math.sin(this.autoAngle)*r,205+78*Math.sin(this.elapsed*.075),Math.cos(this.autoAngle)*r);this.look.set(80,82,0);camera.lookAt(this.look);return}
    if(moving){this.auto=false;const cp=Math.cos(this.pitch),fx=Math.sin(this.yaw)*cp,fy=Math.sin(this.pitch),fz=Math.cos(this.yaw)*cp;
      this.move.set(0,0,0);const speed=(this.keys.has('ShiftLeft')?490:245)*dt;
      if(forward)this.move.addScaledVector(this.look.set(fx,fy,fz),speed);
      if(this.keys.has('KeyS'))this.move.addScaledVector(this.look.set(fx,fy,fz),-speed);
      if(this.keys.has('KeyA'))this.yaw+=dt*.95;if(this.keys.has('KeyD'))this.yaw-=dt*.95;
      if(this.keys.has('Space'))this.move.y+=speed;if(this.keys.has('ControlLeft'))this.move.y-=speed;
      if(this.move.lengthSq()>0)camera.position.add(this.move);
    }
    const cp=Math.cos(this.pitch);this.look.set(Math.sin(this.yaw)*cp,Math.sin(this.pitch),Math.cos(this.yaw)*cp);
    camera.lookAt(this.move.copy(camera.position).add(this.look));
  }

  cycleWeather():void {this.engine.atmosphere.weather.cycle()}
  private toggleHeroShot():void {
    if(!this.car)return;
    this.engine.postProcess.resetHistory();
    this.heroShot=!this.heroShot;this.heroElapsed=0;this.auto=false;this.tour=false;
    if(!this.heroShot){this.engine.camera.getWorldDirection(this.look);this.yaw=Math.atan2(this.look.x,this.look.z);this.pitch=Math.asin(T.MathUtils.clamp(this.look.y,-1,1))}
  }
  private advanceTour(offset:number):void {
    this.tourIndex=(this.tourIndex+offset+this.waypoints.length)%this.waypoints.length;
    this.tourTimer=8.5;this.tourElapsed=0;this.engine.postProcess.resetHistory();
  }
  private toggleTour():void {
    if(!this.waypoints.length)return;
    this.heroShot=false;this.tour=!this.tour;this.auto=false;this.tourIndex=0;this.advanceTour(0);
    if(!this.tour){
      this.engine.camera.getWorldDirection(this.look);
      this.yaw=Math.atan2(this.look.x,this.look.z);
      this.pitch=Math.asin(T.MathUtils.clamp(this.look.y,-1,1));
    }
  }
  testWake():void {
    const camera=this.engine.camera,forward=camera.getWorldDirection(this.look);
    for(let distance=40;distance<=720;distance+=40) {
      const x=camera.position.x+forward.x*distance,z=camera.position.z+forward.z*distance;
      if(this.water.getDepthAt(x,z)>.48){this.water.pushWakeRipple(x,z,1);return}
    }
    for(let radius=80;radius<=2320;radius+=80)for(let i=0;i<16;i++) {
      const angle=this.yaw+i*Math.PI/8,x=camera.position.x+Math.cos(angle)*radius,z=camera.position.z+Math.sin(angle)*radius;
      if(this.water.getDepthAt(x,z)>.48){this.water.pushWakeRipple(x,z,.9);return}
    }
    this.water.pushWakeRipple(camera.position.x+forward.x*65,camera.position.z+forward.z*65,.7);
  }
  dispose():void {this.events.abort();this.keys.clear()}
}

import * as T from 'three';
import type { GameEngine,GameSystem } from './engine/GameEngine';
import type { IslandWorldResult,FlyCamera } from './world/IslandWorld';
import { Drive } from './vehicle/Drive';
import { MotorAudio } from './vehicle/MotorAudio';
import { CAR_CATALOG,type CarClass } from './assets/cars/CarCatalog';
import { driftPark } from './world/DriftPark';
import { ROAD_PATHS,sampleRoadPaths } from './procedural/RoadSplineData';
import type { DriftTrackAsset } from './world/DriftTrackAsset';

import { ProfileStore,type EventId } from './ProfileStore';
import { QUALITY_ORDER } from './engine/QualityPresets';
import {decodeChallenge,makeChallengeUrl,type Challenge} from './ChallengeCode';
import {RaceWakeLock} from './mobile/RaceWakeLock';
import {BodyDamage} from './vehicle/BodyDamage';
import {Replay} from './Replay';
import {PaceRival} from './PaceRival';
import {CrewChief} from './CrewChief';
import {Navigation} from './Navigation';
import {TireEffects} from './vehicle/TireEffects';
import {BestGhost} from './BestGhost';
import {CircuitDriver} from './CircuitDriver';
import {Traffic} from './world/Traffic';
type Phase='garage'|'active'|'pause'|'finished';
const DESIGN_IDS=['paint','finish','rims','calipers','wing','kit','stance','tint','stripe','plate'] as const;
const DESIGN_DEFAULTS=['','Gloss','','#c8321a','Factory','Factory','0','Factory','None','APEX'];
const NO_OBSTACLES:{x:number;z:number;r:number}[]=[];
const level=(xp:number)=>1+Math.floor(Math.sqrt(xp/250));
const byId=(id:CarClass)=>CAR_CATALOG[id];
const paths=sampleRoadPaths(7);
const routes=ROAD_PATHS.map((_,i)=>paths.filter(p=>p.path===i));
const mapPaths=routes.map((samples,i)=>{
  const line=new Path2D();
  for(const p of samples)line.lineTo(p.x,p.z);
  if(ROAD_PATHS[i].closed)line.closePath();
  return line;
});
const MODEL:Record<CarClass,string>={'apex-v12':`${import.meta.env.BASE_URL}assets/models/hero_car.glb`,'kaze-gtr':`${import.meta.env.BASE_URL}assets/vehicles/kaze-gtr.glb`,'dune-rally-x':`${import.meta.env.BASE_URL}assets/vehicles/dune-rally-x.glb`,'supra-a90':`${import.meta.env.BASE_URL}assets/vehicles/supra-a90.glb`};
const icon:Record<CarClass,string>={'apex-v12':'#f14b39','kaze-gtr':'#1978cc','dune-rally-x':'#e17a29','supra-a90':'#c2a17c'};

function fmt(sec:number){const ticks=Math.round(Math.max(0,sec)*100);return `${Math.floor(ticks/6000)}:${((ticks%6000)/100).toFixed(2).padStart(5,'0')}`}

export class RaceSession implements GameSystem {
  readonly drive:Drive;
  private engine!:GameEngine;
  private readonly audio=new MotorAudio();
  private readonly crew=new CrewChief(()=>this.audio.muted);
  private readonly damage=new BodyDamage();
  private readonly replay=new Replay();
  private readonly rival=new PaceRival(routes[0]);
  private readonly ghost=new BestGhost();
  private readonly driver=new CircuitDriver(routes[0],false,6);
  private readonly second=new CircuitDriver(routes[0],true,10.5);
  private readonly traffic=new Traffic(routes);
  private readonly nav=new Navigation(routes);
  private readonly gps=document.getElementById('gps')!;
  private readonly guidance=document.getElementById('guidance')!;
  private readonly atlas=document.getElementById('atlas') as HTMLDialogElement;
  private readonly serviceButton=document.getElementById('service') as HTMLButtonElement;
  private readonly tuneButton=document.getElementById('tune') as HTMLButtonElement;
  private readonly balanceText=document.getElementById('balance')!;
  private trafficOn=true;
  private lastReward=0;
  private readonly panels=new Set<string>();
  private grace=0;
  private resetLock=0;
  private validSlide=false;
  private readonly rivalGround=(x:number,z:number)=>this.drive.ground(x,z);
  private readonly abort=new AbortController();
  private readonly keys=new Set<string>();
  private readonly profile=new ProfileStore();
  private readonly save=this.profile.data;
  private readonly wake=new RaceWakeLock();
  private currentPhase:Phase='garage';private event:EventId='drive';
  private get phase(){return this.currentPhase}
  private set phase(value:Phase){
    this.currentPhase=value;this.hud.inert=value!=='active';
    if(value!=='active'){this.crew.stop();this.serviceButton.hidden=true}
    if(value==='garage'){this.driver.clear();this.second.clear();this.traffic.root.visible=false;this.drive.dynamic=NO_OBSTACLES;this.ghost.clear();this.rival.clear();this.repair()}
    document.getElementById('replay')!.hidden=!this.replay.ready;
    document.getElementById('repair')!.hidden=value!=='pause'||!this.damage.percent;
    void this.wake.setActive(value==='active');
  }
  private snapCamera=false;
  private reversing=false;
  private clockStart=0;
  private lastForward=false;
  private view=0;
  private freeAngle=0;
  private shake=0;
  private hit=0;
  private autoGas=false;
  private effects=true;
  private readonly reduced=matchMedia('(prefers-reduced-motion: reduce)');
  private readonly tires=new TireEffects();
  private readonly workshop=document.getElementById('workshop') as HTMLDialogElement;
  private readonly cockpit=document.getElementById('cockpit')!;
  private readonly cameraSample=new T.Vector3();
  private challenge?:Challenge;
  private controlsOpen=false;
  private readonly mapCache=document.createElement('canvas');
  private cachedEvent?:EventId;
  private mapScale=1;private mapX=0;private mapZ=0;
  private fly?:FlyCamera;private park?:T.Group;private runTime=0;private score=0;private heat=0;
  private nextGate=0;private lap=0;private bestStreak=0;private combo=0;private carLoad=0;
  private readonly gates:T.Vector3[]=[];private map!:CanvasRenderingContext2D;
  private readonly goal=new T.Vector3();private readonly eye=new T.Vector3();private readonly target=new T.Vector3();
  private readonly garage=document.getElementById('garage')!;
  private readonly hud=document.getElementById('hud')!;
  private readonly modal=document.getElementById('modal')!;
  private readonly driveButton=document.getElementById('start') as HTMLButtonElement;
  private readonly message=document.getElementById('message')!;
  private readonly modeButtons=document.getElementById('modes')!;
  private readonly carButtons=document.getElementById('cars')!;
  constructor(private readonly world:IslandWorldResult,fly:FlyCamera,private readonly driftTrack:DriftTrackAsset){this.park=driftPark(world);this.drive=new Drive(world);this.fly=fly}
  init(engine:GameEngine){this.engine=engine;engine.scene.add(this.park!);this.drive.tune=this.save.upgrades[this.save.car]??0;this.restoreForm(this.save.car);this.map=(document.getElementById('map') as HTMLCanvasElement).getContext('2d')!;this.bind();this.refresh()}
  async open(){
    this.garage.hidden=false;this.hud.hidden=true;this.modal.hidden=true;document.getElementById('game')!.hidden=false;
    this.challenge=decodeChallenge(new URLSearchParams(location.search).get('challenge'))??undefined;
    if(this.challenge){this.engine.atmosphere.time.setTime(this.challenge.hour);this.engine.atmosphere.weather.setPreset(this.challenge.weather);this.renderConditions()}
    const loaded=await this.loadCar(this.challenge?.car??this.save.car);if(this.abort.signal.aborted)return;
    this.focusGarage();this.fly?.setHeroShot(true);
    document.getElementById('share-challenge')!.textContent=loaded?'Copy challenge link':'Copy current setup link';
    if(this.challenge)await this.selectEvent(this.challenge.event);
  }
  qualityChanged(){this.renderConditions()}
  private bind(){
    const s=this.abort.signal;
    s.addEventListener('abort',()=>this.ghost.dispose(),{once:true});
    s.addEventListener('abort',()=>this.driver.dispose(),{once:true});
    s.addEventListener('abort',()=>{this.second.dispose();this.traffic.dispose()},{once:true});
    this.engine.scene.add(this.nav.gate);
    this.engine.scene.add(this.traffic.root);
    this.engine.scene.add(this.tires.points);
    s.addEventListener('abort',()=>this.tires.dispose(),{once:true});
    document.getElementById('customize')!.addEventListener('click',()=>this.workshop.showModal(),{signal:s});
    this.workshop.addEventListener('input',()=>this.world.car.trim?.apply(),{signal:s});
    this.workshop.addEventListener('reset',()=>queueMicrotask(()=>this.world.car.trim?.apply()),{signal:s});
    this.workshop.addEventListener('close',()=>{
      this.stashDesign(this.save.car);this.profile.save();this.refresh();
      if(this.phase==='pause'){this.modal.hidden=false;document.getElementById('detail')!.textContent='Service complete · Bodywork repaired · Design saved'}
    },{signal:s});
    this.tuneButton.addEventListener('click',()=>{
      const stage=this.drive.tune,cost=250*(stage+1);
      if(stage>=3)return;
      if(this.save.credits<cost){this.balanceText.textContent=`Need ${cost} CR · have ${this.save.credits.toLocaleString()}`;return}
      this.save.credits-=cost;this.save.upgrades[this.save.car]=++this.drive.tune;this.profile.save();this.refresh();
    },{signal:s});
    document.getElementById('assists')!.addEventListener('change',()=>{
      const checked=(id:string)=>(document.getElementById(id) as HTMLInputElement).checked;
      const pace=Number((document.getElementById('difficulty') as HTMLSelectElement).value)||1;
      this.drive.assist=checked('assist');this.drive.manual=checked('manual');this.autoGas=checked('auto-gas');this.effects=checked('effects');
      this.trafficOn=checked('traffic');this.driver.pace=this.second.pace=this.rival.pace=pace;
      document.getElementById('shifts')!.hidden=!this.drive.manual;
      if(!this.trafficOn){this.traffic.root.visible=false;this.drive.dynamic=NO_OBSTACLES}
      if(!this.effects)this.tires.clear();
    },{signal:s});
    for(const [id,dir] of [['downshift',-1],['upshift',1]] as const)document.getElementById(id)!.addEventListener('click',()=>this.drive.changeGear(dir),{signal:s});
    let pointer=-1,dragX=0;
    const game=document.getElementById('game')!;
    game.addEventListener('pointerdown',e=>{
      if(this.controlsOpen||this.workshop.open||this.atlas.open||!(e.target instanceof HTMLElement)||e.target.closest('button,input,a,select,canvas')||pointer!==-1)return;
      if(this.phase!=='garage'&&this.phase!=='active')return;
      dragX=e.clientX;pointer=e.pointerId;game.setPointerCapture(pointer);
    },{signal:s});
    game.addEventListener('pointermove',e=>{
      if(e.pointerId!==pointer)return;
      if(this.phase==='garage')this.fly?.orbitGarage(e.clientX-dragX);
      else if(this.phase==='active')this.freeAngle-=(e.clientX-dragX)*.008;
      dragX=e.clientX;
    },{signal:s});
    game.addEventListener('lostpointercapture',e=>{if(e.pointerId===pointer){pointer=-1;this.freeAngle=0;this.snapCamera=true}},{signal:s});
    s.addEventListener('abort',()=>this.nav.dispose(),{once:true});
    this.gps.addEventListener('click',()=>{this.gps.textContent=this.nav.cycle();this.drawMap()},{signal:s});
    this.map.canvas.addEventListener('click',()=>this.openMap(),{signal:s});
    this.map.canvas.addEventListener('keydown',e=>{if(e.code==='Enter'||e.code==='Space'){e.preventDefault();e.stopPropagation();this.openMap()}},{signal:s});
    document.getElementById('close-map')!.addEventListener('click',()=>this.closeMap(),{signal:s});
    this.atlas.addEventListener('cancel',e=>{e.preventDefault();this.closeMap()},{signal:s});
    const pick=(index:number)=>{
      this.gps.textContent=this.nav.select(index);this.drawMap();this.closeMap();
    };
    const stopList=document.getElementById('stops')!;
    stopList.replaceChildren();
    this.nav.landmarks.forEach(({name},i)=>{
      const b=document.createElement('button');b.type='button';b.textContent=`${i+1}  ${name}`;
      b.addEventListener('click',()=>pick(i),{signal:s});stopList.append(b);
    });
    const clearRoute=document.createElement('button');clearRoute.type='button';clearRoute.textContent='Clear route';
    clearRoute.addEventListener('click',()=>pick(-1),{signal:s});stopList.append(clearRoute);
    const island=document.getElementById('island') as HTMLCanvasElement;
    island.addEventListener('click',e=>{
      const r=island.getBoundingClientRect();
      const x=(e.clientX-r.left)/r.width*4000-2000,z=2000-(e.clientY-r.top)/r.height*4000;
      let best=340,index=-1;
      this.nav.landmarks.forEach(({point},i)=>{const d=Math.hypot(x-point.x,z-point.z);if(d<best){best=d;index=i}});
      if(index>=0)pick(index);
    },{signal:s});
    this.serviceButton.addEventListener('click',()=>{
      if(this.phase!=='active'||this.event!=='drive'||this.serviceButton.hidden)return;
      this.repair();this.pause();this.modal.hidden=true;this.workshop.showModal();
    },{signal:s});
    this.hud.addEventListener('click',e=>{
      if(e.detail>0&&e.target instanceof HTMLButtonElement)e.target.blur();
    },{signal:s});
    document.getElementById('view')!.addEventListener('click',()=>this.changeView(),{signal:s});
    document.getElementById('change-time')!.addEventListener('click',()=>this.engine.atmosphere.time.cycle(),{signal:s});
    document.getElementById('change-weather')!.addEventListener('click',()=>this.engine.atmosphere.weather.cycle(),{signal:s});
    s.addEventListener('abort',()=>{void this.wake.setActive(false);this.crew.stop();this.rival.dispose();this.damage.reset()},{once:true});
    document.getElementById('crew')!.addEventListener('click',()=>this.crew.cycle(),{signal:s});
    document.getElementById('grade')!.addEventListener('click',e=>{
      const button=e.currentTarget as HTMLButtonElement,i=(Number(button.dataset.grade??'0')+1)%3;
      button.dataset.grade=String(i);button.textContent=['Grade: Cinema','Grade: Neutral','Grade: Rich'][i];
      this.engine.postProcess.setGradeStrength([.32,0,.78][i]);
    },{signal:s});
    document.getElementById('talk')!.addEventListener('click',()=>this.listen(),{signal:s});
    document.getElementById('repair')!.addEventListener('click',()=>{this.repair();document.getElementById('detail')!.textContent='Bodywork repaired · handling unchanged'},{signal:s});
    document.getElementById('replay')!.addEventListener('click',()=>this.playHighlight(),{signal:s});
    document.getElementById('stop-replay')!.addEventListener('click',()=>this.stopHighlight(),{signal:s});
    document.getElementById('mic')!.addEventListener('change',e=>{document.getElementById('talk')!.hidden=!(e.target as HTMLInputElement).checked},{signal:s});
    const portrait=matchMedia('(orientation:portrait) and (pointer:coarse)');
    portrait.addEventListener('change',()=>{if(portrait.matches)this.pause()},{signal:s});
    this.carButtons.replaceChildren();this.modeButtons.replaceChildren();
    for(const id of Object.keys(CAR_CATALOG) as CarClass[]){
      const b=document.createElement('button');b.dataset.car=id;b.style.setProperty('--paint',`#${icon[id].slice(1)}`);
      b.textContent=byId(id).name;b.addEventListener('click',()=>{void this.select(id)},{signal:s});this.carButtons.append(b);
    }
    const events:[EventId,string][]=[['drive','Open World'],['circuit','Island Circuit'],['drift','Silo Drift'],['track','Drift Track Free']];
    for(const [id,label] of events){
      const b=document.createElement('button');b.dataset.event=id;b.textContent=label;
      b.addEventListener('click',()=>{void this.selectEvent(id)},{signal:s});this.modeButtons.append(b);
    }
    this.driveButton.addEventListener('click',()=>this.start(),{signal:s});
    document.getElementById('open-controls')!.addEventListener('click',()=>this.setControlsOpen(true),{signal:s});
    document.getElementById('share-challenge')!.addEventListener('click',()=>{void this.shareChallenge()},{signal:s});
    document.getElementById('close-controls')!.addEventListener('click',()=>this.setControlsOpen(false),{signal:s});
    (document.getElementById('reset') as HTMLButtonElement).addEventListener('click',()=>this.reset(),{signal:s});
    (document.getElementById('pause') as HTMLButtonElement).addEventListener('click',()=>this.pause(),{signal:s});
    (document.getElementById('resume') as HTMLButtonElement).addEventListener('click',()=>this.resume(),{signal:s});
    (document.getElementById('retry') as HTMLButtonElement).addEventListener('click',()=>this.start(),{signal:s});
    (document.getElementById('back') as HTMLButtonElement).addEventListener('click',()=>this.toGarage(),{signal:s});
    (document.getElementById('sound') as HTMLButtonElement).addEventListener('click',e=>{
      const b=e.currentTarget as HTMLButtonElement;this.audio.muted=!this.audio.muted;b.textContent=this.audio.muted?'Sound off':'Sound on';b.setAttribute('aria-pressed',String(!this.audio.muted));this.audio.start();this.audio.update(this.phase==='active');
    },{signal:s});
    (document.getElementById('quality') as HTMLButtonElement).addEventListener('click',()=>{
      const i=QUALITY_ORDER.indexOf(this.engine.postProcess.activePreset);
      this.engine.setPreset(QUALITY_ORDER[(i+1)%QUALITY_ORDER.length]);
    },{signal:s});
    window.addEventListener('keydown',e=>{
      if(this.atlas.open){if(!e.repeat&&(e.code==='Escape'||e.code==='KeyM')){e.preventDefault();this.closeMap()}return}
      if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||this.workshop.open)return;
      if(this.phase==='active'&&!e.repeat&&(e.code==='KeyQ'||e.code==='KeyE'))this.drive.changeGear(e.code==='KeyE'?1:-1);
      if(this.replay.playing){if(e.code==='Escape')this.stopHighlight();return}
      if(e.code==='F1'||e.key==='?'){
        e.preventDefault();if(!e.repeat)this.setControlsOpen(!this.controlsOpen);return;
      }
      if(e.code==='Escape'&&this.controlsOpen){this.setControlsOpen(false);return}
      if(this.controlsOpen)return;
      if((e.code==='Enter'||e.code==='Space')&&e.target instanceof HTMLElement&&e.target.closest('button,a')){
        if(e.repeat)e.preventDefault();return;
      }
      if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
      if(e.repeat)return;
      if(e.code==='KeyV'&&this.phase==='active'){this.listen();return}
      if(e.code==='KeyC'&&this.phase==='active'){this.changeView();return}
      if(e.code==='KeyG'&&this.phase==='active'&&this.event==='drive'){this.gps.click();return}
      if(e.code==='KeyM'&&this.phase==='active'&&this.event==='drive'){this.openMap();return}
      if(e.code==='Escape'||e.code==='Backspace'){this.phase==='active'?this.pause():this.phase==='pause'?this.resume():this.phase==='finished'?this.toGarage():null;return}
      if(e.code==='KeyR'&&this.phase!=='garage'){this.reset();return}
      if(e.code==='Enter'&&this.phase==='garage'){this.start();return}
      if(this.phase==='active')this.keys.add(e.code);
    },{signal:s});
    window.addEventListener('keyup',e=>this.keys.delete(e.code),{signal:s});
    window.addEventListener('blur',()=>{this.keys.clear();if(this.phase==='active')this.pause()}, {signal:s});
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.phase==='active')this.pause()}, {signal:s});
    for(const b of document.querySelectorAll<HTMLButtonElement>('#touch [data-key]')){
      const key=b.dataset.key!;
      b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);if(this.phase==='active'){this.keys.add(key);this.audio.start()}},{signal:s});
      for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)b.addEventListener(type,()=>this.keys.delete(key),{signal:s});
    }
    for(const id of ['KeyW','KeyA','KeyS','KeyD','Space'])this.abort.signal.addEventListener('abort',()=>this.keys.delete(id),{once:true});
  }
  private listen(){
    if(this.phase!=='active')return;
    this.crew.listen(()=>this.runTime,command=>{
      if(this.phase!=='active')return;
      if(command==='pause')this.pause();
      else if(command==='reset')this.reset();
      else this.crew.call(this.runTime,command==='speed'?`${Math.round(Math.abs(this.drive.speed)*3.6)} kilometers per hour.`:
        command==='damage'?`Body damage ${this.damage.percent} percent.`:'Say pause, reset, speed or damage.');
    });
  }
  private repair(){
    this.panels.clear();
    this.damage.reset();document.getElementById('damage')!.textContent='';document.getElementById('repair')!.hidden=true;
  }
  private playHighlight(){
    if(!this.replay.ready||this.replay.playing||this.phase==='active')return;
    this.replay.begin(this.world.car.root,this.engine.camera);this.engine.postProcess.resetHistory();
    this.ghost.hide();this.rival.hide();this.modal.hidden=this.hud.hidden=true;
    this.driver.car.visible=false;this.second.car.visible=false;
    this.tires.clear();
    const stop=document.getElementById('stop-replay')!;stop.hidden=false;stop.focus();
  }
  private stopHighlight(){
    if(!this.replay.playing)return;
    this.replay.restore(this.world.car.root,this.engine.camera);this.engine.postProcess.resetHistory();
    this.modal.hidden=this.hud.hidden=false;document.getElementById('stop-replay')!.hidden=true;
    document.getElementById('replay')!.focus();
  }
  private setControlsOpen(open:boolean):void{
    if(open)this.pause();
    this.modal.inert=this.garage.inert=open;
    this.controlsOpen=open;const panel=document.getElementById('quick-controls')!;panel.hidden=!open;
    if(open)document.getElementById('close-controls')!.focus();
    else if(!this.garage.hidden)this.driveButton.focus();
    else document.getElementById(this.phase==='finished'?'retry':'resume')!.focus();
  }
  private async shareChallenge():Promise<void>{
    const record=this.save.best[this.event];
    const link=makeChallengeUrl(location.href,{car:this.world.car.catalog.id,event:this.event,
      hour:this.engine.atmosphere.time.time,weather:this.engine.atmosphere.weather.preset,record});
    const button=document.getElementById('share-challenge') as HTMLButtonElement;
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(link);
      else {const input=document.createElement('textarea');input.value=link;input.readOnly=true;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();
        const copied=document.execCommand('copy');input.remove();if(!copied)throw new Error('Clipboard copy was declined')}
      button.textContent='Challenge link copied';
    }catch(error){console.warn('Challenge link could not be copied',error);button.textContent='Copy blocked · check browser permission'}
    window.setTimeout(()=>{if(!this.abort.signal.aborted)button.textContent='Copy challenge link'},2400);
  }
  private async select(id:CarClass){
    if(this.driveButton.disabled||this.phase!=='garage')return;
    if(await this.loadCar(id)){this.profile.save();this.refresh()}
  }
  private async selectEvent(id:EventId):Promise<void>{
    if(this.driveButton.disabled||this.phase!=='garage')return;
    if(id==='track'&&!this.driftTrack.isLoaded&&!navigator.onLine){
      document.getElementById('objective')!.textContent='Connect to load Drift Track Free. Other events are available offline.';return;
    }
    const previous=this.event;this.event=id;this.refresh();if(id!=='track'||this.driftTrack.isLoaded)return;
    this.driveButton.disabled=true;this.driveButton.textContent='Loading track…';
    try{await this.driftTrack.load(this.engine.scene,label=>{this.driveButton.textContent=`Loading · ${label}`})}catch(error){
      if(this.abort.signal.aborted)return;
      this.event=previous;this.refresh();console.warn('Drift Track Free load failed',error);
      document.getElementById('objective')!.textContent='Track failed to load. Select Drift Track Free to retry.';
    }finally{if(!this.abort.signal.aborted){this.driveButton.disabled=false;this.driveButton.textContent='Drive →'}}
  }
  private async loadCar(id:CarClass){
    const serial=++this.carLoad,entry=byId(id),b=this.driveButton;b.disabled=true;b.textContent='Loading car…';
    if(id!==this.save.car){this.stashDesign(this.save.car);this.profile.save()}
    this.restoreForm(id);
    let loaded=false;
    try{loaded=await this.world.car.swapFromGLB(MODEL[id],entry)}
    catch(error){if(!this.abort.signal.aborted)console.error('Car model load failed',error)}
    if(serial!==this.carLoad||this.abort.signal.aborted)return false;
    if(loaded){this.save.car=id;this.drive.tune=this.save.upgrades[id]??0}
    else{this.restoreForm(this.save.car);this.drive.tune=this.save.upgrades[this.save.car]??0}
    b.disabled=false;b.textContent='Drive →';this.refresh();
    if(!loaded)document.getElementById('objective')!.textContent='Car unavailable. Keeping the current car. Select again to retry.';
    return loaded;
  }
  private refresh(){
    document.getElementById('profile-notice')!.textContent=this.profile.notice;
    const c=byId(this.save.car);
    document.documentElement.style.setProperty('--paint',`#${icon[c.id].slice(1)}`);
    document.getElementById('class')!.textContent=c.className;
    const ratings={'apex-v12':[9,10,6],'supra-a90':[7,7,10],'dune-rally-x':[6,6,5],'kaze-gtr':[10,9,7]}[c.id];
    document.getElementById('ratings')!.textContent=`ACCEL ${ratings[0]}  /  GRIP ${ratings[1]}  /  DRIFT ${ratings[2]}`;
    document.getElementById('model')!.textContent=c.name;
    document.getElementById('spec')!.textContent=`${c.engine}  ·  ${Math.round(c.massKg)} KG  ·  ${Math.round(c.redlineRpm/100)*100} RPM`;
    for(const b of this.carButtons.querySelectorAll<HTMLButtonElement>('[data-car]'))b.setAttribute('aria-pressed',String(b.dataset.car===c.id));
    for(const b of this.modeButtons.querySelectorAll<HTMLButtonElement>('[data-event]'))b.setAttribute('aria-pressed',String(b.dataset.event===this.event));
     const notes:Record<EventId,string>={drive:'Explore the full 4 km island · side roads, villages and mountain passes',circuit:'Two laps on the Pacific Crown · automatic sector timing',drift:'75 seconds at the Silo · build angle, speed and sustained combos',track:'75 seconds on the supplied drift circuit · build angle, speed and sustained combos'};
    document.getElementById('objective')!.textContent=notes[this.event];
    const best=this.save.best[this.event],format=(n:number)=>this.event==='circuit'?fmt(n):Math.floor(n)+' PTS';
    const target=this.challengeTarget();
    document.getElementById('record')!.textContent=target!==undefined?`SHARED TARGET  ${format(target)}`:best===undefined?'NO RECORD':`PERSONAL BEST  ${format(best)}`;
    document.getElementById('sound')!.setAttribute('aria-pressed',String(!this.audio.muted));
    const rank=level(this.save.xp),stage=Math.min(3,this.drive.tune);
    document.getElementById('career')!.textContent=`LV ${rank} · ${this.save.xp.toLocaleString()} XP · ${this.save.credits.toLocaleString()} CR`;
    this.balanceText.textContent=`${this.save.credits.toLocaleString()} CR · LV ${rank}`;
    this.tuneButton.disabled=stage>=3;
    this.tuneButton.textContent=stage>=3?'Engine · Stage 3 (max)':`Engine Stage ${stage+1} · ${250*(stage+1)} CR`;
  }
  private challengeTarget(){
    return this.event!=='drive'&&this.challenge?.event===this.event&&this.challenge.car===this.world.car.catalog.id?this.challenge.record:undefined;
  }
  private start(){
    if(this.driveButton.disabled||this.phase==='active'||this.abort.signal.aborted)return;
    if(this.event==='track'&&!this.driftTrack.isLoaded)return;
    this.repair();this.replay.clear();this.crew.start();this.rival.clear();
    document.getElementById('rival')!.textContent='';
    const pace=Number((document.getElementById('difficulty') as HTMLSelectElement).value)||1;
    this.driver.pace=this.second.pace=this.rival.pace=pace;
    this.trafficOn=(document.getElementById('traffic') as HTMLInputElement).checked;
    if(this.event==='circuit'){
      this.ghost.start(this.engine.scene,this.world.car.root,this.save.best.circuit);
      this.driver.start(this.engine.scene,this.world.car.root);
      this.second.start(this.engine.scene,this.world.car.root);
      this.rival.start(this.engine.scene,this.world.car.root,this.save.best.circuit);
    }else{this.driver.clear();this.second.clear()}
    this.keys.clear();this.drive.distance=0;this.lastMapFrame=this.lastTimerFrame=-1;
    this.lastReward=0;this.drive.dynamic=NO_OBSTACLES;this.traffic.root.visible=this.event==='drive'&&this.trafficOn;
    this.serviceButton.hidden=true;this.map.canvas.setAttribute('aria-disabled',String(this.event!=='drive'));
    this.snapCamera=true;this.engine.postProcess.resetHistory();
    this.audio.start();this.phase='active';this.runTime=0;this.score=0;this.heat=0;this.combo=0;this.lap=0;this.nextGate=0;this.bestStreak=0;
    if(this.event==='drive'){
      const p=this.world.roads.recoveryPoint(this.world.architecture.displayPad?.x??-420,this.world.architecture.displayPad?.z??-900);
      this.drive.reset({x:p.x,z:p.z,tx:p.tangentX,tz:p.tangentZ});
    }else if(this.event==='track'){
      this.drive.setCourse(this.driftTrack);
      this.drive.reset(this.driftTrack.spawn);this.gates.length=0;
    }else{
      this.drive.setCourse(undefined);
      const index=this.event==='circuit'?0:6,candidates=routes[index],p=candidates[0];
      this.drive.reset({x:p.x,z:p.z,tx:p.tx,tz:p.tz});
      this.gates.length=0;
      if(this.event==='circuit')for(let i=1;i<=30;i++){
        const gate=candidates[Math.floor(i*candidates.length/30)%candidates.length];
        this.gates.push(new T.Vector3(gate.x,0,gate.z));
      }
    }
    this.world.roads.setPathVisible(6,this.event!=='track');
    if(this.park)this.park.visible=this.event!=='track';
    this.driftTrack?.setVisible(this.event==='track');
    this.fly?.setActive(false);this.garage.hidden=true;this.modal.hidden=true;this.hud.hidden=false;
    document.getElementById('event')!.textContent=this.event==='drive'?'OPEN WORLD':this.event==='circuit'?'PACIFIC CROWN · 2 LAPS':this.event==='track'?'DRIFT TRACK FREE · 75 SEC':'SILO DRIFT · 75 SEC';
    this.message.textContent='';this.renderConditions();
    this.clockStart=performance.now();this.reversing=false;
    this.shake=this.hit=this.freeAngle=0;this.tires.clear();
    this.gps.hidden=this.event!=='drive';this.nav.gate.visible=false;this.guidance.textContent='';
    this.validSlide=false;this.grace=this.resetLock=0;
    document.getElementById('turn')!.textContent='';
    document.getElementById('timer')!.hidden=this.event==='drift'||this.event==='track';
    document.getElementById('timer')!.textContent=fmt(0);
    document.getElementById('progress')!.textContent='';
  }
  private changeView(){
    this.view=(this.view+1)%5;this.snapCamera=true;this.engine.postProcess.resetHistory();
    document.getElementById('view')!.textContent=['Chase','Far','Hood','Bumper','Cockpit'][this.view];
  }
  fixedUpdate(dt:number){
    if(this.phase!=='active')return;
    const timed=this.event==='drift'||this.event==='track';
    this.runTime=(performance.now()-this.clockStart)/1000;
    if(timed&&this.runTime>=75){
      this.runTime=75;document.getElementById('timer')!.textContent=fmt(75);
      document.getElementById('progress')!.textContent=`0.0 S · ${Math.floor(this.score).toLocaleString()} PTS`;
      this.finish(Math.floor(this.score));return;
    }
    const gas=this.keys.has('KeyS')||this.keys.has('ArrowDown')?-1:this.keys.has('KeyW')||this.keys.has('ArrowUp')||this.autoGas&&!this.keys.has('Space')?1:0;
    const turn=(this.keys.has('KeyD')||this.keys.has('ArrowRight')?1:0)-(this.keys.has('KeyA')||this.keys.has('ArrowLeft')?1:0);
    const wet=this.engine.atmosphere.weather.state.wetness;
    const traffic=this.event==='drive'&&this.trafficOn;
    this.traffic.root.visible=traffic;
    if(traffic){this.traffic.update(dt,this.drive,this.rivalGround);this.drive.dynamic=this.runTime>1.2?this.traffic.obstacles:NO_OBSTACLES}
    else this.drive.dynamic=NO_OBSTACLES;
    const lost=this.drive.step(dt,gas,turn,this.keys.has('Space'),wet);
    this.lastForward=gas>0;
    const d=this.drive;
    if(this.event==='drive'){
      const bay=this.world.architecture.serviceBay;
      const near=!!bay&&Math.hypot(d.x-bay.x,d.z-bay.z)<22;
      if(this.serviceButton.hidden===near)this.serviceButton.hidden=!near;
      if(d.distance-this.lastReward>=500){
        while(d.distance-this.lastReward>=500){this.lastReward+=500;this.save.credits+=10;this.save.xp+=15}
        this.profile.save();
      }
    }
    if(d.impact>=4){
      this.hit=Math.max(this.hit,d.impact);if(!this.reduced.matches)this.shake=Math.min(.16,this.hit*.006);
      const zone=this.damage.hit(this.world.car.root,this.world.car.catalog.dimensions,d.impact,d.impactX,d.impactZ,this.runTime);
      if(zone){
        this.panels.add(zone);document.getElementById('damage')!.textContent=`Bodywork ${this.damage.percent}% · cosmetic · ${[...this.panels].join(', ')}`;
        this.crew.call(this.runTime,`${zone} impact. Repair in the pause menu.`);this.audio.cue(82);
      }
    }
    this.replay.record(d,this.combo);this.crew.update(dt,this.runTime,this.event,d,this.combo,wet,this.lap);
    if(this.event==='drift'||this.event==='track'){
      this.validSlide=this.runTime>=this.resetLock&&d.slipping&&d.speed>7&&d.inDriftZone();
      if(this.validSlide){const degrees=Math.min(70,Math.abs(this.drive.side)*4);const add=(14+degrees*1.42+this.drive.speed*.67)*dt;
        this.grace=.85;
        this.heat+=add;this.combo+=dt;this.score+=add*(1+Math.min(4,this.combo*.08));this.bestStreak=Math.max(this.bestStreak,this.combo)
      }else{this.grace=Math.max(0,this.grace-dt);if(!this.grace)this.heat=this.combo=0}
      document.getElementById('progress')!.textContent=`${Math.max(0,75-this.runTime).toFixed(1)} S · ${Math.floor(this.score).toLocaleString()} PTS`;
    }else if(this.event==='circuit'){
      this.ghost.update(this.runTime,d);
      const gate=this.gates[this.nextGate];
      if(gate&&Math.hypot(d.x-gate.x,d.z-gate.z)<12&&d.paved){
        this.nextGate++;
        document.getElementById('rival')!.textContent='LAST SPLIT · '+this.rival.checkpoint(this.runTime,this.lap*30+this.nextGate);
        if(this.nextGate>=this.gates.length){this.nextGate=0;this.lap++;this.audio.cue(690);if(this.lap>=2){this.finish(this.runTime);return}}
      }
      const p=(this.lap+this.nextGate/this.gates.length)/2;document.getElementById('progress')!.textContent=`LAP ${Math.min(2,this.lap+1)}/2 · SECTOR ${this.nextGate+1}/${this.gates.length} · ${(p*100).toFixed(0)}%`;
    }else document.getElementById('progress')!.textContent=`${Math.floor(this.drive.distance).toLocaleString()} M · ${this.drive.paved?'ISLAND ROADS':'OFF ROAD'}`;
    if(lost)this.reset();
  }
  update(dt:number,alpha:number){
    if(this.replay.playing){if(this.replay.advance(dt,this.world.car.root,this.engine.camera))this.stopHighlight();return}
    if(this.phase!=='active')return;
    this.drive.render(alpha);
    const cam=this.engine.camera,obj=this.world.car.root;
    if(this.event==='circuit'){
      const wetness=this.engine.atmosphere.weather.state.wetness;
      this.rival.update(this.runTime,obj.position,this.rivalGround);
      this.driver.update(this.runTime,obj.position,this.rivalGround,wetness);
      this.second.update(this.runTime,obj.position,this.rivalGround,wetness);
    }
    obj.getWorldDirection(this.goal);this.goal.y=0;this.goal.normalize();
    const speed=Math.abs(this.drive.speed);
    this.engine.postProcess.setSpeedBlur(speed*.00115);
    const reverse=this.reversing?this.drive.speed<-.15:this.drive.speed<-.85;
    if(reverse!==this.reversing){this.reversing=reverse;this.snapCamera=true;this.engine.postProcess.resetHistory()}
    if(reverse)this.goal.negate();
    const view=reverse||this.freeAngle?0:this.view,d=this.world.car.catalog.dimensions;
    this.cockpit.hidden=view!==4;
    if(view===4)this.cockpit.style.setProperty('--angle',`${-this.drive.steer*165}deg`);
    if(this.freeAngle)this.goal.applyAxisAngle(T.Object3D.DEFAULT_UP,this.freeAngle);
    const weather=this.engine.atmosphere.weather.state;
    this.world.roads.headlights(obj.position.x,obj.position.z,this.drive.yaw,1-this.engine.atmosphere.time.daylight);
    if(this.effects)this.tires.update(dt,this.drive,weather.rain,this.hit,['potato','performance'].includes(this.engine.postProcess.activePreset));
    this.hit=0;
    const slope=-Math.sin(this.drive.pitch)*(reverse?-1:1);
    if(view>=2){
      const ahead=d.length*(view===2?.24:view===4?.13:.52);
      this.eye.copy(obj.position).addScaledVector(this.goal,ahead);
      if(view===4){this.eye.x+=this.goal.z*.32;this.eye.z-=this.goal.x*.32}
      this.eye.y+=(view===2?d.height*.93:view===4?d.height*.98:.54)+slope*ahead;
      cam.position.copy(this.eye);this.target.copy(this.eye).addScaledVector(this.goal,15);this.target.y+=15*slope-.38;
    }else{
      const radius=(view===1?9.6:6.5)+Math.min(2,speed*.021);
      this.target.copy(obj.position);this.target.y+=.65;
      this.eye.copy(this.target).addScaledVector(this.goal,-radius);
      this.eye.y+=(view===1?2.85:1.45)+Math.min(.65,speed*.018)-radius*slope;
      cam.position.lerp(this.eye,this.snapCamera?1:1-Math.exp(-dt*(8+speed*.27)));
      const behind=this.cameraSample.subVectors(obj.position,cam.position).dot(this.goal);
      cam.position.addScaledVector(this.goal,Math.min(0,behind-radius*.88));
      for(let i=1;i<=8;i++){
        const t=i/8,p=this.cameraSample.lerpVectors(this.target,cam.position,t);
        const floor=this.drive.ground(p.x,p.z)+.38;
        if(p.y<floor)cam.position.y+=(floor-p.y)/t;
      }
      const lead=Math.min(3,speed*.05);this.target.addScaledVector(this.goal,lead);this.target.y+=slope*lead;
    }
    this.snapCamera=false;cam.lookAt(this.target);cam.fov=T.MathUtils.damp(cam.fov,(view>=2?68:46)+Math.min(16,speed*.16),4.5,dt);cam.updateProjectionMatrix();
    if(this.shake>.001){cam.position.y+=this.shake*Math.sin(this.runTime*97);this.shake*=Math.exp(-dt*11)}
    this.audio.update(true,this.drive.rpm,this.world.car.catalog.cylinders,this.drive.speed,this.drive.slipping,this.lastForward,this.drive.loose,weather.wetness,this.world.car.catalog.boostBar);
    (document.getElementById('speed')!).textContent=Math.round(Math.abs(this.drive.speed)*3.6).toString().padStart(3,'0');
    (document.getElementById('gear')!).textContent=reverse?'R':String(this.drive.gear+1);
    (document.getElementById('rpm') as HTMLElement).style.width=`${(this.drive.rpm/this.world.car.catalog.redlineRpm*100).toFixed(0)}%`;
    document.getElementById('surface')!.textContent=this.drive.slipping?`SLIP ${Math.round(Math.abs(this.drive.side)*3.6)} KM/H`:this.drive.paved?'ROAD GRIP':'LOOSE SURFACE';
    const turn=document.getElementById('turn')!;
    turn.style.setProperty('--grace',`${this.grace/.85*100}%`);
    turn.textContent=this.runTime<this.resetLock?`RESET · Scoring in ${Math.ceil(this.resetLock-this.runTime)} s`:
      this.combo?`${this.validSlide?'DRIFT':'LINK'} ×${(1+Math.min(4,this.combo*.08)).toFixed(1)} · ${this.combo.toFixed(1)} s`:
      (this.event==='drift'||this.event==='track')&&!this.drive.paved?'OFF TRACK · NO POINTS':'';
    if(Math.floor(this.runTime*8)!==this.lastMapFrame){this.lastMapFrame=Math.floor(this.runTime*8);this.drawMap()}
    if(Math.floor(this.runTime*5)!==this.lastTimerFrame){this.lastTimerFrame=Math.floor(this.runTime*5);document.getElementById('timer')!.textContent=fmt(this.runTime)}
  }
  private lastMapFrame=-1;private lastTimerFrame=-1;
  private drawMap(){
    const c=this.map;
    if(this.cachedEvent!==this.event)this.cacheRoute();
    const s=this.mapScale;
    if(this.event==='drive'){
      this.mapX=160-this.drive.x*s;this.mapZ=160+this.drive.z*s;
      c.fillStyle='#08182a';c.fillRect(0,0,320,320);
      c.save();c.setTransform(-s,0,0,-s,320-this.mapX,this.mapZ);
      c.strokeStyle='#7898a8';c.lineWidth=3/s;c.lineJoin='round';
      for(const line of mapPaths)c.stroke(line);
      this.guidance.textContent=this.nav.guide(c,this.drive,this.rivalGround,s);
      c.restore();
    }else {c.save();c.translate(320,0);c.scale(-1,1);c.drawImage(this.mapCache,0,0);c.restore()}
    const gate=this.gates[this.nextGate];
    if(this.event==='circuit')for(const [ai,color,r] of [[this.rival.position,'#56d8ff',10],[this.driver.car.position,'#ff7a3c',9],[this.second.car.position,'#a9d64a',9]] as const){
      c.fillStyle=color;c.beginPath();c.arc(320-this.mapX-ai.x*s,this.mapZ-ai.z*s,r,0,Math.PI*2);c.fill();
    }
    if(this.event==='circuit'&&gate){
      const p=routes[0][Math.floor((this.nextGate+1)*routes[0].length/30)%routes[0].length];
      this.nav.mark(p,this.drive.ground(p.x,p.z));
      const dx=this.drive.x-p.x,dz=this.drive.z-p.z;
      const missed=dx*p.tx+dz*p.tz>12&&Math.hypot(dx,dz)<220;
      this.guidance.textContent=(missed?'MISSED · ':'GATE · ')+this.nav.direction(this.drive,p,Math.hypot(dx,dz));
      c.fillStyle='#ffda65';c.beginPath();c.arc(320-this.mapX-gate.x*s,this.mapZ-gate.z*s,11,0,Math.PI*2);c.fill();
    }
    c.save();c.translate(320-this.mapX-this.drive.x*s,this.mapZ-this.drive.z*s);c.rotate(-this.drive.yaw);
    c.fillStyle='#ff7141';c.beginPath();c.moveTo(0,-18);c.lineTo(13,14);c.lineTo(0,9);c.lineTo(-13,14);c.closePath();c.strokeStyle='#fff';c.lineWidth=3;c.stroke();c.fill();c.restore();
  }
  private cacheRoute(){
    this.cachedEvent=this.event;
    if(this.event==='drive'){this.mapScale=278/1500;return}
    const id=this.event==='circuit'?0:6,track=this.event==='track';
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    const bound=(x:number,z:number)=>{minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z)};
    if(track){for(const t of this.driftTrack.mapTriangles)for(let i=0;i<6;i+=2)bound(t[i],t[i+1])}
    else for(const p of routes[id])bound(p.x,p.z);
    const s=this.mapScale=278/Math.max(1,maxX-minX,maxZ-minZ);
    this.mapX=160-(maxX+minX)*s/2;this.mapZ=160+(maxZ+minZ)*s/2;
    this.mapCache.width=this.mapCache.height=320;
    const c=this.mapCache.getContext('2d')!;
    c.fillStyle='#08182a';c.fillRect(0,0,320,320);c.setTransform(s,0,0,-s,this.mapX,this.mapZ);
    c.strokeStyle='#96b5bc';c.lineWidth=(track?.65:4)/s;c.lineJoin='round';
    if(track){
      c.fillStyle='#7898a8';
      for(const t of this.driftTrack.mapTriangles){c.beginPath();c.moveTo(t[0],t[1]);c.lineTo(t[2],t[3]);c.lineTo(t[4],t[5]);c.closePath();c.fill();c.stroke()}
    }else c.stroke(mapPaths[id]);
  }
  private renderConditions(){
    const q=this.engine?.postProcess.activePreset??'balanced',label=q==='ultra4k'?'ULTRA':q.toUpperCase();
    document.getElementById('quality')!.textContent=label;
    document.getElementById('clock')!.textContent=this.engine?.atmosphere.time.clock??'';
    document.getElementById('daylight')!.textContent=this.engine?.atmosphere.time.label??'';
    document.getElementById('weather')!.textContent=this.engine?.atmosphere.weather.label??'';
  }
  private focusGarage(){
    this.tires.clear();this.world.roads.headlights(0,0,0,0);
    this.nav.gate.visible=false;
    this.world.car.drive(0,0,false);
    this.engine.postProcess.setSpeedBlur(0);
    const p=this.world.architecture.displayPad;
    if(!p)return;
    this.world.car.root.position.set(p.x,p.y,p.z);this.world.car.root.rotation.set(0,p.yaw,0);
    this.drive.x=p.x;this.drive.z=p.z;this.drive.y=p.y;this.drive.yaw=p.yaw;
  }
  private reset(){
    if(this.phase!=='active')return;
    this.replay.cut();this.validSlide=false;this.grace=0;
    this.tires.clear();this.hit=this.shake=0;
    if(this.event==='drift'||this.event==='track')this.resetLock=this.runTime+5;
    if(this.event==='drive'){
      const p=this.world.roads.recoveryPoint(this.drive.x,this.drive.z);this.drive.reset({x:p.x,z:p.z,tx:p.tangentX,tz:p.tangentZ});
    }else if(this.event==='track')this.drive.reset(this.driftTrack.spawn);
    else {
      const route=routes[this.event==='circuit'?0:6];
      const checkpoint=this.event==='circuit'?Math.floor(this.nextGate*route.length/30):0;
      this.drive.reset(route[checkpoint]);
    }
    this.combo=this.heat=0;this.snapCamera=true;this.engine.postProcess.resetHistory();
    this.message.textContent='';this.audio.cue(440);
  }
  contextLost(){this.stopHighlight();this.pause()}
  private pause(){if(this.phase!=='active')return;this.phase='pause';this.keys.clear();this.modal.hidden=false;document.getElementById('resume')!.hidden=false;document.getElementById('type')!.textContent='PAUSED';document.getElementById('title')!.textContent='TAKE A BREATH';document.getElementById('detail')!.textContent=`${Math.round(Math.abs(this.drive.speed)*3.6)} km/h · ${this.world.car.catalog.name}`;this.audio.update(false);}
  private resume(){if(this.phase!=='pause')return;this.clockStart=performance.now()-1000*this.runTime;this.phase='active';this.modal.hidden=true;this.audio.start()}
  private finish(value:number){
    this.phase='finished';this.keys.clear();this.modal.hidden=false;this.audio.update(false);
    const driftScore=this.event==='drift'||this.event==='track';
    const previous=this.save.best[this.event],round=(n:number)=>driftScore?Math.floor(n):Math.round(n*100)/100;
    value=round(value);
    const old=previous===undefined?undefined:round(previous),improved=old===undefined||(driftScore?value>old:value<old);
    document.getElementById('timer')!.textContent=fmt(this.runTime);
    document.getElementById('resume')!.hidden=true;
    if(improved)this.save.best[this.event]=value;this.save.finishes++;
    let credits=0,xp=0,place=1;
    if(this.event==='circuit'){
      const rivals=[this.rival.finishTime,this.driver.finished||Infinity,this.second.finished||Infinity];
      place=1+rivals.filter(time=>time<value).length;
      credits=[400,260,170,110][place-1];xp=[300,220,150,95][place-1];
    }else if(driftScore){
      credits=Math.max(10,Math.round(value/(this.event==='track'?45:40)));
      xp=Math.max(15,Math.round(value/(this.event==='track'?30:26)));
    }
    if(this.event!=='drive'){this.save.credits+=credits;this.save.xp+=xp}
    if(this.profile.save()&&improved&&!driftScore)this.ghost.save(value);
    this.refresh();
    const detail=document.getElementById('detail')!;
    document.getElementById('type')!.textContent=driftScore?`${Math.floor(value).toLocaleString()} POINTS`:'FINISH';
    document.getElementById('title')!.textContent=improved?'NEW RECORD':'SESSION COMPLETE';
    detail.textContent=driftScore?`Longest combo ${this.bestStreak.toFixed(1)} s · ${byId(this.save.car).name}`:`${fmt(value)} · ${byId(this.save.car).name}${this.event==='circuit'?' · 2 laps':''}`;
    const shared=this.challengeTarget(),target=shared===undefined?undefined:round(shared);
    if(old!==undefined)detail.textContent+=` · ${value>=old?'+':''}${driftScore?value-old+' pts':(value-old).toFixed(2)+' s'} vs previous best`;
    if(this.event==='circuit'){
      detail.textContent+=` · P${place} · +${credits} CR · +${xp} XP`;
      detail.textContent+=` · Rival ${fmt(this.rival.finishTime)} · ${value<round(this.rival.finishTime)?'You won':value===round(this.rival.finishTime)?'Tie':'Rival won'}`;
      detail.textContent+=this.driver.finished?` · Orange AI ${fmt(this.driver.finished)}`:' · Ahead of orange AI';
      detail.textContent+=this.second.finished?` · Lime AI ${fmt(this.second.finished)}`:' · Ahead of lime AI';
    }else if(driftScore)detail.textContent+=` · +${credits} CR · +${xp} XP`;
    if(target!==undefined)detail.textContent+=` · Shared target ${(driftScore?value>target:value<target)?'beaten':'held'}`;
  }
  private fields(){return DESIGN_IDS.map(id=>document.getElementById(id) as HTMLInputElement)}
  private stashDesign(id:CarClass){this.save.designs[id]=this.fields().map(f=>f.value.slice(0,32))}
  private restoreForm(id:CarClass){
    const saved=this.save.designs[id];
    this.fields().forEach((f,i)=>{
      const value=saved?.[i]??DESIGN_DEFAULTS[i];
      f.value=DESIGN_IDS[i]==='plate'?value.slice(0,8):value;
    });
  }
  private openMap(){
    if(this.phase!=='active'||this.event!=='drive')return;
    this.drawAtlas();this.pause();this.modal.hidden=true;this.atlas.showModal();
  }
  private closeMap(){
    if(this.atlas.open)this.atlas.close();
    if(this.phase==='pause'&&!this.workshop.open&&!this.controlsOpen)this.resume();
  }
  private drawAtlas(){
    const canvas=document.getElementById('island') as HTMLCanvasElement,ctx=canvas.getContext('2d')!,W=canvas.width,H=canvas.height,s=W/4000;
    const bg=ctx.createRadialGradient(W*.5,H*.46,30,W*.5,H*.5,W*.62);
    bg.addColorStop(0,'#143349');bg.addColorStop(1,'#071523');
    ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
    ctx.strokeStyle='#ffffff0d';ctx.lineWidth=1;
    for(let k=0;k<=8;k++){const p=k*W/8;ctx.beginPath();ctx.moveTo(p,0);ctx.lineTo(p,H);ctx.moveTo(0,p);ctx.lineTo(W,p);ctx.stroke()}
    ctx.save();ctx.setTransform(s,0,0,-s,W/2,H/2);ctx.lineCap='round';ctx.lineJoin='round';
    ctx.strokeStyle='#081b2b';ctx.lineWidth=52;
    for(const line of mapPaths)ctx.stroke(line);
    const colors=['#ffbf6e','#efe7d4','#8ec5ff','#b9a7ef','#79dfc2','#f2a48e','#ff8b66','#d5dde6'];
    mapPaths.forEach((line,i)=>{ctx.strokeStyle=colors[i%colors.length];ctx.lineWidth=i===0?19:13;ctx.stroke(line)});
    ctx.restore();
    const selected=this.nav.selected,landmarks=this.nav.landmarks;
    landmarks.forEach(({point},i)=>{
      const px=(point.x+2000)*s,py=(2000-point.z)*s,active=i===selected;
      ctx.beginPath();ctx.arc(px,py,active?9:6,0,Math.PI*2);ctx.fillStyle=active?'#ff9d5c':'#f8f4e8';ctx.fill();
      ctx.lineWidth=2;ctx.strokeStyle='#061320';ctx.stroke();
    });
    const placed:{x:number;y:number;w:number;h:number}[]=[];
    landmarks.forEach(({name,point},i)=>{
      const px=(point.x+2000)*s,py=(2000-point.z)*s,active=i===selected,label=`${i+1} ${name}`;
      ctx.font=`${active?'700 16px':'600 15px'} Consolas,monospace`;
      const w=ctx.measureText(label).width+10;
      const lx=Math.max(8,Math.min(W-w-8,px+(px>W*.66?-13-w:13)));
      let ly=py;
      for(const shift of [0,20,-20,40,-40]){
        const box={x:lx-2,y:py+shift-10,w,h:20};
        if(!placed.some(b=>box.x<b.x+b.w&&box.x+box.w>b.x&&box.y<b.y+b.h&&box.y+box.h>b.y)){ly=py+shift;placed.push(box);break}
      }
      ctx.textAlign='left';ctx.textBaseline='middle';
      ctx.fillStyle='#04101b';ctx.fillText(label,lx+1,ly+1);
      ctx.fillStyle=active?'#ffd2a8':'#e7f0f7';ctx.fillText(label,lx,ly);
    });
    const px=(this.drive.x+2000)*s,py=(2000-this.drive.z)*s;
    ctx.save();ctx.translate(px,py);ctx.rotate(this.drive.yaw);
    ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(8,9);ctx.lineTo(0,4);ctx.lineTo(-8,9);ctx.closePath();
    ctx.fillStyle='#ff7b45';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();ctx.restore();
    ctx.font='600 13px Consolas,monospace';ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillStyle='#9fb8c9';
    ctx.fillText('Tap a stop or road marker · M to close',14,H-14);
    ctx.textAlign='right';ctx.fillStyle='#ffd2a8';
    ctx.fillText(`YOU · ${selected>=0?landmarks[selected].name:'NO DESTINATION'}`,W-14,H-14);
  }
  private toGarage(){this.phase='garage';this.world.roads.setPathVisible(6,true);if(this.park)this.park.visible=true;this.driftTrack.setVisible(false);this.drive.setCourse(undefined);this.modal.hidden=true;this.hud.hidden=true;this.garage.hidden=false;this.keys.clear();this.focusGarage();this.fly?.setActive(true);this.fly?.setHeroShot(true);this.audio.update(false);this.refresh()}
  dispose(){this.abort.abort();this.audio.dispose();this.driftTrack?.dispose();this.park?.removeFromParent();this.park?.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose()}});}
}

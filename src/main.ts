import './styles/base.css';
import { CapabilityProbe } from './engine/CapabilityProbe';
import { GameEngine } from './engine/GameEngine';
import { QUALITY_ORDER,type QualityPresetName } from './engine/QualityPresets';
import { buildIslandWorld,FlyCamera } from './world/IslandWorld';
import { RaceSession } from './RaceSession';
import { ModelAssetLoader } from './assets/ModelAssetLoader';
import { DriftTrackAsset } from './world/DriftTrackAsset';

const canvas=document.querySelector('canvas')!;
const status=document.querySelector<HTMLParagraphElement>('p[role="status"]')!;
const fps=document.getElementById('fps')!;
const ms=document.getElementById('ms')!;
const calls=document.getElementById('calls')!;
const triangles=document.getElementById('triangles')!;
const tier=document.getElementById('tier')!;
const size=document.getElementById('size')!;
const internal=document.getElementById('internal')!;
const presetLabel=document.getElementById('preset')!;
const clock=document.getElementById('clock')!;
const daylight=document.getElementById('daylight')!;
const weatherLabel=document.getElementById('weather')!;
let engine:GameEngine|undefined;

function showStatus(message:string):void {status.textContent=message;status.hidden=!message}

async function boot():Promise<void> {
  const caps=CapabilityProbe.run(canvas);
  if(!caps.gl){showStatus('WebGL2 is required. Enable hardware acceleration or try another browser.');return}
  engine=new GameEngine(canvas,caps,showStatus);
  const signal=engine.signal;
  const query=new URLSearchParams(location.search),potatoBoot=query.get('potato')==='1';
  let lastPreset:QualityPresetName=engine.postProcess.activePreset;
  if(potatoBoot)engine.setPreset('potato');else if(query.get('ultra')==='1')engine.setPreset('ultra4k');
  const {time,weather}=engine.atmosphere;
  const updateConditions=():void=>{clock.textContent=time.clock;daylight.textContent=time.label;weatherLabel.textContent=weather.label};
  const updateQuality=():void=>{
    presetLabel.textContent=`${engine!.postProcess.presetLabel} · 1–4`;
    internal.textContent=`IN ${engine!.postProcess.internalResolution}`;size.textContent=`OUT ${engine!.postProcess.outputResolution}`;
  };
  updateConditions();
  try {
    const world=await buildIslandWorld(engine,{textureSize:potatoBoot?512:1024,
      onProgress:(value,label)=>showStatus(`${potatoBoot?'POTATO SAFE MODE · ':'BUILDING HORIZON · '}${Math.round(value*100)}%\n${label}`)});
    const showcase=query.has('showcase');
    const fly=new FlyCamera(canvas,world.water,world.architecture.showcaseWaypoints);
    if(showcase){
      fly.setHeroCar(world.car);engine.registerSystem(fly);
      await world.car.swapFromGLB(`${import.meta.env.BASE_URL}assets/vehicles/apex-v12.glb`);
      document.getElementById('stats')!.hidden=false;
    }else{
      fly.setHeroCar(world.car);engine.registerSystem(fly);
      const driftTrack=new DriftTrackAsset();
      const session=new RaceSession(world,fly,driftTrack);engine.registerSystem(session);await session.open();
    }
    engine.registerSystem(new ModelAssetLoader(canvas,world));
    if(signal.aborted)return;
    let wStarted=-1;
    window.addEventListener('keydown',event=>{
      if(event.repeat||event.altKey||event.ctrlKey||event.metaKey||document.querySelector('#quick-controls:not([hidden]),dialog[open]'))return;
      const key=event.key.toLowerCase();
      if(key==='t'){time.cycle();updateConditions();return}
      if(key==='f3'){event.preventDefault();const stats=document.getElementById('stats')!;stats.hidden=!stats.hidden;return}
      if(key==='y'){weather.cycle();updateConditions();return}
      if(key==='0'){
        if(engine!.postProcess.activePreset!=='potato'){lastPreset=engine!.postProcess.activePreset;engine!.setPreset('potato')}
        else engine!.setPreset(lastPreset);
        updateQuality();return;
      }
      if(showcase&&key==='w'){wStarted=performance.now();return}
      if(showcase&&key==='r'){fly.testWake();return}
      const preset=QUALITY_ORDER[Number(event.key)-1];if(preset&&preset!=='potato')engine!.setPreset(preset);
    },{signal});
    window.addEventListener('keyup',event=>{
      if(event.key.toLowerCase()==='w'&&wStarted>=0&&performance.now()-wStarted<260){weather.cycle();updateConditions()}
      if(event.key.toLowerCase()==='w')wStarted=-1;
    },{signal});
    window.addEventListener('blur',()=>{wStarted=-1},{signal});
    const timing=engine.timing;let frames=timing.intervals,elapsed=timing.elapsedMs;
    const timer=window.setInterval(()=>{
      const count=timing.intervals-frames;if(!count)return;
      const average=(timing.elapsedMs-elapsed)/count;
      fps.textContent=`${Math.round(1000/average)} FPS`;ms.textContent=`${average.toFixed(1)} ms`;
      calls.textContent=`${engine!.renderTelemetry.calls} Calls`;
      triangles.textContent=`${(engine!.renderTelemetry.triangles/1000).toFixed(0)}k Tris`;
      updateConditions();updateQuality();
      frames=timing.intervals;elapsed=timing.elapsedMs;
    },500);
    engine.registerSystem({resize(){tier.textContent=`${caps.hdrTargets?'HDR':'LDR'} · GPU ${caps.tier}`;updateQuality()},dispose(){window.clearInterval(timer)}});
    showStatus('');
    if(import.meta.env.PROD&&'serviceWorker' in navigator){
      void navigator.serviceWorker.register('./sw.js').catch(()=>console.info('Offline installation unavailable.'));
    }
  }catch(error){
    if(signal.aborted)return;
    engine.dispose();showStatus('Island generation failed. Check the browser console and try again.');console.error(error);
  }
}

void boot().catch(error=>{engine?.dispose();showStatus('World startup failed. Check the browser console.');console.error(error)});
if(import.meta.hot){import.meta.hot.accept();import.meta.hot.dispose(()=>engine?.dispose())}

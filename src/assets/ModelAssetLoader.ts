import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import type { IslandWorldResult } from '../world/IslandWorld';

interface AssetDrop {file:File}

/** Blender-ready GLB/HDR intake. Dropped car GLBs are handled by CarBuilder;
 * road, bridge, stage and prop GLBs are grounded here with no source changes. */
export class ModelAssetLoader implements GameSystem {
  private skyMode:'nishita'|'preetham'|'hdr'='nishita';
  private readonly root=new T.Group();
  private readonly abort=new AbortController();
  private engine!:GameEngine;
  private externalTarget?:T.WebGLRenderTarget<T.Texture>;
  private generator?:T.PMREMGenerator;
  private readonly assets=new Set<T.Object3D>();
  private installedEnvironment?:T.Texture;
  private externalSource?:T.DataTexture;
  private previousBackground:T.Color|T.Texture|null=null;
  private environmentCandidates?:Promise<string[]>;
  private disposed=false;

  constructor(private readonly canvas:HTMLCanvasElement,private readonly world:IslandWorldResult){}

  init(engine:GameEngine):void{
    this.engine=engine;this.root.name='Optional Blender GLB props';engine.scene.add(this.root);
    const signal=this.abort.signal;
    this.canvas.addEventListener('apex-prop-drop',event=>{
      const file=(event as CustomEvent<AssetDrop>).detail?.file;if(file)void this.addDroppedFile(file);
    },{signal});
    this.canvas.addEventListener('apex-environment-drop',event=>{
      const file=(event as CustomEvent<AssetDrop>).detail?.file;if(file)void this.loadEnvironmentFile(file);
    },{signal});
    document.getElementById('hdr-sky')?.addEventListener('click',()=>this.cycleSky(),{signal});
    this.updateSkyButton();
    if(engine.caps.hdrTargets)void this.probeEnvironment();
  }

  /** Probe HDRs declared in the model manifest; undeclared candidates cause no requests. */
  private async probeEnvironment():Promise<void>{
    const candidates=await (this.environmentCandidates??=this.readEnvironmentCandidates());
    for(const path of candidates){
      try{
        if(!navigator.onLine||this.disposed)return;
        const response=await fetch(path,{method:'HEAD',signal:this.abort.signal});
        if(response.status===404||response.headers.get('content-type')?.includes('text/html'))continue;
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        const hdr=await new HDRLoader().setDataType(T.HalfFloatType).loadAsync(path);
        if(this.installedEnvironment){hdr.dispose();return}
        this.installEnvironment(hdr);return;
      }catch(error){if(this.disposed)return;console.warn(`Optional environment failed: ${path}`,error)}
    }
  }

  private async readEnvironmentCandidates():Promise<string[]>{
    try{
      const base=import.meta.env.BASE_URL;
      const response=await fetch(`${base}assets/models/manifest.json`,{signal:this.abort.signal});
      if(!response.ok)return [];
      const manifest=await response.json() as {environmentCandidates?:unknown};
      return Array.isArray(manifest.environmentCandidates)
        ?manifest.environmentCandidates.filter((path):path is string=>typeof path==='string'&&/\.hdr$/i.test(path)).map(path=>`${base}${path.replace(/^\/+/,'')}`)
        :[];
    }catch{return []}
  }

  private async loadEnvironmentFile(file:File):Promise<void>{
    if(this.disposed||!file.name.toLowerCase().endsWith('.hdr'))return;
    if(!this.engine.caps.hdrTargets){console.warn('This GPU cannot filter an HDR environment');return}
    const url=URL.createObjectURL(file);
    try{const texture=await new HDRLoader().setDataType(T.HalfFloatType).loadAsync(url);this.installEnvironment(texture)}
    catch(error){console.error(`HDR environment load failed (${file.name})`,error)}
    finally{URL.revokeObjectURL(url)}
  }

  private installEnvironment(hdr:T.DataTexture):void{
    if(this.disposed){hdr.dispose();return}
    hdr.mapping=T.EquirectangularReflectionMapping;hdr.colorSpace=T.LinearSRGBColorSpace;
    const generator=this.generator??=new T.PMREMGenerator(this.engine.renderer);
    let target:T.WebGLRenderTarget<T.Texture>;
    try{target=generator.fromEquirectangular(hdr)}catch(error){hdr.dispose();throw error}
    target.texture.userData.externalHDR=true;
    if(!this.externalSource)this.previousBackground=this.engine.scene.background;
    this.externalSource?.dispose();this.externalSource=hdr;
    this.installedEnvironment=target.texture;
    this.externalTarget?.dispose();this.externalTarget=target;
    this.skyMode='hdr';this.applySky();
  }

  private cycleSky():void{
    this.skyMode=this.installedEnvironment
      ?this.skyMode==='nishita'?'preetham':this.skyMode==='preetham'?'hdr':'nishita'
      :this.skyMode==='nishita'?'preetham':'nishita';
    this.applySky();
  }

  private applySky():void{
    const {scene,atmosphere,caps}=this.engine;
    const hdr=this.skyMode==='hdr'?this.externalSource:null;
    if(this.externalSource)scene.background=hdr??this.previousBackground;
    scene.environment=hdr?this.installedEnvironment??null:atmosphere.skyEnvironment;
    this.world.car.setEnvironment(caps.hdrTargets?scene.environment??atmosphere.reflectionCube:null);
    atmosphere.setSky(this.skyMode,hdr??null);
    this.updateSkyButton();
  }

  private updateSkyButton():void{
    const button=document.getElementById('hdr-sky') as HTMLButtonElement|null;if(!button)return;
    button.disabled=false;
    button.textContent=this.skyMode==='hdr'?'Sky: HDRI':this.skyMode==='preetham'?'Sky: Preetham':'Sky: Nishita';
  }

  private async addDroppedFile(file:File):Promise<void>{
    if(this.disposed||!file.name.toLowerCase().endsWith('.glb'))return;
    try{
      const data=await file.arrayBuffer();
      const gltf=await new Promise<{scene:T.Group}>((resolve,reject)=>new GLTFLoader().parse(data,'',resolve,reject));
      if(this.disposed){this.disposeTree(gltf.scene);return}
      const placed=this.place(gltf.scene,file.name);this.assets.add(placed);this.root.add(placed);
    }catch(error){console.error(`GLB prop load failed (${file.name})`,error)}
  }

  /** URL counterpart for a manifest/tool-driven import. */
  async loadProp(url:string,name=url.split('/').pop()??'prop.glb'):Promise<void>{
    const gltf=await new GLTFLoader().loadAsync(url);
    if(this.disposed){this.disposeTree(gltf.scene);return}
    const placed=this.place(gltf.scene,name);this.assets.add(placed);this.root.add(placed);
  }

  private place(asset:T.Object3D,name:string):T.Group{
    asset.updateMatrixWorld(true);
    let bounds=new T.Box3().setFromObject(asset),size=bounds.getSize(new T.Vector3());
    let largest=Math.max(size.x,size.y,size.z);
    if(!Number.isFinite(largest)||largest<1e-4)throw new Error(`${name} has no measurable bounds`);
    // Handle centimetre exports while leaving ordinary metre-scale Blender GLBs alone.
    let scale=largest>1000?.01:largest>500?50/largest:1;
    asset.scale.multiplyScalar(scale);asset.updateMatrixWorld(true);
    bounds=new T.Box3().setFromObject(asset);size=bounds.getSize(new T.Vector3());
    const centre=bounds.getCenter(new T.Vector3());
    const heading=this.world.car.root.rotation.y,forward=new T.Vector3(Math.sin(heading),0,Math.cos(heading));
    let x=this.world.car.root.position.x+forward.x*18,z=this.world.car.root.position.z+forward.z*18,yaw=heading;
    if(/bridge|highway|road/i.test(name)&&this.world.roads.bridges.length){
      const sections=this.world.roads.bridges[0].sections,p=sections[Math.floor(sections.length*.72)];
      x=p.x+p.tz*23;z=p.z-p.tx*23;yaw=Math.atan2(p.tx,p.tz);
    }else if(/festival|stage/i.test(name)&&this.world.architecture.displayPad){
      const p=this.world.architecture.displayPad;x=p.x-Math.sin(p.yaw)*24;z=p.z-Math.cos(p.yaw)*24;yaw=p.yaw;
    }
    const road=this.world.roads.findNearestRoadPoint(x,z),terrain=this.world.surface.getSurfaceAt(x,z).height;
    const floor=Math.max(terrain,road.distance<35?road.height:-Infinity);
    const pivot=new T.Group();pivot.name=`Dropped prop · ${name}`;pivot.add(asset);
    asset.position.sub(centre);pivot.rotation.y=yaw;
    const centeredBounds=new T.Box3().setFromObject(asset);
    pivot.position.set(x,floor-centeredBounds.min.y+.035,z);
    asset.name=name;
    asset.traverse(node=>{
      if(!(node instanceof T.Mesh))return;
      node.castShadow=true;node.receiveShadow=true;
      const mats=Array.isArray(node.material)?node.material:[node.material];
      for(const material of mats)if(material instanceof T.MeshStandardMaterial){
        material.envMap=null; // Follow scene.environment across replacements.
        material.envMapIntensity=1.05;material.needsUpdate=true;
      }
    });
    pivot.updateMatrixWorld(true);
    return pivot;
  }

  private disposeTree(root:T.Object3D):void{
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
    root.traverse(node=>{
      if(!(node instanceof T.Mesh))return;geometries.add(node.geometry);
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        materials.add(material);
        for(const [key,value] of Object.entries(material))if(key!=='envMap'&&value instanceof T.Texture)textures.add(value);
      }
    });
    root.removeFromParent();for(const geometry of geometries)geometry.dispose();for(const texture of textures)texture.dispose();
    for(const material of materials)material.dispose();root.clear();
  }

  contextLost():void{
    if(this.engine.scene.environment===this.installedEnvironment)this.engine.scene.environment=null;
    if(this.externalSource)this.externalSource.needsUpdate=true;
    this.externalTarget?.dispose();this.generator?.dispose();
    this.externalTarget=undefined;this.generator=undefined;this.installedEnvironment=undefined;
  }
  contextRestored():void{
    if(!this.engine.caps.hdrTargets){
      if(this.skyMode==='hdr')this.skyMode='nishita';
      this.applySky();return;
    }
    if(this.externalSource){
      try{
        this.generator=new T.PMREMGenerator(this.engine.renderer);
        this.externalTarget=this.generator.fromEquirectangular(this.externalSource);
        this.externalTarget.texture.userData.externalHDR=true;this.installedEnvironment=this.externalTarget.texture;
      }catch(error){this.skyMode='nishita';console.warn('Could not restore HDRI after graphics reset.',error)}
      this.applySky();
    }else void this.probeEnvironment();
  }
  dispose():void{
    if(this.disposed)return;this.disposed=true;this.abort.abort();
    for(const asset of this.assets)this.disposeTree(asset);this.assets.clear();this.root.removeFromParent();this.root.clear();this.root.dispose();
    if(this.skyMode==='hdr'){this.skyMode='nishita';this.applySky()}
    this.externalSource?.dispose();this.externalSource=undefined;
    this.contextLost();
  }
}

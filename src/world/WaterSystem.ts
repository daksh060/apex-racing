import * as T from 'three';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import type { QualityPreset } from '../engine/QualityPresets';
import type { SurfaceAuthority } from './SurfaceAuthority';
import { PlanarReflection } from './PlanarReflection';
import { sampleWaterHeight,sampleWaterNormal,WATER_WAVE_COUNT,WATER_WAVES,type WaterVector } from './WaterMath';
import { WATER_FRAGMENT,WATER_VERTEX } from '../shaders/waterOptical.glsl';

function radialOcean():T.BufferGeometry {
  // Concentric, camera-centred rings keep near-shore triangles small. Far
  // waves are footprint-filtered in the vertex shader above.
  const segments=384,radii=[24,48,96,192,384,700,1100,1600,2300,3200,4400,5800],rings=radii.length;
  const positions=new Float32Array((1+segments*rings)*3),indices:number[]=[];
  for(let i=0;i<segments;i++) {
    const a=i*Math.PI*2/segments,base=(1+i)*3;positions[base]=Math.cos(a)*radii[0];positions[base+1]=0;positions[base+2]=Math.sin(a)*radii[0];
    indices.push(0,1+i,1+(i+1)%segments);
  }
  for(let r=1;r<rings;r++)for(let i=0;i<segments;i++) {
    const inner=1+(r-1)*segments+i,innerNext=1+(r-1)*segments+(i+1)%segments;
    const outer=1+r*segments+i,outerNext=1+r*segments+(i+1)%segments,a=i*Math.PI*2/segments,b=(i+1)*Math.PI*2/segments;
    positions[outer*3]=Math.cos(a)*radii[r];positions[outer*3+1]=0;positions[outer*3+2]=Math.sin(a)*radii[r];
    positions[outerNext*3]=Math.cos(b)*radii[r];positions[outerNext*3+1]=0;positions[outerNext*3+2]=Math.sin(b)*radii[r];
    indices.push(inner,outer,innerNext,innerNext,outer,outerNext);
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(positions,3));g.setIndex(indices);g.computeBoundingSphere();return g;
}

function riverSurface(surface:SurfaceAuthority):T.BufferGeometry {
  const d=surface.data,n=d.size,step=d.worldSize/(n-1),half=d.worldSize*.5,positions:number[]=[],indices:number[]=[];
  for(let z=0;z<n-1;z++)for(let x=0;x<n-1;x++) {
    const a=z*n+x,b=a+1,c=a+n,e=c+1;
    if(d.height[a]<=0||d.height[b]<=0||d.height[c]<=0||d.height[e]<=0||
       d.waterDepth[a]<.42||d.waterDepth[b]<.42||d.waterDepth[c]<.42||d.waterDepth[e]<.42)continue;
    const base=positions.length/3;
    for(const i of [a,c,b,e]) {
      positions.push((i%n)*step-half,d.height[i]+d.waterDepth[i],Math.floor(i/n)*step-half);
    }
    indices.push(base,base+1,base+2,base+2,base+1,base+3);
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();return geometry;
}

export class WaterSystem implements GameSystem {
  private readonly heightTexture:T.DataTexture;
  private readonly reflectionFallback=new T.DataTexture(new Uint8Array([4,12,21,255]),1,1,T.RGBAFormat);
  private readonly dirs:T.Vector2[]=[];
  private readonly waves=new Float32Array(WATER_WAVE_COUNT*4);
  private readonly wakes:T.Vector4[]=Array.from({length:8},()=>new T.Vector4());
  private readonly wakeAge=new Float32Array(8);
  private readonly wakeUpload=new Float32Array(8*4);
  private wakeIndex=0;
  private engine!:GameEngine;
  private mesh?:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  private river?:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  private root=new T.Group();
  private material?:T.ShaderMaterial;
  private reflection?:PlanarReflection;
  private planarEnabled=false;
  private disposed=false;
  private reflectionClock=0;
  private readonly planarMatrix=new T.Matrix4();
  private reflectionScale=0;

  constructor(private readonly surface:SurfaceAuthority) {
    const d=surface.data;
    this.heightTexture=new T.DataTexture(d.height,d.size,d.size,T.RedFormat,T.FloatType);
    this.heightTexture.minFilter=T.NearestFilter;this.heightTexture.magFilter=T.NearestFilter;
    this.heightTexture.wrapS=this.heightTexture.wrapT=T.ClampToEdgeWrapping;this.heightTexture.generateMipmaps=false;
    this.heightTexture.needsUpdate=true;
    for(let i=0;i<WATER_WAVE_COUNT;i++) {
      const j=i*6,dir=new T.Vector2(WATER_WAVES[j],WATER_WAVES[j+1]).normalize();this.dirs.push(dir);
      this.waves[i*4]=WATER_WAVES[j+2];this.waves[i*4+1]=WATER_WAVES[j+3];
      this.waves[i*4+2]=WATER_WAVES[j+4];this.waves[i*4+3]=WATER_WAVES[j+5];
    }
  }

  init(engine:GameEngine):void {
    this.engine=engine;
    this.material=new T.ShaderMaterial({uniforms:{
       uHeightTex:{value:this.heightTexture},uHeightTexel:{value:new T.Vector2(1/this.surface.data.size,1/this.surface.data.size)},
       uEnvironment:{value:engine.atmosphere.reflectionCube},uPlanar:{value:this.reflectionFallback},uPlanarActive:{value:0},uViewport:{value:new T.Vector2(1,1)},uPlanarMatrix:{value:this.planarMatrix},
      uWaveDir:{value:this.dirs},uWave:{value:this.waves},uWakePoints:{value:this.wakeUpload},uTime:{value:0},uSeaLevel:{value:this.surface.seaLevel},
       uWorldSize:{value:this.surface.data.worldSize},uWetness:{value:0},uDay:{value:1},uMoonLight:{value:0},
      uSun:{value:engine.atmosphere.time.sunDir},uSunColor:{value:engine.atmosphere.time.sunColor},uMoon:{value:engine.atmosphere.time.moonDir},
      uFogColor:{value:engine.atmosphere.time.fogColor},uEye:{value:new T.Vector3()},uWindSpeed:{value:0},
    },vertexShader:WATER_VERTEX,fragmentShader:WATER_FRAGMENT,side:T.DoubleSide,transparent:false,depthWrite:true,depthTest:true,toneMapped:false});
    this.mesh=new T.Mesh(radialOcean(),this.material);this.mesh.frustumCulled=false;this.mesh.renderOrder=2;
    this.river=new T.Mesh(riverSurface(this.surface),this.material);this.river.frustumCulled=false;this.river.renderOrder=2;
    this.root.add(this.mesh,this.river);engine.scene.add(this.root);
  }

  qualityChanged(preset:QualityPreset):void {
    const want=this.engine.caps.hdrTargets&&(preset.label==='ULTRA 4K'||preset.label==='HIGH'),scale=preset.label==='ULTRA 4K'?.34:.24;
    if(want&&(!this.reflection||this.reflectionScale!==scale)){
      this.reflection?.dispose();this.reflection=new PlanarReflection(this.engine.renderer,scale);this.reflectionScale=scale;
    }
    if(!want&&this.reflection){this.reflection.dispose();this.reflection=undefined;this.reflectionScale=0}
    this.planarEnabled=want&&!!this.reflection;
    if(this.material){this.material.uniforms.uPlanarActive.value=0;this.material.uniforms.uPlanar.value=this.reflection?.target.texture??this.reflectionFallback}
  }

  pushWakeRipple(x:number,z:number,strength=1):void {
    const wake=this.wakes[this.wakeIndex];wake.set(x,z,9+Math.min(1,Math.max(0,strength))*16,Math.max(0,Math.min(1,strength)));
    this.wakeAge[this.wakeIndex]=0;this.wakeIndex=(this.wakeIndex+1)%this.wakes.length;
  }

  getDepthAt(x:number,z:number):number{return this.surface.getSurfaceAt(x,z).waterDepth}
  sampleWaterHeight(x:number,z:number,time=this.engine?.atmosphere.cloudUniforms.uTime.value??0):number{return sampleWaterHeight(x,z,time,this.surface.seaLevel)}
  sampleWaterNormal(x:number,z:number,time=this.engine?.atmosphere.cloudUniforms.uTime.value??0,out?:WaterVector):WaterVector{return sampleWaterNormal(x,z,time,out)}

  update(dt:number):void {
    const t=this.engine.atmosphere.cloudUniforms.uTime.value,w=this.engine.atmosphere.weather.state;
    for(let i=0;i<this.wakes.length;i++)if(this.wakes[i].w>0) {
      this.wakeAge[i]+=dt;const fade=Math.max(0,1-this.wakeAge[i]/5.5);this.wakes[i].w=fade;
      if(fade===0)this.wakes[i].z=0;
    }
    for(let i=0;i<8;i++)this.wakes[i].toArray(this.wakeUpload,i*4);
    this.material!.uniforms.uTime.value=t;this.material!.uniforms.uWetness.value=w.wetness;
    this.material!.uniforms.uWindSpeed.value=w.windSpeed;
    this.material!.uniforms.uDay.value=this.engine.atmosphere.time.daylight;
    this.material!.uniforms.uMoonLight.value=this.engine.atmosphere.time.moonIntensity;
    this.reflectionClock+=dt;
  }

  beforeRender():void {
    if(!this.mesh||!this.material)return;
    const camera=this.engine.camera,u=this.material.uniforms,a=this.engine.atmosphere;
    this.mesh.position.set(camera.position.x,this.surface.seaLevel,camera.position.z);
    (u.uEye.value as T.Vector3).copy(camera.position);(u.uSun.value as T.Vector3).copy(a.time.sunDir);
    (u.uSunColor.value as T.Color).copy(a.time.sunColor);(u.uMoon.value as T.Vector3).copy(a.time.moonDir);
    (u.uFogColor.value as T.Color).copy(a.time.fogColor);
    (u.uEnvironment.value as T.CubeTexture)=a.reflectionCube;
    (u.uViewport.value as T.Vector2).set(this.engine.renderer.domElement.width,this.engine.renderer.domElement.height);
      if(this.planarEnabled&&this.reflection&&(!u.uPlanarActive.value||this.reflectionClock>=.22)){
       this.reflectionClock=0;
       this.reflection.render(this.engine.renderer,this.engine.scene,camera,this.root,this.surface.seaLevel);
       this.planarMatrix.multiplyMatrices(this.reflection.camera.projectionMatrix,this.reflection.camera.matrixWorldInverse);
       u.uPlanarActive.value=1;
    }
  }

  resize():void {if(this.reflection){this.reflection.resize(this.engine.renderer);this.material!.uniforms.uPlanarActive.value=0}}
  contextLost():void {this.planarEnabled=false;this.reflection?.dispose();this.reflection=undefined;if(this.material){this.material.uniforms.uPlanarActive.value=0;this.material.uniforms.uPlanar.value=this.reflectionFallback}}
  contextRestored():void {this.heightTexture.needsUpdate=this.reflectionFallback.needsUpdate=true}
  dispose():void {
    if(this.disposed)return;this.disposed=true;this.contextLost();
    this.engine.scene.remove(this.root);
    if(this.mesh){this.mesh.geometry.dispose();this.mesh.dispose()}
    if(this.river){this.river.geometry.dispose();this.river.dispose()}
    this.material?.dispose();this.heightTexture.dispose();this.reflectionFallback.dispose();
  }
}

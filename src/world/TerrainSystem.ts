import * as T from 'three';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import type { QualityPreset } from '../engine/QualityPresets';
import type { SurfaceTextures } from '../procedural/TextureFactory';
import type { SurfaceAuthority } from './SurfaceAuthority';
import { TERRAIN_FRAGMENT,TERRAIN_VERTEX } from '../shaders/terrainStochastic.glsl';

interface Chunk {mesh:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;lod:number;x:number;z:number}
const CHUNKS=8,SPAN=500;
const makeAttribute=(array:Float32Array,size:number):T.BufferAttribute=>new T.BufferAttribute(array,size);

export class TerrainSystem implements GameSystem {
  private readonly chunks:Chunk[]=[];
  private readonly sunMatrix=new T.Matrix4();
  private elapsed=0;
  private lastEye=new T.Vector3(Infinity,Infinity,Infinity);
  private engine!:GameEngine;
  private material!:T.ShaderMaterial;
  // sampler2DShadow must always be backed by a depth texture. Binding the old
  // RGBA fallback produced GL_INVALID_OPERATION on every terrain draw while
  // the real sun shadow atlas was disabled.
  private readonly emptyShadow=new T.DepthTexture(1,1,T.UnsignedShortType);
  private readonly curvatureTexture:T.DataTexture;
  constructor(private readonly authority:SurfaceAuthority,private readonly textures:SurfaceTextures,private readonly skyCube:()=>T.CubeTexture){
    const curvature=new Uint8Array(authority.data.curvature.length);
    for(let i=0;i<curvature.length;i++)curvature[i]=Math.round(T.MathUtils.clamp(authority.data.curvature[i],0,1)*255);
    this.curvatureTexture=new T.DataTexture(curvature,authority.data.size,authority.data.size,T.RedFormat,T.UnsignedByteType);
    this.curvatureTexture.minFilter=T.LinearFilter;this.curvatureTexture.magFilter=T.LinearFilter;
    this.curvatureTexture.wrapS=this.curvatureTexture.wrapT=T.ClampToEdgeWrapping;this.curvatureTexture.generateMipmaps=false;
    this.curvatureTexture.needsUpdate=true;
  }

  init(engine:GameEngine):void {
    this.engine=engine;
    const uniforms:Record<string,T.IUniform>={
      uAlbedoArray:{value:this.textures.albedo},uDetailArray:{value:this.textures.detail},
      uCurvatureTex:{value:this.curvatureTexture},
      uSkyCube:{value:this.skyCube()},uShadowMap:{value:this.emptyShadow},uShadowMatrix:{value:this.sunMatrix},uShadowTexel:{value:new T.Vector2(1/1024,1/1024)},
      uSunColor:{value:new T.Color()},uSunDir:{value:new T.Vector3(0,1,0)},uGroundColor:{value:new T.Color()},
      uFogColor:{value:new T.Color()},uEye:{value:new T.Vector3()},uDay:{value:1},uWetness:{value:0},uPuddle:{value:0},
      uFogDensity:{value:.006},uHeightFalloff:{value:.025},
      uNoise:{value:engine.atmosphere.cloudUniforms.uNoise.value},uTerrainTime:{value:0},uTime:engine.atmosphere.cloudUniforms.uTime,uCoverage:{value:0},uDensity:{value:0},uCloudShadowEnabled:{value:1},uFlash:{value:0},
      uWindDir:{value:engine.atmosphere.cloudUniforms.uWindDir.value},uWindOffset:{value:engine.atmosphere.cloudUniforms.uWindOffset.value},
      uWindSpeed:{value:0},uSun:{value:engine.atmosphere.time.sunDir},uHasShadow:{value:0},
    };
    this.material=new T.ShaderMaterial({uniforms,vertexShader:TERRAIN_VERTEX,fragmentShader:TERRAIN_FRAGMENT,
      depthWrite:true,depthTest:true,toneMapped:false});
    this.emptyShadow.compareFunction=T.LessEqualCompare;
    this.emptyShadow.needsUpdate=true;
    for(let z=0;z<CHUNKS;z++)for(let x=0;x<CHUNKS;x++) {
      const mesh=new T.Mesh(new T.BufferGeometry(),this.material);mesh.position.set(-2000+x*SPAN,0,-2000+z*SPAN);
      mesh.receiveShadow=true;mesh.castShadow=true;mesh.frustumCulled=true;engine.scene.add(mesh);
      this.chunks.push({mesh,lod:-1,x,z});
    }
    this.rebuildAll();
  }

  qualityChanged(_preset:QualityPreset):void {this.rebuildAll()}

  private desiredLod(chunk:Chunk):number {
    const cx=-2000+(chunk.x+.5)*SPAN,cz=-2000+(chunk.z+.5)*SPAN,camera=this.engine.camera.position;
    const d=Math.hypot(camera.x-cx,camera.z-cz);
    return d<650?0:d<1420?1:2;
  }

  private rebuildAll():void {for(const chunk of this.chunks){const lod=this.desiredLod(chunk);if(lod!==chunk.lod)this.rebuild(chunk,lod)}}

  private rebuild(chunk:Chunk,lod:number):void {
    const intervals=lod===0?64:lod===1?32:16,n=intervals+1,spacing=SPAN/intervals;
    const perimeter=intervals*4;
    // Each edge owns intervals + 1 skirt vertices. The four corner vertices
    // are intentionally duplicated so every skirt has a clean winding.
    const vertices=n*n+perimeter+4;
    const positions=new Float32Array(vertices*3),normals=new Float32Array(vertices*3),s0=new Float32Array(vertices*4),s1=new Float32Array(vertices*4);
    const indices=new Uint32Array(intervals*intervals*6+perimeter*6);let p=0;
    const data=this.authority.data,N=data.size,worldStep=data.worldSize/(N-1);
    for(let z=0;z<n;z++)for(let x=0;x<n;x++) {
      const lx=x*spacing,lz=z*spacing,wx=-2000+chunk.x*SPAN+lx,wz=-2000+chunk.z*SPAN+lz;
       const fx=(wx+2000)/worldStep,fz=(wz+2000)/worldStep,ix=Math.max(0,Math.min(N-2,fx|0)),iz=Math.max(0,Math.min(N-2,fz|0)),u=Math.max(0,Math.min(1,fx-ix)),v=Math.max(0,Math.min(1,fz-iz)),index=iz*N+ix;
      const h=this.bilerp(data.height,index,N,u,v),vi=z*n+x;
      positions[vi*3]=lx;positions[vi*3+1]=h;positions[vi*3+2]=lz;
      for(let c=0;c<3;c++)normals[vi*3+c]=this.bilerpChannel(data.normals,index,N,u,v,c);
       for(let c=0;c<4;c++){s0[vi*4+c]=this.bilerpColor(data.splat0,index,N,u,v,c);s1[vi*4+c]=this.bilerpColor(data.splat1,index,N,u,v,c)}
    }
    for(let z=0;z<intervals;z++)for(let x=0;x<intervals;x++) {
      const a=z*n+x,b=a+1,c=a+n,d=c+1;indices[p++]=a;indices[p++]=c;indices[p++]=b;indices[p++]=b;indices[p++]=c;indices[p++]=d;
    }
    let top=n*n;const skirtDepth=34;
    // Each edge has its own skirt pair, with corner overlaps hidden underneath.
    const edges=[[0,0,1,0],[intervals,0,0,1],[intervals,intervals,-1,0],[0,intervals,0,-1]];
    for(const [sx,sz,dx,dz] of edges) {
      let previousTop=sz*n+sx,previousSkirt=top;
      for(let j=0;j<=intervals;j++) {
        const ex=sx+dx*j,ez=sz+dz*j,src=ez*n+ex,skirt=top+j;
        for(let c=0;c<3;c++){positions[skirt*3+c]=positions[src*3+c];normals[skirt*3+c]=normals[src*3+c]}
        positions[skirt*3+1]-=skirtDepth;
        for(let c=0;c<4;c++){s0[skirt*4+c]=s0[src*4+c];s1[skirt*4+c]=s1[src*4+c]}
        if(j>0){indices[p++]=previousTop;indices[p++]=previousSkirt;indices[p++]=src;indices[p++]=src;indices[p++]=previousSkirt;indices[p++]=skirt}
        previousTop=src;previousSkirt=skirt;
      }
      top+=intervals+1;
    }
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',makeAttribute(positions,3));
    geometry.setAttribute('normal',makeAttribute(normals,3));geometry.setAttribute('aSplat0',makeAttribute(s0,4));geometry.setAttribute('aSplat1',makeAttribute(s1,4));
    geometry.setIndex(new T.BufferAttribute(indices.slice(0,p),1));geometry.computeBoundingSphere();
    chunk.mesh.geometry.dispose();chunk.mesh.geometry=geometry;chunk.lod=lod;
  }

  private bilerp(a:Float32Array,i:number,n:number,u:number,v:number):number {const h=a[i]+(a[i+1]-a[i])*u,q=a[i+n]+(a[i+n+1]-a[i+n])*u;return h+(q-h)*v}
  private bilerpChannel(a:Float32Array,i:number,n:number,u:number,v:number,c:number):number {const at=i*3+c,h=a[at]+(a[at+3]-a[at])*u,q=a[at+n*3]+(a[at+(n+1)*3]-a[at+n*3])*u;return h+(q-h)*v}
  private bilerpColor(a:Float32Array,i:number,n:number,u:number,v:number,c:number):number {const at=i*4+c,h=a[at]+(a[at+4]-a[at])*u,q=a[at+n*4]+(a[at+(n+1)*4]-a[at+n*4])*u;return h+(q-h)*v}

  update(dt:number):void {
    this.elapsed+=dt;if(this.elapsed<.48&&this.lastEye.distanceToSquared(this.engine.camera.position)<80*80)return;this.elapsed=0;
    this.lastEye.copy(this.engine.camera.position);
    for(const chunk of this.chunks){const lod=this.desiredLod(chunk);if(lod!==chunk.lod)this.rebuild(chunk,lod)}
  }

  beforeRender():void {
    const e=this.engine,a=e.atmosphere,t=a.time,w=a.weather.state,u=this.material.uniforms;
    (u.uSkyCube.value as T.CubeTexture)=a.reflectionCube;
    (u.uSunColor.value as T.Color).copy(t.sunColor).multiplyScalar(t.daylight*(1-w.darkness)**2);(u.uSunDir.value as T.Vector3).copy(t.sunDir);
    u.uFlash.value=a.weather.lightning;u.uCloudShadowEnabled.value=['performance','potato'].includes(e.postProcess.activePreset)?0:1;
    (u.uGroundColor.value as T.Color).copy(t.groundColor);(u.uFogColor.value as T.Color).copy(t.fogColor);
    (u.uEye.value as T.Vector3).copy(e.camera.position);u.uDay.value=t.daylight*(1-.68*w.darkness);
    u.uWetness.value=w.wetness;u.uPuddle.value=w.puddleLevel;u.uFogDensity.value=w.fogDensity;
    u.uHeightFalloff.value=w.heightFalloff;u.uTerrainTime.value=a.cloudUniforms.uTime.value;
    u.uCoverage.value=w.coverage;u.uDensity.value=w.density;u.uWindSpeed.value=w.windSpeed;
    const shadow=a.sunLight.shadow;
    const atlas=this.engine.renderer.shadowMap.enabled && a.sunLight.castShadow ? shadow.map : null;
    const depth=atlas?.depthTexture;
    // Three's PCF atlas is a comparison texture. Keep the sampler compatible
    // on the first frame and when switching away from a shadowed preset.
    u.uShadowMap.value=depth?.compareFunction != null ? depth : this.emptyShadow;
    u.uHasShadow.value=depth?.compareFunction != null ? 1 : 0;
    if(atlas && u.uHasShadow.value){
      (u.uShadowTexel.value as T.Vector2).set(1/atlas.width,1/atlas.height);
      (u.uShadowMatrix.value as T.Matrix4).copy(shadow.matrix);
    }
  }

  dispose():void {
    if(!this.material)return;
    for(const chunk of this.chunks){this.engine.scene.remove(chunk.mesh);chunk.mesh.geometry.dispose();chunk.mesh.dispose()}
    this.chunks.length=0;this.material.dispose();this.emptyShadow.dispose();this.curvatureTexture.dispose();
  }
}

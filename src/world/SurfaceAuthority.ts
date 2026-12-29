import * as T from 'three';
import type { HeightmapData } from '../procedural/HeightmapWorker';

export type SurfaceMaterial='water'|'wetSand'|'sand'|'grass'|'scrub'|'scree'|'rock'|'snow'|'asphalt'|'gravel'|'cobble';
export interface SurfaceSample {height:number;normal:T.Vector3;material:SurfaceMaterial;waterDepth:number;puddleDepth:number;roadFactor:number;isBridge:boolean;isTunnel:boolean}

/** Bilinear sampler shared by road, water, terrain placement and later physics.
 * Scalar samples are written to one reusable record; consume it before the next call. */
export class SurfaceAuthority {
  readonly seaLevel=0;
  private readonly result:SurfaceSample={height:0,normal:new T.Vector3(0,1,0),material:'grass',waterDepth:0,puddleDepth:0,roadFactor:0,isBridge:false,isTunnel:false};
  constructor(readonly data:HeightmapData){}

  getSurfaceAt(x:number,z:number,hintY?:number):SurfaceSample {
    const d=this.data,n=d.size,step=d.worldSize/(n-1),fx=(x+d.worldSize*.5)/step,fz=(z+d.worldSize*.5)/step;
    if(!Number.isFinite(fx+fz)||fx<0||fz<0||fx>n-1||fz>n-1) {
      this.result.height=-12;this.result.normal.set(0,1,0);this.result.material='water';this.result.waterDepth=12;
      this.result.puddleDepth=0;this.result.roadFactor=0;this.result.isBridge=false;this.result.isTunnel=false;return this.result;
    }
    const ix=Math.min(n-2,fx|0),iz=Math.min(n-2,fz|0),u=fx-ix,v=fz-iz,index=iz*n+ix;
    this.result.height=this.bilerp(d.height,index,n,u,v);
    const nx=this.bilerpChannel(d.normals,index,n,u,v,0),ny=this.bilerpChannel(d.normals,index,n,u,v,1),nz=this.bilerpChannel(d.normals,index,n,u,v,2);
    this.result.normal.set(nx,ny,nz).normalize();
    const road=this.bilerp(d.roadFactor,index,n,u,v),slope=this.bilerp(d.slope,index,n,u,v);
    this.result.roadFactor=road;this.result.waterDepth=this.bilerp(d.waterDepth,index,n,u,v);
    this.result.puddleDepth=this.bilerp(d.puddleDepth,index,n,u,v);
    const bridge=this.bilerp(d.bridge,index,n,u,v)>.5,tunnel=this.bilerp(d.tunnel,index,n,u,v)>.5;
    this.result.isBridge=bridge;this.result.isTunnel=tunnel;
    if(road>.62) {
      const surface=this.bilerp(d.roadType,index,n,u,v);
      this.result.material=surface<.5?'asphalt':surface<1.5?'gravel':'cobble';
    } else if(this.result.waterDepth>.08&&(this.result.height<0||this.bilerp(d.waterDepth,index,n,u,v)>.25)) this.result.material='water';
    else if(this.result.height<2.8&&slope<.42)this.result.material=this.result.waterDepth>0?'wetSand':'sand';
    else if(this.bilerp(d.snowMask,index,n,u,v)>.48)this.result.material='snow';
    else if(slope>.78)this.result.material='rock';
    else if(slope>.43)this.result.material='scree';
    else if(this.bilerp(d.dryMask,index,n,u,v)>.52)this.result.material='scrub';
    else this.result.material='grass';
    if(hintY!==undefined&&bridge&&hintY>this.result.height+2)this.result.isBridge=true;
    if(!Number.isFinite(this.result.height))this.result.height=-12;
    return this.result;
  }

  private bilerp(a:Float32Array,i:number,n:number,u:number,v:number):number {
    const h0=a[i]+(a[i+1]-a[i])*u,h1=a[i+n]+(a[i+n+1]-a[i+n])*u;return h0+(h1-h0)*v;
  }
  private bilerpChannel(a:Float32Array,i:number,n:number,u:number,v:number,c:number):number {
    const stride=3,at=i*stride+c,h0=a[at]+(a[at+stride]-a[at])*u,h1=a[at+n*stride]+(a[at+(n+1)*stride]-a[at+n*stride])*u;
    return h0+(h1-h0)*v;
  }
}

import * as T from 'three';
import type { GameEngine,GameSystem } from '../engine/GameEngine';
import type { SurfaceTextures } from '../procedural/TextureFactory';
import { ROAD_PATHS,sampleRoadPaths,type RoadSample } from '../procedural/RoadSplineData';
import type { SurfaceAuthority } from './SurfaceAuthority';
import { ROAD_FRAGMENT,ROAD_VERTEX } from '../shaders/roadPBR.glsl';

export interface RoadPoint {path:number;x:number;z:number;height:number;distance:number;tangentX:number;tangentZ:number;width:number;bank:number;typeId:number;isBridge:boolean;isTunnel:boolean}
export interface DeckSection extends RoadSample { readonly height:number }
export interface BridgeSpan { readonly name:string; readonly sections:DeckSection[] }
const CELL=80,KEY_OFFSET=2048,KEY_STRIDE=4096;
const roadKey=(x:number,z:number):number=>(x+KEY_OFFSET)*KEY_STRIDE+z+KEY_OFFSET;

export class RoadNetwork implements GameSystem {
  readonly nearest:RoadPoint={path:-1,x:0,z:0,height:0,distance:Infinity,tangentX:0,tangentZ:1,width:0,bank:0,typeId:0,isBridge:false,isTunnel:false};
  private readonly bins=new Map<number,number[]>();
  private readonly points=sampleRoadPaths(4.5);
  readonly bridges:BridgeSpan[]=[];
  readonly tunnel=this.points.filter(p=>p.tunnel);
  private readonly deckHeights=new Map<RoadSample,number>();
  private readonly crownHeights=new Map<RoadSample,number>();
  /** Sample the actual ribbon crown for roadside geometry after init. */
  sectionsFor(path:number):DeckSection[]{
    return this.points.filter(p=>p.path===path).map(p=>({...p,height:this.crownHeights.get(p)!}));
  }
  private mesh?:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  private material?:T.ShaderMaterial;
  private engine!:GameEngine;
  private hiddenPath=-1;
  private readonly fallback=new T.DepthTexture(1,1,T.UnsignedShortType);
  private readonly portals=new T.Vector2(-10000,-10000);
  private readonly fixtures:{along:number;side:number}[]=[];
  private readonly station=new Map<RoadSample,number>();
  registerLamp(p:DeckSection){
    const candidate=this.points.find(q=>q.x===p.x&&q.z===p.z&&q.path===p.path);
    if(candidate)this.fixtures.push({along:this.station.get(candidate)!,side:p.bank>=0?1:-1});
  }
  /** Distance into the bore, with a soft response at either mouth. */
  shelter(x:number,z:number){
    if(!this.tunnel.length)return 0;
    const a=this.tunnel[0],b=this.tunnel[this.tunnel.length-1];
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),u=x-a.x,v=z-a.z;
    const along=(u*dx+v*dz)/len;
    return T.MathUtils.smoothstep(Math.min(along,len-along),-3,10)*(1-T.MathUtils.smoothstep(Math.abs(u*dz-v*dx)/len,10,16));
  }
  constructor(private readonly authority:SurfaceAuthority,private readonly textures:SurfaceTextures,private readonly skyCube:()=>T.CubeTexture) {
    for(let i=0;i<this.points.length;i++) {
      const point=this.points[i],x=Math.floor(point.x/CELL),z=Math.floor(point.z/CELL),key=roadKey(x,z);
      let bin=this.bins.get(key);if(!bin){bin=[];this.bins.set(key,bin)}bin.push(i);
    }
    this.planBridges();
  }

  /** Follow each crossing to the banks. Keep the seabed intact for water and piers. */
  private planBridges():void {
    for(const [path,route] of ROAD_PATHS.entries()){
      const anchor=route.knots.find(k=>k.bridge)??(route.name==='Harbor Village Spur'?route.knots[2]:undefined);
      if(!anchor)continue;
      const line=this.points.filter(p=>p.path===path);
      const heights=line.map(p=>this.authority.getSurfaceAt(p.x,p.z).height);
      let mid=0,best=Infinity;
      for(let i=0;i<line.length;i++){
        const d=Math.hypot(line[i].x-anchor.x,line[i].z-anchor.z);
        if(d<best&&heights[i]<3){mid=i;best=d}
      }
      if(best>160)continue;
      let start=mid,end=mid;
      while(start>0&&heights[start]<4)start--;
      while(end<line.length-1&&heights[end]<4)end++;
      start=Math.max(0,start-6);end=Math.min(line.length-1,end+6);
      if(end-start<5)continue;
      const sections:DeckSection[]=[];
      const h0=Math.max(4,heights[start]),h1=Math.max(4,heights[end]);
      const half=(end-start)*.5;
      let crownStrength=0;
      for(let i=start;i<=end;i++){
        const p=line[i],sample=this.authority.getSurfaceAt(p.x,p.z),t=(i-start)/(end-start);
        if(sample.waterDepth<.08)continue;
        const shape=4*t*(1-t);
        if(shape<.02)continue;
        const base=h0+(h1-h0)*t;
        crownStrength=Math.max(crownStrength,(sample.height+sample.waterDepth+4-base)/shape);
      }
      crownStrength=Math.max(0,Math.min(crownStrength,Math.max(8,half*.48)));
      for(let i=start;i<=end;i++){
        const point=line[i],t=(i-start)/(end-start);
        const crown=crownStrength*4*t*(1-t);
        const height=h0+(h1-h0)*t+crown+.24;
        sections.push({...point,bridge:true,height});this.deckHeights.set(point,height);
      }
      this.bridges.push({name:route.name,sections});
    }
  }

  init(engine:GameEngine):void {
    this.engine=engine;
    this.fallback.compareFunction=T.LessEqualCompare;this.fallback.needsUpdate=true;
    this.material=new T.ShaderMaterial({uniforms:{
      ...engine.atmosphere.cloudUniforms,uCloudShadowEnabled:{value:1},uDay:{value:1},uFlash:{value:0},
      uPortals:{value:this.portals},uDepth:{value:this.fallback},uShadow:{value:new T.Matrix4()},uAtlas:{value:0},
      uVehicle:{value:new T.Vector4()},uBeam:{value:0},
      uSurfaceAlbedo:{value:this.textures.albedo},uSurfaceDetail:{value:this.textures.detail},
      uSkyCube:{value:this.skyCube()},uEye:{value:new T.Vector3()},uSunDir:{value:new T.Vector3()},uSunColor:{value:new T.Color()},
       uFogColor:{value:new T.Color()},uWetness:{value:0},uPuddle:{value:0},uFogDensity:{value:.006},uHeightFalloff:{value:.03},uHiddenPath:{value:this.hiddenPath},
    },vertexShader:ROAD_VERTEX,fragmentShader:ROAD_FRAGMENT,depthWrite:true,depthTest:true,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,toneMapped:false});
    this.mesh=this.createRibbon();engine.scene.add(this.mesh);
  }

  private createRibbon():T.Mesh<T.BufferGeometry,T.ShaderMaterial> {
    const paths:RoadSample[][]=ROAD_PATHS.map(()=>[]);
    for(const point of this.points)paths[point.path].push(point);
    let count=0;for(const path of paths)count+=path.length;
    const positions=new Float32Array(count*3*3),normals=new Float32Array(count*3*3),uv=new Float32Array(count*3*2);
    const lateral=new Float32Array(count*3),along=new Float32Array(count*3),type=new Float32Array(count*3),camber=new Float32Array(count*3),pathAttribute=new Float32Array(count*3);
    const indices:number[]=[];let vertex=0;
    const features=new Float32Array(count*3*3);
    for(let pathIndex=0;pathIndex<paths.length;pathIndex++) {
      const path=paths[pathIndex],start=vertex;
      let run=0;
      for(let i=0;i<path.length;i++) {
        const point=path[i],sideX=point.tz,sideZ=-point.tx,deck=this.deckHeights.get(point);
        const half=point.width*.5+2.8;
        const leftX=point.x+sideX*half,leftZ=point.z+sideZ*half,rightX=point.x-sideX*half,rightZ=point.z-sideZ*half;
        // SurfaceAuthority reuses one record. Read scalars before the next query.
        const left=this.authority.getSurfaceAt(leftX,leftZ).height;
        const center=this.authority.getSurfaceAt(point.x,point.z).height;
        const right=this.authority.getSurfaceAt(rightX,rightZ).height;
        const crown=deck??(Math.max(left,center,right)+.24);
        const bank=T.MathUtils.clamp(point.bank*half*.055,-.075,.075);
        const leftHeight=deck??(crown-.105+bank);
        const rightHeight=deck??(crown-.105-bank);
        this.crownHeights.set(point,crown);
        if(i>0)run+=Math.hypot(point.x-path[i-1].x,point.z-path[i-1].z);
        this.station.set(point,run);
        if(point===this.tunnel[0])this.portals.x=run;
        if(point===this.tunnel.at(-1))this.portals.y=run;
        const look=path[Math.min(path.length-1,i+10)],near=path[Math.min(path.length-1,i+4)];
        const braking=Math.min(1,Math.abs(point.tx*look.tz-point.tz*look.tx)*3.2);
        const bend=Math.min(1,Math.abs(point.tx*near.tz-point.tz*near.tx)*4.8);
        const rows=[
          [leftX,leftHeight,leftZ,-1],
          [point.x,crown,point.z,0],
          [rightX,rightHeight,rightZ,1],
        ] as const;
        for(const row of rows) {
          const at=vertex*3;
          positions[at]=row[0];positions[at+1]=row[1];positions[at+2]=row[2];
          features[at]=braking;features[at+1]=bend;features[at+2]=0;
          lateral[vertex]=row[3];along[vertex]=run;type[vertex]=point.typeId;camber[vertex]=point.bank;pathAttribute[vertex]=pathIndex;
          uv[vertex*2]=row[3]*.5+.5;uv[vertex*2+1]=along[vertex]*.03;vertex++;
        }
        if(i>0)for(let row=0;row<2;row++){
          const a=start+(i-1)*3+row,b=a+1,c=start+i*3+row,d=c+1;indices.push(a,b,c,b,d,c);
        }
      }
      if(ROAD_PATHS[pathIndex].closed&&path.length>2)for(let row=0;row<2;row++){
        const a=vertex-3+row,c=start+row;indices.push(a,a+1,c,a+1,c+1,c);
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(positions,3));g.setAttribute('normal',new T.BufferAttribute(normals,3));
    g.setAttribute('aFeatures',new T.BufferAttribute(features,3));
    g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setAttribute('aLateral',new T.BufferAttribute(lateral,1));g.setAttribute('aAlong',new T.BufferAttribute(along,1));
    g.setAttribute('aType',new T.BufferAttribute(type,1));g.setAttribute('aCamber',new T.BufferAttribute(camber,1));g.setAttribute('aPath',new T.BufferAttribute(pathAttribute,1));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
    const mesh=new T.Mesh(g,this.material!);mesh.receiveShadow=true;mesh.castShadow=false;mesh.frustumCulled=true;return mesh;
  }

  findNearestRoadPoint(x:number,z:number):RoadPoint {
    const cx=Math.floor(x/CELL),cz=Math.floor(z/CELL);let best=Infinity,bestIndex=-1;
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++) {
      const bin=this.bins.get(roadKey(cx+dx,cz+dz));if(!bin)continue;
      for(let i=0;i<bin.length;i++) {
        const p=this.points[bin[i]],dist=(p.x-x)**2+(p.z-z)**2;
        if(dist<best){best=dist;bestIndex=bin[i]}
      }
    }
    if(bestIndex<0){this.nearest.distance=Infinity;this.nearest.path=-1;return this.nearest}
    const p=this.points[bestIndex];
    this.nearest.path=p.path;
    let px=p.x,pz=p.z,py=this.crownHeights.get(p)??this.authority.getSurfaceAt(p.x,p.z).height+.24;
    const base=py;
    // Interpolate along the ribbon, including the seam of a closed course.
    for(let sign=-1;sign<=1;sign+=2){
      let j=bestIndex+sign;
      if(this.points[j]?.path!==p.path&&ROAD_PATHS[p.path].closed){
        j=bestIndex;while(this.points[j-sign]?.path===p.path)j-=sign;
      }
      const q=this.points[j];if(!q||q.path!==p.path)continue;
      const dx=q.x-p.x,dz=q.z-p.z,t=T.MathUtils.clamp(((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz||1),0,1);
      const dist=(p.x+dx*t-x)**2+(p.z+dz*t-z)**2;
      if(dist<best){best=dist;px=p.x+dx*t;pz=p.z+dz*t;py=base+((this.crownHeights.get(q)??base)-base)*t}
    }
    const half=p.width*.5+2.8,lateral=T.MathUtils.clamp(((x-px)*p.tz-(z-pz)*p.tx)/half,-1,1);
    if(!this.deckHeights.has(p))py+=lateral*T.MathUtils.clamp(p.bank*half*.055,-.075,.075)-Math.abs(lateral)*.105;
    this.nearest.x=px;this.nearest.z=pz;this.nearest.height=py;this.nearest.distance=Math.sqrt(best);
    this.nearest.tangentX=p.tx;this.nearest.tangentZ=p.tz;this.nearest.width=p.width;this.nearest.bank=p.bank;
    this.nearest.typeId=p.typeId;this.nearest.isBridge=this.deckHeights.has(p);this.nearest.isTunnel=p.tunnel===true;return this.nearest;
  }

  recoveryPoint(x:number,z:number):RoadPoint {
    const near=this.findNearestRoadPoint(x,z);
    if(Number.isFinite(near.distance))return near;
    let closest=this.points[0],best=Infinity;
    for(const p of this.points){const d=(p.x-x)**2+(p.z-z)**2;if(d<best){closest=p;best=d}}
    return this.findNearestRoadPoint(closest.x,closest.z);
  }

  setPathVisible(path:number,visible:boolean):void {
    this.hiddenPath=visible?-1:path;
    if(this.material)this.material.uniforms.uHiddenPath.value=this.hiddenPath;
  }

  bakeLamps(){
    const attr=this.mesh!.geometry.getAttribute('aFeatures');
    this.points.forEach((p,i)=>{
      if(p.path!==1)return;
      const station=this.station.get(p)!;
      for(const lamp of this.fixtures){
        const distance=Math.abs(lamp.along-station);if(distance>21)continue;
        const offset=lamp.side;
        for(let j=0;j<3;j++)attr.setZ(i*3+j,Math.exp(-distance*distance/108)*[offset>0?1:.11,.62,offset<0?1:.11][j]);
      }
    });
    attr.needsUpdate=true;
  }
  headlights(x:number,z:number,yaw:number,power:number){
    if(!this.material)return;
    this.material.uniforms.uVehicle.value.set(x,z,Math.sin(yaw),Math.cos(yaw));
    this.material.uniforms.uBeam.value=Math.max(power,this.shelter(x,z)*.68);
  }

  beforeRender():void {
    if(!this.material)return;const e=this.engine,a=e.atmosphere,w=a.weather.state,u=this.material.uniforms;
    u.uSkyCube.value=this.skyCube();(u.uEye.value as T.Vector3).copy(e.camera.position);(u.uSunDir.value as T.Vector3).copy(a.time.sunDir);
    const shadow=a.sunLight.shadow,depth=e.renderer.shadowMap.enabled?shadow.map?.depthTexture:null;
    u.uDepth.value=depth?.compareFunction!=null?depth:this.fallback;u.uAtlas.value=u.uDepth.value===this.fallback?0:1;
    u.uShadow.value.copy(shadow.matrix);u.uCloudShadowEnabled.value=['performance','potato'].includes(e.postProcess.activePreset)?0:1;
    u.uDay.value=a.time.daylight*(1-.68*w.darkness);u.uFlash.value=a.weather.lightning;
    (u.uSunColor.value as T.Color).copy(a.time.sunColor).multiplyScalar(a.time.daylight*(1-w.darkness)**2);(u.uFogColor.value as T.Color).copy(a.time.fogColor);
    u.uWetness.value=w.wetness;u.uPuddle.value=w.puddleLevel;u.uTime.value=a.cloudUniforms.uTime.value;
    u.uFogDensity.value=w.fogDensity;u.uHeightFalloff.value=w.heightFalloff;
  }

  dispose():void {this.fallback.dispose();this.station.clear();if(this.mesh){this.engine.scene.remove(this.mesh);this.mesh.geometry.dispose();this.mesh.dispose();this.mesh=undefined}this.material?.dispose();this.bins.clear();this.deckHeights.clear();this.bridges.length=0;this.tunnel.length=0}
}

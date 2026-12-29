import { Noise } from './Noise';
import { hydraulicErosion, thermalErosion } from './Erosion';
import { ROAD_PATHS, sampleRoadPaths } from './RoadSplineData';
import { generateSurfacePixels, type SurfacePixels } from './TextureFactory';

export interface HeightmapData {
  size:number;worldSize:number;height:Float32Array;normals:Float32Array;slope:Float32Array;curvature:Float32Array;
  snowMask:Float32Array;sandMask:Float32Array;dryMask:Float32Array;puddleDepth:Float32Array;waterDepth:Float32Array;
  roadFactor:Float32Array;roadType:Float32Array;bridge:Float32Array;tunnel:Float32Array;splat0:Float32Array;splat1:Float32Array;
}
export interface HeightmapRequest {type:'generate';size?:513|1025;worldSize?:number;seed?:number;textureSize?:number}
export type HeightmapMessage={type:'progress';value:number;label:string}|{type:'ready';data:HeightmapData;textures:SurfacePixels[]}|{type:'error';message:string};

const clamp=(x:number,a:number,b:number):number=>Math.max(a,Math.min(b,x));
const smooth=(a:number,b:number,x:number):number=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const lerp=(a:number,b:number,t:number):number=>a+(b-a)*t;

export function generateHeightmap(seed=20250318,size:513|1025=513,worldSize=4000,onProgress?:(value:number,label:string)=>void,textureSize=1024):{data:HeightmapData;textures:SurfacePixels[]} {
  const count=size*size,half=worldSize*.5,spacing=worldSize/(size-1),noise=new Noise(seed);
  const height=new Float32Array(count),roadDistance=new Float32Array(count),roadBed=new Float32Array(count);
  const roadFactor=new Float32Array(count),roadType=new Float32Array(count),roadHalfWidth=new Float32Array(count),bridge=new Float32Array(count),tunnel=new Float32Array(count);
  roadDistance.fill(Infinity);roadType.fill(-1);
  const samples=sampleRoadPaths(11.5);
  for(let z=0;z<size;z++) {
    const wz=z*spacing-half;
    for(let x=0;x<size;x++) {
      const wx=x*spacing-half,r=Math.hypot(wx/1790,wz/1660);
      const coast=lerp(24,-30,smooth(.91,1.075,r));
      const land=1-smooth(.91,1.08,r);
      const north=smooth(-420,1300,wz);
      const warped=noise.warp2(wx*.00053,wz*.00053,1.9,.7);
      const ridge=noise.ridged2(wx*.00076+warped*.35,wz*.00076-warped*.22,5);
      const alpine=Math.pow(north,1.26)*ridge*590;
      const foothills=noise.fbm2(wx*.0016+7,wz*.0016-4,5)*115*land;
      const midHills=(noise.fbm2(wx*.0037,wz*.0037,3)-.5)*48*land;
      const hub=Math.exp(-((wx+30)**2/(510**2)+(wz+240)**2/(410**2)));
      let elevation=coast+alpine+foothills+midHills;
      elevation=lerp(elevation,Math.max(25,elevation*.20),hub*.86);
      const riverCenter=215*Math.sin((wx+680)*.00105)+90*Math.sin((wx-180)*.0021);
      const gorge=Math.exp(-Math.pow((wz-riverCenter)/105,2))*smooth(200,1000,wx)*smooth(-1600,50,wz)*land;
      elevation=lerp(elevation,62+noise.simplex2(wx*.003,wz*.003)*9,gorge*.78);
      elevation+=noise.simplex2(wx*.0041,wz*.0041)*8*land;
      // Grade the drift paddock before sampling its road bed and access road.
     // Keep the supplied 460 m drift-track pad level and clear of surrounding
     // heightfield seams; its authored terrain mesh sits just above this grade.
     const edge=Math.max(Math.abs(wx-210)-236,Math.abs(wz+940)-260);
      height[z*size+x]=lerp(49,elevation,smooth(0,150,edge));
    }
    if((z&63)===0)onProgress?.(.08+.19*z/size,'Sculpting alpine ridges, valley and coastline');
  }
  const roadBeds=new Float32Array(samples.length),pathSamples:number[][]=Array.from({length:ROAD_PATHS.length},()=>[]);
  // Northern ridges can change by hundreds of metres in a single bend.
  // Give intersecting routes a common, slowly varying grade. Blend the cut
  // into the original relief outside the shoulders after erosion.
  for(let i=0;i<samples.length;i++){
    const {x,z}=samples[i];
    pathSamples[samples[i].path].push(i);
    const rise=clamp(z+200,0,1870);
    const grade=62+.083*rise+8*Math.sin(x*.003+z*.002)+3*Math.sin(z*.006-x*.001);
    // Keep the supplied level paddock intact. A shared coastal profile avoids
    // seams at road intersections and on the wrap-around segment of the loop.
    const coastal=14+7*Math.sin(x*.003)+4*Math.cos(z*.004);
    const pad=Math.max(Math.abs(x-210)-236,Math.abs(z+940)-260);
    const south=lerp(49,coastal,smooth(0,620,pad));
    roadBeds[i]=lerp(south,grade,smooth(-865,-25,z)*smooth(0,280,pad));
  }
  // Project each heightfield vertex onto the closest segment in world space.
  // Snapping to a sample cell otherwise cuts steps into the grade on bends.
  for(const [path,list] of pathSamples.entries()) {
    const segments=ROAD_PATHS[path].closed?list.length:list.length-1;
    for(let j=0;j<segments;j++) {
      const a=list[j],b=list[(j+1)%list.length],p=samples[a],q=samples[b];
      const dx=q.x-p.x,dz=q.z-p.z,inv=1/Math.max(.0001,dx*dx+dz*dz);
      const margin=Math.max(p.width,q.width)*.5+125;
      const lo=(v:number)=>Math.max(0,Math.floor((v-margin+half)/spacing));
      const hi=(v:number)=>Math.min(size-1,Math.ceil((v+margin+half)/spacing));
      const x0=lo(Math.min(p.x,q.x)),x1=hi(Math.max(p.x,q.x));
      const z0=lo(Math.min(p.z,q.z)),z1=hi(Math.max(p.z,q.z));
      for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++) {
        const rx=x*spacing-half-p.x,rz=z*spacing-half-p.z,t=clamp((rx*dx+rz*dz)*inv,0,1);
        const dist=Math.hypot(rx-t*dx,rz-t*dz),i=z*size+x;
        if(dist>=roadDistance[i])continue;
        const road=t<.5?p:q;
        roadDistance[i]=dist;roadBed[i]=lerp(roadBeds[a],roadBeds[b],t);
        roadType[i]=road.typeId;roadHalfWidth[i]=lerp(p.width,q.width,t)*.5+2.8;
        bridge[i]=road.bridge?1:0;tunnel[i]=road.tunnel?1:0;
      }
    }
  }
  for(let i=0;i<count;i++) if(roadDistance[i]<Infinity) {
    const d=roadDistance[i],halfRoad=roadHalfWidth[i];
    roadFactor[i]=1-smooth(halfRoad-2,halfRoad+10,d);
    const cut=1-smooth(halfRoad+spacing,halfRoad+24,d);
    height[i]=lerp(height[i],roadBed[i],cut);
  }
  onProgress?.(.30,'Carving cut-and-fill spline roads');

  hydraulicErosion(height,size,seed,{droplets:size===513?112000:240000,maxLifetime:26,capacity:2.9,erodeRate:.2});
  thermalErosion(height,size,size===513?4:5,spacing*.18,.18);
  for(let i=0;i<count;i++) {
    if(roadDistance[i]<roadHalfWidth[i]+24){const t=1-smooth(roadHalfWidth[i]+spacing,roadHalfWidth[i]+24,roadDistance[i]);height[i]=lerp(height[i],roadBed[i],t)}
    const x=i%size,z=(i/size)|0,wx=x*spacing-half,wz=z*spacing-half,r=Math.hypot(wx/1790,wz/1660);
    if(r>1.08)height[i]=Math.min(height[i],-30-(r-1.08)*70);
    const shoulder=roadDistance[i]-roadHalfWidth[i];
    if(shoulder<120){
      const cut=1-smooth(spacing+1,120,shoulder);
      height[i]=lerp(height[i],roadBed[i],cut);
    }
    // Erosion can remove several metres from the flat GLB's dirt apron.
    const pad=Math.max(Math.abs(wx-215)-232,Math.abs(wz+916)-232);
    if(pad<100)height[i]=lerp(49,height[i],smooth(spacing*2,100,pad));
    // Preserve channels under the two viaducts. Decks span the dry banks.
    if(wz<0){
      const channel=Math.min(Math.hypot(wx-1070,wz+390),Math.hypot(wx+1120,wz+320));
      if(channel<95)height[i]=lerp(-6,height[i],smooth(60,95,channel));
    }
  }
  onProgress?.(.53,'Hydraulic gullies and talus slopes complete');

  // Grade the cut-and-cover pass before computing normals, materials and water.
  // The run-out at both ends keeps the portal aprons clear on coarse terrain LODs.
  const bore=samples.filter(p=>p.tunnel);
  if(bore.length>1){
    const a=bore[0],b=bore[bore.length-1],dx=b.x-a.x,dz=b.z-a.z;
    const levels=bore.map(p=>height[Math.round((p.z+half)/spacing)*size+Math.round((p.x+half)/spacing)]).sort((a,b)=>a-b);
    const grade=Math.max(12,levels[levels.length>>1]);
    for(let z=0;z<size;z++)for(let x=0;x<size;x++){
      const rx=x*spacing-half-a.x,rz=z*spacing-half-a.z;
      const t=clamp((rx*dx+rz*dz)/(dx*dx+dz*dz),0,1);
      const d2=(rx-t*dx)**2+(rz-t*dz)**2;
      if(d2<78*78)height[z*size+x]=lerp(grade,height[z*size+x],smooth(36,78,Math.sqrt(d2)));
    }
  }

  const normals=new Float32Array(count*3),slope=new Float32Array(count),curvature=new Float32Array(count);
  const snowMask=new Float32Array(count),sandMask=new Float32Array(count),dryMask=new Float32Array(count),puddleDepth=new Float32Array(count),waterDepth=new Float32Array(count);
  const splat0=new Float32Array(count*4),splat1=new Float32Array(count*4);
  const riverAt=(x:number,z:number):number=>{const wx=x*spacing-half,wz=z*spacing-half,c=215*Math.sin((wx+680)*.00105)+90*Math.sin((wx-180)*.0021);return Math.exp(-Math.pow((wz-c)/86,2))*smooth(200,1000,wx)*smooth(-1600,50,wz)};
  for(let z=0;z<size;z++)for(let x=0;x<size;x++) {
    const i=z*size+x,x0=Math.max(0,x-1),x1=Math.min(size-1,x+1),z0=Math.max(0,z-1),z1=Math.min(size-1,z+1);
    const dx=(height[z*size+x1]-height[z*size+x0])/((x1-x0)*spacing||spacing);
    const dz=(height[z1*size+x]-height[z0*size+x])/((z1-z0)*spacing||spacing);
    const nx=-dx,ny=1,nz=-dz,inv=1/Math.hypot(nx,ny,nz);
    normals[i*3]=nx*inv;normals[i*3+1]=ny*inv;normals[i*3+2]=nz*inv;
    const sl=Math.hypot(dx,dz),lap=(height[z*size+x0]+height[z*size+x1]+height[z0*size+x]+height[z1*size+x]-4*height[i])/(spacing*spacing);
    slope[i]=sl;curvature[i]=clamp(lap*22,-1,1);
    const h=height[i],north=smooth(650,1350,z*spacing-half),shore=1-smooth(2,21,h);
    snowMask[i]=smooth(330,485,h)*smooth(.32,.79,ny*inv)*north;
    sandMask[i]=shore*(1-smooth(.22,.75,sl));
    dryMask[i]=smooth(.2,.63,noise.value2(x*.009+61,z*.009-31))*(1-north)*landFactor(h);
    const river=riverAt(x,z);
    // River water surface is set to +66 m; this stores depth below that level.
    const flowDepth=river*clamp(66-h,0,4.5)*smooth(0,spacing*2,roadDistance[i]-roadHalfWidth[i]-spacing);
    waterDepth[i]=Math.max(0,-h)+flowDepth;
    puddleDepth[i]=clamp((.14-Math.abs(lap)*.7)*Math.max(0,1-sl*1.6)*(.35+roadFactor[i]*.65),0,.12);
    const type=roadType[i],asphaltRoad=roadFactor[i]*(type<.5?1:0),gravelRoad=roadFactor[i]*(type>.5&&type<1.5?1:0),cobbleRoad=roadFactor[i]*(type>1.5?1:0);
    let s0=asphaltRoad,s1=sandMask[i]*(1-roadFactor[i]);
    let s3=smooth(.48,.84,sl)*(1-snowMask[i])*(1-roadFactor[i]);
    let s4=snowMask[i],s5=dryMask[i]*(1-snowMask[i])*(1-roadFactor[i])+gravelRoad;
    let s6=cobbleRoad,s2=(1-s4)*(1-s1)*(1-s3)*(1-dryMask[i])*(1-roadFactor[i]);
    let sum=s0+s1+s2+s3+s4+s5+s6;
    if(sum<1e-5){s0=0;s1=0;s2=1;s3=0;s4=0;s5=0;s6=0;sum=1}
    const si=i*4;splat0[si]=s0/sum;splat0[si+1]=s1/sum;splat0[si+2]=s2/sum;splat0[si+3]=s3/sum;
    splat1[si]=s4/sum;splat1[si+1]=s5/sum;splat1[si+2]=s6/sum;splat1[si+3]=clamp(puddleDepth[i]/.12,0,1);
  }
  onProgress?.(.68,'Building slope, curvature, snow, sand and water masks');
  const data:HeightmapData={size,worldSize,height,normals,slope,curvature,snowMask,sandMask,dryMask,puddleDepth,waterDepth,roadFactor,roadType,bridge,tunnel,splat0,splat1};
  const textures=generateSurfacePixels(textureSize,seed,(fraction,name)=>onProgress?.(.68+.31*fraction,`Generating seamless PBR maps · ${name}`));
  return {data,textures};
}

function landFactor(h:number):number{return smooth(-20,18,h)}

const scope=globalThis as unknown as {document?:Document;onmessage?:((event:MessageEvent<HeightmapRequest>)=>void)|null;postMessage?:(message:HeightmapMessage,transfer?:Transferable[])=>void};
if(typeof scope.document==='undefined'&&typeof scope.postMessage==='function') {
  scope.onmessage=event=>{
    if(event.data.type!=='generate')return;
    try {
      const result=generateHeightmap(event.data.seed??20250318,event.data.size??513,event.data.worldSize??4000,(value,label)=>scope.postMessage?.({type:'progress',value,label}),event.data.textureSize??1024);
      const transfer:Transferable[]=[];
      for(const value of Object.values(result.data))if(value instanceof Float32Array)transfer.push(value.buffer);
      for(const surface of result.textures)transfer.push(surface.albedo.buffer,surface.normal.buffer,surface.roughness.buffer,surface.ao.buffer);
      scope.postMessage?.({type:'ready',...result},transfer);
    }catch(error){scope.postMessage?.({type:'error',message:error instanceof Error?error.message:String(error)})}
  };
}

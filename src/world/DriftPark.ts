import * as T from 'three';
import { StaticBatch,iron,vec } from '../assets/architecture/StaticBatch';
import { sampleRoadPaths } from '../procedural/RoadSplineData';
import type { IslandWorldResult } from './IslandWorld';

export function driftPark(world:IslandWorldResult){
  const root=new T.Group(),kit=new StaticBatch();
  const path=sampleRoadPaths(4).filter(p=>p.path===6);
  const white=0xf4eee0,red=0xe44222;
  for(const [i,p] of path.entries()){
    const yaw=Math.atan2(p.tx,p.tz),y=world.roads.findNearestRoadPoint(p.x,p.z).height;
    for(const side of [-1,1]){
      const x=p.x+p.tz*side*10.6,z=p.z-p.tx*side*10.6;
      if(x<78&&Math.abs(z+950)<23)continue;
      kit.box(i%2?red:white,x,y-.045,z,.94,.18,4.2,yaw);
      if(i%5===0){
        kit.tower(red,x,z,y,y+.89,.27,.055,8);kit.tower(white,x,z,y+.36,y+.51,.19,.16,8);
      }
      if(i%14===0){
        kit.tower(iron,x,z,y,y+5,.06,.04,8);
        kit.box(i%28?red:iron,x,y+3.34,z,.075,3.3,1.16,yaw+.35);
        kit.box(white,x,y+4.6,z,.09,.14,1.17,yaw+.35);
      }
    }
  }
  // Twin silos with a high service walk between them.
  for(const x of [123,145]){
    const z=-915,y=world.surface.getSurfaceAt(x,z).height;
    world.architecture.colliders.addCircle(x,z,8,'landmark:silo');
    kit.tower(0x868d8d,x,z,y-1,y+22,8,8,28);
    kit.tower(0x704233,x,z,y+22,y+25,8.4,.75,28);
    for(let j=0;j<7;j++)kit.tower(j===5?red:iron,x,z,y+3*j+2,y+3*j+2.2,8.1,8.1,28);
  }
  kit.box(iron,134,70,-915,22,.35,2.5);
  for(const side of [-1,1])kit.box(red,134,71,-915+side,22,.15,.12);
  const x=119,z=-870,y=world.surface.getSurfaceAt(x,z).height;
  world.architecture.colliders.addCircle(x,z,13,'landmark:silo');
  kit.tower(0x827763,x,z,y-.6,y+2.2,13,11,48);
  kit.tower(0x9f5e34,x,z,y+2.2,y+2.46,10.6,10.6,48);
  kit.tower(0x141d19,x,z,y+2.46,y+2.5,9.1,9.1,48);
  kit.add(new T.CylinderGeometry(9.7,9.7,.5,48),0x676547,x,y+2.62,z);
  kit.add(new T.CylinderGeometry(9.2,9.2,.14,48),0x121a1b,x,y+2.93,z);
  for(let i=0;i<56;i++){
    const a=i*Math.PI/28,u=Math.sin(a),v=Math.cos(a);
    kit.tower(iron,x+u*9.8,z+v*9.8,y+2.4,y+2.66,.115,.115,6);
    kit.add(new T.DodecahedronGeometry(1+Math.sin(i*15)*.57),i%3?0x446126:0x6c802c,x+u*12,y+1.4+Math.sin(i),z+v*12);
    if(i%3===1)kit.beam(0x425421,vec(x+u*12,y,z+v*12),vec(x+u*9,y+2.8,z+v*9),.13);
  }
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.76});
  kit.finish(root,'Silo Drift Circuit',mat,mat);
  return root;
}

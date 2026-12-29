import * as T from 'three';
import type { RoadSample } from '../../procedural/RoadSplineData';
import type { BridgeSpan, DeckSection } from '../../world/RoadNetwork';
import type { SurfaceAuthority } from '../../world/SurfaceAuthority';
import type { ColliderRegistry } from '../GeometryUtils';
import { StaticBatch, iron, lamp, limestone, vec } from './StaticBatch';

const concrete = 0x918b7d;
const pierConcrete = 0x646966, pileConcrete = 0x4f5553, cableSteel = 0x4e565e;
const side = (p: DeckSection, offset: number, rise: number) => vec(p.x + p.tz * offset, p.height + rise, p.z - p.tx * offset);
const edge = (p: DeckSection) => p.width * .5 + 3.35;

export function sign(b:StaticBatch,text:string,at:T.Vector3,yaw:number,width:number,height:number){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
  const c=canvas.getContext('2d')!;c.fillStyle='#124044';c.fillRect(0,0,512,128);
  c.strokeStyle='#e2e6d8';c.lineWidth=5;c.strokeRect(6,6,500,116);
  c.fillStyle='#f4f2df';c.font='bold 63px Arial';c.textAlign='center';c.fillText(text,256,86,466);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const panel=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map}));
  panel.position.copy(at);panel.rotation.y=yaw;panel.userData.roadSign=true;b.addObject(panel);
}

/** A short north-coast viewpoint and a rock cutting on the inland side. */
export function passApproach(line:DeckSection[],ground:SurfaceAuthority){
  const b=new StaticBatch(),first=line.findIndex(p=>p.tunnel),last=line.map(p=>!!p.tunnel).lastIndexOf(true);
  if(first<42||last+38>=line.length)return b;
  const approach=line.slice(first-42,first+1),exit=line.slice(last,last+39);
  const slate=[0x555a57,0x6e7066,0x747369,0x565956,0x484e49];
  let seed=9377;const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  for(const [dir,path] of [[1,approach],[-1,exit]] as const){
    const rows=dir===1?path.slice(10):path.slice(0,26);
    b.strip(0x79766b,rows.map(p=>[side(p,9,-1),side(p,9,2.3),side(p,9.6,2.35),side(p,10.1,-1)]));
    b.strip(0xaba99a,rows.map(p=>[side(p,8.92,2.27),side(p,8.92,2.48),side(p,9.71,2.48)]));
    for(let i=1;i<rows.length;i++){
      const p=rows[i],q=rows[i-1];
      b.beam(iron,side(p,8.97,-.15),side(p,8.97,2.28),.035);
      for(let j=0;j<4;j++)b.beam(iron,side(p,8.98,.37+j*.51),side(q,8.98,.37+j*.51),.018);
      if(i%3===0){
        const outlet=side(p,8.95,.33);
        b.beam(iron,outlet,side(p,8.63,.33),.19,12);
        b.beam(0x121b20,side(p,8.62,.33),side(p,8.6,.33),.145,12);
      }
      const height=3.1+2.5*Math.sin(i*.28)**2+rng()*2.4;
      const a=side(p,16+rng()*2,height*.46);
      const rock=new T.DodecahedronGeometry(1,0).scale(5.8,height,5.7).rotateZ(.12+rng()*.18);
      b.add(rock,slate[i%5],a.x,a.y,a.z,Math.atan2(p.tx,p.tz));
      const pole=side(p,9.32,4.4);
      b.beam(iron,side(p,9.32,2.36),pole,.062);
      for(let j=0;j<=5;j++)b.beam(0x555e61,side(p,9.32,2.51+j*.36),side(q,9.32,2.51+j*.36),.019,4);
      for(let j=0;j<5;j++)b.beam(0x505556,side(p,9.3,2.5+j*.36),side(q,9.3,2.86+j*.36),.012,3);
    }
    for(let i=0;i<path.length;i++){
      const p=path[i],yaw=Math.atan2(p.tx,p.tz);
      if(i%4===1){
        const a=side(p,-8.15,.71);
        b.box(limestone,a.x,a.y,a.z,.11,1.65,.13,yaw);b.box(iron,a.x,a.y+.48,a.z,.14,.34,.16,yaw);
        b.box(lamp,a.x,a.y+.48,a.z,.10,.14,.17,yaw);
      }
      if(i%4!==0||p.tunnel)continue;
      for(let k=0;k<8;k++){
        const a=side(p,-9.4-rng()*5,0);a.x+=p.tx*(rng()-.5)*6;a.z+=p.tz*(rng()-.5)*6;
        a.y=ground.getSurfaceAt(a.x,a.z).height-.06;
        const r=.18+rng()*.63;
        b.add(new T.DodecahedronGeometry(r).scale(1,.61,1.06),slate[k%5],a.x,a.y,a.z,yaw+rng());
        for(let j=0;j<9;j++){
          const x=a.x+r*(rng()*2-1),z=a.z+r*(rng()*2-1),h=a.y+.22+rng()*.58;
          b.polygon(j%2?0x6a7849:0x495a36,[vec(x-.07,a.y,z),vec(x+.07,a.y,z+.06),vec(x+rng()*.52-.26,h,z+rng()*.4)]);
        }
      }
    }
  }
  const look=approach.slice(8,17);
  b.strip(0x787975,look.map(p=>[side(p,-8,-.21),side(p,-8,.02),side(p,-18,.02),side(p,-18,-2.5)]));
  for(const [i,p] of look.entries()){
    b.beam(iron,side(p,-17.8,0),side(p,-17.8,1.24),.065);
    if(i)for(const h of [.5,1.2])b.beam(iron,side(p,-17.8,h),side(look[i-1],-17.8,h),.053);
  }
  const p=look[1],yaw=Math.atan2(p.tx,p.tz)+Math.PI;
  sign(b,'NORTH LOOKOUT',side(p,-10.5,2.38),yaw,3.6,.92);
  for(const h of [-11.65,-9.35])b.beam(iron,side(p,h,-.32),side(p,h,2.4),.082);
  return b;
}

export function bridge(span: BridgeSpan, surface: SurfaceAuthority, colliders: ColliderRegistry): StaticBatch {
  const b = new StaticBatch(), line = span.sections, last = line.length - 1;
  const cableStayed = span.name === 'Canyon Gorge';
  for(const p of [line[0],line[last]]){
    b.box(iron,p.x,p.height+.013,p.z,edge(p)*2-.8,.022,.19,Math.atan2(p.tx,p.tz));
  }
  const towers = [Math.round(last * .32), Math.round(last * .68)];
  // The driving surface belongs to RoadNetwork. Sweep only the deck below it.
  b.strip(concrete, line.map(p => {
    const r = edge(p) + .36;
    return [side(p, -r, -.09), side(p, r, -.09), side(p, r, -1), side(p, r - 2, -2.1),
      side(p, 2 - r, -2.1), side(p, -r, -1), side(p, -r, -.09)];
  }));
  for (const s of [-1, 1]) {
    const rail = (p: DeckSection, h: number) => side(p, s * edge(p), h);
    b.strip(limestone, line.map(p => [side(p, s * (edge(p) - .55), -.1), side(p, s * (edge(p) - .55), .32),
      side(p, s * (edge(p) + .4), .32), side(p, s * (edge(p) + .4), -.1)]));
    for (let i = 0; i <= last; i++) {
      const p = line[i], a = rail(p, .3), cap = rail(p, 1.48);
      b.beam(iron, a, cap, .13);
      if (i % 5 === 0) b.beam(lamp, cap, rail(p, 1.72), .17);
      if (i) {
        const prev = line[i - 1], start = rail(prev, 1.48);
        b.beam(iron, start, cap, .105);
        b.beam(iron, rail(prev, .82), rail(p, .82), .08);
        colliders.addSegment(start.x, start.z, cap.x, cap.z, .55, 'bridge:rail');
      }
      const tower = cableStayed && towers.includes(i);
      if (tower || i % 28 === 0 || i === last) {
        const foot = side(p, s * (tower ? edge(p) : 5), 0);
        const floor = surface.getSurfaceAt(foot.x, foot.z).height;
         b.tower(pileConcrete, foot.x, foot.z, floor - 18, p.height - 2.2, 3.8, 2.1, 10);
          // The shaft continues to the sampled river bed, with a low cap at
          // waterline so the above-water pier has a visible, joined footing.
          const capY=Math.max(floor + 1.1,surface.seaLevel + .15);
          b.box(0x4a504e, foot.x, capY, foot.z, 8.4, 2.2, 7.2, Math.atan2(p.tx,p.tz));
          if(floor<0)b.box(0x303e38,foot.x,capY-.13,foot.z,8.45,.62,7.25,Math.atan2(p.tx,p.tz));
        b.tower(pierConcrete, foot.x, foot.z, p.height - 3.1, p.height - .65, 1.9, 3.3, 10);
        if(s===1){
          const tieY=p.height-6.8;
          b.beam(0x737875,side(p,-5,tieY-p.height),side(p,5,tieY-p.height),.38,8);
        }
      }
      if (!tower) continue;
      const high = rail(p, 44);
      const pylonColor=i%2?0x9e3622:0x8d3020;
      b.tower(pylonColor, a.x, a.z, p.height - 1, high.y, 1.32, .68, 10);
      b.tower(lamp, high.x, high.z, high.y, high.y + .52, .66);
       if (s === 1) b.beam(pylonColor, rail(p, 35), side(p, -edge(p), 35), .9);
      for (let j = 1; j <= 6; j++) for (const sign of [-1, 1]) {
        const dest = i + sign * j * 3;
        if (dest < 0 || dest > last) continue;
         b.beam(cableSteel, rail(p, 23 + j * 3.3), rail(line[dest], .2), .13);
      }
    }
  }
  return b;
}

export const BORE_RADIUS = 8.6, SPRING = 4.2;

export function tunnel(points: readonly RoadSample[], surface: SurfaceAuthority, colliders: ColliderRegistry): StaticBatch {
  const b = new StaticBatch(), last = points.length - 1;
  const line = points.map(p => ({ ...p, height: surface.getSurfaceAt(p.x, p.z).height }));
  const arch = (p: DeckSection, r: number) => {
    const row = [side(p, -r, -1)];
    for (let j = 0; j <= 24; j++) {
      const angle = j * Math.PI / 24;
      row.push(side(p, -Math.cos(angle) * r, SPRING + Math.sin(angle) * r));
    }
    row.push(side(p, r, -1)); return row;
  };
  b.strip(0x44484a, line.map(p => arch(p, BORE_RADIUS)));
  b.strip(concrete, line.map(p => arch(p, BORE_RADIUS + 1.45)));
  const cover = line.map((p, i) => {
    const ridge = Math.sin(Math.PI * i / last), row: T.Vector3[] = [];
    for (let j = -10; j <= 10; j++) {
      const shoulder = Math.sqrt(1 - (j / 10) ** 2);
      row.push(side(p, j * (1.7 + .95 * ridge), -1 + shoulder * (18 + ridge * (8 + 4 * Math.cos(i * 3 + j)))));
    }
    return row;
  });
  b.strip(0x645f50, cover);
  for (let i = 0; i <= last; i++) {
    const p = line[i], portal = i === 0 || i === last;
    const facing=Math.atan2(p.tx,p.tz);
    if (portal) {
      const dir=i===0?-1:1;
      const board=side(p,0,14.36);board.x+=p.tx*dir*.62;board.z+=p.tz*dir*.62;
      sign(b,'ALPINE PASS   /   5.2 m',board,facing+(dir<0?Math.PI:0),8,1.61);
      for(const s of [-1,1])for(let k=0;k<9;k++){
        const a=side(p,s*(17+k*1.65),2+Math.sin(k*.78)*1.9);
        const rock=new T.DodecahedronGeometry(1,0).scale(4.6,8+Math.cos(k*.9)*3,6).rotateZ(s*(.12+.25*Math.sin(k*7.6)));
        b.add(rock,[0x555851,0x737468,0x575c59][k%3],a.x,a.y,a.z,facing+k*.21);
      }
      const inner = arch(p, BORE_RADIUS);
      // Join the rock embankment to the arch without filling the clear opening.
      const outer = inner.map((_, j) => cover[i][Math.round(j * 20 / (inner.length - 1))]);
      b.strip(concrete, [inner, outer]);
    }
    if (portal || i % 3 === 0) {
      const rib = arch(p, BORE_RADIUS);
      for (let j = 1; j < rib.length; j++) b.beam(portal ? limestone : iron, rib[j - 1], rib[j], portal ? .65 : .16, 8);
    }
    for (const s of [-1, 1]) {
      const a = side(p, s * BORE_RADIUS, .8);
      if (portal) {
        const yaw = Math.atan2(p.tx, p.tz), wing = side(p, 11 * s, 3.5);
        b.box(0x757169, wing.x, wing.y, wing.z, 4.6, 8, 3.4, yaw);
        b.box(limestone, wing.x, wing.y + 4, wing.z, 4.9, .52, 3.65, yaw);
        for (let k = 0; k < 6; k++) b.box(k % 2 ? iron : 0xe59a25, wing.x, p.height + .5 + k * .65, wing.z, 3.5, .61, 3.5, yaw);
      }
      if (i === 0) continue;
      const prev = line[i - 1], start = side(prev, s * BORE_RADIUS, .8);
      b.strip(0x797870,[prev,p].map(q=>[side(q,s*7.36,.06),side(q,s*7.36,.49),side(q,s*8.5,.49)]));
      b.strip(0x202829,[prev,p].map(q=>[side(q,s*7.14,.27),side(q,s*7.34,.27)]));
      b.strip(lamp,[prev,p].map(q=>[side(q,s*8.4,1.65),side(q,s*8.4,1.75)]));
      for(const rise of [3.6,3.84,4.08])b.beam(0x67727a,side(prev,s*8.24,rise),side(p,s*8.24,rise),.08);
      if(i%6===3){
        const box=side(p,s*8.02,1.95);
        b.box(0xbc401d,box.x,box.y,box.z,.58,1.49,1.13,facing);
        b.box(limestone,box.x,box.y,box.z,.61,.12,.73,facing);
        sign(b,i<last/2?'EXIT  ←':'EXIT  →',side(p,s*7.98,3.04),facing-s*Math.PI/2,1.76,.48);
      }
      if(i===5||i===14){
        const fan=side(p,s*2.1,10.6);
        b.beam(iron,side(p,s*2.1,12.6),fan,.095);
        b.add(new T.CylinderGeometry(.73,.73,2.8,20).rotateX(Math.PI/2),0x717976,fan.x,fan.y,fan.z,facing);
        for(const end of [-1,1]){
          const x=fan.x+p.tx*end*1.42,z=fan.z+p.tz*end*1.42;
          b.add(new T.CylinderGeometry(.65,.65,.035,20).rotateX(Math.PI/2),0x141d21,x,fan.y,z,facing);
          for(let j=0;j<5;j++)b.add(new T.BoxGeometry(.12,1.12,.07).rotateZ(j*Math.PI/5),0x454c50,x+p.tx*end*.04,fan.y,z+p.tz*end*.04,facing);
        }
      }
      colliders.addSegment(start.x, start.z, a.x, a.z, .68, 'tunnel:wall');
      b.beam(limestone, start, a, .49);
      b.beam(i % 3 ? lamp : iron, side(prev, s * 7.92, 7), side(p, s * 7.92, 7), .19);
    }
  }
  return b;
}

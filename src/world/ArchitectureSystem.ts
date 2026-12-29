import * as T from 'three';
import type { GameEngine, GameSystem } from '../engine/GameEngine';
import { ColliderRegistry, type ColliderShape } from '../assets/GeometryUtils';
import type { FootprintPoint } from '../assets/nature/GrassAndBiomeSystem';
import { cottage, festival } from '../assets/architecture/Settlements';
import { bridge, tunnel, passApproach, sign, BORE_RADIUS, SPRING } from '../assets/architecture/Crossings';
import {serviceStation} from './Traffic';
import {sampleRoadPaths} from '../procedural/RoadSplineData';
import { lighthouse, observatory, vista } from '../assets/architecture/Landmarks';
import { TAU, StaticBatch, vec } from '../assets/architecture/StaticBatch';
import type { RoadNetwork } from './RoadNetwork';
import type { SurfaceAuthority } from './SurfaceAuthority';

export interface ShowcaseWaypoint {
  readonly name: string;
  readonly x: number; readonly y: number; readonly z: number;
  readonly yaw: number; readonly distance: number; readonly rise: number;
}
interface Site extends FootprintPoint {
  y: number; yaw: number; radius: number; foundation: number;
}
type SiteKind = 'festival' | 'village' | 'lighthouse' | 'observatory';

function rectangle(x: number, z: number, w: number, d: number, yaw: number): FootprintPoint[] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => ({ x: x + u * c + v * s, z: z - u * s + v * c }));
}

/** Owns the static meshes and the plot reservations consumed by the biome pass. */
export class ArchitectureSystem implements GameSystem {
  readonly colliders = new ColliderRegistry();
  readonly footprints: FootprintPoint[][] = [];
  readonly showcaseWaypoints: ShowcaseWaypoint[] = [];
  displayPad?: {x:number;y:number;z:number;yaw:number};
  serviceBay?: {x:number;z:number};
  private readonly root = new T.Group();
  private readonly sites: Site[] = [];
  private readonly solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: T.DoubleSide });
  private readonly steel = new T.MeshStandardMaterial({color:0x98a3ab,metalness:.68,roughness:.36});
  private readonly glow = new T.MeshStandardMaterial({color:0xffcf86,emissive:0xff9a39,emissiveIntensity:4.2});
   private readonly light = new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(1.1, .72, .42), side: T.DoubleSide });
   private readonly distant = new T.MeshStandardMaterial({ vertexColors: true, color: 0x8094a1, emissive:0x142232, emissiveIntensity:.46, roughness: 1, flatShading: false, fog: false, side:T.DoubleSide });
  private engine!: GameEngine;
  private inside = false;
  private enclosure=0;
  private readonly haze={value:new T.Color()};
  private readonly daylight={value:1};
  private ledTime = 0;
  private disposed = false;

  constructor(private readonly surface: SurfaceAuthority, private readonly roads: RoadNetwork) {}

  init(engine: GameEngine): void {
    this.engine = engine;
    this.root.name = 'Island architecture'; engine.scene.add(this.root);
    engine.atmosphere.applyHeightFog(this.solid); engine.atmosphere.applyHeightFog(this.light);
    this.distant.onBeforeCompile = shader => {
      shader.uniforms.ridgeFog=this.haze;shader.uniforms.ridgeDay=this.daylight;
      shader.vertexShader = 'varying vec3 vRidgeWorld;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vRidgeWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader = 'uniform vec3 ridgeFog;uniform float ridgeDay;varying vec3 vRidgeWorld;\n' + shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float mist=.17+.57*smoothstep(1200.,5200.,ridgeDistance)+.15*(1.-smoothstep(0.,175.,vRidgeWorld.y));
        outgoingLight=mix(outgoingLight*(.15+.85*ridgeDay),ridgeFog,mist);
        #include <opaque_fragment>`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float ridgeDistance=length(cameraPosition-vRidgeWorld);
        float ridgeHaze=smoothstep(1900.,5600.,ridgeDistance);
        vec3 aerialBlue=vec3(.075,.12,.23);
        diffuseColor.rgb=mix(diffuseColor.rgb,aerialBlue,ridgeHaze*.35);
        diffuseColor.rgb*=.86+.14*smoothstep(-30.,420.,vRidgeWorld.y);
      `);
    };
    this.distant.customProgramCacheKey = () => 'apex-ridge-aerial-perspective-v2';
    this.settlements(); this.crossings(); this.landmarks(); this.mountainRoadFurniture();
    const valley=sampleRoadPaths(7).filter(p=>p.path===2),p=valley[Math.floor(valley.length*.36)];
    const x=p.x+p.tz*23,z=p.z-p.tx*23,y=this.surface.getSurfaceAt(x,z).height+.29,yaw=Math.atan2(p.tx,p.tz);
    const station=serviceStation();sign(station,'VALLEY SERVICE',vec(-7.66,4.71,0),-Math.PI/2,6.1,1.11);
    station.finish(this.root,'Valley Service',this.solid,this.light,x,y,z,yaw);
    this.serviceBay={x,z};
    this.footprints.push(rectangle(x,z,11,14,yaw));
    this.colliders.addBox(x+p.tz*5,z-p.tx*5,2,5.5,yaw,'service:shop');
    for(const offset of [-4,4])this.colliders.addCircle(x+p.tx*offset,z+p.tz*offset,.7,'service:pump');
    for (let i = 0; i < 14; i++) {
      const far=i>=9;
      const a = far?(i-9)*TAU/5+.47:i * TAU / 9 + .2, radius = (far?4410:3260) + 240 * Math.sin(i * 5.3);
      const mountain = new T.Mesh(vista(371 + i * 17, (far?399:181) + 80 * Math.cos(i * 2.7)), this.distant);
      mountain.scale.x=far?1.48:.78+.27*Math.sin(i*2.4);
      mountain.name = `Offshore ridge ${i + 1}`;
      mountain.position.set(Math.sin(a) * radius, this.surface.seaLevel, Math.cos(a) * radius);
      mountain.rotation.y = a; this.root.add(mountain);
    }
  }

  /** Sweep the curb and corrugated rail along the same sections as the road. */
  private mountainRoadFurniture():void{
    const route=this.roads.sectionsFor(1), loop=this.roads.sectionsFor(0);
    const batch=new StaticBatch(), candidates:typeof route=[];
    let run:typeof route=[];
    const flush=()=>{
      if(run.length<3){run=[];return}
      for(const side of [-1,1]){
        const rows=run.map((p,i)=>{
          const half=p.width*.5+2.8;
          const y=p.height-.105+side*T.MathUtils.clamp(p.bank*half*.055,-.075,.075);
          const at=(offset:number,rise:number)=>vec(p.x+p.tz*(half+offset)*side,y+rise,p.z-p.tx*(half+offset)*side);
          const post=at(-.07,.38),yaw=Math.atan2(p.tx,p.tz);
          batch.box(0x56636b,post.x,post.y,post.z,.12,.92,.14,yaw);
          if(i%4===0){const stud=at(-.25,.75);batch.box(0xffb341,stud.x,stud.y,stud.z,.08,.11,.15,yaw)}
          return at;
        });
        batch.strip(0x939591,rows.map(at=>[at(-.44,-.08),at(-.4,.12),at(-.02,.12),at(.02,-.22)]));
        batch.strip(0xa3b0b8,rows.map(at=>[at(-.13,.51),at(-.22,.59),at(-.14,.68),at(-.22,.77),at(-.13,.86)]));
        for(let i=1;i<rows.length;i++){
          const a=rows[i-1](-.18,0),b=rows[i](-.18,0);
          this.colliders.addSegment(a.x,a.z,b.x,b.z,.11,'alpine:rail');
        }
      }
      for(let i=4;i<run.length-2;i+=15)candidates.push(run[i]);
      run=[];
    };
    for(const p of route){
      if(p.tunnel||p.bridge||loop.some(q=>(q.x-p.x)**2+(q.z-p.z)**2<23**2))flush();
      else run.push(p);
    }
    flush();
    batch.finish(this.root,'Alpine Pass guardrails and curbs',this.solid,this.light);
    this.engine.atmosphere.applyHeightFog(this.steel);this.engine.atmosphere.applyHeightFog(this.glow);
    const poleGeo=new T.CylinderGeometry(.075,.14,5.3,8),lampGeo=new T.BoxGeometry(.75,.18,.42);
    const poles=new T.InstancedMesh(poleGeo,this.steel,candidates.length),heads=new T.InstancedMesh(lampGeo,this.glow,candidates.length);
    poles.name='Alpine Pass terrain-aligned LED streetlights';heads.name='Warm emissive road lamps';
    const up=new T.Vector3(0,1,0),normal=new T.Vector3(),position=new T.Vector3(),scale=new T.Vector3(1,1,1),rotation=new T.Quaternion(),matrix=new T.Matrix4();
    candidates.forEach((p,i)=>{
      this.roads.registerLamp(p);
      const side=p.bank>=0?1:-1,edge=p.width*.5+3.8;
      const x=p.x+p.tz*edge*side,z=p.z-p.tx*edge*side,s=this.surface.getSurfaceAt(x,z);
      normal.copy(s.normal).normalize();rotation.setFromUnitVectors(up,normal);
      rotation.multiply(new T.Quaternion().setFromAxisAngle(up,Math.atan2(p.tx,p.tz)));
      position.set(x,s.height,z).addScaledVector(normal,2.55);
      matrix.compose(position,rotation,scale);poles.setMatrixAt(i,matrix);
      position.addScaledVector(normal,2.7);matrix.compose(position,rotation,scale);heads.setMatrixAt(i,matrix);
    });
    poles.instanceMatrix.needsUpdate=true;heads.instanceMatrix.needsUpdate=true;
    poles.castShadow=true;poles.receiveShadow=true;heads.castShadow=false;
    this.root.add(poles,heads);
    this.roads.bakeLamps();
  }

  /** Sample the entire pad at sub-heightfield spacing. The upper grade fixes the
   * floor and the lowest sample determines the buried retaining wall depth. */
  private site(kind: SiteKind, cx: number, cz: number, range: number, halfW: number, halfD = halfW): Site | undefined {
    const round = kind !== 'village', radius = round ? halfW : Math.hypot(halfW, halfD);
    const limit = kind === 'festival' ? 13 : kind === 'observatory' ? 17 : 6;
    const step = kind === 'village' ? 5 : 14, n = Math.ceil(halfW / 2), m = Math.ceil(halfD / 2);
    let best: Site | undefined, score = Infinity;
    for (let dz = -range; dz <= range; dz += step) for (let dx = -range; dx <= range; dx += step) {
      const x = cx + dx, z = cz + dz, dist = Math.hypot(dx, dz);
      if (dist > range || this.sites.some(s => Math.hypot(x - s.x, z - s.z) < s.radius + radius + 3)) continue;
      const center = this.surface.getSurfaceAt(x, z), height = center.height;
      if (height < 3 || center.waterDepth > .001 || center.normal.y < .88) continue;
      if (kind === 'observatory' && height < 145) continue;
      if (kind === 'lighthouse' && height > 42) continue;
      const road = this.roads.findNearestRoadPoint(x, z);
      if (road.distance < radius + 14 || (kind === 'village' && (road.typeId !== 2 || road.distance > 92))) continue;
      if (kind === 'festival' && road.distance > 136) continue;
      const yaw = Number.isFinite(road.distance) ? Math.atan2(road.x - x, road.z - z) : 0;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      let low = height, high = height, valid = true;
      for (let i = -n; i <= n && valid; i++) for (let j = -m; j <= m; j++) {
        const u = i * halfW / n, v = j * halfD / m;
        if (round && u * u + v * v > radius * radius) continue;
        const ground = this.surface.getSurfaceAt(x + c * u + s * v, z - s * u + c * v);
        low = Math.min(low, ground.height); high = Math.max(high, ground.height);
        if (low <= 1 || ground.waterDepth > .001 || ground.roadFactor > .001 || high - low > limit) { valid = false; break; }
      }
      if (!valid) continue;
      let cost = dist * .13 + (high - low) * 5;
      if (kind === 'village') cost += road.distance * .22;
      if (kind === 'observatory') cost -= height * .32;
      if (kind === 'lighthouse') {
        let sea = 0;
        for (let k = 0; k < 12; k++) if (this.surface.getSurfaceAt(x + 54 * Math.sin(k * TAU / 12), z + 54 * Math.cos(k * TAU / 12)).height < 0) sea++;
        if (!sea) continue;
        cost -= sea * 4;
      }
      if (cost < score) {
        best = { x, z, y: high + .35, yaw, radius, foundation: high - low + 3 }; score = cost;
      }
    }
    if (best) {
      this.sites.push(best);
      this.footprints.push(rectangle(best.x, best.z, halfW + 4, halfD + 4, best.yaw));
    }
    return best;
  }

  private place(name: string, site: Site, batch: StaticBatch): void {
    batch.finish(this.root, name, this.solid, this.light, site.x, site.y, site.z, site.yaw);
  }

  private shot(name: string, p: FootprintPoint, y: number, yaw: number, distance: number, rise: number): void {
    // Test the whole camera arc against the terrain, including the line of sight.
    for (let j = -3; j <= 3; j++) for (let i = 2; i <= 16; i++) {
      const t = i / 16, angle = yaw + j * .09;
      const ground = this.surface.getSurfaceAt(p.x + Math.sin(angle) * distance * t, p.z + Math.cos(angle) * distance * t);
      rise = Math.max(rise, (ground.height + 4 - y) / t);
    }
    this.showcaseWaypoints.push({ name, x: p.x, z: p.z, y, yaw, distance, rise });
  }

  private settlements(): void {
    // Reserve the user-provided Drift Track Free footprint before vegetation scatters.
    this.footprints.push(rectangle(215,-916,230,230,0));
    const hub = this.site('festival', -35, -255, 308, 47);
    if (hub) {
      this.place('Festival Valley', hub, festival(hub.foundation));
      this.colliders.addCircle(hub.x, hub.z, 46, 'festival:terrace');
      const {x,y,z,yaw}=hub;
      this.displayPad={x:x+Math.sin(yaw)*25,y:y+.31,z:z+Math.cos(yaw)*25,yaw:Math.PI-.12};
      this.shot('Festival Valley', {x:x-10*Math.sin(yaw),z:z-10*Math.cos(yaw)}, y+9, yaw+.05, 41, 5);
    }
    const houses: Site[] = [];
    for (let i = 0; i < 14; i++) {
      const k = Math.floor(i / 2) - 3, side = i % 2 ? 1 : -1;
      const w = 9.5 + (i % 3), d = 8.5 + (i % 2);
      const site = this.site('village', -1005 + k * 15 + side * 23, -163 + k * 17 - side * 21, 100, w / 2 + 1.5, d / 2 + 2);
      if (!site) continue;
      houses.push(site); this.place(`Harbor cottage ${i + 1}`, site, cottage(i, w, d, site.foundation));
      this.colliders.addBox(site.x, site.z, w / 2 + 1, d / 2 + 1, site.yaw, 'village:cottage');
    }
    if (houses.length) {
      const focus = houses[Math.floor(houses.length / 2)];
      const road=this.roads.findNearestRoadPoint(focus.x,focus.z);
      this.shot('Harbor Village', road, road.height + 2, Math.atan2(-road.tangentX,-road.tangentZ)+.12, 47, 17);
    }
  }

  private crossings(): void {
    for (const span of this.roads.bridges) {
      const line = span.sections, p = line[line.length >> 1];
      bridge(span, this.surface, this.colliders).finish(this.root, span.name, this.solid, this.light);
      for (let i = 0; i < line.length; i += 6) {
        const a = line[i], b = line[Math.min(i + 6, line.length - 1)];
        this.footprints.push(rectangle((a.x + b.x) / 2, (a.z + b.z) / 2, 14, 21, Math.atan2(a.tx, a.tz)));
      }
      const canyon = span.name === 'Canyon Gorge';
      this.shot(canyon ? 'Canyon Gorge' : 'Harbor Viaduct', p, p.height + (canyon ? 11 : 1), Math.atan2(p.tx, p.tz) + (canyon ? .98 : .58), canyon ? 174 : 79, canyon ? 31 : 22);
    }
    const line = this.roads.tunnel;
    if (line.length < 2) return;
    tunnel(line, this.surface, this.colliders).finish(this.root, 'Alpine Pass', this.solid, this.light);
    passApproach(this.roads.sectionsFor(1),this.surface).finish(this.root,'North lookout and rock cutting',this.solid,this.light);
    const a = line[0], b = line[line.length - 1], dx = b.x - a.x, dz = b.z - a.z;
    this.footprints.push(rectangle((a.x + b.x) / 2, (a.z + b.z) / 2, 34, Math.hypot(dx, dz) / 2 + 6, Math.atan2(dx, dz)));
    this.shot('Alpine Pass', a, this.surface.getSurfaceAt(a.x, a.z).height + 6, Math.atan2(-a.tx, -a.tz), 29, 4);
  }

  private landmarks(): void {
    this.shot('Open Pacific', {x:-2120,z:-630}, 2, -1.96, 200, 21);
    const beacon = this.site('lighthouse', -1550, -315, 490, 9);
    if (beacon) {
      this.place('West Head Light', beacon, lighthouse(beacon.foundation));
      this.colliders.addCircle(beacon.x, beacon.z, 8.3, 'landmark:lighthouse');
      this.shot('West Head Light', beacon, beacon.y + 19, -1.32, 63, 14);
    }
    const summit = this.site('observatory', 420, 1330, 504, 17);
    if (summit) {
      this.place('Summit Observatory', summit, observatory(summit.foundation));
      this.colliders.addCircle(summit.x, summit.z, 16, 'landmark:observatory');
      this.shot('Summit Observatory', summit, summit.y + 10, summit.yaw + .7, 45, 17);
    }
  }

  update(dt:number):void {
    const a=this.engine.atmosphere,eyePosition=this.engine.camera.position;
    this.haze.value.copy(a.time.fogColor).multiplyScalar(.58*(1-.81*a.weather.state.darkness));
    this.daylight.value=a.time.daylight;
    this.enclosure=T.MathUtils.damp(this.enclosure,this.roads.shelter(eyePosition.x,eyePosition.z),4.8,dt);
    this.engine.postProcess.setExposureBias(.38*this.enclosure);
    this.ledTime+=dt;
    if(!this.displayPad || Math.floor(this.ledTime*24)===Math.floor((this.ledTime-dt)*24))return;
    const eye=this.engine.camera.position;
    if(Math.hypot(eye.x-this.displayPad.x,eye.z-this.displayPad.z)>350)return;
    this.root.getObjectByName('animated festival LED wall')?.userData.drawLed(this.ledTime);
  }

  beforeRender(): void {
    const line = this.roads.tunnel, eye = this.engine.camera.position;
    let within = false;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], dx = b.x - a.x, dz = b.z - a.z;
      const rx = eye.x - a.x, rz = eye.z - a.z;
      const t = (rx * dx + rz * dz) / (dx * dx + dz * dz);
      if ((i === 1 && t < 0) || (i === line.length - 1 && t > 1)) continue;
      const u = T.MathUtils.clamp(t, 0, 1), lateral2 = (rx - u * dx) ** 2 + (rz - u * dz) ** 2;
      if (lateral2 > BORE_RADIUS ** 2) continue;
      const height = eye.y - this.surface.getSurfaceAt(eye.x, eye.z).height;
      if (height >= 0 && lateral2 + Math.max(height - SPRING, 0) ** 2 < BORE_RADIUS ** 2) { within = true; break; }
    }
    if (this.inside !== within) { this.inside = within; this.engine.atmosphere.setInsideTunnel(within); }
  }

  getColliderShapes(): IterableIterator<ColliderShape> { return this.colliders.values(); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.inside) this.engine.atmosphere.setInsideTunnel(false);
    this.root.removeFromParent();
    for (const mesh of this.root.children) {
      if(mesh instanceof T.SpotLight)mesh.dispose();
      if(!(mesh instanceof T.Mesh))continue;
      if(mesh.userData.drawLed||mesh.userData.roadSign){mesh.material.map.dispose();mesh.material.dispose()}
      mesh.geometry.dispose(); mesh.dispose();
    }
    this.root.clear(); this.root.dispose(); this.solid.dispose(); this.light.dispose(); this.distant.dispose();
    this.steel.dispose();this.glow.dispose();
    this.sites.length = 0; this.footprints.length = 0; this.showcaseWaypoints.length = 0; this.colliders.clear();
  }
}

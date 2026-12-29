import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Trim } from './Trim';
import type { GameEngine, GameSystem } from '../../engine/GameEngine';
import type { SurfaceAuthority } from '../../world/SurfaceAuthority';
import type { ArchitectureSystem } from '../../world/ArchitectureSystem';
import { loftAlongSpline } from '../GeometryUtils';
import { getCarClass, type CarCatalogEntry } from './CarCatalog';
import { createWheelCorner, createWheelMaterials, disposeWheelMaterials, type WheelCorner, type WheelMaterials } from './WheelBrakeFactory';
import { createCarbonMaterial, createCarPaintMaterial, createTitaniumMaterial, updateCarPaint } from '../../shaders/carPaintFlake.glsl';
import { createRainGlassMaterial, updateRainGlass } from '../../shaders/rainGlass.glsl';

export interface CarBuilderOptions { readonly carId?: CarCatalogEntry['id']; readonly x?: number; readonly z?: number }

function panelShape(width: number, height: number, crown = .14): T.ExtrudeGeometry {
  const shape = new T.Shape();
  shape.moveTo(-width * .5, 0); shape.lineTo(width * .5, 0); shape.lineTo(width * .5, height * .72);
  shape.quadraticCurveTo(width * .48, height, 0, height + crown);
  shape.quadraticCurveTo(-width * .48, height, -width * .5, height * .72); shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, { depth: .12, bevelEnabled: true, bevelSegments: 2, bevelSize: .035, bevelThickness: .03 });
  geometry.translate(0, 0, -.06); geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

function ringPanel(radius: number, tube: number, arc = Math.PI * 1.35): T.TorusGeometry {
  return new T.TorusGeometry(radius, tube, 12, 48, arc);
}

function luminousMaterial(color: number, intensity = 4): T.MeshBasicMaterial {
  const material = new T.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 1 });
  material.color.multiplyScalar(intensity); return material;
}

function fastbackGreenhouse(width: number, length: number, bottom: number, height: number): T.BufferGeometry {
  const slices=[
    {z:length*.46,w:width*.74,h:height*.62,b:bottom+.02},
    {z:length*.17,w:width,h:height,b:bottom},
    {z:-length*.18,w:width*.94,h:height*.92,b:bottom+.01},
    {z:-length*.46,w:width*.62,h:height*.54,b:bottom+.04},
  ];
  const ring=6,positions:number[]=[],indices:number[]=[];
  const section=(s:{z:number;w:number;h:number;b:number}):T.Vector2[]=>[
    new T.Vector2(-s.w,s.b),new T.Vector2(s.w,s.b),new T.Vector2(s.w*.92,s.b+s.h*.48),
    new T.Vector2(s.w*.58,s.b+s.h),new T.Vector2(-s.w*.58,s.b+s.h),new T.Vector2(-s.w*.92,s.b+s.h*.48),
  ];
  for(const slice of slices)for(const point of section(slice))positions.push(point.x,point.y,slice.z);
  for(let row=0;row<slices.length-1;row++)for(let column=0;column<ring;column++){
    const next=(column+1)%ring,a=row*ring+column,b=row*ring+next,c=(row+1)*ring+column,d=(row+1)*ring+next;
    indices.push(a,c,b,b,c,d);
  }
  for(const [offset,flip] of [[0,false],[(slices.length-1)*ring,true]] as const)for(let column=1;column<ring-1;column++){
    const a=offset,b=offset+column,c=offset+column+1;indices.push(...(flip?[a,c,b]:[a,b,c]));
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();return geometry;
}

export class CarBuilder implements GameSystem {
  readonly root = new T.Group();
  readonly wheelCorners: WheelCorner[] = [];
  readonly materials: T.Material[] = [];
  catalog: CarCatalogEntry;
  private loadId=0;
  private spin=0;
  private readonly axles:T.Object3D[]=[];
  private readonly brakes=new Set<T.MeshStandardMaterial>();
  private readonly reverseLamps=new T.Group();
  trim?:Trim;
  readonly paint: T.MeshPhysicalMaterial;
  readonly glass: T.MeshPhysicalMaterial;
  readonly carbon: T.MeshPhysicalMaterial;
  readonly titanium: T.MeshStandardMaterial;
  readonly wheelMaterials: WheelMaterials;
  private readonly movingParts: T.Object3D[] = [];
  private readonly wheels: T.Group[] = [];
  private readonly headlights: T.Mesh[] = [];
  private readonly taillights: T.Mesh[] = [];
  private readonly shadow: T.Mesh;
  private shadowKey?: T.DirectionalLight;
  private importedRoot?: T.Object3D;
  private readonly dropEvents=new AbortController();
  private engine!: GameEngine;
  private time = 0;
  private speed=0;
  shelterAt?:(x:number,z:number)=>number;
  private readonly importedMaterials=new Set<T.MeshStandardMaterial>();
  private disposed = false;

  constructor(surface: SurfaceAuthority, architecture: ArchitectureSystem, options: CarBuilderOptions = {}) {
    this.catalog = getCarClass(options.carId ?? 'apex-v12');
    this.paint = createCarPaintMaterial(this.catalog.livery.paint, this.catalog.livery.pearl);
    this.glass = createRainGlassMaterial(0x193641);
    this.carbon = createCarbonMaterial(); this.titanium = createTitaniumMaterial();
    const wheelConfig = { radius: this.catalog.dimensions.wheelRadius, width: .31, offRoad: this.catalog.tire.compound === 'dirt', rimStyle: this.catalog.wheel, accent: this.catalog.livery.accent } as const;
    this.wheelMaterials = createWheelMaterials(wheelConfig);
    this.materials.push(this.paint, this.glass, this.carbon, this.titanium, ...Object.values(this.wheelMaterials));
    const shadowSize=128,shadowPixels=new Uint8Array(shadowSize*shadowSize*4);
    for(let y=0;y<shadowSize;y++)for(let x=0;x<shadowSize;x++){
      const dx=(x+.5-shadowSize*.5)/(shadowSize*.5),dy=(y+.5-shadowSize*.5)/(shadowSize*.5);
      const r=Math.pow(dx**4+dy**4,.25),alpha=Math.pow(Math.max(0,1-r*r),1.65);
      const index=(y*shadowSize+x)*4;shadowPixels[index]=shadowPixels[index+1]=shadowPixels[index+2]=255;shadowPixels[index+3]=Math.round(alpha*255);
    }
    const shadowTexture=new T.DataTexture(shadowPixels,shadowSize,shadowSize,T.RGBAFormat);
    shadowTexture.needsUpdate=true;shadowTexture.magFilter=T.LinearFilter;shadowTexture.minFilter=T.LinearFilter;
    const shadowMaterial=new T.MeshBasicMaterial({ color: 0x03070c, map:shadowTexture, transparent: true, opacity: .78, depthWrite: false, toneMapped:false, polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-4 });
    this.shadow = new T.Mesh(new T.CircleGeometry(this.catalog.dimensions.length * .56, 64), shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = .008; this.shadow.renderOrder = 1;
    this.shadow.scale.set(.65,1.08,1);
    for(const side of [-1,1])for(const axle of [-1,1]){
      const patch=new T.Mesh(new T.PlaneGeometry(1.12,.78),this.shadow.material);
      patch.position.set(side*1.29,axle*1.29,.004);patch.renderOrder=2;this.shadow.add(patch);
    }
    const requested = options.x === undefined || options.z === undefined ? architecture.showcaseWaypoints[0] : undefined;
    const display=architecture.displayPad;
    const x = options.x ?? display?.x ?? (requested?.x ?? 0) + 13, z = options.z ?? display?.z ?? (requested?.z ?? 0) + 8;
    const ground = surface.getSurfaceAt(x, z);
    const y=display?.y ?? ground.height+.03,carYaw=display?.yaw ?? requested?.yaw ?? 0;
    this.root.position.set(x,y,z); this.root.rotation.y=carYaw;
  }

  init(engine: GameEngine): void {
    this.engine = engine; this.root.name = `Hero ${this.catalog.name}`;
    this.buildBody(); this.buildWheels(); this.buildCockpit(); this.buildLighting(); this.buildAeroAndEngine();
    this.root.add(this.shadow); engine.scene.add(this.root);
    const lens=new T.MeshBasicMaterial({color:new T.Color(4,4.4,5)});
    for(const side of [-1,1]){
      const lamp=new T.Mesh(new T.BoxGeometry(.19,.055,.07),lens);
      lamp.position.set(side*.23,.35,-.5);this.reverseLamps.add(lamp);
    }
    this.reverseLamps.visible=false;this.root.add(this.reverseLamps);
    this.setEnvironment(engine.caps.hdrTargets?engine.atmosphere.reflectionCube:null);
    this.configureCarShadow(); this.installGLTFSwapHook();
    for (const material of this.materials) engine.atmosphere.applyHeightFog(material);
  }

  private mesh<TGeometry extends T.BufferGeometry>(geometry: TGeometry, material: T.Material, name: string,
    parent: T.Object3D = this.root, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T.Mesh<TGeometry, T.Material> {
    const mesh = new T.Mesh(geometry, material); mesh.name = name; mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = false; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }

  private buildBody(): void {
    const d = this.catalog.dimensions, profile = (u: number, theta: number): T.Vector2 => {
      const width = T.MathUtils.lerp(d.width * .27, d.width * .5, Math.sin(u * Math.PI));
      const height = T.MathUtils.lerp(.24, d.height * .48, Math.sin(u * Math.PI));
      const upper=Math.sin(theta),cabinCut=u>.27&&u<.75&&upper>.12?.28:1;
      const roof = upper * height * (u > .3 && u < .72 ? .86 : 1) * cabinCut;
      return new T.Vector2(Math.cos(theta) * width, roof + height * .58 * cabinCut);
    };
    const curve = new T.CatmullRomCurve3([
      new T.Vector3(0, .52, d.length * .5), new T.Vector3(0, .58, d.length * .28), new T.Vector3(0, .74, 0),
      new T.Vector3(0, .7, -d.length * .3), new T.Vector3(0, .5, -d.length * .5),
    ]);
    const shell = loftAlongSpline(curve, profile, 34, 32);
    const chassis=this.mesh(shell, this.paint, 'sculpted monocoque shell'); chassis.castShadow=true;
    const sillCurve = new T.CatmullRomCurve3([
      new T.Vector3(0, .27, 2.25), new T.Vector3(0, .23, .9), new T.Vector3(0, .24, -.9), new T.Vector3(0, .3, -2.3),
    ]);
    const sill = loftAlongSpline(sillCurve, (_u, theta) => new T.Vector2(Math.cos(theta) * d.width * .505, Math.sin(theta) * .13), 22, 16);
    this.mesh(sill, this.carbon, 'carbon lower sill');
    for (const side of [-1, 1]) {
      for (const z of [-d.wheelbase * .5, d.wheelbase * .5]) {
        const arch = this.mesh(ringPanel(d.wheelRadius * 1.15, .075, Math.PI * 1.25), this.paint, 'formed wheel arch', this.root,
          side * d.track * .5, d.wheelRadius + .05, z, 0, side * Math.PI * .5, 0);
        arch.scale.set(1, 1, 1.05);
      }
      const seam = this.mesh(ringPanel(d.wheelRadius * 1.27, .018, Math.PI * 1.2), this.carbon, 'fender seam groove', this.root,
        side * d.track * .5, d.wheelRadius + .07, -d.wheelbase * .5, 0, side * Math.PI * .5, 0);
      seam.scale.set(.98, 1, 1.05);
    }
    const splitter = panelShape(d.width * .82, .18, .03); this.mesh(splitter, this.carbon, 'front splitter', this.root, 0, .25, d.length * .53, 0, 0, 0);
    const diffuser = panelShape(d.width * .7, .22, .06); this.mesh(diffuser, this.carbon, 'rear diffuser', this.root, 0, .3, -d.length * .52, 0, Math.PI, 0);
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      const louver = this.mesh(new T.BoxGeometry(.05, .035, .6), this.carbon, 'side strake', this.root,
        side * (d.width * .28 + i * .035), .73 + i * .035, -.62 + i * .18, 0, 0, side * .18);
      louver.scale.x = 1 + i * .08;
    }
    const grilleShape = new T.Shape(); grilleShape.moveTo(-d.width * .3, 0); grilleShape.lineTo(d.width * .3, 0); grilleShape.lineTo(d.width * .25, .26); grilleShape.lineTo(-d.width * .25, .26); grilleShape.closePath();
    this.mesh(new T.ShapeGeometry(grilleShape), new T.MeshStandardMaterial({ color: 0x0a1115, metalness: .45, roughness: .28 }), 'recessed front grille', this.root, 0, .34, d.length * .515, -Math.PI / 2, 0, 0);
    for (let i = 0; i < 9; i++) this.mesh(new T.CylinderGeometry(.012, .012, .42, 6), this.titanium, 'radiator fin', this.root,
      -.24 + i * .06, .48, d.length * .53, 0, 0, Math.PI / 2);
  }

  private buildWheels(): void {
    const d = this.catalog.dimensions, positions = [[-d.track * .5, d.wheelbase * .5, true], [d.track * .5, d.wheelbase * .5, true],
      [-d.track * .5, -d.wheelbase * .5, false], [d.track * .5, -d.wheelbase * .5, false]] as const;
    for (const [x, z, front] of positions) {
      const wheel = createWheelCorner(this.root, this.wheelMaterials, { radius: d.wheelRadius, width: .31,
        offRoad: this.catalog.tire.compound === 'dirt', rimStyle: this.catalog.wheel, accent: this.catalog.livery.accent }, x, z, front);
      this.wheelCorners.push(wheel); this.wheels.push(wheel.spinPivot);
    }
  }

  private buildCockpit(): void {
    const d = this.catalog.dimensions;
    this.mesh(fastbackGreenhouse(d.width*.39,d.length*.44,.865,.565), this.glass, 'chamfered fastback greenhouse');
    const dashboard = this.mesh(panelShape(d.width * .65, .32, .11), this.carbon, 'swept dual cowl dashboard', this.root, 0, .88, .55, -Math.PI * .16, 0, 0);
    dashboard.scale.set(1, 1, .72);
    for (const side of [-1, 1]) {
      const seat = this.mesh(new T.CapsuleGeometry(.28, .64, 8, 14), new T.MeshStandardMaterial({ color: this.catalog.livery.seat, roughness: .82 }), 'racing bucket seat', this.root,
        side * .38, .62, -.25, 0, 0, 0);
      seat.scale.set(.9, 1.15, .72);
      const belt = this.mesh(new T.TorusGeometry(.26, .025, 5, 18, Math.PI), this.titanium, 'seat belt harness', this.root, side * .38, .92, -.34, Math.PI / 2, 0, 0);
      belt.scale.set(1.2, 1, 1);
    }
    const wheel = this.mesh(new T.TorusGeometry(.23, .045, 8, 32), this.carbon, 'flat bottom steering wheel', this.root, -.23, .92, .62, Math.PI / 2, 0, -.18);
    wheel.scale.set(1.15, 1, .82); this.movingParts.push(wheel);
    for (const side of [-1, 1]) this.mesh(panelShape(.045, .2, .02), this.titanium, 'paddle shifter', this.root, side * .31, 1.01, .58, 0, 0, side * .08);
    for (let i = 0; i < 3; i++) this.mesh(new T.CylinderGeometry(.025, .025, .28, 8), this.titanium, 'pedal', this.root, -.12 + i * .12, .3, .94, Math.PI / 2, 0, 0);
    const gaugeCanvas = document.createElement('canvas'); gaugeCanvas.width = 512; gaugeCanvas.height = 160;
    const ctx = gaugeCanvas.getContext('2d'); if (!ctx) throw new Error('Canvas 2D is required for the car gauge cluster');
    ctx.fillStyle = '#071217'; ctx.fillRect(0, 0, 512, 160); ctx.strokeStyle = '#d66b32'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(128, 98, 72, Math.PI * 1.1, Math.PI * 1.85); ctx.stroke();
    ctx.fillStyle = '#e8f0e8'; ctx.font = 'bold 34px monospace'; ctx.fillText('N', 250, 98); ctx.font = '14px monospace'; ctx.fillText('APEX SYSTEMS', 202, 128);
    const gauge = new T.Mesh(new T.PlaneGeometry(.72, .23), new T.MeshBasicMaterial({ map: new T.CanvasTexture(gaugeCanvas), toneMapped: false }));
    (gauge.material as T.MeshBasicMaterial).map!.colorSpace = T.SRGBColorSpace; gauge.name = 'OLED digital gauge cluster'; gauge.position.set(0, .96, .46); gauge.rotation.x = -.22; this.root.add(gauge);
  }

  private buildLighting(): void {
    const d = this.catalog.dimensions, head = luminousMaterial(0xd8f4ff, 6), tail = luminousMaterial(0xff1733, 4), amber = luminousMaterial(0xffa22a, 4);
    for (const side of [-1, 1]) {
      const h = this.mesh(new T.SphereGeometry(.11, 16, 10), head, 'projector LED headlight', this.root, side * d.width * .31, .58, d.length * .49);
      h.scale.set(1.7, .65, .34); this.headlights.push(h);
      const t = this.mesh(new T.TorusGeometry(.13, .025, 6, 24, Math.PI * 1.35), tail, 'blade tail light', this.root, side * d.width * .31, .68, -d.length * .49, 0, Math.PI, 0); this.taillights.push(t);
      this.mesh(new T.SphereGeometry(.045, 10, 8), amber, 'sequential indicator', this.root, side * d.width * .41, .66, d.length * .492);
    }
    const headLightA = new T.SpotLight(0xc8eaff, 22, 58, .22, .45, 1.2); headLightA.position.set(-d.width * .29, .62, d.length * .46); headLightA.target.position.set(-d.width * .3, .42, d.length * 3); this.root.add(headLightA, headLightA.target);
    const headLightB = headLightA.clone(); headLightB.position.x = d.width * .29; headLightB.target.position.x = d.width * .3; this.root.add(headLightB, headLightB.target);
  }

  private buildAeroAndEngine(): void {
    const d = this.catalog.dimensions, wing = new T.Group(); wing.name = 'active swan neck rear aero'; wing.position.set(0, .95, -d.length * .47); this.root.add(wing); this.movingParts.push(wing);
    wing.add(this.mesh(panelShape(d.width * .7, .2, .05), this.carbon, 'carbon active wing blade', wing, 0, 0, 0));
    for (const side of [-1, 1]) {
      this.mesh(new T.CylinderGeometry(.045, .075, .38, 8), this.carbon, 'wing support', wing, side * d.width * .25, -.3, 0, 0, 0, side * .18);
      const exhaust = this.mesh(new T.TorusGeometry(.12, .045, 8, 20), this.titanium, 'heat blued exhaust tip', this.root, side * .27, .39, -d.length * .55, Math.PI / 2, 0, 0);
      exhaust.scale.set(1, 1, 1.35);
      this.mesh(new T.SphereGeometry(.075, 12, 8), this.carbon, 'engine intake', this.root, side * .18, .94, -.58);
    }
    const engineCover = new T.Group(); engineCover.name = 'hinged glass engine cover'; engineCover.position.set(0, .79, -.72); this.root.add(engineCover); this.movingParts.push(engineCover);
    const cover = this.mesh(new T.SphereGeometry(1, 24, 12), this.glass, 'glass engine bay', engineCover); cover.scale.set(d.width * .3, .14, .52);
    for (let i = -3; i <= 3; i++) this.mesh(new T.BoxGeometry(.035, .035, .56), this.carbon, 'engine cover louver', engineCover, i * .09, .12, 0, 0, 0, .12);
    const v12 = new T.Group(); v12.name = 'visible V12 engine'; v12.position.set(0, .62, -.78); this.root.add(v12);
    for (let side = -1; side <= 1; side += 2) for (let i = 0; i < 6; i++) {
      const bank = this.mesh(new T.TorusGeometry(.045, .018, 5, 12), this.titanium, 'V12 intake runner', v12, side * (.08 + i * .04), .11, -.14 + i * .055, Math.PI / 2, 0, 0);
      bank.scale.set(1, .7, 1);
    }
  }

  private configureCarShadow(): void {
    const key=new T.DirectionalLight(0xffd6b1,1.35);key.name='tight hero-car key';key.position.set(-6,9,8);key.target.position.set(0,0,0);key.castShadow=true;
    key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-8;key.shadow.camera.right=8;key.shadow.camera.top=6;key.shadow.camera.bottom=-4;key.shadow.camera.near=.4;key.shadow.camera.far=32;
    key.shadow.bias=-.00012;key.shadow.normalBias=.025;key.shadow.camera.updateProjectionMatrix();
    this.root.add(key,key.target);this.shadowKey=key;
  }

  private installGLTFSwapHook(): void {
    const canvas=this.engine.renderer.domElement;
    canvas.addEventListener('dragover',event=>{if(Array.from(event.dataTransfer?.types??[]).includes('Files'))event.preventDefault()},{signal:this.dropEvents.signal});
    canvas.addEventListener('drop',event=>{
      event.preventDefault();const file=event.dataTransfer?.files?.[0];
      if(!file)return;
      if(file.name.toLowerCase().endsWith('.hdr')){
        canvas.dispatchEvent(new CustomEvent('apex-environment-drop',{detail:{file}}));return;
      }
      if(!file.name.toLowerCase().endsWith('.glb'))return;
      if(/road|highway|bridge|stage|festival|prop/i.test(file.name)){
        canvas.dispatchEvent(new CustomEvent('apex-prop-drop',{detail:{file}}));return;
      }
      void file.arrayBuffer().then(data=>this.swapFromGLBData(data,file.name)).catch(error=>console.error('Hero GLB swap failed',error));
    },{signal:this.dropEvents.signal});
  }

  /** Optional runtime hook for a Blender/Sketchfab GLB. The procedural car remains the fallback. */
  async swapFromGLB(url:string,entry=this.catalog):Promise<boolean>{
    const id=++this.loadId;
    const gltf=await new GLTFLoader().loadAsync(url);
    if(this.disposed||id!==this.loadId){this.disposeObject(gltf.scene);return false}
    this.installImportedCar(gltf.scene,entry);return true;
  }

  async swapFromGLBData(data:ArrayBuffer,path=''):Promise<void>{
    const id=++this.loadId;
    const gltf=await new Promise<{scene:T.Group}>((resolve,reject)=>new GLTFLoader().parse(data,path,resolve,reject));
    if(this.disposed||id!==this.loadId){this.disposeObject(gltf.scene);return}
    this.installImportedCar(gltf.scene);
  }

  private installImportedCar(asset:T.Object3D,entry=this.catalog):void {
    const box=new T.Box3().setFromObject(asset),size=box.getSize(new T.Vector3()),horizontal=Math.max(size.x,size.z);
    if(!Number.isFinite(horizontal+size.y)||horizontal<1e-4){this.disposeObject(asset);throw new Error('The GLB has no measurable horizontal bounds')}
    asset.scale.multiplyScalar(entry.dimensions.length/horizontal);asset.updateMatrixWorld(true);
    const scaled=new T.Box3().setFromObject(asset),centre=scaled.getCenter(new T.Vector3());
    asset.position.x-=centre.x;asset.position.y-=scaled.min.y;asset.position.z-=centre.z;
    asset.name='imported hero car GLB';
    this.axles.length=0;this.brakes.clear();this.spin=0;
    this.importedMaterials.clear();
    const paintUpgrades=new Map<T.MeshStandardMaterial,T.MeshPhysicalMaterial>();
    asset.traverse(object=>{
      if(/^SM_Wheel_[FR][LR](?:_|$)/.test(object.name))this.axles.push(object);
      if(!(object instanceof T.Mesh))return;
      object.castShadow=true;object.receiveShadow=true;object.frustumCulled=true;
      let materials=Array.isArray(object.material)?object.material:[object.material];
      const bodyPanel=/body|paint|hood|fender|door|bumper|quarter|roof|wing|spoiler|mirror|bonnet|corsa/i.test(`${object.name} ${materials.map(m=>m.name).join(' ')}`);
      if(bodyPanel){
        materials=materials.map(material=>{
          if(!(material instanceof T.MeshStandardMaterial)||material instanceof T.MeshPhysicalMaterial)return material;
          let upgraded=paintUpgrades.get(material);
          if(!upgraded){
            upgraded=new T.MeshPhysicalMaterial();upgraded.copy(material);
            upgraded.clearcoat=.9;upgraded.clearcoatRoughness=.13;upgraded.ior=1.5;
            upgraded.metalness=Math.max(material.metalness,.48);upgraded.roughness=Math.min(material.roughness,.28);
            upgraded.name=material.name||'upgraded metallic vehicle paint';upgraded.needsUpdate=true;
            paintUpgrades.set(material,upgraded);
          }
          return upgraded;
        });
        object.material=Array.isArray(object.material)?materials:materials[0];
      }
      for(const material of materials)if(material instanceof T.MeshStandardMaterial){
        this.importedMaterials.add(material);
        if(material.name==='MAT_Smoke'){
          material.transparent=true;material.opacity=.77;material.depthWrite=false;material.roughness=.16;material.metalness=.36;
        }
        material.envMap=this.paint.envMap;material.envMapIntensity=.86;material.needsUpdate=true;
        if(material instanceof T.MeshPhysicalMaterial && (object.name==='SM_Body'||material.name==='MAT_Paint_Corsa_Red_Metallic')){
          material.clearcoat=.93;material.clearcoatRoughness=.11;material.roughness=Math.min(material.roughness,.24);
          material.metalness=Math.max(material.metalness,.68);material.needsUpdate=true;
        }
        if(material.name==='MAT_Brake'){
          material.emissive.setRGB(.12,.012,.004);material.emissiveIntensity=1.25;this.brakes.add(material);
        }
      }
    });
    for(const child of this.root.children)if(child!==this.shadow&&child!==this.shadowKey&&child!==this.shadowKey?.target&&!(child instanceof T.SpotLight))child.visible=false;
    if(this.importedRoot){this.disposeObject(this.importedRoot);this.importedRoot=undefined}
    this.root.add(asset);this.importedRoot=asset;this.catalog=entry;
    this.trim=new Trim(asset,entry);this.trim.apply();
    const d=entry.dimensions;
    for(const patch of this.shadow.children){patch.position.x=Math.sign(patch.position.x)*d.track/.65*.5;patch.position.y=Math.sign(patch.position.y)*d.wheelbase/1.08*.5}
    for(const light of this.root.children)if(light instanceof T.SpotLight){
      light.position.set(Math.sign(light.position.x)*d.width*.31,d.height*.49,d.length*.49);
      light.target.position.set(light.position.x,.05,19);light.angle=.31;light.penumbra=.76;
    }
    for(const lamp of this.reverseLamps.children)lamp.position.set(Math.sign(lamp.position.x)*d.width*.19,d.height*.38,-d.length*.5);
  }

  private disposeObject(object:T.Object3D):void {
    const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>();
    object.traverse(node=>{if(!(node instanceof T.Mesh))return;geometries.add(node.geometry);for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material)});
    object.removeFromParent();for(const geometry of geometries)geometry.dispose();
    const maps=new Set<T.Texture>();
    for(const material of materials){
      for(const [key,v] of Object.entries(material))if(key!=='envMap'&&v instanceof T.Texture)maps.add(v);
      material.dispose();
    }
    for(const texture of maps)texture.dispose();object.clear();
  }

  drive(distance:number,steer:number,braking:boolean):void {
    this.speed=distance*120;
    this.reverseLamps.visible=this.speed<-.15;
    this.trim?.drive(steer,braking);
    this.spin=(this.spin+distance/this.catalog.dimensions.wheelRadius)%(2*Math.PI);
    for(const wheel of this.axles)wheel.rotation.set(this.spin,wheel.name.startsWith('SM_Wheel_F')?steer:0,0,'YXZ');
    for(const mat of this.brakes)mat.emissiveIntensity=braking?6:1.3;
    for(const wheel of this.wheels)wheel.rotation.x=this.spin;
  }

  setEnvironment(texture: T.Texture|null): void {
    this.importedRoot?.traverse(o=>{
      if(!(o instanceof T.Mesh))return;
      for(const material of Array.isArray(o.material)?o.material:[o.material]){
        if(material instanceof T.MeshStandardMaterial){material.envMap=texture;material.envMapIntensity=1.05;material.needsUpdate=true}
      }
    });
    for (const material of [this.paint, this.glass, this.carbon, this.wheelMaterials.rim]) {
      material.envMap = texture; material.envMapIntensity = material === this.paint ? 1.55 : 1.1; material.needsUpdate = true;
    }
  }

  update(dt: number): void {
    this.time += dt;
    const state = this.engine.atmosphere.weather.state;
    const shelter=this.shelterAt?.(this.root.position.x,this.root.position.z)??0;
    const daylight=this.engine.atmosphere.time.daylight;
    for(const material of this.importedMaterials)material.envMapIntensity=(.22+.76*daylight)*(1-.8*shelter);
    if(this.shadowKey)this.shadowKey.intensity=(.38+.97*daylight)*(1-.71*shelter);
    for(const light of this.root.children)if(light instanceof T.SpotLight)light.intensity=8+165*Math.max(shelter,1-daylight);
    updateCarPaint(this.paint, { dirt: 0, wetness: state.wetness, time: this.time, speed: this.speed, sunDirection: this.engine.atmosphere.time.sunDir });
    updateRainGlass(this.glass, this.time, 0, this.speed, state.rain, Math.sin(this.time * 1.2) * .35, state.rain > .08);
    for (const light of this.headlights) (light.material as T.MeshBasicMaterial).opacity = .78 + .2 * Math.sin(this.time * 2.1);
  }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    this.dropEvents.abort();
    if(this.importedRoot)this.disposeObject(this.importedRoot);
    this.root.removeFromParent();
    const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>(),textures=new Set<T.Texture>();
    this.root.traverse(object => { if (object instanceof T.Mesh) { geometries.add(object.geometry); const list = Array.isArray(object.material) ? object.material : [object.material]; for (const material of list) materials.add(material); object.dispose(); } });
    for(const material of materials)for(const [key,value] of Object.entries(material))
      if(key!=='envMap'&&value instanceof T.Texture)textures.add(value);
    for (const geometry of geometries) geometry.dispose(); for (const texture of textures)texture.dispose();for (const material of materials) material.dispose();
    disposeWheelMaterials(this.wheelMaterials); this.root.clear();
  }
}

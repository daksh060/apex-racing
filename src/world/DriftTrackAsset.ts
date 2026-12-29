import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ColliderRegistry } from '../assets/GeometryUtils';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Triangle=readonly [number,number,number,number,number,number,number,number,number];
const CELL=24;
const key=(x:number,z:number)=>x*65536+z;
const cross=(ax:number,az:number,bx:number,bz:number,px:number,pz:number)=>
  (bx-ax)*(pz-az)-(bz-az)*(px-ax);

/** Unmodified supplied track scene plus a lightweight 2D road-surface query. */
export class DriftTrackAsset {
  readonly root=new T.Group();
  readonly colliders=new ColliderRegistry();
  readonly spawn={x:305.5,z:-720,tx:0,tz:-1};
  private readonly apron=new T.Box3();
  private readonly cones:{mesh:T.Mesh;origin:T.Vector3;rotation:T.Quaternion;velocity:T.Vector3;age:number}[]=[];
  readonly mapTriangles:number[][]=[];
  private readonly triangles:Triangle[]=[];
  private readonly bins=new Map<number,number[]>();
  private disposed=false;
  private height=49.06;
  private loaded=false;
  private loading?:Promise<void>;

  get isLoaded():boolean{return this.loaded}

  load(scene:T.Scene,progress?:(label:string)=>void):Promise<void>{
    if(this.disposed)return Promise.reject(new Error('Track disposed'));
    if(this.loaded)return Promise.resolve();if(this.loading)return this.loading;
    this.loading=(async()=>{
      const gltf=await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}assets/models/drift-track-free.glb`,e=>{
        progress?.(e.total?`${Math.floor(100*e.loaded/e.total)}%`:`${(e.loaded/1e6).toFixed(1)} MB`);
      });
      gltf.scene.name='User-provided Drift Track Free · original source scene';
      this.root.position.set(210,49.06,-940);this.root.add(gltf.scene);this.root.name='Drift Track Free';
      if(this.disposed)throw new DOMException('Track loading cancelled','AbortError');
      this.root.updateMatrixWorld(true);
      const road:T.Mesh[]=[];
      const batches=new Map<string,T.Mesh<T.BufferGeometry,T.Material>[]>();
      gltf.scene.traverse(node=>{
        if(!(node instanceof T.Mesh))return;
        node.castShadow=!/^(Bush|Flags|Banners|Cone|BarrierCylinder)/.test(node.name);node.receiveShadow=true;
        if(node.name==='Terrain')this.apron.setFromObject(node);
        if(node.name.startsWith('Cone'))this.cones.push({mesh:node,origin:node.position.clone(),rotation:node.quaternion.clone(),velocity:new T.Vector3(),age:-1});
        if(/^(Arrow|Banners|Flags|Barrier|Bush)/.test(node.name)&&!Array.isArray(node.material)&&!node.material.transparent&&!node.children.length){
          const pos=node.getWorldPosition(new T.Vector3());
          const k=`${node.material.uuid}:${node.castShadow}:${Math.floor(pos.x/150)}:${Math.floor(pos.z/150)}`;
          const group=batches.get(k)??[];group.push(node);batches.set(k,group);
        }
        if(node.name.startsWith('Rails_'))this.indexRails(node);
        else if(node.name.startsWith('Barrier')){
          const pos=node.getWorldPosition(new T.Vector3()),scale=node.getWorldScale(new T.Vector3());
          const dir=new T.Vector3(0,0,1).transformDirection(node.matrixWorld);
          if(node.name.startsWith('BarrierCylinder'))this.colliders.addCircle(pos.x,pos.z,.25*Math.abs(scale.x),'track:post');
          else this.colliders.addBox(pos.x,pos.z,3*Math.abs(scale.x),.52*Math.abs(scale.z),Math.atan2(dir.x,dir.z),'track:barrier');
        }
        if(node.name==='Road'||node.name.startsWith('Road.'))road.push(node);
      });
      if(!road.length)throw new Error('Drift Track GLB is missing its Road mesh');
      for(const mesh of road)this.indexRoad(mesh);
      // Bake static props in spatial groups. Leave road, collision, transparent
      // meshes, mirrored rails and independently moving cones untouched.
      const inverse=this.root.matrixWorld.clone().invert();
      const retired=new Set<T.BufferGeometry>();
      for(const group of batches.values()){
        if(group.length<2)continue;
        const copies=group.map(m=>m.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,m.matrixWorld)));
        const geometry=mergeGeometries(copies);for(const copy of copies)copy.dispose();
        if(!geometry)continue;
        const merged=new T.Mesh(geometry,group[0].material);merged.name='Track props';
        merged.castShadow=group[0].castShadow;merged.receiveShadow=true;this.root.add(merged);
        for(const mesh of group){retired.add(mesh.geometry);mesh.removeFromParent()}
      }
      this.root.traverse(o=>{if(o instanceof T.Mesh)retired.delete(o.geometry)});
      for(const g of retired)g.dispose();
      if(!this.triangles.length)throw new Error('Drift Track road surface has no valid triangles');
      scene.add(this.root);this.root.visible=false;this.loaded=true;
    })().catch(error=>{this.release();throw error}).finally(()=>{this.loading=undefined});
    return this.loading;
  }

  /** Project metal edges into world XZ. Quantize only the deduplication keys. */
  private indexRails(mesh:T.Mesh):void{
    const g=mesh.geometry,attr=g.getAttribute('position'),idx=g.index;
    const points=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
    const seen=new Set<string>();
    const cell=(p:T.Vector3)=>Math.round(p.x*3)*100000+Math.round(p.z*3);
    for(let i=0;i+2<(idx?.count??attr.count);i+=3){
      for(let j=0;j<3;j++)points[j].fromBufferAttribute(attr,idx?idx.getX(i+j):i+j).applyMatrix4(mesh.matrixWorld);
      for(let j=0;j<3;j++){
        const a=points[j],b=points[(j+1)%3];
        if((a.x-b.x)**2+(a.z-b.z)**2<.025)continue;
        const u=cell(a),v=cell(b),key=u<v?`${u}:${v}`:`${v}:${u}`;
        if(seen.has(key))continue;
        seen.add(key);this.colliders.addSegment(a.x,a.z,b.x,b.z,.14,'track:rail');
      }
    }
  }

  private indexRoad(mesh:T.Mesh):void{
    const geometry=mesh.geometry,index=geometry.index,position=geometry.getAttribute('position');
    const count=index?index.count:position.count;
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
    const read=(i:number,out:T.Vector3)=>out.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
    for(let i=0;i+2<count;i+=3){
      read(i,a);read(i+1,b);read(i+2,c);
      const area=cross(a.x,a.z,b.x,b.z,c.x,c.z);
      if(!Number.isFinite(area+a.y+b.y+c.y)||Math.abs(area)<1e-4)continue;
      const tri:Triangle=[a.x,a.z,b.x,b.z,c.x,c.z,a.y,b.y,c.y];
      const id=this.triangles.length;this.triangles.push(tri);
      this.mapTriangles.push([a.x,a.z,b.x,b.z,c.x,c.z]);
      const minX=Math.floor(Math.min(a.x,b.x,c.x)/CELL),maxX=Math.floor(Math.max(a.x,b.x,c.x)/CELL);
      const minZ=Math.floor(Math.min(a.z,b.z,c.z)/CELL),maxZ=Math.floor(Math.max(a.z,b.z,c.z)/CELL);
      for(let x=minX;x<=maxX;x++)for(let z=minZ;z<=maxZ;z++){
        const k=key(x,z),list=this.bins.get(k)??[];list.push(id);this.bins.set(k,list);
      }
    }
  }

  contains(x:number,z:number):boolean{
    const ids=this.bins.get(key(Math.floor(x/CELL),Math.floor(z/CELL)));if(!ids)return false;
    for(const id of ids){
      const t=this.triangles[id],area=cross(t[0],t[1],t[2],t[3],t[4],t[5]);
      const u=cross(t[0],t[1],t[2],t[3],x,z),v=cross(t[2],t[3],t[4],t[5],x,z),w=cross(t[4],t[5],t[0],t[1],x,z);
      if(area>0?u>=-1e-4&&v>=-1e-4&&w>=-1e-4:u<=1e-4&&v<=1e-4&&w<=1e-4){
        this.height=(v*t[6]+w*t[7]+u*t[8])/area;return true;
      }
    }
    return false;
  }

  surfaceHeight():number{return this.height}
  ground(x:number,z:number):number|undefined{
    if(this.contains(x,z))return this.height;
    const {min,max}=this.apron;
    if(x>=min.x&&x<=max.x&&z>=min.z&&z<=max.z)return max.y;
    return undefined;
  }
  resetCones(){
    for(const c of this.cones){c.age=-1;c.mesh.position.copy(c.origin);c.mesh.quaternion.copy(c.rotation)}
  }
  moveCones(x:number,z:number,yaw:number,speed:number,dt:number){
    const s=Math.sin(yaw),v=Math.cos(yaw);
    for(const c of this.cones){
      const p=c.mesh.position;
      if(c.age<0){
        const dx=p.x+this.root.position.x-x,dz=p.z+this.root.position.z-z;
        if(Math.abs(speed)<1||Math.abs(dx*v-dz*s)>1.35||Math.abs(dx*s+dz*v)>2.7)continue;
        const kick=T.MathUtils.clamp(speed*.32,-9,9);c.velocity.set(s*kick,2.8,v*kick);c.age=0;
      }
      if(c.age>=1)continue;
      c.age+=dt;c.velocity.y-=10*dt;p.addScaledVector(c.velocity,dt);
      p.y=Math.max(.35*Math.min(1,c.age*3),p.y);
      c.mesh.quaternion.copy(c.rotation);c.mesh.rotateX(Math.min(1,c.age*1.8)*Math.PI*.5);
    }
  }
  setVisible(visible:boolean):void{this.root.visible=visible}

  dispose():void{this.disposed=true;this.release()}
  private release():void{
    this.cones.length=0;this.apron.makeEmpty();
    this.colliders.clear();
    this.root.removeFromParent();const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
    this.root.traverse(node=>{
      if(!(node instanceof T.Mesh))return;geometries.add(node.geometry);
      for(const mat of Array.isArray(node.material)?node.material:[node.material]){
        materials.add(mat);for(const [name,value] of Object.entries(mat))if(name!=='envMap'&&value instanceof T.Texture)textures.add(value);
      }
    });
    for(const geometry of geometries)geometry.dispose();for(const texture of textures)texture.dispose();
    for(const material of materials)material.dispose();this.root.clear();this.triangles.length=0;this.mapTriangles.length=0;this.bins.clear();this.loaded=false;this.loading=undefined;
  }
}

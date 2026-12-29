import * as T from 'three';
import { ROAD_PATHS, type RoadSample } from './procedural/RoadSplineData';

type Point={x:number;z:number};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const stops:[string,number,number][]=[['Alpine Pass',1,.55],['Silo Drift',6,0],['Harbor Village',4,.67],['Canyon Gorge',3,.75],['Island Circuit',0,0],['Festival Garage',2,.55],['North Lookout',1,.70],['Valley Service',2,.36]];

/** A shortest-path tree rooted at the selected destination lets the map
 * reroute from the nearest road without a new search each frame. */
export class Navigation {
  private nodes:RoadSample[]=[];
  private edges:number[][]=[];
  private next:number[]=[];
  private costs:number[]=[];
  private stop=-1;
  private destination=-1;
  readonly gate=new T.Group();
  private readonly geometry=new T.BoxGeometry();
  private readonly yellow=new T.MeshBasicMaterial({color:new T.Color(2,1.2,.045),fog:false});
  private readonly black=new T.MeshBasicMaterial({color:0x172338,fog:false});
  constructor(private routes:RoadSample[][]){
    const cells=new Map<string,number[]>();
    const connect=(i:number,j:number)=>{this.edges[i].push(j);this.edges[j].push(i)};
    for(const [path,route] of routes.entries()){
      const start=this.nodes.length;
      for(const p of route){
        const i=this.nodes.push(p)-1;this.edges.push([]);
        if(i>start)connect(i-1,i);
        const x=Math.floor(p.x/12),z=Math.floor(p.z/12);
        for(let a=x-1;a<=x+1;a++)for(let b=z-1;b<=z+1;b++){
          for(const j of cells.get(`${a},${b}`)??[])if(this.nodes[j].path!==path&&distance(this.nodes[j],p)<11)connect(i,j);
        }
        const key=`${x},${z}`,bin=cells.get(key)??[];bin.push(i);cells.set(key,bin);
      }
      if(ROAD_PATHS[path].closed)connect(start,this.nodes.length-1);
    }
    for(const sign of [-1,1]){
      for(const [y,w,h,mat] of [[2,.22,4,this.black],[3.5,1.1,3,this.yellow],[3.9,1.12,.3,this.black],[3.2,1.12,.3,this.black]] as const){
        const part=new T.Mesh(this.geometry,mat);part.scale.set(w,h,.18);part.position.y=y;part.userData.side=sign;this.gate.add(part);
      }
    }
    this.gate.visible=false;
  }
  cycle(){
    return this.select(this.stop===stops.length-1?-1:this.stop+1);
  }
  get landmarks(){return stops.map(([name,id,t])=>({name,point:this.routes[id][Math.floor(this.routes[id].length*t)]}))}
  get selected(){return this.stop}
  select(index:number){
    this.stop=index;
    if(this.stop<0){this.destination=-1;this.gate.visible=false;return 'GPS · Off'}
    const {name,point}=this.landmarks[index];
    this.destination=this.nodes.indexOf(point);
    const queue=[this.destination];this.costs=Array(this.nodes.length).fill(Infinity);this.costs[this.destination]=0;
    this.next=Array(this.nodes.length).fill(-1);
    while(queue.length){
      queue.sort((a,b)=>this.costs[b]-this.costs[a]);const i=queue.pop()!;
      for(const j of this.edges[i]){
        const cost=this.costs[i]+distance(this.nodes[i],this.nodes[j]);
        if(cost>=this.costs[j])continue;
        this.costs[j]=cost;this.next[j]=i;queue.push(j);
      }
    }
    return `GPS · ${name}`;
  }
  mark(p:RoadSample,height:number){
    this.gate.visible=true;this.gate.position.set(p.x,height,p.z);this.gate.rotation.y=Math.atan2(p.tx,p.tz);
    for(const part of this.gate.children)part.position.x=part.userData.side*(p.width*.5+1.6);
  }
  direction(car:Point&{yaw:number},target:Point,meters:number){
    const angle=car.yaw-Math.atan2(target.x-car.x,target.z-car.z);
    const arrow=['↑','↗','→','↘','↓','↙','←','↖'][Math.round(angle*4/Math.PI)&7];
    return `${arrow} ${Math.round(meters)} m`;
  }
  guide(c:CanvasRenderingContext2D,car:Point&{yaw:number},ground:(x:number,z:number)=>number,s:number){
    if(this.destination<0)return '';
    let nearest=0,min=Infinity;
    for(let i=0;i<this.nodes.length;i++){
      const d=distance(car,this.nodes[i]);if(d<min){min=d;nearest=i}
    }
    const target=this.nodes[this.destination];this.mark(target,ground(target.x,target.z));
    if(distance(car,target)<20)return 'ARRIVED';
    if(!Number.isFinite(this.costs[nearest]))return 'Return to road';
    let lead=this.nodes[nearest];c.beginPath();c.moveTo(car.x,car.z);
    for(let i=nearest;i>=0;i=this.next[i]){
      const p=this.nodes[i];c.lineTo(p.x,p.z);if(min<26&&this.costs[nearest]-this.costs[i]<55)lead=p;
    }
    c.strokeStyle='#ffdb57';c.lineWidth=10/s;c.lineJoin='round';c.stroke();
    return this.direction(car,lead,min+this.costs[nearest]);
  }
  dispose(){this.gate.removeFromParent();this.geometry.dispose();this.yellow.dispose();this.black.dispose()}
}

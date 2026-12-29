import * as T from 'three';
import type {Drive} from './Drive';

/** One pooled point draw for smoke, displaced dirt, spray and impact sparks. */
export class TireEffects {
  private cursor=0;
  private carry=0;
  private readonly pool=Array.from({length:160},()=>({pos:new T.Vector3(),v:new T.Vector3(),age:1,life:1,spark:false}));
  private readonly pos=new T.BufferAttribute(new Float32Array(480),3);
  private readonly colors=new T.BufferAttribute(new Float32Array(640),4);
  private readonly geometry=new T.BufferGeometry().setAttribute('position',this.pos).setAttribute('color',this.colors);
  private readonly mat=new T.ShaderMaterial({transparent:true,depthWrite:false,vertexShader:`
    attribute vec4 color;varying vec4 v;
    void main(){v=color;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
    gl_PointSize=clamp((color.r>1. ? 32. : 390.)/max(.1,-p.z),2.,90.);}`,
    fragmentShader:`varying vec4 v;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(v.rgb,v.a*(1.-smoothstep(.02,.5,r)));}`});
  readonly points=new T.Points(this.geometry,this.mat);
  constructor(){this.points.frustumCulled=false;this.points.visible=false}
  clear(){for(const p of this.pool)p.age=p.life;this.points.visible=false}
  update(dt:number,d:Drive,rain:number,impact:number,cheap:boolean){
    const spray=rain>.15,emit=d.slipping||((spray||d.loose)&&Math.abs(d.speed)>5);
    this.carry+=emit?dt*(cheap?22:62):0;
    const count=Math.floor(this.carry);this.carry-=count;
    const sin=Math.sin(d.yaw),cos=Math.cos(d.yaw);
    for(let i=0;i<count+(impact>5?14:0);i++){
      const index=this.cursor++%this.pool.length,p=this.pool[index],spark=p.spark=i>=count;
      const side=spark?d.impactX:(index%2?.84:-.84),along=spark?d.impactZ*2:-1.4;
      p.pos.set(d.x+side*cos+along*sin,d.y+.18,d.z-side*sin+along*cos);
      const spread=spark?8:2;p.v.set((Math.random()-.5)*spread,Math.random()*(spark?4:1.4)+.3,(Math.random()-.5)*spread);
      p.age=0;p.life=spark?.38:spray?.48:1.1;
      this.colors.setXYZ(index,...(spark?[4,1.1,.08]:spray?[.58,.72,.82]:d.loose?[.46,.28,.14]:[.72,.72,.74]) as [number,number,number]);
    }
    let n=0;
    for(const [i,p] of this.pool.entries()){
      if(p.age>=p.life){this.colors.setW(i,0);continue}
      p.age+=dt;p.pos.addScaledVector(p.v,dt);if(p.spark)p.v.y-=10*dt;
      this.pos.setXYZ(i,p.pos.x,p.pos.y,p.pos.z);this.colors.setW(i,Math.max(0,1-p.age/p.life)*(p.spark?1:.26));n++;
    }
    this.points.visible=n>0;this.pos.needsUpdate=this.colors.needsUpdate=true;
  }
  dispose(){this.points.removeFromParent();this.geometry.dispose();this.mat.dispose()}
}

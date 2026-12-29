import * as T from 'three';
import type {CarCatalogEntry} from './CarCatalog';

/** Cosmetic parts share the imported car's lifetime. Keep wheel centres fixed. */
export class Trim {
  private readonly shell=new T.Group();
  private readonly wing=new T.Group();
  private readonly skirts=new T.Group();
  private readonly caliper=new T.MeshStandardMaterial({color:0xc8321a});
  private readonly brake=new T.MeshBasicMaterial({color:0xff2314});
  private readonly plate=new T.CanvasTexture(document.createElement('canvas'));
  private readonly stripes={value:0};
  private readonly surfaces=new Map<T.MeshStandardMaterial,{color:T.Color;metal:number;rough:number;role:string}>();
  private readonly parts=new Map<T.Object3D,number>();
  private readonly frontHubs:T.Group[]=[];
  constructor(asset:T.Object3D,entry:CarCatalogEntry){
    const d=entry.dimensions,truck=entry.id==='dune-rally-x',hero=entry.id==='apex-v12',supra=entry.id==='supra-a90',gtr=entry.id==='kaze-gtr';
    const carbon=new T.MeshStandardMaterial({color:0x141820,metalness:.48,roughness:.38});
    const silver=new T.MeshStandardMaterial({color:0x9298a1,metalness:.83,roughness:.27});
    const box=new T.BoxGeometry();
    const add=(parent:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,l:number)=>{
      const mesh=new T.Mesh(box,m);mesh.position.set(x,y,z);mesh.scale.set(w,h,l);parent.add(mesh);return mesh;
    };
    for(const child of asset.children)if(!child.name.startsWith('SM_Wheel'))this.parts.set(child,child.position.y);
    asset.traverse(o=>{
      if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial))return;
      const wheel=/SM_Wheel/.test(o.name+' '+o.parent?.name),m=o.material;
      const role=wheel?(m.name==='MAT_Alloy'?'rim':''):m.name==='MAT_Smoke'?'glass':/MAT_(Champagne|Canyon|Pacific)|Lamborginhi/i.test(m.name)?'paint':'';
      if(!role||this.surfaces.has(m))return;
      this.surfaces.set(m,{color:m.color.clone(),metal:m.metalness,rough:m.roughness,role});
      if(role==='paint'){
        m.onBeforeCompile=shader=>{
          shader.uniforms.uStripe=this.stripes;
          shader.vertexShader='varying vec3 vPanel;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvPanel=position;');
          shader.fragmentShader='uniform float uStripe; varying vec3 vPanel;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
            if(uStripe!=0.&&vPanel.y>.48&&abs(abs(vPanel.x)-.145)<.084)diffuseColor.rgb=vec3(uStripe>0. ? .93 : .012);`);
        };
        m.customProgramCacheKey=()=>'apex-twin-stripes';m.needsUpdate=true;
      }
    });
    asset.add(this.shell);this.shell.add(this.wing,this.skirts);
    const rear=-d.length*.5-asset.position.z,front=d.length*.5-asset.position.z;
    const height=truck?1.08:hero?.68:.74;
    const plate=this.plate;plate.image.width=256;plate.image.height=72;plate.colorSpace=T.SRGBColorSpace;
    const plaque=new T.Mesh(new T.PlaneGeometry(.5,.14),new T.MeshBasicMaterial({map:plate}));
    plaque.rotation.y=Math.PI;plaque.position.set(0,height-.19,rear-.026);this.shell.add(plaque);
    add(this.shell,carbon,0,height-.19,rear+.012,.56,.18,.06);
    if(truck){
      add(this.shell,carbon,0,.59,rear+.01,2.16,.25,.2);
      add(this.shell,silver,0,.38,rear+.14,1.22,.15,.52).rotation.x=-.29;
      add(this.shell,carbon,0,1.99,.22,.94,.14,.56);
      const hook=new T.Mesh(new T.TorusGeometry(.09,.026,8,16),this.caliper);hook.position.set(.47,.49,rear-.13);this.shell.add(hook);
    }
    if(gtr)add(this.shell,carbon,0,1.03,rear+.18,1.79,.075,.25);
    add(this.wing,carbon,0,0,0,d.width*.93,.065,.29);
    this.wing.position.set(0,height+.42,rear+.32);
    for(const side of [-1,1]){
      add(this.wing,carbon,side*d.width*.28,-.21,0,.052,.43,.13);
      add(this.wing,carbon,side*d.width*.46,0,0,.035,.16,.34);
      add(this.skirts,carbon,side*d.width*.496,d.rideHeight+.07,0,.115,.14,d.wheelbase-d.wheelRadius*2.25);
      if(truck){
        add(this.shell,carbon,side*.93,.43,rear+.59,.39,.56,.045);
        add(this.shell,carbon,side*.88,1.01,rear+.01,.25,.56,.12);
        for(let k=0;k<3;k++)add(this.shell,this.brake,side*.88,.87+k*.14,rear-.058,.16,.083,.025);
      }else if(supra){
        const path=new T.CatmullRomCurve3([new T.Vector3(side*.32,.76,rear-.025),new T.Vector3(side*.69,.80,rear-.025),new T.Vector3(side*.91,.9,rear+.06)]);
        this.shell.add(new T.Mesh(new T.TubeGeometry(path,12,.035,7),this.brake));
        const arch=new T.Mesh(new T.TorusGeometry(.415,.069,8,28,Math.PI),carbon);
        arch.position.set(side*.972,.35,-d.wheelbase/2);arch.rotation.y=Math.PI/2;this.shell.add(arch);
      }else if(hero){
        add(this.shell,this.brake,side*d.width*.30,.83,rear-.008,.34,.04,.033).rotation.z=side*.12;
      }
      if(hero){
        const led=new T.MeshBasicMaterial({color:new T.Color(2.4,3.1,4)});
        const beam=add(this.shell,led,side*.75,.485,front-.40,.277,.038,.052);
        beam.rotation.y=side*.51;beam.rotation.z=side*.38;
      }
      if(gtr||truck)continue;
      const radius=supra?.093:.059;
      const tip=new T.Mesh(new T.TorusGeometry(radius,.014,6,20),silver);
      tip.position.set(side*(hero?.36:.65),hero?.42:.32,rear-.027);this.shell.add(tip);
      const bore=new T.Mesh(new T.CircleGeometry(radius,20),carbon);
      bore.position.copy(tip.position);bore.rotation.y=Math.PI;this.shell.add(bore);
    }
    for(const axle of [...asset.children].filter(o=>o.name.startsWith('SM_Wheel'))){
      const {x,y,z}=axle.position,side=Math.sign(x),offset=truck?.18:.145;
      const hub=new T.Group();hub.position.copy(axle.position);asset.add(hub);
      const disc=new T.Mesh(new T.CylinderGeometry(y*.6,y*.6,.025,28),silver);
      disc.rotation.z=Math.PI/2;disc.position.x=side*offset*.64;hub.add(disc);
      add(hub,this.caliper,side*offset*.83,0,-y*.48,.062,y*.56,.084);
      if(hero){
        const alloy=silver.clone(),rim=new T.Mesh(new T.TorusGeometry(y*.73,.018,6,32),alloy);
        rim.rotation.y=Math.PI/2;rim.position.x=side*(offset+.012);axle.add(rim);
        this.surfaces.set(alloy,{color:alloy.color.clone(),metal:.83,rough:.27,role:'rim'});
      }
      if(z>0)this.frontHubs.push(hub);
    }
  }
  drive(steer:number,braking:boolean){
    for(const hub of this.frontHubs)hub.rotation.y=steer;
    this.brake.color.setRGB(braking?5:.65,.018,.009);
  }
  apply(){
    const value=(id:string)=>(document.getElementById(id) as HTMLInputElement).value;
    this.shell.position.y=Number(value('stance'));
    for(const [o,y] of this.parts)o.position.y=y+this.shell.position.y;
    this.wing.visible=value('wing')!=='Factory';this.wing.scale.setScalar(value('wing')==='GT'?1:.81);
    this.skirts.visible=value('kit')!=='Factory';this.caliper.color.set(value('calipers'));
    this.stripes.value=value('stripe')==='None'?0:value('stripe')==='White stripes'?1:-1;
    for(const [m,base] of this.surfaces){
      m.color.copy(base.color);m.roughness=base.rough;m.metalness=base.metal;
      if(base.role==='paint'){
        if(value('paint'))m.color.set(value('paint'));
        if(value('finish')==='Matte'){m.roughness=.82;m.metalness=.12}
        if(value('finish')==='Metallic'){m.roughness=.23;m.metalness=.92}
        if(value('finish')==='Chrome'){m.roughness=.12;m.metalness=1}
        if(value('finish')==='Pearl'){m.roughness=.26;m.metalness=.42}
        if(m instanceof T.MeshPhysicalMaterial){m.iridescence=value('finish')==='Pearl'?.36:0;m.iridescenceIOR=1.34}
        if(m instanceof T.MeshPhysicalMaterial)m.clearcoat=value('finish')==='Matte'?.03:1;
      }else if(base.role==='rim'&&value('rims'))m.color.set(value('rims'));
      else if(base.role==='glass'&&value('tint')!=='Factory')m.color.set(value('tint')==='Smoke'?0x080b11:0x2d6485);
    }
    const ctx=(this.plate.image as HTMLCanvasElement).getContext('2d')!;
    ctx.fillStyle='#111822';ctx.fillRect(0,0,256,72);ctx.fillStyle='#ffba63';ctx.fillRect(0,0,256,7);
    ctx.fillStyle='#faf7de';ctx.textAlign='center';ctx.font='bold 50px monospace';ctx.fillText(value('plate').toUpperCase(),128,56,236);this.plate.needsUpdate=true;
  }
}

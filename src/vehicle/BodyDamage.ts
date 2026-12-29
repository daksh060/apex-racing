import * as T from 'three';

/** Local-space creases on private copies of the visible shell. Never touches collider data. */
export class BodyDamage {
  private readonly pristine=new Map<T.Mesh,T.BufferGeometry>();
  private cooldown=0;
  percent=0;
  reset(){
    for(const [mesh,geometry] of this.pristine){mesh.geometry.dispose();mesh.geometry=geometry}
    this.pristine.clear();this.percent=this.cooldown=0;
  }
  hit(root:T.Group,dimensions:{width:number;length:number},speed:number,x:number,z:number,time:number){
    if(speed<4||time<this.cooldown||this.percent>=100)return '';
    this.cooldown=time+.32;
    const severity=Math.min(1,(speed-3)/26);
    this.percent=Math.min(100,this.percent+Math.ceil(43*severity));
    const fore=Math.abs(z)>.65;
    const zone=fore?(z>0?'Front':'Rear'):(x<0?'Right':'Left');
    const center=new T.Vector3((fore?x:Math.sign(x))*dimensions.width*.46,.58,
      (fore?Math.sign(z):z)*dimensions.length*.46);
    const radius=1.05+severity*.45,point=new T.Vector3();
    root.updateWorldMatrix(true,true);
    const inverse=new T.Matrix4().copy(root.matrixWorld).invert();
    root.traverseVisible(mesh=>{
      if(!(mesh instanceof T.Mesh)||!/(^| )SM_Body|sculpted monocoque/i.test(mesh.name+' '+mesh.parent?.name))return;
      if(!this.pristine.has(mesh)){
        this.pristine.set(mesh,mesh.geometry);mesh.geometry=mesh.geometry.clone();
      }
      const local=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),back=local.clone().invert();
      const pos=mesh.geometry.getAttribute('position');
      for(let i=0;i<pos.count;i++){
        point.fromBufferAttribute(pos,i).applyMatrix4(local);
        const weight=1-point.distanceToSquared(center)/(radius*radius);if(weight<=0)continue;
        const depth=severity*weight*weight*(.27+.045*Math.sin(point.y*32+point.x*8));
        point.x-=x*depth;point.z-=z*depth;point.y+=depth*.18;point.applyMatrix4(back);
        pos.setXYZ(i,point.x,point.y,point.z);
      }
      pos.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();
    });
    return zone;
  }
}

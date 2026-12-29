import * as T from 'three';

export class PlanarReflection {
  readonly target:T.WebGLRenderTarget;
  readonly camera=new T.PerspectiveCamera();
  private readonly position=new T.Vector3();
  private readonly direction=new T.Vector3();
  private readonly aim=new T.Vector3();
  private readonly clipPlane=new T.Plane(new T.Vector3(0,1,0),0);
  private readonly planes=[this.clipPlane];
  private disposed=false;
  constructor(renderer:T.WebGLRenderer,private readonly scale=.5) {
    const width=Math.max(128,Math.floor(renderer.domElement.width*scale)),height=Math.max(128,Math.floor(renderer.domElement.height*scale));
    this.target=new T.WebGLRenderTarget(width,height,{type:T.HalfFloatType,
      format:T.RGBAFormat,depthBuffer:true,stencilBuffer:false,generateMipmaps:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
    this.target.texture.colorSpace=T.LinearSRGBColorSpace;
  }

  render(renderer:T.WebGLRenderer,scene:T.Scene,source:T.PerspectiveCamera,water:T.Object3D,seaLevel:number):void {
    if(this.disposed)return;
    this.camera.copy(source,false);this.position.copy(source.position);this.position.y=2*seaLevel-source.position.y;
    source.getWorldDirection(this.direction);this.aim.copy(source.position).add(this.direction);this.aim.y=2*seaLevel-this.aim.y;
    this.camera.position.copy(this.position);this.camera.up.set(source.up.x,-source.up.y,source.up.z);this.camera.lookAt(this.aim);
    this.camera.updateMatrixWorld(true);this.camera.projectionMatrix.copy(source.projectionMatrix);this.camera.projectionMatrixInverse.copy(source.projectionMatrixInverse);
    const visible=water.visible;water.visible=false;
    const oldTarget=renderer.getRenderTarget(),oldXr=renderer.xr.enabled,oldShadow=renderer.shadowMap.autoUpdate,oldPlanes=renderer.clippingPlanes;
    this.clipPlane.constant=-seaLevel;
    try {
      renderer.xr.enabled=false;renderer.shadowMap.autoUpdate=false;renderer.clippingPlanes=this.planes;renderer.setRenderTarget(this.target);
      renderer.clear(true,true,true);renderer.render(scene,this.camera);
    } finally {
      renderer.setRenderTarget(oldTarget);renderer.xr.enabled=oldXr;renderer.shadowMap.autoUpdate=oldShadow;renderer.clippingPlanes=oldPlanes;
      water.visible=visible;
    }
  }

  resize(renderer:T.WebGLRenderer):void {this.target.setSize(Math.max(128,Math.floor(renderer.domElement.width*this.scale)),Math.max(128,Math.floor(renderer.domElement.height*this.scale)))}
  dispose():void {if(this.disposed)return;this.disposed=true;this.target.dispose();this.camera.dispose()}
}
